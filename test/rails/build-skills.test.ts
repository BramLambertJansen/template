import { existsSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { coreErrorCodes } from '../../src/core/shared/errors.ts';
import { manifestRules } from '../../scripts/kit/starter-assemble.mjs';
import { expectAbsent } from '../support/absence';
import {
  isHistory,
  oldNameHits,
  read,
  scanInput,
  scanOldNames,
  section,
  sharedSkillProblems,
  taskFileProblems,
  type SharedFacts,
} from '../support/build-skill-checks';

// Spec build-skills, PR 1: `migration` and `new-route` are one shared skill each, under their English names.
const ROOT = path.join(import.meta.dirname, '../..');
const SELF = 'test/rails/build-skills.test.ts';
const NEW_ROUTE = '.claude/skills/new-route/SKILL.md';
const MIGRATION = '.claude/skills/migration/SKILL.md';
const DEVELOPERS = ['.claude/agents/developer.md', 'starter/.claude/agents/developer.md'];
const SKILLS = ['migration', 'new-route'];
const OLD_NAMES = { words: ['nieuw-route'], asSkill: ['migratie'] };

const flat = (text: string) => text.replace(/\s+/g, ' ');

function sharedFacts(): SharedFacts {
  const manifest: unknown = JSON.parse(read('.kit/starter.json'));
  return {
    trees: manifestRules(manifest).trees.map((tree) => String(tree.dir)),
    starterFolder: (name) => existsSync(path.join(ROOT, 'starter/.claude/skills', name)),
    starterClaude: read('starter/CLAUDE.kit.md'),
    developers: Object.fromEntries(DEVELOPERS.map((file) => [file, read(file)])),
  };
}

const TITLES = [
  'Errors first.',
  'Sent twice.',
  'One query, with an end.',
  "Someone else's row.",
  'Work outside the database.',
];

/** Where the first numbered step that holds `mark` starts; -1 when there is none. */
function stepStart(text: string, mark: string): number {
  const starts = [...text.matchAll(/^(?:#{2,3} )?\d+\. /gm)].map(({ index }) => index);
  return starts.find((start, i) => text.slice(start, starts[i + 1]).includes(mark)) ?? -1;
}

/** AC-3: the bold titles that are missing, doubled or on the wrong side of their step. */
function titleProblems(text: string): string[] {
  const contract = stepStart(text, '.strict()');
  const handler = stepStart(text, 'defineRoute(');
  const steps = [
    ...(contract === -1 ? ['no step with the contract'] : []),
    ...(handler === -1 ? ['no step with the handler'] : []),
  ];
  const titles = TITLES.flatMap((title) => {
    const pattern = new RegExp(`\\*\\*${title.replaceAll('.', '\\.').replaceAll(' ', '\\s+')}\\*\\*`, 'g');
    const found = [...text.matchAll(pattern)].map(({ index }) => index);
    const [at] = found;
    if (at === undefined || found.length > 1) return [`"${title}" stands ${String(found.length)} times`];
    if (title === 'Errors first.') return at < contract ? [] : [`"${title}" not before the step with the contract`];
    return handler !== -1 && at >= handler ? [] : [`"${title}" not in or after the step with the handler`];
  });
  return [...steps, ...titles];
}

/** The names that `source` exports. */
function exportsOf(source: string): string[] {
  const file = ts.createSourceFile('x.ts', source, ts.ScriptTarget.Latest, true);
  return file.statements.flatMap((statement) => {
    if (ts.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      return clause && ts.isNamedExports(clause) ? clause.elements.map((element) => element.name.text) : [];
    }
    const modifiers = ts.canHaveModifiers(statement) ? (ts.getModifiers(statement) ?? []) : [];
    if (!modifiers.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)) return [];
    if (ts.isVariableStatement(statement)) {
      return statement.declarationList.declarations.map((declaration) => declaration.name.getText(file));
    }
    return ts.isFunctionDeclaration(statement) && statement.name ? [statement.name.text] : [];
  });
}

/** The objects of `names` that the schema snapshot does not create. */
function notInSchema(schema: string, kind: 'TABLE' | 'FUNCTION', names: readonly string[]): string[] {
  return names.filter((name) => !new RegExp(`^CREATE ${kind} ${name.replace('.', '\\.')} ?\\(`, 'm').test(schema));
}

/** Step 3 of the list under "## Steps", as one line; '' when it is absent. */
function stepThree(goldenPath: string): string {
  const steps = section(goldenPath, 'Steps').split(/^(?=\d+\. )/m);
  return flat(steps.find((step) => step.startsWith('3. ')) ?? '').trim();
}

/** AC-5: what step 3 of the template lacks. */
function templateStepProblems(step: string): string[] {
  const targets = [...step.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => path.posix.join('docs', match[1] ?? ''));
  return targets.includes('docs/operations/agent-doorloop.md#migratie-in-de-cloud')
    ? []
    : ['no link to the cloud part of agent-doorloop.md'];
}

const STARTER_STOP =
  'Without a local database: stop after the migration and say so; never write the two files by hand.';

/** AC-5: what is wrong with step 3 of the starter. */
function starterStepProblems(step: string): string[] {
  return [
    ...(step.includes(STARTER_STOP) ? [] : ['does not say to stop without a database']),
    ...(step.includes('pr:snapshot') ? ['names pr:snapshot'] : []),
  ];
}

describe('build-skills', () => {
  test('build-skills/AC-1: no tracked file outside history holds the old name migratie or nieuw-route', () => {
    const hit = (line: string) => oldNameHits(line, OLD_NAMES);
    expect(hit('Load `nieuw-route`.')).toStrictEqual(['1: nieuw-route']);
    expect(hit('the nieuw-route steps')).toStrictEqual(['1: nieuw-route']);
    expect(hit('.claude/skills/migratie/SKILL.md')).toStrictEqual(['1: migratie']);
    expect(hit('see skill migratie')).toStrictEqual(['1: migratie']);
    expect(hit('| migration, policy or grants | `migratie` |')).toStrictEqual(['1: migratie']);
    expect(hit('a\nthe skill\n`migratie`')).toStrictEqual(['3: migratie']);
    expect(hit('scripts/kit/migratie-volgorde.mjs and `scripts/kit/migratie-volgorde.mjs`')).toStrictEqual([]);
    expect(hit('spec `migratie`, the migratie ran, nieuw-routes, oud-nieuw-route')).toStrictEqual([]);
    expect(isHistory('docs/template/adr/0001-x.md')).toBe(true);
    expect(isHistory('docs/template/specs/english-conversion-docs.md')).toBe(true);
    expect(isHistory('test/scripts/fixtures/english-conversion/strings/t.json')).toBe(true);
    expect(isHistory('test/scripts/fixtures/english-conversion/rulebook/deel-f/fixture.json')).toBe(false);
    expect(isHistory('docs/template/specs/koppeling-agentlaag.md')).toBe(false);

    const files = scanInput(SELF);

    expect(files).toContain('.claude/agents/developer.md');
    expect(files).toContain('scripts/kit/migratie-volgorde.mjs');
    expect(scanOldNames(files, OLD_NAMES)).toStrictEqual([]);
  });

  test('build-skills/AC-2: migration and new-route are shared skills that starter and developers list', () => {
    const bad: SharedFacts = {
      trees: ['.claude/skills/other'],
      starterFolder: () => true,
      starterClaude: '## Skills (`.claude/skills/`)\n\n`other`\n\n## Next\n\n`x`',
      developers: { a: '## Which skill you load\n\n| Step | Skill |\n|---|---|\n| s | `other` |\n' },
    };
    const good: SharedFacts = {
      trees: ['.claude/skills/x'],
      starterFolder: () => false,
      starterClaude: '## Skills (`.claude/skills/`)\n\nLoad `x`.',
      developers: {
        a: '## Which skill you load\n\n| Step | Skill |\n|---|---|\n| s | `x` |\n',
        b: '4. Load the skill for the step: `x`.',
      },
    };
    expect(sharedSkillProblems(['x'], bad)).toStrictEqual([
      'x: no trees entry',
      'x: a folder under starter/.claude/skills/',
      'x: not under "Skills" in starter/CLAUDE.kit.md',
      'x: not in the skill list of a',
    ]);
    expect(sharedSkillProblems(['x'], good)).toStrictEqual([]);

    const facts = sharedFacts();

    expect(facts.trees).toContain('.claude/skills/intake');
    expect(sharedSkillProblems(SKILLS, facts)).toStrictEqual([]);
  });

  test('build-skills/AC-3: new-route holds the five titles of the new text, each once and at its step', () => {
    const [first = '', ...others] = TITLES.map((title) => `**${title}**`);
    const contract = '1. Contract with `.strict()`.';
    const handler = '2. Handler with `defineRoute(contract, handler)`.';
    const good = [first, contract, handler, ...others].join('\n\n');
    const bad = [contract, first, others[0], handler, others[0], others[1]].join('\n\n');
    expect(titleProblems(good)).toStrictEqual([]);
    expect(titleProblems(bad)).toStrictEqual([
      '"Errors first." not before the step with the contract',
      '"Sent twice." stands 2 times',
      '"Someone else\'s row." stands 0 times',
      '"Work outside the database." stands 0 times',
    ]);

    expect(titleProblems(read(NEW_ROUTE))).toStrictEqual([]);
  });

  test('build-skills/AC-4: what the new text of new-route and migration names exists', () => {
    expect(
      exportsOf('export const a = 1;\nconst b = 2;\n// export const c = 3;\nexport function d() {}'),
    ).toStrictEqual(['a', 'd']);
    expect(notInSchema('CREATE TABLE app.a (\n-- app.b', 'TABLE', ['app.a', 'app.b'])).toStrictEqual(['app.b']);

    const route = read(NEW_ROUTE);
    const migration = read(MIGRATION);
    const named = [
      'completeFileRoute',
      'filesListRoute',
      'app.file_deletions',
      'app.mail_outbox',
      'INTERNAL_ERROR',
      'ALREADY_EXISTS',
      'NOT_FOUND',
    ];
    expect(named.filter((name) => !route.includes(name))).toStrictEqual([]);
    expect(migration).toContain('app.file_deletions');

    const exported = exportsOf(read('src/api/routes/files.ts'));
    const schema = read('db/schema.snapshot.sql');
    const codes: readonly string[] = coreErrorCodes;
    expect(exported).toStrictEqual(expect.arrayContaining(['completeFileRoute', 'filesListRoute']));
    expect(notInSchema(schema, 'TABLE', ['app.file_deletions', 'app.mail_outbox'])).toStrictEqual([]);
    expect(notInSchema(schema, 'FUNCTION', ['app.claim_file_deletions', 'app.finish_file_deletion'])).toStrictEqual([]);
    expect(codes).toStrictEqual(expect.arrayContaining(['INTERNAL_ERROR', 'ALREADY_EXISTS', 'NOT_FOUND']));
    for (const text of [route, migration]) {
      expectAbsent(text, /idempotency-key|request_receipts/i, {
        recognizes: ['the `Idempotency-Key` header', 'a row in app.request_receipts'],
        allows: ['an idempotency key does not exist', '`idempotencyKey`'],
      });
    }
  });

  test('build-skills/AC-5: step 3 of both golden paths says what to do without a database', () => {
    const link = '3. See [cloud](operations/agent-doorloop.md#migratie-in-de-cloud).';
    expect(templateStepProblems(link)).toStrictEqual([]);
    expect(templateStepProblems('3. See `operations/agent-doorloop.md`.')).toStrictEqual([
      'no link to the cloud part of agent-doorloop.md',
    ]);
    expect(starterStepProblems(`3. Generate. ${STARTER_STOP}`)).toStrictEqual([]);
    expect(starterStepProblems('3. Run `pnpm pr:snapshot 1`.')).toStrictEqual([
      'does not say to stop without a database',
      'names pr:snapshot',
    ]);
    expect(stepThree('## Other\n\n3. no\n\n## Steps\n\n2. two\n3. three\n   more\n4. four')).toBe('3. three more');

    const template = stepThree(read('docs/gouden-pad.md'));
    const starter = stepThree(read('starter/docs/gouden-pad.md'));

    expect(template).toContain('**Generate the schema**');
    expect(starter).toContain('**Generate the schema**');
    expect(read('docs/operations/agent-doorloop.md')).toMatch(/^### Migratie in de cloud$/m);
    expect([...templateStepProblems(template), ...starterStepProblems(starter)]).toStrictEqual([]);
  });

  test('build-skills/AC-6: migration and new-route have trial tasks in the form of the recipe', () => {
    const task = (n: number, loads: string) =>
      `## ${String(n)}. t\n- Prompt: \`p\`\n- Start state: template\n- Criterion: passed if x\n- Loads: ${loads}\n- Source: invented\n`;
    expect(taskFileProblems(`# T\n\n${task(1, 'yes')}\n${task(2, 'no')}`)).toStrictEqual([]);
    expect(taskFileProblems(`# T\n\n${task(1, 'maybe').replace('- Source: invented', '- Source:')}`)).toStrictEqual([
      '1 tasks',
      'task 1: no "Source"',
      'task 1: "Loads" is not yes or no',
      'no task with "Loads: no"',
    ]);

    const problems = SKILLS.flatMap((name) =>
      taskFileProblems(read(`plugins/evals/${name}/tasks.md`)).map((problem) => `${name}: ${problem}`),
    );

    expect(problems).toStrictEqual([]);
  });
});
