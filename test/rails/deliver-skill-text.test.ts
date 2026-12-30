import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// ADR 0046 points 16, 25 and 26: the skill `deliver`.
// CHANGED (deliver/AC-9, R-TEST-02): `deliver` in place of `opleveren`. Each assertion reads the file of the skill that holds the text now
// (rule table of spec deliver); the lesson step has no number any more. The file keeps its name, because closed specs name it.
// CHANGED (refactor plan step 3b, R-TEST-02): gone are the tests on the frontmatter (duplicate of
// test/hooks/agents.test.ts), `--json merged`, "owner mode" (tested in test/scripts/pr-merge.test.ts), framework §8
// step 6, the CI loop in CLAUDE.md and the MCP exception in the rules. The tests of the learning loop stay (owner
// decision 2026-11-17).
const part = (name: string): string => {
  const file = `.claude/skills/deliver/${name}.md`;
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
};
const core = part('SKILL');
const pullRequest = part('pull-request');
const cleanup = part('cleanup');
const lessons = part('lessons');
const skill = [core, pullRequest, part('landing'), cleanup, lessons].join('\n');
const framework = readFileSync('docs/framework.md', 'utf8');

describe('skill deliver', () => {
  test.each([
    'pnpm pr:verify',
    '--watch',
    // CHANGED (github-route/AC-16 and AC-20, R-TEST-02): `gh run view --log-failed` is refused; was those two terms.
    'pnpm pr:log',
    // CHANGED (english-conversion-rulebook/AC-18, AC text holds): the section heading is English; was 'Opruimen'
    'Cleanup',
    'state',
    // CHANGED (github-route/AC-20): the REST field of the card row; was 'mergedAt' of `gh pr view`.
    'merged_at',
    'git merge --ff-only origin/main',
    'git branch -D',
    'git push origin --delete',
  ])('names %s', (term) => {
    expect(skill).toContain(term);
  });

  // CHANGED (english-conversion-rulebook/AC-18, AC text holds): English key words, scoped to point 5 of the CI loop; was /afzwak/i,
  // /drie keer/i, /buiten de code/i and /gate-pad/i on the whole skill.
  test.each([
    { name: 'weaken', where: stops, pattern: /weaken/i },
    { name: 'the same error again and again', where: stops, pattern: /same error again and again/i },
    { name: 'three times the same error', where: red, pattern: /same error three times/i },
    { name: 'cause outside the code', where: stops, pattern: /outside the code/i },
    { name: 'gate path', where: red, pattern: /gate path/i },
  ])('reason to stop: $name (english-conversion-rulebook/AC-18)', ({ where, pattern }) => {
    expect(flat(where())).toMatch(pattern);
  });
});

