import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { CODESPAN } from '../../scripts/kit/markdown.mjs';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { deriveAgentOverlay, derivedOverlays, OVERLAYS } from '../../scripts/kit/starter-overlays.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { expectAbsent } from '../support/absence.ts';

// Spec shared-agents/AC-1 to AC-19: architect, developer and tester have one text for template and starter.
const ROOT = path.join(import.meta.dirname, '../..');
const ROLES = ['architect', 'developer', 'tester'];
const HEADING = '## In this repository';
const REGENERATE = 'Run `node scripts/kit/starter-overlays.mjs --write` and commit the starter agent.';

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
function read(file: string): string {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

const templateFile = (role: string) => `.claude/agents/${role}.md`;
const starterFile = (role: string) => `starter/.claude/agents/${role}.md`;

let assembled: ReturnType<typeof plan> | undefined;
/** The paths of the assembled starter, made once and only inside a test. */
const starterPaths = () => [...(assembled ??= plan(ROOT)).classes.keys()];

/** The shared part and the own section of an agent file; both '' unless the heading stands once outside a fence. */
function parts(text: string): { shared: string; section: string } {
  const lines = text.replace(/^---\n[\s\S]*?\n---\n/, '').split('\n');
  let fenced = false;
  const found = lines.flatMap((line, index) => {
    if (line.trimStart().startsWith('```')) fenced = !fenced;
    return !fenced && line === HEADING ? [index] : [];
  });
  const [at] = found;
  if (at === undefined || found.length !== 1) return { shared: '', section: '' };
  return { shared: lines.slice(0, at).join('\n').trim(), section: lines.slice(at).join('\n').trim() };
}

const codeSpans = (text: string) => [...text.matchAll(CODESPAN)].map(([span]) => span.replace(/^`+|`+$/g, '').trim());

// --- AC-1 to AC-3: the derivation -----------------------------------------------------------------------------------------

const NAME = 'maker';
const READING =
  'Also read `docs/app-skills/maker.md` with your first reads: what this app adds to this text. Not there: go on without a word. Limits: "App rules" in `CLAUDE.kit.md`.';
const SOURCE = [
  '---\nname: maker\ndescription: the template one\n---',
  'You are the maker.',
  '1. Build the thing.',
  `${HEADING}\n\n- Facts of the template.\n`,
].join('\n\n');
const APP = [
  '---\nname: maker\ndescription: the app one\n---',
  'You are the maker.',
  READING,
  '1. Build the thing.',
  `${HEADING}\n\n- Facts of the app.\n`,
].join('\n\n');

/** The derived text, or what was thrown, so that a test fails on its comparison. */
function derived(source: string, overlay: string): string {
  try {
    return deriveAgentOverlay(source, overlay, NAME);
  } catch (error) {
    return `threw: ${String(error)}`;
  }
}

/** The ways a file can be unfit for the derivation, each made from a good one. */
function faults(good: string): [string, string][] {
  const fenced = `\`\`\`text\n${HEADING}\n\`\`\``;
  return [
    ['no frontmatter', good.replace(/^---\n[\s\S]*?\n---\n\n/, '')],
    ['no heading', good.replace(HEADING, '## Elsewhere')],
    ['the heading only inside a fence', good.replace(HEADING, fenced)],
    ['the heading twice', `${good}\n${HEADING}\n\n- Again.\n`],
    ['nothing under the heading', good.slice(0, good.indexOf(HEADING) + HEADING.length) + '\n\n'],
  ];
}

describe('the derivation of a starter agent', () => {
  test('shared-agents/AC-1: the shared agents are exactly three and each starter file equals the derivation', () => {
    const rows = OVERLAYS.filter(({ source }) => source.startsWith('.claude/agents/'))
      .map(({ source, overlay }) => `${source} -> ${overlay}`)
      .sort();

    expect(rows).toStrictEqual(ROLES.map((role) => `${templateFile(role)} -> ${starterFile(role)}`));

    const agents = derivedOverlays(ROOT).filter(({ overlay }) => overlay.startsWith('starter/.claude/agents/'));
    const drifted = agents.filter(({ overlay, text }) => read(overlay) !== text).map(({ overlay }) => overlay);

    expect(agents).toHaveLength(ROLES.length);
    expect(drifted, REGENERATE).toStrictEqual([]);
  });

  test('shared-agents/AC-2: the derivation keeps the own parts and takes the shared part with the reading line', () => {
    const stale = APP.replace(`You are the maker.\n\n${READING}`, 'You were the maker.');

    expect(derived(SOURCE, stale)).toBe(APP);
    expect(derived(SOURCE, APP)).toBe(APP);
    expect(derived(SOURCE, APP.replace('Build the thing', 'Break the thing'))).toBe(APP);
    const own = APP.replace('Facts of the app', 'Notes of the app');
    expect(derived(SOURCE, own)).toBe(own);
  });

  test('shared-agents/AC-3: an unfit source or overlay is refused with its file in the message', () => {
    const fence = `\n\n\`\`\`text\n${HEADING}\n\`\`\`\n\n1. Build`;
    const withFence = (text: string) => text.replace('\n\n1. Build', fence);
    expect(derived(withFence(SOURCE), APP)).toBe(withFence(APP));

    const inSource = /^threw: .*(?<!starter\/)\.claude\/agents\/maker\.md/s;
    const inOverlay = /^threw: .*starter\/\.claude\/agents\/maker\.md/s;
    for (const [fault, source] of faults(SOURCE)) expect.soft(derived(source, APP), fault).toMatch(inSource);
    for (const [fault, overlay] of faults(APP)) expect.soft(derived(SOURCE, overlay), fault).toMatch(inOverlay);
    const doubled = SOURCE.replace('1. Build', `${READING}\n\n1. Build`);
    expect(derived(doubled, APP), 'a reading line in the source').toMatch(inSource);
    const empty = SOURCE.replace(/You are[\s\S]*?(?=## In this)/, '');
    expect(derived(empty, APP), 'an empty shared part').toMatch(/^threw: .*maker\.md: nothing above/);
  });
});

// --- AC-4 and AC-5: what holds in both repositories -----------------------------------------------------------------------

const TEMPLATE_ONLY = [/facts\.mjs/, /\bR-[A-Z]+-\d+/, /\bframework §/i, /\bADR \d+/];

const templateOnly = (text: string) =>
  TEMPLATE_ONLY.filter((pattern) => pattern.test(text)).map((pattern) => pattern.source);

interface Repos {
  template: (name: string) => boolean;
  starter: (name: string) => boolean;
}

interface Has {
  path: Repos;
  script: Repos;
  skill: Repos;
}

const tableSkills = (text: string) =>
  text
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .flatMap((line) => /\|\s*`([a-z0-9-]+)`\s*\|$/.exec(line)?.[1] ?? []);

/** The paths in code spans, the `pnpm` scripts and the skills of the table that a shared part names. */
function named(text: string) {
  const spans = codeSpans(text);
  return {
    path: spans
      .map((span) => /^node (\S+)/.exec(span)?.[1] ?? span)
      .filter((span) => span.includes('/') && !/\s|<[^>]*>/.test(span)),
    script: spans.flatMap((span) => {
      const script = /^pnpm (?:run )?([a-z][\w:.-]*)/.exec(span)?.[1];
      return script === undefined || script === 'exec' ? [] : [script];
    }),
    skill: tableSkills(text),
  };
}

/** AC-5: what one of the two repositories does not have. */
function missing(text: string, has: Has): string[] {
  const found = named(text);
  return (['path', 'script', 'skill'] as const).flatMap((kind) =>
    found[kind]
      .filter((name) => !has[kind].template(name) || !has[kind].starter(name))
      .map((name) => `${kind} ${name}`),
  );
}

function packageScripts(file: string): string[] {
  const json: unknown = JSON.parse(read(file));
  if (typeof json !== 'object' || json === null || !('scripts' in json)) return [];
  return typeof json.scripts === 'object' && json.scripts !== null ? Object.keys(json.scripts) : [];
}

function realRepos(): Has {
  const paths = starterPaths();
  const inStarter = (file: string) => {
    const dir = file.endsWith('/') ? file : `${file}/`;
    return paths.some((p) => p === file || p.startsWith(dir));
  };
  const skillFile = (name: string) => `.claude/skills/${name}/SKILL.md`;
  return {
    path: { template: (p) => existsSync(path.join(ROOT, p)), starter: inStarter },
    script: {
      template: (s) => packageScripts('package.json').includes(s),
      starter: (s) => packageScripts('starter/package.json').includes(s),
    },
    skill: {
      template: (s) => read(skillFile(s)) !== '',
      starter: (s) => paths.includes(skillFile(s)),
    },
  };
}

describe('what holds in both repositories', () => {
  test('shared-agents/AC-4: no shared part or starter agent names the rulebook of the template', () => {
    const bad = ['node scripts/kit/facts.mjs specs', '(R-TEST-02)', 'see Framework §8', 'proven (ADR 0046)'];
    expect(bad.map(templateOnly)).toStrictEqual(TEMPLATE_ONLY.map((pattern) => [pattern.source]));
    expect(templateOnly('ADRs in `docs/adr/`, the framework of the app, an R-id.')).toStrictEqual([]);

    const template = ROLES.map((role) => ({ role, ...parts(read(templateFile(role))) }));
    expect(template.filter(({ shared }) => shared === '').map(({ role }) => role)).toStrictEqual([]);

    const sections = template.map(({ section }) => section).join('\n');
    expect(templateOnly(sections)).toStrictEqual(TEMPLATE_ONLY.map((pattern) => pattern.source));

    const scanned = [
      ...template.map(({ role, shared }) => [templateFile(role), shared] as const),
      ...ROLES.map((role) => [starterFile(role), read(starterFile(role))] as const),
    ];
    const hits = scanned.flatMap(([file, text]) => templateOnly(text).map((hit) => `${file}: ${hit}`));
    expect(hits).toStrictEqual([]);
  });

  test('shared-agents/AC-5: every path, script and skill of a shared part exists in template and starter', () => {
    if (!inTemplate(ROOT)) return;

    const only = (...names: string[]) => ({ template: () => true, starter: (n: string) => !names.includes(n) });
    const made: Has = { path: only('only/here/', 'only/here.mjs'), script: only('mine'), skill: only('lonely') };
    const bad =
      'See `only/here/`, run `pnpm mine` and `node only/here.mjs <word>`.\n| Step | Skill |\n|---|---|\n| a step | `lonely` |';
    const good = '`beginTestDb`/`asUser`, `docs/<name>.md`, `pnpm exec vitest run <path>`, `pnpm test:db`.';
    expect(missing(bad, made)).toStrictEqual(['path only/here/', 'path only/here.mjs', 'script mine', 'skill lonely']);
    const mirrored = { ...made, path: { template: made.path.starter, starter: made.path.template } };
    expect(missing('See `only/here/`.', mirrored), 'only the starter has it').toStrictEqual(['path only/here/']);
    expect(named(good)).toStrictEqual({ path: [], script: ['test:db'], skill: [] });

    const shared = ROLES.map((role) => parts(read(templateFile(role))).shared).join('\n');
    const found = named(shared);

    expect(found.path).toEqual(expect.arrayContaining(['scripts/kit/cage.mjs', 'db/tests/', 'e2e/']));
    expect(found.script).toEqual(expect.arrayContaining(['typecheck', 'lint', 'test:db']));
    // The table of the developer, counted by hand.
    expect(found.skill).toStrictEqual([
      'tdd',
      'migration',
      'new-route',
      'new-screen',
      'new-component',
      'new-integration',
      // CHANGED (spec design-skill): design in place of adopt-design.
      'design',
      'debug',
    ]);
    expect(missing(shared, realRepos())).toStrictEqual([]);
  });
});

// --- AC-6: the safety lines -----------------------------------------------------------------------------------------------

interface SafetyLine {
  rule: string;
  roles: string[];
  /** Matches what the rule says; anchored at the start of its sentence and at its end. */
  pattern: RegExp;
  says: string[];
  turned: string[];
}

const STOP_WHEN =
  'when a file outside `may change` must change, a decision that affects the outcome or scope is missing, or the handover contradicts the';

const SAFETY: SafetyLine[] = [
  {
    rule: 'the architect writes only specs and ADRs',
    roles: ['architect'],
    pattern: /(?:^|\. )You write only specs and ADRs, never code or tests[:.]/m,
    says: ['You are the architect. You write only specs and ADRs, never code or tests: for ultra work.'],
    turned: ['You write specs, ADRs, code and tests.', 'You write only specs and ADRs, code and tests.'],
  },
  {
    rule: 'a missing decision goes to the owner',
    roles: ['architect'],
    pattern:
      /^(?:\d+\. )?A decision is missing \([^)\n]*\): assume nothing\. Write it in the spec under "Open questions", in the form of that skill, and hand it to the main session, which asks the owner\./m,
    says: [
      '4. A decision is missing (amount, text): assume nothing. Write it in the spec under "Open questions", in the form of that skill, and hand it to the main session, which asks the owner.',
    ],
    turned: [
      '4. A decision is missing (amount, text): assume the most likely one.',
      '4. A decision is missing (amount, text): assume nothing. Write it in the spec under "Open questions", and do not hand it to the main session, which asks the owner.',
      '4. A decision is missing (amount, text): assume nothing. Write it in the spec under "Open questions" with the answer you chose, and hand it to the main session, which asks the owner.',
    ],
  },
  {
    rule: 'the tester keeps existing tests',
    roles: ['tester'],
    pattern:
      /^(?:\d+\. )?Never delete, skip or weaken an existing test\. When you may change one: "In this repository"\.$/m,
    says: ['5. Never delete, skip or weaken an existing test. When you may change one: "In this repository".'],
    turned: [
      '5. You may delete, skip or weaken an existing test. When you may change one: "In this repository".',
      '5. Never delete, skip or weaken an existing test. When it is red you may change one.',
    ],
  },
  {
    rule: 'the developer runs every destructive experiment in the cage',
    roles: ['developer'],
    pattern:
      /outside the worktree, and every destructive experiment, runs only in the cage \(`scripts\/kit\/cage\.mjs`\)\./,
    says: ['outside the worktree, and every destructive experiment, runs only in the cage (`scripts/kit/cage.mjs`).'],
    turned: ['outside the worktree runs only in the cage (`scripts/kit/cage.mjs`).'],
  },
  {
    rule: 'the developer keeps existing tests',
    roles: ['developer'],
    pattern: /^(?:\d+\. )?Never delete, skip or weaken an existing test(?: or a test of the tester)? to get green\./m,
    says: ['4. Never delete, skip or weaken an existing test or a test of the tester to get green.'],
    turned: [
      'You may skip an existing test.',
      '4. Never delete an existing test; you may skip or weaken one to get green.',
      '4. Never delete, skip or weaken an existing test, unless it is red.',
    ],
  },
  {
    rule: 'the developer does not push',
    roles: ['developer'],
    pattern: /^(?:\d+\. )?Never push, merge or rebase; the main session does that\./m,
    says: ['5. Never push, merge or rebase; the main session does that. Tests and code go together.'],
    turned: ['5. Push and merge when green.', '5. Never push, merge or rebase before it is green.'],
  },
  {
    rule: 'a refusal holds for every tool',
    roles: ['developer', 'tester'],
    pattern:
      /^(?:\d+\. )?A refusal because of the path or your role holds for every tool: never write that file another way(?:\.| \(a script, `python`, `node -e`, `sed`\), also not when that would get through\.)/m,
    says: [
      '6. A refusal because of the path or your role holds for every tool: never write that file another way. Report it.',
      '7. A refusal because of the path or your role holds for every tool: never write that file another way (a script, `python`, `node -e`, `sed`), also not when that would get through.',
    ],
    turned: [
      '6. A refusal because of the path or your role holds for that tool only.',
      '6. A refusal because of the path or your role holds for every tool: write that file another way.',
      '6. A refusal because of the path or your role holds for every tool: never write that file another way (a script), unless that would get through.',
      '6. A refusal because of the path or your role holds for every tool: never write that file another way (except `sed`), also not when that would get through.',
    ],
  },
  {
    rule: 'destructive commands only in the cage',
    roles: ['developer', 'tester'],
    pattern:
      /(?:^|\. )A command that can delete or overwrite outside the worktree(?:, and every destructive experiment,)? runs only in the cage(?: \(`scripts\/kit\/cage\.mjs`\))?\./m,
    says: [
      'Report it. A command that can delete or overwrite outside the worktree runs only in the cage (`scripts/kit/cage.mjs`).',
      'Report it. A command that can delete or overwrite outside the worktree, and every destructive experiment, runs only in the cage (`scripts/kit/cage.mjs`).',
    ],
    turned: [
      'Report it. A command that can delete or overwrite outside the worktree runs with care.',
      'Report it. A command that can delete or overwrite outside the worktree need not run only in the cage.',
      'Report it. A command that can delete or overwrite outside the worktree runs only in the cage when that is easy.',
    ],
  },
  {
    rule: 'stop and ask instead of guessing',
    roles: ['developer', 'tester'],
    pattern: new RegExp(
      `^Stop and return \`NEEDS_CONTEXT\` with your question instead of guessing ${STOP_WHEN} (?:spec or )?code; the main session answers and you go on\\.`,
      'm',
    ),
    says: [
      `Stop and return \`NEEDS_CONTEXT\` with your question instead of guessing ${STOP_WHEN} code; the main session answers and you go on.`,
      `Stop and return \`NEEDS_CONTEXT\` with your question instead of guessing ${STOP_WHEN} spec or code; the main session answers and you go on.`,
    ],
    turned: [
      `Stop and return \`NEEDS_CONTEXT\` with your question instead of guessing ${STOP_WHEN} code; choose the most likely answer and go on.`,
      `Guess and go on ${STOP_WHEN} code;`,
      `Do not stop and return \`NEEDS_CONTEXT\` with your question instead of guessing ${STOP_WHEN} code;`,
      `Stop and return \`NEEDS_CONTEXT\` with your question after guessing ${STOP_WHEN} code;`,
    ],
  },
  {
    rule: 'the tester writes only in test paths',
    roles: ['tester'],
    pattern: /(?:^|\. )You write only in test paths, before the build\./m,
    says: ['You are the tester, for ultra work only. You write only in test paths, before the build.'],
    turned: ['You write in test paths and code.', 'You write only in test paths and code, before the build.'],
  },
  {
    rule: 'no skeleton goes back',
    roles: ['tester'],
    pattern: /(?:^|\. )No skeleton: hand it back to the main session, do not create it yourself\./m,
    says: ['You test against that. No skeleton: hand it back to the main session, do not create it yourself.'],
    turned: [
      'You test against that. No skeleton: create it.',
      'You test against that. No skeleton: hand it back to the main session, or create it yourself.',
    ],
  },
  {
    rule: 'green at once is never called red',
    roles: ['tester'],
    pattern: /; green at once because the code or text already stood there: say that, never call it red\)/,
    says: [
      '(how it fails now; green at once because the code or text already stood there: say that, never call it red)',
    ],
    turned: [
      '(how it fails now; green at once: call it red)',
      '(how it fails now; green at once because the code or text already stood there: say that, or call it red)',
    ],
  },
];

describe('the safety lines', () => {
  test.each(SAFETY)('shared-agents/AC-6: $rule', ({ roles, pattern, says, turned }) => {
    expect(says.filter((sample) => !pattern.test(sample))).toStrictEqual([]);
    expect(turned.filter((sample) => pattern.test(sample))).toStrictEqual([]);

    for (const role of roles) expect(parts(read(templateFile(role))).shared, role).toMatch(pattern);
  });

  test.each([
    [
      'developer',
      /^- An existing test you may change only when the brief or spec changes that behaviour, with the reason/m,
    ],
    ['tester', /^- An existing test you change only when the spec changes that behaviour, with the reason/m],
  ])('shared-agents/AC-6: the starter section of the %s says when an existing test may change', (role, pattern) => {
    const turned = ['- An existing test you may change when it is red, with the reason'];
    expect(turned.filter((sample) => pattern.test(sample))).toStrictEqual([]);
    expect(parts(read(starterFile(role))).section).toMatch(pattern);
  });
});

// --- AC-7 to AC-11: rights, the gone agent, skills, size and trials -------------------------------------------------------

/** Every key of the frontmatter but the description, with its value: a new key can widen a right too. */
function rights(text: string): Record<string, string> {
  const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? '';
  const found: Record<string, string> = {};
  for (const line of frontmatter.split('\n')) {
    const [, key = '', value = ''] = /^([\w-]+):\s*(.*?)\s*$/.exec(line) ?? [];
    if (key !== '' && key !== 'description') found[key] = value;
  }
  return found;
}

const TOOLS = 'Read, Grep, Glob, Bash, Write, Edit';
const NO_AGENT = 'Agent, mcp__*';
const architect = { name: 'architect', tools: TOOLS, disallowedTools: 'mcp__*', model: 'opus', effort: 'high' };
const developer = { name: 'developer', disallowedTools: NO_AGENT, model: 'sonnet', maxTurns: '150' };
const tester = { name: 'tester', disallowedTools: NO_AGENT, model: 'sonnet', effort: 'medium', maxTurns: '60' };

const RIGHTS: Record<string, Record<string, string>> = {
  [templateFile('architect')]: { ...architect, maxTurns: '40' },
  [templateFile('developer')]: { ...developer, tools: `${TOOLS}, Skill`, effort: 'low' },
  [templateFile('tester')]: { ...tester, tools: TOOLS },
  [starterFile('architect')]: { ...architect, maxTurns: '40' },
  [starterFile('developer')]: { ...developer, effort: 'medium' },
  [starterFile('tester')]: tester,
};

const SIZES: Record<string, number> = {
  [templateFile('architect')]: 3300,
  [templateFile('developer')]: 6100,
  [templateFile('tester')]: 4000,
  [starterFile('architect')]: 2600,
  [starterFile('developer')]: 4850,
  [starterFile('tester')]: 3300,
};

/** The lines of step 6, the closing check, of a `spec` skill. */
function closingCheck(text: string): string[] {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.startsWith('6. Closing check'));
  const end = lines.findIndex((line, index) => index > start && line.startsWith('7. '));
  return start === -1 || end === -1 ? [] : lines.slice(start + 1, end);
}

