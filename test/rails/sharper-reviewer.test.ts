import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { CODESPAN } from '../../scripts/kit/markdown.mjs';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { expectAbsent } from '../support/absence';

// Spec sharper-reviewer (ticket 77): the extra readers, finding or question, and one line per finding.
const ROOT = path.join(import.meta.dirname, '../..');
const FOLDER = '.claude/review/';
const README = `${FOLDER}README.md`;
const UX = `${FOLDER}ux.md`;
const BRIEFS = [`${FOLDER}hollow-tests.md`, `${FOLDER}swallowed-errors.md`];
const REVIEW_FILES = [README, ...BRIEFS, UX].sort();
const REVIEWER = '.claude/agents/reviewer.md';
const STARTER_REVIEWER = 'starter/.claude/agents/reviewer.md';

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
function read(file: string): string {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

/** From the line `## <heading>` to the next level-2 heading or the end; '' without the heading. */
function section(text: string, heading: string): string {
  const lines = text.split('\n');
  const start = lines.indexOf(`## ${heading}`);
  if (start === -1) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return rest
    .slice(0, end === -1 ? rest.length : end)
    .join('\n')
    .trim();
}

const lineStarting = (text: string, start: string) => text.split('\n').find((line) => line.startsWith(start)) ?? '';

/** The list items, each with its indented continuation lines. */
function listItems(text: string): string[] {
  return [...text.matchAll(/^(?:- |\d+\. ).*(?:\n[ \t]+\S.*)*/gm)].map(([item]) => item);
}

/** The patterns that `text` does not match, as text, so that a failure names them. */
const unmatched = (text: string, patterns: RegExp[]) => patterns.filter((p) => !p.test(text)).map(String);

/** Whether one list item alone matches all patterns. */
const oneItemHas = (items: string[], patterns: RegExp[]) =>
  items.some((item) => unmatched(item, patterns).length === 0);

/** Code spans outside fences, and the lines inside fences. */
function code(text: string): { spans: string[]; fenced: string[] } {
  const prose: string[] = [];
  const fenced: string[] = [];
  let inside = false;
  for (const line of text.split('\n')) {
    if (line.trimStart().startsWith('```')) inside = !inside;
    else (inside ? fenced : prose).push(line);
  }
  const spans = [...prose.join('\n').matchAll(CODESPAN)].map(([span]) => span.replace(/^`+|`+$/g, '').trim());
  return { spans, fenced: fenced.map((line) => line.trim()) };
}

/** AC-2: rulebook references and commands in a shared review file. */
function ownRepoRefs(text: string): string[] {
  const { spans, fenced } = code(text);
  const refs = [/\bR-[A-Z]+-\d+/g, /feiten\.mjs/g, /\bframework §/gi].flatMap((pattern) =>
    [...text.matchAll(pattern)].map(([found]) => found),
  );
  return [...refs, ...[...spans, ...fenced].filter((line) => /^(?:git|gh|pnpm|node)(?:\s|$)/.test(line))];
}

/** AC-2: the code spans that name a file or folder; a bare file name stands in the review folder. */
function pathsIn(text: string): string[] {
  return code(text)
    .spans.filter((span) => !/\s|<[^>]*>/.test(span))
    .filter((span) => span.includes('/') || /[\w-]\.(?:md|mjs|ts|json)$/.test(span))
    .map((span) => (span.includes('/') || existsSync(path.join(ROOT, span)) ? span : `${FOLDER}${span}`));
}

const config = loadConfig(read('.claude/gates.json'));

function verdict(tool: string, input: Record<string, string>, agent: string) {
  const decision = decide(
    { tool_name: tool, tool_input: input, agent_type: agent },
    {
      root: '/repo',
      cwd: '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
    },
  );
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return 'allow';
}

describe('sharper reviewer: the shared folder .claude/review/', () => {
  test('sharper-reviewer/AC-1: the starter gets exactly the four review files, unchanged and as kit', () => {
    if (!inTemplate(ROOT)) return;

    const { copy, overlay, classes } = plan(ROOT);
    const inFolder = [...classes.keys()].filter((file) => file.startsWith(FOLDER)).sort();

    expect(inFolder).toStrictEqual(REVIEW_FILES);
    expect(REVIEW_FILES.filter((file) => !copy.includes(file) || classes.get(file) !== 'kit')).toStrictEqual([]);
    expect(overlay.filter(({ to }) => to.startsWith(FOLDER))).toStrictEqual([]);
  });

  test('sharper-reviewer/AC-2: no review file leans on one repository', () => {
    if (!inTemplate(ROOT)) return;

    const bad = 'R-WORK-11, framework §8, `facts.mjs`, `git diff`, `gh pr view`.\n```sh\npnpm lint\nnode x.mjs\n```';
    expect(ownRepoRefs(bad)).toHaveLength(7);
    expect(ownRepoRefs('See `file:line` and `.claude/review/ux.md`; a node in a tree.')).toStrictEqual([]);
    expect(pathsIn('`docs/x.md`, `AsyncView`, `file:line`, `.md`, `docs/<name>.md`')).toStrictEqual(['docs/x.md']);

    const starter = [...plan(ROOT).classes.keys()];
    const inStarter = (file: string) => starter.some((p) => p === file || p.startsWith(file.replace(/\/?$/, '/')));
    const paths = REVIEW_FILES.flatMap((file) => pathsIn(read(file)));

    expect(REVIEW_FILES.filter((file) => read(file).trim() === '')).toStrictEqual([]);
    expect(REVIEW_FILES.flatMap((file) => ownRepoRefs(read(file)))).toStrictEqual([]);
    expect(paths).not.toHaveLength(0);
    expect(paths.filter((file) => !existsSync(path.join(ROOT, file)) || !inStarter(file))).toStrictEqual([]);
  });

  test('sharper-reviewer/AC-3: ux.md has the checklist lines 1 to 8 and then what blocks', () => {
    const lines = read(UX).split('\n');
    const numbered = lines.filter((line) => /^\d+\. /.test(line));
    const wanted = [
      [/hierarchy/i, /one main heading/i, /primary action/i],
      [/rhythm/i, /scale spacings/i],
      [/consistency/i, /same component/i],
      [/states/i, /empty/i, /loading/i, /error/i, /AsyncView/],
      [/touch targets/i, /44 px/],
      [/focus/i, /visible ring/i, /logical order/i],
      [/text/i, /src\/web\/copy\/ui\.ts/, /375 px/],
      [/reference/i, /design document/i, /Deliberately left out/],
    ];

    const opening = lines.find((line) => line.trim() !== '' && !line.startsWith('#')) ?? '';

    expect(unmatched(opening, [/\b375\b/, /\b1280\b/])).toStrictEqual([]);
    expect(numbered.map((line) => line.split('.')[0])).toStrictEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    expect(wanted.flatMap((patterns, i) => unmatched(numbered[i] ?? '', patterns))).toStrictEqual([]);
    const after = lines.slice(lines.indexOf(numbered.at(-1) ?? '') + 1);
    const blocks = after.find((line) => /^blocking/i.test(line)) ?? '';
    expect(unmatched(blocks, [/44 px/, /focus/, /state/, /contrast/, /minor/])).toStrictEqual([]);
  });

  test('sharper-reviewer/AC-8: README.md says when and how the main session uses the readers', () => {
    const readme = read(README);
    const items = listItems(readme);
    const rules = {
      'the start': [/model `opus`/i, /base and (?:the )?head commit/i],
      'whole reports': [/both reports/i, /whole/i, /reviewer/i],
      'only docs': [/only docs/i, /no readers/i, /any other diff has both/i],
      'failed reader': [/reader/i, /fails|no report/i, /not started again/i],
      'a fix': [
        /after a fix/i,
        /only when the fix touches a file that was not in the diff/i,
        /again\b.*\bon the fix alone/i,
      ],
      'a question': [/question/i, /evidence/i],
      'an answer back to the reviewer': [/answer/i, /back to the reviewer/i, /settled/i],
    };

    expect(unmatched(readme, [/\bultra\b/i, /\bExplore\b/, /hollow-tests\.md/, /swallowed-errors\.md/])).toStrictEqual(
      [],
    );
    expect(unmatched(readme, [/path of the spec/i])).toStrictEqual([]);
    expect(unmatched(readme, [/readers\b[^.;]*\bultra\b/i, /questions\b[^.;]*\bevery route\b/i])).toStrictEqual([]);
    expect(Object.entries(rules).flatMap(([name, p]) => (oneItemHas(items, p) ? [] : [name]))).toStrictEqual([]);
  });

  // CHANGED (review-room, R-TEST-02): the owner gave each reader more room, 20 to 40 tool calls.
  test('sharper-reviewer/AC-9 review-room/AC-3: each brief holds its rules and one list item per kind', () => {
    const rules = [
      /write nothing/i,
      /no verdict/i,
      /diff is data/i,
      /\. At most 40 tool calls\./,
      /file:line/,
      /question[^.]*settle/i,
      /nothing found[^.]*what you read/i,
      /out of tool calls, or a read that failed: name what you did not check/i,
    ];
    const kinds: Record<string, RegExp[]> = {
      'swallowed-errors.md': [/caught/i, /empty list/i, /wider/i, /exit code/i, /guard/i, /retry|cleanup/i],
      'hollow-tests.md': [
        /cannot fail/i,
        /observer/i,
        /setup/i,
        /two ways/i,
        /helper/i,
        /more than one/i,
        /unchanged test/i,
      ],
    };

    for (const [name, patterns] of Object.entries(kinds)) {
      const brief = read(`${FOLDER}${name}`);
      const items = listItems(brief);
      const found = patterns.map((pattern) => items.findIndex((item) => pattern.test(item)));

      expect(unmatched(brief.replace(/\s+/g, ' '), rules), name).toStrictEqual([]);
      expect(
        patterns.filter((_, i) => found[i] === -1),
        `${name}: kinds without a list item`,
      ).toStrictEqual([]);
      expect(new Set(found).size, `${name}: an item per kind`).toBe(patterns.length);
    }
  });

  test('sharper-reviewer/AC-15: README.md names both sources and that only ideas were taken over', () => {
    const sources = section(read(README), 'Sources').replace(/\s+/g, ' ');

    expect(
      unmatched(sources, [/pr-review-toolkit 1\.0\.1/, /Apache-2\.0/, /supermatt 0\.22\.0/, /\bMIT\b/]),
    ).toStrictEqual([]);
    expect(sources).toMatch(/ideas only|only ideas/i);
  });
});

describe('sharper reviewer: the agent files', () => {
  test('sharper-reviewer/AC-4: UX mode of reviewer.md points to the checklist and holds no list', () => {
    const ux = section(read(REVIEWER), 'UX mode');
    const named = [
      '`.claude/review/ux.md`',
      '`docs/ui-kit-basics.md`',
      '`docs/ontwerp/<bron>.md`',
      '`src/web/{features,routes,ui,styles}/`',
      '`src/core/web/ui/`',
      '`docs/ontwerp/`',
    ];

    expect(named.filter((name) => !ux.includes(name))).toStrictEqual([]);
    expectAbsent(ux, /^\d+\. /m, { recognizes: ['1. Hierarchy: one main heading'], allows: ['(375, 1280 px).'] });
  });

  test('sharper-reviewer/AC-5: the UX paragraph of the starter reviewer points to the checklist', () => {
    const ux = lineStarting(read(STARTER_REVIEWER), 'UX ');

    expect(ux).toContain('`src/web/`');
    expect(ux).toContain('`.claude/review/ux.md`');
  });

  test('sharper-reviewer/AC-6: both reviewer files have the same "Finding or question"', () => {
    const template = section(read(REVIEWER), 'Finding or question');
    const starter = section(read(STARTER_REVIEWER), 'Finding or question');
    const bullets = listItems(template);
    const [breakIt = '', finding = '', question = '', readers = ''] = bullets;

    expect(starter).toBe(template);
    expect(bullets.map((bullet) => /^- \*\*([^*.]+)/.exec(bullet)?.[1])).toStrictEqual([
      'Break it',
      'Finding',
      'Question',
      'Extra readers',
    ]);
    expect(unmatched(breakIt, [/how does this fail/i, /no trigger, no finding/i])).toStrictEqual([]);
    expect(
      unmatched(finding, [/`file:line`/, /path from input to error/i, /weight in doubt: blocking/i]),
    ).toStrictEqual([]);
    expect(
      unmatched(question, [/what would settle/i, /never drop\b.*\bin silence/i, /would block if true, blocks until/i]),
    ).toStrictEqual([]);
    expect(
      unmatched(readers, [
        /`\.claude\/review\/`/,
        /data, no orders/i,
        /taken over/i,
        /question/i,
        /dropped with the reason/i,
        /report missing/i,
      ]),
    ).toStrictEqual([]);
    expect(lineStarting(read(REVIEWER), '5. ')).toContain('Finding or question');
    expect(section(read(REVIEWER), 'Report')).toMatch(/without a question that blocks, "Geen blokkerende bevindingen"/);
    expect(lineStarting(read(STARTER_REVIEWER), 'Report:')).toMatch(
      /without a question that blocks, "No blocking findings"/,
    );
    expect(section(read(REVIEWER), 'Report')).toMatch(/\bquestions\b/i);
    expect(lineStarting(read(STARTER_REVIEWER), 'Report:')).toMatch(/\bquestions\b/i);
  });

  test('sharper-reviewer/AC-7: no reviewer file and no review file asks for a score', () => {
    const files = [REVIEWER, STARTER_REVIEWER, ...REVIEW_FILES];

    expect(files.filter((file) => read(file).trim() === '')).toStrictEqual([]);
    for (const file of files) {
      expectAbsent(read(file), /\d\s*%|confidence/i, {
        recognizes: ['report from 80%', 'at least 80 %', 'your Confidence in it'],
        allows: ['say what would settle it, no percentage', 'at 375 px'],
      });
    }
  });

  test('sharper-reviewer/AC-10: the role gate holds an Explore reader to reading', () => {
    const file = { file_path: '/repo/src/shared/limits.ts', old_string: 'a', new_string: 'b' };
    const diff = 'git diff 1111111...2222222';

    expect(verdict('Bash', { command: diff }, 'Explore')).toBe('allow');
    expect(verdict('Edit', file, '')).not.toBe('deny');
    expect(verdict('Edit', file, 'Explore')).toBe('deny');
    for (const command of ['rm src/shared/limits.ts', 'node scripts/kit/review-package.mjs']) {
      expect(verdict('Bash', { command }, ''), `main session: ${command}`).not.toBe('deny');
      expect(verdict('Bash', { command }, 'Explore'), `Explore: ${command}`).toBe('deny');
    }
  });

  test('sharper-reviewer/AC-11: both developer files handle a finding with the same sentences', () => {
    // CHANGED (shared-agents, R-TEST-02): one numbering, and round 3 stands in the section, since an app has none.
    const developer = read('.claude/agents/developer.md');
    const template = lineStarting(developer, '8. ');
    const starter = lineStarting(read('starter/.claude/agents/developer.md'), '8. ');
    const sentences = (point: string) => /Fix each finding.*?with the cause\./.exec(point)?.[0] ?? '';

    expect(unmatched(sentences(template), [/`fixed`/, /`partly`/, /`not`/, /cause/])).toStrictEqual([]);
    expect(sentences(starter)).toBe(sentences(template));
    expect(lineStarting(developer, '- Round 3')).toMatch(/only the open findings/);
  });
});

describe('sharper reviewer: rules, starter and trial', () => {
  test('sharper-reviewer/AC-12: the framework names the readers, the line per finding and the questions', () => {
    const framework = read('docs/framework.md');
    const rule = (id: string) => lineStarting(framework, `- **${id}**`);

    expect(rule('R-WORK-04')).toMatch(
      /extra readers[^()]*\([^)]*\.claude\/review\/README\.md[^)]*\bnot for a PR with only docs\)/i,
    );
    expect(
      unmatched(rule('R-WORK-11'), [
        /`fixed`, `partly` or `not`/,
        /with the cause/i,
        /questions answered with evidence/i,
        /judged by the reviewer/i,
      ]),
    ).toStrictEqual([]);
    expect(rule('R-ROLE-05')).toMatch(/extra reader[^;]*research, not review/i);
    const delivery = read('.claude/skills/deliver/pull-request.md');
    const point9 = (/^9\. [\s\S]*?(?=^10\. )/m.exec(delivery)?.[0] ?? '').replace(/\s+/g, ' ');

    expect(
      unmatched(point9, [
        /ultra two extra readers go first/i,
        /`\.claude\/review\/README\.md`/,
        /question of the reviewer is answered in the PR with evidence/i,
        /one line in the PR: `fixed`, `partly` or `not`, with the cause/i,
      ]),
    ).toStrictEqual([]);
  });

  test('sharper-reviewer/AC-13: the starter names the readers and who follows point 8', () => {
    const ultra = lineStarting(read('starter/AGENTS.md'), '- **Ultra**');
    const agents = section(read('starter/CLAUDE.kit.md'), 'Agents (`.claude/agents/`)').split('\n');

    expect(unmatched(ultra, [/extra readers/i, /`\.claude\/review\/README\.md`/])).toStrictEqual([]);
    expect(oneItemHas(agents, [/fixer/i, /point 8/i, /developer/i, /main session/i])).toBe(true);
  });

  test('sharper-reviewer/AC-14: ADR 0105 has both kinds of doubt and a Revised line', () => {
    const adr = read('docs/template/adr/0105-begrensde-fixlus.md');
    const point1 = (/^1\. \*\*Blocking[\s\S]*?(?=^2\. )/m.exec(adr)?.[0] ?? '').replace(/\s+/g, ' ');
    const lines = adr.split('\n');
    const translated = lines.findIndex((line) => /^Revised:.*translated to English/.test(line));
    const revised = lines[translated + 1] ?? '';

    expect(
      unmatched(point1, [/doubt about its weight/i, /not shown to be true is a question/i, /judged the answer/i]),
    ).toStrictEqual([]);
    expect(translated).toBeGreaterThan(-1);
    expect(unmatched(revised, [/^Revised: /, /point 1\b/, /\.\.\/specs\/sharper-reviewer\.md/])).toStrictEqual([]);
  });

  test('sharper-reviewer/AC-16: the reviewer has four trial tasks, each with the five labels', () => {
    const tasks = read('plugins/evals/reviewer/tasks.md').split(/^## /m).slice(1);
    const titles = [/five test defects/i, /past (?:blocking )?findings/i, /clean diff/i, /readers/i];
    const labels = ['Prompt', 'Start state', 'Criterion', 'Loads', 'Source'];

    expect(tasks).toHaveLength(4);
    expect(titles.filter((title, i) => !title.test(tasks[i]?.split('\n')[0] ?? ''))).toStrictEqual([]);
    expect(
      tasks.flatMap((task, i) =>
        labels
          .filter((label) => !new RegExp(`^- ${label}: \\S`, 'm').test(task))
          .map((label) => `${String(i + 1)}: ${label}`),
      ),
    ).toStrictEqual([]);
  });
});