// Spec leerlus (docs/template/specs/leerlus.md), ADR 0059: the final step after the closing line, the signal moments
// and the documentation. The text is compared after removing backticks and collapsing whitespace (line breaks in
// markdown).
function flat(text: string): string {
  return text.replace(/`/g, '').replace(/\s+/g, ' ');
}
// CHANGED (english-conversion-rulebook/AC-18, AC text holds): the skill is English. The full-sentence constants SLOTREGEL (the Dutch
// closing question) and SLOTSTAP (the Dutch closing step, leerlus AC-3, lesson #560) became structure checks: the
// numbered step in the Cleanup section plus English key words and code spans (D14). The slices that started at the Dutch
// 'Loop de signaalmomenten' now take step `8. Lesson`.
/** The section `## CI loop until green` up to the next level-2 heading. */
function ciLoop(text: string): string {
  return section(text, /^## CI loop until green/m, /^## /m);
}
/** "Stop and ask" in the core. */
function stops(): string {
  return section(core, /^## Stop and ask/m, /^## /m);
}
/** The step "Red" of the CI loop. */
function red(): string {
  return section(ciLoop(pullRequest), /^8\. \*\*Red/m, /^9\. /m);
}
/** Cleanup step 7 (`7. Final report`) up to the closing sentence. */
function step7(): string {
  return section(cleanup, /^7\. Final report/m, /^Close the session/m);
}
/** The lesson step in lessons.md, up to the next heading at the start of a line, or the end. */
function lessonStep(): string {
  return section(lessons, /^Lesson \(ADR 0059\)/m, /^#{1,3} /m);
}
const ADR_0059 = 'template/adr/0059-leerlus-van-app-naar-template.md';
const PROTOCOL = 'docs/operations/st-09-field-trial.md';
const protocol = existsSync(PROTOCOL) ? readFileSync(PROTOCOL, 'utf8') : '';

/** Text between two headings (the end heading does not count); empty when the start heading is missing. */
function section(text: string, start: RegExp, end: RegExp): string {
  const from = text.search(start);
  if (from === -1) return '';
  const rest = text.slice(from);
  const heading = rest.indexOf('\n') + 1;
  const to = rest.slice(heading).search(end);
  return to === -1 ? rest : rest.slice(0, heading + to);
}

/** Paragraphs, and each table row a unit of its own; whitespace collapsed. */
function units(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .flatMap((block) => (block.trimStart().startsWith('|') ? block.split('\n') : [block]))
    .map(flat);
}

describe('leerlus: final step in deliver', () => {
  // CHANGED (english-conversion-rulebook/AC-18, AC text holds): structure instead of the literal Dutch sentences SLOTREGEL and SLOTSTAP.
  // CHANGED (leerlus/AC-3 as changed by deliver/AC-9, R-TEST-02): the question is in cleanup.md and the step in lessons.md, no longer
  // directly after each other; the question points to the answer of the step.
  test('leerlus/AC-3: the closing line stays and points to the lesson step (english-conversion-rulebook/AC-18)', () => {
    expect(flat(step7())).toMatch(/"[^"?]*spec template[^"?]*golden path[^"?]*check[^"?]*next feature[^"?]*\?"/);
    expect(flat(step7())).toMatch(/answer of the lesson step.*closing line: "What must change/);
    expect(flat(lessonStep())).toContain('closing question (the one in cleanup.md, answered here first)');
  });

  test('leerlus/AC-3: the final step reports only the issue number and says "no lesson" when there is nothing (english-conversion-rulebook/AC-18)', () => {
    const step = flat(lessonStep());
    expect(step).toMatch(/^Lesson \(ADR 0059\): Walk through the signal moments of this session/);
    expect(step).toContain('report only the issue number (#<nr>), not the text');
    // CHANGED (spec retro, AC-14, ticket 69, R-TEST-02): the closing sentence of the outcomes; was 'Nothing: say "no lesson".'
    expect(step).toContain('Close with the outcome per lesson, or "no lesson".');
  });

  // CHANGED (templateregime AC-9, ADR 0089 point 6): the final step and spec leerlus name the folders of the app
  // instead of the range from 0100.
  // CHANGED (spec agent-recepten AC-8, lesson #807): the lesson target is template.repository, as in the role gate.
  // CHANGED (english-conversion-rulebook/AC-18, AC text holds): step 8 and English key words for the app exception.
  // CHANGED (issue-leerpunt/AC-8, R-TEST-02; AC text holds): the lesson is filed with the kit script, which sets the label; was
  // `gh issue create` with `--label lesson`.
  test('leerlus/AC-3: the final step names issue:lesson create, template.repository and the app exception', () => {
    const step = flat(lessonStep());
    expect(step).toContain('pnpm issue:lesson create <title-file> <body-file>');
    expect(step).toContain('template.repository');
    expect(step).toMatch(
      /Only for this app: a path rule, spec or ADR \(docs\/specs\/, docs\/adr\/\) in the app, no issue\./,
    );
  });

  // CHANGED (english-conversion-rulebook/AC-18, AC text holds): English reference; was /slotstap|leerpunt/i.
  test('leerlus/AC-3: the reason to stop on repeated errors points to the lesson step', () => {
    const reason = stops()
      .split('\n')
      .find((line) => line.includes('same error again and again'));
    expect(reason).toMatch(/first the lesson step/);
  });

  // CHANGED (english-conversion-rulebook/AC-18, AC text holds): the five signal moments in English within step 8; the parsed reviewer
  // token `Lesson: yes` stays as written (spec "Edge cases", parsed protocol words).
  test('leerlus/AC-11: the final step names all five signal moments with their source', () => {
    const step = flat(lessonStep());
    expect(step.length, 'final step is missing').toBeGreaterThan(0);
    const moments = [
      'closing question',
      'third CI round',
      'owner correction (pnpm metrics)',
      'blocking review finding (Lesson: yes)',
      'second failed correction attempt',
    ];
    expect(moments.filter((moment) => !step.includes(moment))).toStrictEqual([]);
  });
});

describe('leerlus: framework and ST-09 protocol', () => {
  test('leerlus/AC-9: framework §10 "Template updates to an app" names the label lesson with a link to ADR 0059 (english-conversion-rulebook/AC-9)', () => {
    // CHANGED (english-conversion-rulebook/AC-9, AC text holds): the §10 heading is translated; was /^### Template-updates naar een app/m
    const text = flat(section(framework, /^### Template updates to an app/m, /^#{2,3} /m));
    expect(text.length).toBeGreaterThan(0);
    expect(text).toContain('lesson');
    expect(text).toContain(ADR_0059);
  });

  test('leerlus/AC-9: framework §8 (role gate rule) names the lesson rules (english-conversion-rulebook/AC-9)', () => {
    const rows = section(framework, /^## 8\. /m, /^## 9\. /m)
      .split('\n')
      // CHANGED (english-conversion-rulebook/AC-9, AC text holds): the row filter reads the English "role gate"; was /rolhek/i
      .filter((line) => (line.startsWith('|') || line.startsWith('- ')) && /role gate/i.test(line))
      .map(flat)
      .join('\n');
    // CHANGED (issue-leerpunt, Also affects: R-ROLE-07): was `gh issue create`.
    expect(rows).toContain('pnpm issue:lesson');
    expect(rows).toContain('lesson');
    expect(rows).toContain('maintenance.repository');
    expect(rows).toContain('writing gh issue');
  });

  test.each(['ST09-08', 'ST09-09', 'ST09-11'])('leerlus/AC-9: the protocol names the label lesson at %s', (id) => {
    // CHANGED (english-conversion-docs/AC-17): the ST09-09 row names the label as "lesson issue" in English prose; the
    // label `lesson` stays in the rows of ST09-08 and ST09-11 (units() drops the backticks).
    const label = id === 'ST09-09' ? 'lesson issue' : 'lesson';
    expect(units(protocol).some((unit) => unit.includes(id) && unit.includes(label))).toBe(true);
  });

  test('leerlus/AC-9: the protocol links to ADR 0059 and names lesson in the final report', () => {
    expect(protocol).toContain(`../${ADR_0059}`);
    // CHANGED (english-conversion-docs/AC-17): the heading is English; was /^### 5\. Eindrapport/m.
    expect(flat(section(protocol, /^### 5\. Final report/m, /^#{2,3} /m))).toContain('lesson');
  });

  test('leerlus/AC-9: at ST09-09 the evidence is the chain lesson issue → template PR with merge commit', () => {
    // CHANGED (english-conversion-docs/AC-17): English key words; was /leerpunt-issue.*roadmap-item.*aanleiding.*template-PR.*merge-commit/.
    // CHANGED (roadmap-removed, ADR 0134): the roadmap step left the chain; was
    // /lesson issue.*roadmap item.*trigger.*template PR.*merge commit/.
    const chain = /lesson issue → template PR.*merge commit/;
    expect(units(protocol).some((unit) => unit.includes('ST09-09') && chain.test(unit))).toBe(true);
  });

  test('leerlus/AC-10: the final report asks for total, picked up and repeats with the command and baseline count 0', () => {
    // CHANGED (english-conversion-docs/AC-17): English heading and key words; was /^### 5\. Eindrapport/m, /totaal/i,
    // /opgepakt/i, /herhaling/i and /nulmeting\D{0,30}\b(?:0|nul)\b/i.
    const report = flat(section(protocol, /^### 5\. Final report/m, /^#{2,3} /m));
    // CHANGED (issue-leerpunt/AC-8, R-TEST-02): `gh issue list` is refused; the report uses the query of the baseline count.
    expect(report).toContain('"Baseline count of lessons"');
    expect(protocol).toContain('issues?state=all&labels=lesson');
    expect(report).toMatch(/total/i);
    expect(report).toMatch(/picked up/i);
    expect(report).toMatch(/repeat/i);
    expect(report).toMatch(/baseline count\D{0,30}\b(?:0|zero)\b/i);
  });
});

describe('leerlus-bewijs/AC-8 MCP in the cloud and the section Lesson', () => {
  // CHANGED (issue-leerpunt/AC-8, R-TEST-02; AC text holds): the kit script is the write route, locally and in the cloud; was the MCP
  // issue tool in the cloud. Updating and closing (leerlus-bewijs/AC-14) use the same script.
  // CHANGED (spec retro, AC-14, ticket 69, R-TEST-02): the shorter step 8 leaves "same in the cloud" to the card rows,
  // the refusal of `gh issue` to R-SEC-09 and the two evidence lines to the PR template.
  test('leerlus-bewijs/AC-8: the final step names the write route and the section ## Lesson', () => {
    // CHANGED (english-conversion-rulebook/AC-18, AC text holds): step 8 slice and the English sentence on the MCP route.
    const step = flat(lessonStep());
    expect(step).toContain('pnpm issue:lesson create <title-file> <body-file>');
    expect(step).toContain('## Lesson');
    const card = readFileSync('docs/operations/recipes.md', 'utf8').split('\n');
    const rows = card.filter((line) =>
      /^\| (Create|Comment on|Update the title and body of|Close) a lesson/.test(line),
    );
    expect(rows).toHaveLength(4 + 1);
    expect(rows.filter((line) => !line.endsWith('| same |'))).toStrictEqual([]);
    const rule = framework.split('\n').find((line) => line.startsWith('- **R-SEC-09**')) ?? '';
    expect(rule).toContain('only through `pnpm issue:lesson`; no `gh` porcelain');
    // CHANGED (leerlus-bewijs/AC-8, AC text holds): the section and line forms are English (ADR 0116); was '## Lesson',
    // '- #<nr>: trede <Type|Check|Golden path or generator>; bewijs <testpad>' and 'bewijs geen test: <reason>'.
    // CHANGED (spec gedragsbaseline AC-7, ADR 0107): the line with a test path names only the steps with a test.
    const template = readFileSync('.github/pull_request_template.md', 'utf8');
    expect(template).toContain('- #<nr>: step <Type|Check|Golden path or generator>; evidence <test path>');
    expect(template).toContain('evidence no test: <reason>');
  });

  test('leerlus-bewijs/AC-8: the PR template has the section ## Lesson with the line form', () => {
    const template = readFileSync('.github/pull_request_template.md', 'utf8');
    // CHANGED (leerlus-bewijs/AC-8, AC text holds): the section and line form are English (ADR 0116); was /^## Lesson$/m and
    // '- #<nr>: trede <Type|Check|Golden path or generator>; bewijs <testpad>'.
    expect(template).toMatch(/^## Lesson$/m);
    // CHANGED (spec gedragsbaseline AC-7, ADR 0107): Skill, Padregel and AGENTS.md prove with a baseline.
    expect(template).toContain('- #<nr>: step <Type|Check|Golden path or generator>; evidence <test path>');
  });
});

describe('leerlus-bewijs/AC-8 the MCP exception in the rules', () => {
  test('leerlus-bewijs/AC-8: mcpReadOnly holds no writing issue tool', () => {
    const gates: unknown = JSON.parse(readFileSync('.claude/gates.json', 'utf8'));
    const read = typeof gates === 'object' && gates !== null && 'mcpReadOnly' in gates ? gates.mcpReadOnly : [];
    expectAbsent(JSON.stringify(read), /issue_write|create_issue/, {
      recognizes: ['mcp__github__issue_write', 'mcp__github__create_issue'],
      allows: ['mcp__github__issue_read'],
    });
  });
});

// Spec agent-recepten (lessons #679 and #807): the skill works in the cloud and follows the lesson target of the role
// gate.
describe('agent-recepten/AC-8: deliver in the cloud', () => {
  // CHANGED (english-conversion-rulebook/AC-18, AC text holds): the section headings are English; was /^## CI-lus/m and /^## Opruimen/m.
  // CHANGED (github-route/AC-21, "specs ... agent-recepten with their tests", R-TEST-02): the skill holds no
  // `gh api "repos/` form; it names the card row, and the row holds the endpoint. Was: the endpoint in the skill.
  const cardRow = (task: string): string =>
    readFileSync('docs/operations/recipes.md', 'utf8')
      .split('\n')
      .find((line) => line.startsWith(`| ${task}`)) ?? '';

  test('agent-recepten/AC-8: the CI loop names the log of a job via the card, which reads it with gh api', () => {
    expect(flat(ciLoop(pullRequest))).toContain('"Log of a job"');
    expect(cardRow('Log of a job')).toContain('gh api "repos/{owner}/{repo}/actions/jobs/<job-id>/logs"');
  });

  test('agent-recepten/AC-8: Cleanup names the card row that says whether the PR landed', () => {
    expect(flat(cleanup)).toContain('"State and head of a PR"');
    expect(cardRow('State and head of a PR')).toContain('gh api "repos/{owner}/{repo}/pulls/<nr>"');
  });

  // CHANGED (english-conversion-rulebook/AC-18, AC text holds): step 8 slice; English samples beside the Dutch ones.
  test('agent-recepten/AC-8: the final step names template.repository and no longer maintenance.repository', () => {
    expect(flat(lessonStep())).toContain('template.repository');
    expectAbsent(skill, /(?:maintenance|maintenance)\.repository/, {
      recognizes: ['naar maintenance.repository met', 'to maintenance.repository with'],
      allows: ['naar template.repository met', 'to template.repository with'],
    });
  });

  test('agent-recepten/AC-8: every gh api endpoint with {owner} is between quotes', () => {
    const bare = [...skill.matchAll(/gh api(?: -X \w+| --paginate)* ([^\s"'`]*\{owner\}[^\s`]*)/g)].map((m) => m[1]);
    expect(bare).toStrictEqual([]);
  });
});

// Lesson #789 (limited fix): sync main with --no-commit and a separate commit, because the bare merge cannot sign in
// the cloud; on a change under .claude/skills or .claude/agents the agent stops.
describe('deliver: sync main in the cloud', () => {
  test('step 1 names git merge --no-commit origin/main, git commit -F and the check on the paths that the sandbox shields', () => {
    // CHANGED (english-conversion-rulebook/AC-18, AC text holds): the section heading is English; was /^## CI-lus/m.
    const step = flat(ciLoop(pullRequest));
    expect(step).toContain('git merge --no-commit origin/main');
    expect(step).toContain('git commit -F <file>');
    expect(step).toContain(
      'git diff --name-only HEAD...origin/main -- .claude/skills .claude/agents .claude/hooks .claude/settings.json .claude/settings.local.json',
    );
  });
});