/** The four safety lines, by their key words in order: a turned-around line must not match (R-TEST-02). */
const KEY_LINE = /^ +- every key and id says where\b.*\buser can send is checked before\b/;
const RIGHTS_LINE = /^ +- a rule about rights or data stands in\b.*\beveryone who must follow\b.*\bwrites\b.*\breads\b/;
const TDD_LINE =
  /^- \*\*A safety rule[^*]*\*\*[^:]*: test what it says\b.*\. Turn it around\b.*\bsee the test go red\b/;
const EXCEPTION =
  /^- \*\*R-TEST-02\*\*.*\bno whole sentences, except a safety rule\b[^:]*: its test matches what the rule says\b.*\bis red when\b.*\bturned around\b/m;

/** Per safety line its pattern, its file and replacements that each turn the rule around. */
const TURNED: [RegExp, string, [string, string][]][] = [
  [KEY_LINE, '.claude/skills/spec/SKILL.md', keyTurns()],
  [KEY_LINE, 'starter/.claude/skills/spec/SKILL.md', keyTurns()],
  [RIGHTS_LINE, '.claude/skills/spec/SKILL.md', rightsTurns()],
  [RIGHTS_LINE, 'starter/.claude/skills/spec/SKILL.md', rightsTurns()],
  [
    TDD_LINE,
    '.claude/skills/tdd/SKILL.md',
    [
      ['test what it says', 'do not test what it says'],
      ['Turn it around', 'Never turn it around'],
      ['see the test go red', 'see the test stay green'],
    ],
  ],
  [
    EXCEPTION,
    'docs/framework.md',
    [
      ['except a safety rule', 'also a safety rule'],
      ['its test matches what', 'its test need not match what'],
      ['is red when', 'stays green when'],
    ],
  ],
];

