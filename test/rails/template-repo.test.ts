import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import * as functionalUi from '../../rails/hooks/lib/functional-ui.mjs';
import * as roleGate from '../../rails/hooks/lib/role-gate.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { expectAbsent } from '../support/absence';
import {
  appGates,
  realGates,
  realTemplateRepository,
  exported,
  gatesWith,
  attemptQuery,
  prop,
  ROOT,
  templateRepositoryOf,
} from './template-repo-kit';

// Spec template-repo (docs/template/specs/template-repo.md): which repository the template is, is in one place in
// `.claude/gates.json` (`template.repository`). Here AC-1 (templateOf and loadConfig), AC-2 (check-docs), AC-6 (the
// withdrawn functionalUiReason) and AC-10 (no literal template repo any more in rails/ and scripts/). The rest is in
// test/hooks/template-repo-role-gate.test.ts (AC-3 to AC-5), test/scripts/template-repo-check-core.test.ts (AC-7),
// test/rails/template-repo-check-migrations.test.ts (AC-8).
const { loadConfig } = roleGate;

// AC-1 ---------------------------------------------------------------------------------------------------------------

describe('template-repo/AC-1: templateOf', () => {
  test('template-repo/AC-1: missing gives undefined', () => {
    expect(attemptQuery(() => exported(roleGate, 'templateOf')(undefined))).toStrictEqual({ value: undefined });
  });

  test('template-repo/AC-1: { repository: "a/b" } gives { repository: "a/b" }', () => {
    expect(attemptQuery(() => exported(roleGate, 'templateOf')({ repository: 'a/b' }))).toStrictEqual({
      value: { repository: 'a/b' },
    });
  });

  test.each([
    { name: 'owner with a hyphen and repo with a dot', repository: 'Bram-L/app.template' },
    { name: 'owner with an underscore', repository: 'bram_l/template' },
  ])('template-repo/AC-1: $name is valid (same regular expression as onderhoud)', ({ repository }) => {
    expect(attemptQuery(() => exported(roleGate, 'templateOf')({ repository }))).toStrictEqual({
      value: { repository },
    });
  });

  test.each([
    { name: 'extra key', value: { repository: 'a/b', extra: true } },
    { name: 'not a string (number)', value: { repository: 1 } },
    { name: 'not a string (null)', value: { repository: null } },
    { name: 'without owner', value: { repository: 'template' } },
    { name: 'with an extra segment', value: { repository: 'a/b/c' } },
    { name: 'with a space', value: { repository: 'a b/c' } },
    { name: 'empty', value: { repository: '' } },
    { name: 'an empty object', value: {} },
    { name: 'a key other than repository', value: { name: 'a/b' } },
    { name: 'a string instead of an object', value: 'a/b' },
    { name: 'a list', value: ['a/b'] },
    { name: 'null', value: null },
  ])('template-repo/AC-1: $name throws', ({ value }) => {
    const outcome = attemptQuery(() => exported(roleGate, 'templateOf')(value));
    expect(outcome.error, 'templateOf should throw').toMatch(/template is not \{ "repository": "<owner>\/<repo>" \}/);
  });
});

describe('template-repo/AC-1: loadConfig sets config.template', () => {
  test('template-repo/AC-1: with template.repository config.template is { repository }', () => {
    const config = loadConfig(appGates('acme/vork'));

    expect(prop(config, 'template')).toStrictEqual({ repository: 'acme/vork' });
  });

  test('template-repo/AC-1: the template (with onderhoud and template) has both', () => {
    const config = loadConfig(
      gatesWith({ template: { repository: 'acme/vork' }, maintenance: { repository: 'acme/vork' } }),
    );

    expect(prop(config, 'template')).toStrictEqual({ repository: 'acme/vork' });
    expect(config.onderhoud).toStrictEqual({ repository: 'acme/vork' });
  });

  test('template-repo/AC-1: without template config.template is undefined', () => {
    expect(prop(loadConfig(appGates(undefined)), 'template')).toBeUndefined();
  });

  test.each([
    { name: 'a string', template: 'acme/vork' },
    { name: 'an extra key', template: { repository: 'acme/vork', extra: 1 } },
    { name: 'no owner/repo', template: { repository: 'vork' } },
  ])('template-repo/AC-1: an invalid template ($name) makes loadConfig throw', ({ template }) => {
    const outcome = attemptQuery(() =>
      loadConfig(appGates(undefined).replace(/\}$/, `,"template":${JSON.stringify(template)}}`)),
    );

    expect(outcome.error, 'loadConfig should throw').toMatch(/template is not \{ "repository"/);
  });

  test('template-repo/AC-1: the real .claude/gates.json loads with a template.repository', () => {
    expect(prop(loadConfig(realGates()), 'template')).toStrictEqual({ repository: realTemplateRepository() });
  });
});