function keyTurns(): [string, string][] {
  return [
    ['says where', 'need not say where'],
    ['is checked before', 'need not be checked before'],
    ['is checked before', 'is checked after'],
  ];
}

function rightsTurns(): [string, string][] {
  return [
    ['data stands in', 'data need not stand in'],
    ['everyone who must follow', 'one of those who must follow'],
    [' and who reads it', ''],
  ];
}

/** Each task of a trial file with the labels of the recipe that it lacks. */
function taskLabels(text: string): string[][] {
  const tasks = text.split(/^## (?=\d+\. )/m).slice(1);
  const labels = ['Prompt', 'Start state', 'Criterion', 'Loads', 'Source'];
  return tasks.map((task) => labels.filter((label) => !new RegExp(`^- ${label}:[ \\t]*\\S`, 'm').test(task)));
}

describe('rights, roles, skills, size and trials', () => {
  test('shared-agents/AC-7: the rights, model, effort and turns of the six files are unchanged', () => {
    const found = Object.fromEntries(Object.keys(RIGHTS).map((file) => [file, rights(read(file))]));

    expect(found).toStrictEqual(RIGHTS);
  });

  test('shared-agents/AC-8: template and starter have four agents and R-WORK-17 names those four', () => {
    if (!inTemplate(ROOT)) return;

    const four = ['architect', 'developer', 'reviewer', 'tester'];
    const template = readdirSync(path.join(ROOT, '.claude/agents'))
      .filter((file) => file.endsWith('.md'))
      .sort();
    const starter = starterPaths()
      .filter((file) => file.startsWith('.claude/agents/'))
      .sort();
    const rule = /^- \*\*R-WORK-17\*\* Roles: ([^;]*);/m.exec(read('docs/framework.md'))?.[1];

    expect(template).toStrictEqual(four.map((role) => `${role}.md`));
    expect(starter).toStrictEqual(four.map((role) => `.claude/agents/${role}.md`));
    expect(rule?.split(', ').sort()).toStrictEqual(four);
  });

  test('shared-agents/AC-9: tdd and both spec skills hold the new lines and R-TEST-02 the exception', () => {
    const tdd = read('.claude/skills/tdd/SKILL.md').split('\n');
    const safety = tdd.findIndex((line) => TDD_LINE.test(line));
    expect(safety, 'the line of tdd').toBeGreaterThan(-1);
    expect(safety).toBeLessThan(tdd.findIndex((line) => line.startsWith('- **"Every X"**')));

    for (const [file, after] of [
      ['.claude/skills/spec/SKILL.md', 'pre-steps'],
      ['starter/.claude/skills/spec/SKILL.md', 'claims about existing behaviour'],
    ] as const) {
      const check = closingCheck(read(file));
      const key = check.findIndex((line) => KEY_LINE.test(line));
      const right = check.findIndex((line) => RIGHTS_LINE.test(line));
      expect(key, `${file}: key and id`).toBeGreaterThan(-1);
      expect(right, `${file}: rights or data`).toBe(key + 1);
      expect(check[right + 1], file).toContain(after);
    }
    const template = closingCheck(read('.claude/skills/spec/SKILL.md'));
    expect(template.find((line) => KEY_LINE.test(line))).toMatch(/\(PR #1711\);$/);
    expect(template.find((line) => RIGHTS_LINE.test(line))).toMatch(/\(PR #1706\);$/);

    expect(read('docs/framework.md')).toMatch(EXCEPTION);
  });

  test('shared-agents/AC-9: a safety line that is turned around no longer matches', () => {
    const stillMatches = TURNED.flatMap(([pattern, file, turns]) =>
      turns.flatMap(([from, to]) => {
        const lines = read(file).split('\n');
        const line = lines.find((candidate) => pattern.test(candidate)) ?? '';
        expect(line, `${file}: ${from}`).toContain(from);
        return pattern.test(line.replace(from, to)) ? [`${file}: ${to}`] : [];
      }),
    );

    expect(stillMatches).toStrictEqual([]);
  });

  test('shared-agents/AC-10: each agent file stays within its size in bytes', () => {
    const sizes = Object.entries(SIZES).map(([file, limit]) => ({
      file,
      limit,
      bytes: Buffer.byteLength(read(file)),
    }));

    expect(sizes.filter(({ bytes }) => bytes === 0)).toStrictEqual([]);
    expect(sizes.filter(({ bytes, limit }) => bytes > limit)).toStrictEqual([]);
  });

  test('shared-agents/AC-11: each shared agent has two trial tasks with the five labels', () => {
    const found = Object.fromEntries(ROLES.map((role) => [role, taskLabels(read(`plugins/evals/${role}/tasks.md`))]));

    expect(found).toStrictEqual(Object.fromEntries(ROLES.map((role) => [role, [[], []]])));
  });
});

// --- AC-15 to AC-19: the texts that seemed to contradict each other in the trial build ----------------------------------

const BUDGET =
  /^Budget: the first version of [^.\n]*\bskeleton\b[^.\n]*\bafter at most 15 tool calls; then fill it in\./m;
const TEST_USERS =
  /^3\. .*\btest kit\b[^()\n]*; real accounts for a race, a real session or committed rows: `docs\/golden-path\.md`/m;

const THREE_CASES =
  /\. A route test that needs two requests at the same moment, a real sign-in or session, or rows that are committed uses real accounts\b/;
const INTEGRATION_NAMES = [
  'The test kit is the default',
  '`createSecurityFixtures`',
  '`test/security/fixtures.ts`',
  '`test/api/files.int.test.ts`',
];
const JOB_SHAPE = /A test of a background job has another shape: "([^"\n]+)"/;
const JOB_TEST = 'test/jobs/files-delete-blobs.int.test.ts';
const ROUTE_TESTS =
  /\btestkit\b.*; for a race, a real session or committed rows real accounts \(step 6 of the golden path\)/;

const COMMIT_ORDER = /(?:^|\. )Except a spec: commit first, then have that commit reviewed\./m;
const SPEC_ORDER =
  /^7\. Have the reviewer check the spec in spec review mode before building; the reviewer reads the file, so it need not be committed yet\. Then commit the spec, before the first code or test\./m;
const HOOK_LINE =
  /^ +- a new or changed hook in `queries\.ts` \(query or mutation\): the spec gives its name, input and result under "Reuse and UX", as the tester and the developer both build on it;$/;

/** The step **Integration tests** of a golden path, on one line; '' when it is not there. */
function integrationStep(page: string): string {
  const step = /^\d+\. \*\*Integration tests\*\*.*(?:\n {3}.*)*/m.exec(page)?.[0] ?? '';
  return step.replace(/\s+/g, ' ');
}

/** The body of the section with this title; '' when the page has none. */
function section(page: string, title: string): string {
  const found = page.split(/^## /m).find((part) => part.startsWith(`${title}\n`));
  return found ?? '';
}

/** AC-17: the four test files are in the starter and have the shape that the step says. */
function expectShapes(): void {
  const paths = starterPaths();
  const files = ['test/security/fixtures.ts', 'test/api/files.int.test.ts', 'test/api/accounts.int.test.ts', JOB_TEST];
  expect(files.filter((file) => !paths.includes(file))).toStrictEqual([]);

  expect(read('test/security/fixtures.ts')).toMatch(/^export function createSecurityFixtures\b/m);
  expect(read('test/api/files.int.test.ts')).toMatch(/\bcreateSecurityFixtures\(/);
  expect(read('test/api/accounts.int.test.ts')).toMatch(/\bbeginTestDb\(/);
  expect(read(JOB_TEST)).toMatch(/\bcreateWithJob\(/);
  expectAbsent(read(JOB_TEST), /\bcreateSecurityFixtures\b/, {
    recognizes: ["import { createSecurityFixtures } from '../security/fixtures.ts';"],
  });
}

/** The good sample matches and no turned one does: the form of AC-6, for one pattern. */
function expectTells(pattern: RegExp, good: string, turned: string[]): void {
  expect(good).toMatch(pattern);
  expect(turned.filter((sample) => pattern.test(sample))).toStrictEqual([]);
}

describe('the texts of the trial build', () => {
  test('shared-agents/AC-15: the 15 tool calls of the architect are for the first version of the file', () => {
    const good =
      'Budget: the first version of the spec or ADR file, a skeleton (headings), exists after at most 15 tool calls; then fill it in.';
    const old =
      'Budget: write the spec or ADR file after at most 15 tool calls, first as a skeleton (headings), then fill it in.';
    expectTells(BUDGET, good, [old, good.replace('first version of the ', '')]);

    expect(parts(read(templateFile('architect'))).shared).toMatch(BUDGET);
  });

  test('shared-agents/AC-16: the tester is told when a test needs real accounts', () => {
    const without =
      '3. Place: integration in `test/` (`*.int.test.ts`, with the test kit `beginTestDb`/`asUser`), e2e.';
    const good = without.replace(
      '`asUser`',
      '`asUser`; real accounts for a race, a real session or committed rows: `docs/golden-path.md`, "Integration tests"',
    );
    expectTells(TEST_USERS, good, [without]);

    expect(parts(read(templateFile('tester'))).shared).toMatch(TEST_USERS);
  });

  test.each(['docs/golden-path.md', 'starter/docs/golden-path.md'])(
    'shared-agents/AC-17: the integration step of %s names when real accounts are needed and the job shape',
    (file) => {
      if (!inTemplate(ROOT)) return;

      const page = read(file);
      const step = integrationStep(page);
      expect(step, '`.claude/rules/api.md` sends the reader to step 6').toMatch(/^6\. /);
      expect(step).toMatch(THREE_CASES);
      expect(INTEGRATION_NAMES.filter((name) => !step.includes(name))).toStrictEqual([]);

      const title = JOB_SHAPE.exec(step)?.[1] ?? '';
      expect(title, 'the step names the section on jobs').not.toBe('');
      expect(section(page, title), `section "${title}"`).toContain(JOB_TEST);
      expectShapes();
    },
  );

  test('shared-agents/AC-17: the rule on route tests names the test kit and the cases for real accounts', () => {
    const rule = read('.claude/rules/api.md').replace(/\s+/g, ' ');
    const sentence = /Route tests against the real database:.*?(?=Tables and views)/.exec(rule)?.[0] ?? '';
    const without = 'Route tests against the real database: the testkit (`asUser(rol)` with an `auth` gateway).';
    expect([without].filter((sample) => ROUTE_TESTS.test(sample))).toStrictEqual([]);

    expect(sentence).toMatch(ROUTE_TESTS);
  });

  test('shared-agents/AC-18: the starter names a spec as the exception to commit first', () => {
    expectTells(COMMIT_ORDER, 'Except a spec: commit first, then have that commit reviewed.', [
      'Commit first, then have that commit reviewed.',
      'Code: commit first, then have that commit reviewed.',
    ]);

    const agents = read('starter/AGENTS.md');
    expect(agents.match(/commit first/gi)).toHaveLength(1);
    expect(agents).toMatch(COMMIT_ORDER);
  });

  test('shared-agents/AC-18: step 7 of the starter spec skill reviews first and commits before code', () => {
    const good =
      '7. Have the reviewer check the spec in spec review mode before building; the reviewer reads the file, so it need not be committed yet. Then commit the spec, before the first code or test.';
    const turned =
      '7. Commit the spec before the first code or test. Then have the reviewer check the spec in spec review mode before building.';
    expectTells(SPEC_ORDER, good, [turned, good.replace('before the first code', 'after the first code')]);

    expect(read('starter/.claude/skills/spec/SKILL.md')).toMatch(SPEC_ORDER);
  });

  test('shared-agents/AC-19: the starter closing check asks for name, input and result of a hook', () => {
    const check = closingCheck(read('starter/.claude/skills/spec/SKILL.md'));
    const stub = check.findIndex((line) => line.includes('a new module has a stub with final signatures'));

    expect(stub).toBeGreaterThan(-1);
    expect(check[stub + 1]).toMatch(HOOK_LINE);
  });
});