// AC-2 ---------------------------------------------------------------------------------------------------------------

// A minimal repo with exactly this gates.json; the messages are looked up by key (`docs:gates:template…`).
function repoWith(gates: Record<string, unknown>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'template-repo-docs-'));
  const base: Record<string, unknown> = {
    gates: ['scripts/**'],
    voorReview: ['scripts/**'],
    jsonGates: { 'package.json': ['scripts'] },
  };
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: {} }),
    '.github/CODEOWNERS': '/scripts/ @owner\n/package.json @owner\n',
    '.claude/settings.json': JSON.stringify({ permissions: { ask: ['Edit(scripts/**)'] } }),
    '.claude/gates.json': JSON.stringify({ ...base, ...gates }),
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function templateMessages(gates: Record<string, unknown>): Promise<{ key: string; message: string }[]> {
  const list = await docsViolations(repoWith(gates));
  return list.filter(({ key }) => key.startsWith('docs:gates:template')).map(({ key, message }) => ({ key, message }));
}

const TEMPLATE_MISSING = { key: 'docs:gates:template', message: '.claude/gates.json: template is missing' };
const TEMPLATE_FORM = {
  key: 'docs:gates:template',
  message: '.claude/gates.json: template is not { "repository": "<owner>/<repo>" }',
};

describe('template-repo/AC-2: check-docs checks template in .claude/gates.json', () => {
  test('template-repo/AC-2: without template is red (template is missing)', async () => {
    expect(await templateMessages({})).toStrictEqual([TEMPLATE_MISSING]);
  });

  test('template-repo/AC-2: also with only onderhoud (the template without the key) is red (template is missing)', async () => {
    expect(await templateMessages({ maintenance: { repository: 'acme/vork' } })).toContainEqual(TEMPLATE_MISSING);
  });

  test.each([
    { name: 'a string', template: 'acme/vork' },
    { name: 'a list', template: ['acme/vork'] },
    { name: 'null', template: null },
    { name: 'an empty object', template: {} },
    { name: 'repository not a string', template: { repository: 1 } },
    { name: 'repository without owner', template: { repository: 'vork' } },
    { name: 'repository with an extra segment', template: { repository: 'a/b/c' } },
    { name: 'repository with a space', template: { repository: 'a b/c' } },
    { name: 'repository empty', template: { repository: '' } },
    { name: 'extra keys', template: { repository: 'acme/vork', extra: true } },
  ])('template-repo/AC-2: template as $name is red (wrong shape)', async ({ template }) => {
    expect(await templateMessages({ template })).toContainEqual(TEMPLATE_FORM);
  });

  test('template-repo/AC-2: maintenance.repository other than template.repository is red', async () => {
    expect(
      await templateMessages({ template: { repository: 'acme/two' }, maintenance: { repository: 'acme/one' } }),
    ).toStrictEqual([
      {
        key: 'docs:gates:template-onderhoud',
        message: '.claude/gates.json: maintenance.repository (acme/one) differs from template.repository (acme/two)',
      },
    ]);
  });

  test('template-repo/AC-2: onderhoud equal to template is green (the template)', async () => {
    expect(
      await templateMessages({ template: { repository: 'acme/vork' }, maintenance: { repository: 'acme/vork' } }),
    ).toStrictEqual([]);
  });

  test('template-repo/AC-2: only template, without onderhoud, is green (an app)', async () => {
    expect(await templateMessages({ template: { repository: 'acme/vork' } })).toStrictEqual([]);
  });

  test('template-repo/AC-2: the real .claude/gates.json is green and has exactly { repository } as template', async () => {
    const template = prop(JSON.parse(realGates()), 'template');
    expect(template).toStrictEqual({ repository: realTemplateRepository() });

    const list = (await docsViolations(ROOT)).filter(({ key }) => key.startsWith('docs:gates:template'));
    expect(list).toStrictEqual([]);
  });

  test('template-repo/AC-2: in the real gates.json onderhoud, when present, equals template.repository', () => {
    const raw: unknown = JSON.parse(realGates());
    const onderhoud = prop(prop(raw, 'maintenance'), 'repository');

    expect(onderhoud === undefined || onderhoud === templateRepositoryOf(realGates())).toBe(true);
    expect(templateRepositoryOf(realGates())).toEqual(expect.any(String));
  });
});

// AC-6 ---------------------------------------------------------------------------------------------------------------

describe('template-repo/AC-6: functional-ui.mjs loses the dead functionalUiReason', () => {
  const SOURCE = readFileSync(path.join(ROOT, 'rails/hooks/lib/functional-ui.mjs'), 'utf8');

  test.each(['functionalUiReason', 'invalidUiPath', 'isUiSource'])(
    'template-repo/AC-6: %s no longer exists (no export and no function in the source)',
    (name) => {
      expect(Reflect.get(functionalUi, name)).toBeUndefined();
      expectAbsent(SOURCE, new RegExp(`\\b${name}\\b`), {
        recognizes: [`function ${name}(change) {`, `export function ${name}({ changes }) {`, `${name}(pad)`],
        // GEWIJZIGD (template-repo/AC-6): isFunctionalUiSpec was removed as dead code (english-conversion-expand D11).
        allows: ['isCoreUiSource', 'isUiTest', 'testChangeRisk'],
      });
    },
  );

  test('template-repo/AC-6: the other exports are unchanged', () => {
    // GEWIJZIGD (template-repo/AC-6): isFunctionalUiSpec was removed as dead code (english-conversion-expand D11).
    expect(Object.keys(functionalUi).toSorted()).toStrictEqual(['isCoreUiSource', 'isUiTest', 'testChangeRisk']);
  });

  test('template-repo/AC-6: the other exports behave unchanged', () => {
    // GEWIJZIGD (template-repo/AC-6): the two isFunctionalUiSpec cases went with the dead function (english-conversion-expand D11).
    expect(functionalUi.isCoreUiSource('src/core/web/ui/toast.tsx')).toBe(true);
    expect(functionalUi.isCoreUiSource('src/core/web/ui/toast.test.tsx')).toBe(false);
    expect(functionalUi.isCoreUiSource('src/web/features/toast.tsx')).toBe(false);
    expect(functionalUi.isUiTest('src/core/web/ui/toast.test.tsx')).toBe(true);
    expect(functionalUi.isUiTest('src/core/web/ui/toast.tsx')).toBe(false);
    expect(functionalUi.testChangeRisk("test('a', () => {});\n", '', 'test/a.test.ts')).toBe('removed');
    expect(functionalUi.testChangeRisk("test('a', () => {});\n", "test.skip('a', () => {});\n", 'test/a.test.ts')).toBe(
      'skip',
    );
  });

  test('template-repo/AC-6: functional-ui.mjs no longer imports TEMPLATE_REPOSITORY', () => {
    expect(SOURCE).not.toContain('TEMPLATE_REPOSITORY');
  });
});

// AC-10 --------------------------------------------------------------------------------------------------------------

// `git grep --untracked`: a new file that is not yet added counts too. Exit 1 = no match.
function gitGrep(args: string[], paden: string[]): string[] {
  try {
    const out = execFileSync('git', ['grep', '--untracked', '-n', '-I', ...args, '--', ...paden], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    return out.split('\n').filter((line) => line !== '');
  } catch (error) {
    if (typeof error === 'object' && error !== null && Reflect.get(error, 'status') === 1) return [];
    throw error;
  }
}

describe('template-repo/AC-10: no literal template repo any more in rails/ and scripts/', () => {
  test.each(['TEMPLATE_REPOSITORY', 'TEMPLATE_URL'])(
    'template-repo/AC-10: %s no longer occurs in rails/ and scripts/',
    (name) => {
      expect(gitGrep(['-w', '-F', '-e', name], ['rails', 'scripts'])).toStrictEqual([]);
    },
  );

  test('template-repo/AC-10: the value of template.repository (from .claude/gates.json) is not in rails/ and scripts/kit/', () => {
    const repository = realTemplateRepository();

    expect(gitGrep(['-i', '-F', '-e', repository], ['rails', 'scripts/kit'])).toStrictEqual([]);
  });

  test('template-repo/AC-10: the github URL of the template is not literally in rails/ and scripts/kit/ either', () => {
    const repository = realTemplateRepository();

    expect(gitGrep(['-i', '-F', '-e', `github.com/${repository}`], ['rails', 'scripts/kit'])).toStrictEqual([]);
  });
});
