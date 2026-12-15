import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import * as functionalUi from '../../rails/hooks/lib/functional-ui.mjs';
import * as rolhek from '../../rails/hooks/lib/rolhek.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { expectAbsent } from '../support/absence';
import {
  appGates,
  echteGates,
  echteTemplateRepository,
  exported,
  gatesMet,
  probeer,
  prop,
  ROOT,
  templateRepositoryVan,
} from './template-repo-kit';

// Spec template-repo (docs/template/specs/template-repo.md): which repository the template is, is in one place in
// `.claude/gates.json` (`template.repository`). Here AC-1 (templateVan and loadConfig), AC-2 (check-docs), AC-6 (the
// withdrawn functionalUiReason) and AC-10 (no literal template repo any more in rails/ and scripts/). The rest is in
// test/hooks/template-repo-rolhek.test.ts (AC-3 to AC-5), test/scripts/template-repo-check-core.test.ts (AC-7),
// test/rails/template-repo-check-migrations.test.ts (AC-8) and test/scripts/template-repo-app-init.test.ts (AC-9).
const { loadConfig } = rolhek;

// AC-1 ---------------------------------------------------------------------------------------------------------------

describe('template-repo/AC-1: templateVan', () => {
  test('template-repo/AC-1: missing gives undefined', () => {
    expect(probeer(() => exported(rolhek, 'templateVan')(undefined))).toStrictEqual({ waarde: undefined });
  });

  test('template-repo/AC-1: { repository: "a/b" } gives { repository: "a/b" }', () => {
    expect(probeer(() => exported(rolhek, 'templateVan')({ repository: 'a/b' }))).toStrictEqual({
      waarde: { repository: 'a/b' },
    });
  });

  test.each([
    { naam: 'owner with a hyphen and repo with a dot', repository: 'Bram-L/app.template' },
    { naam: 'owner with an underscore', repository: 'bram_l/template' },
  ])('template-repo/AC-1: $naam is valid (same regular expression as onderhoud)', ({ repository }) => {
    expect(probeer(() => exported(rolhek, 'templateVan')({ repository }))).toStrictEqual({ waarde: { repository } });
  });

  test.each([
    { naam: 'extra key', waarde: { repository: 'a/b', extra: true } },
    { naam: 'not a string (number)', waarde: { repository: 1 } },
    { naam: 'not a string (null)', waarde: { repository: null } },
    { naam: 'without owner', waarde: { repository: 'template' } },
    { naam: 'with an extra segment', waarde: { repository: 'a/b/c' } },
    { naam: 'with a space', waarde: { repository: 'a b/c' } },
    { naam: 'empty', waarde: { repository: '' } },
    { naam: 'an empty object', waarde: {} },
    { naam: 'a key other than repository', waarde: { naam: 'a/b' } },
    { naam: 'a string instead of an object', waarde: 'a/b' },
    { naam: 'a list', waarde: ['a/b'] },
    { naam: 'null', waarde: null },
  ])('template-repo/AC-1: $naam throws', ({ waarde }) => {
    const uitkomst = probeer(() => exported(rolhek, 'templateVan')(waarde));
    expect(uitkomst.fout, 'templateVan should throw').toMatch(/template is not \{ "repository": "<owner>\/<repo>" \}/);
  });
});

describe('template-repo/AC-1: loadConfig sets config.template', () => {
  test('template-repo/AC-1: with template.repository config.template is { repository }', () => {
    const config = loadConfig(appGates('acme/vork'));

    expect(prop(config, 'template')).toStrictEqual({ repository: 'acme/vork' });
  });

  test('template-repo/AC-1: the template (with onderhoud and template) has both', () => {
    const config = loadConfig(
      gatesMet({ template: { repository: 'acme/vork' }, onderhoud: { repository: 'acme/vork' } }),
    );

    expect(prop(config, 'template')).toStrictEqual({ repository: 'acme/vork' });
    expect(config.onderhoud).toStrictEqual({ repository: 'acme/vork' });
  });

  test('template-repo/AC-1: without template config.template is undefined', () => {
    expect(prop(loadConfig(appGates(undefined)), 'template')).toBeUndefined();
  });

  test.each([
    { naam: 'a string', template: 'acme/vork' },
    { naam: 'an extra key', template: { repository: 'acme/vork', extra: 1 } },
    { naam: 'no owner/repo', template: { repository: 'vork' } },
  ])('template-repo/AC-1: an invalid template ($naam) makes loadConfig throw', ({ template }) => {
    const uitkomst = probeer(() =>
      loadConfig(appGates(undefined).replace(/\}$/, `,"template":${JSON.stringify(template)}}`)),
    );

    expect(uitkomst.fout, 'loadConfig should throw').toMatch(/template is not \{ "repository"/);
  });

  test('template-repo/AC-1: the real .claude/gates.json loads with a template.repository', () => {
    expect(prop(loadConfig(echteGates()), 'template')).toStrictEqual({ repository: echteTemplateRepository() });
  });
});

// AC-2 ---------------------------------------------------------------------------------------------------------------

// A minimal repo with exactly this gates.json; the messages are looked up by key (`docs:gates:template…`).
function repoMet(gates: Record<string, unknown>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'template-repo-docs-'));
  const basis: Record<string, unknown> = {
    gates: ['scripts/**'],
    voorReview: ['scripts/**'],
    jsonGates: { 'package.json': ['scripts'] },
  };
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: {} }),
    '.github/CODEOWNERS': '/scripts/ @owner\n/package.json @owner\n',
    '.claude/settings.json': JSON.stringify({ permissions: { ask: ['Edit(scripts/**)'] } }),
    '.claude/gates.json': JSON.stringify({ ...basis, ...gates }),
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function templateMeldingen(gates: Record<string, unknown>): Promise<{ key: string; message: string }[]> {
  const lijst = await docsViolations(repoMet(gates));
  return lijst.filter(({ key }) => key.startsWith('docs:gates:template')).map(({ key, message }) => ({ key, message }));
}

const TEMPLATE_ONTBREEKT = { key: 'docs:gates:template', message: '.claude/gates.json: template is missing' };
const TEMPLATE_VORM = {
  key: 'docs:gates:template',
  message: '.claude/gates.json: template is not { "repository": "<owner>/<repo>" }',
};

describe('template-repo/AC-2: check-docs checks template in .claude/gates.json', () => {
  test('template-repo/AC-2: without template is red (template is missing)', async () => {
    expect(await templateMeldingen({})).toStrictEqual([TEMPLATE_ONTBREEKT]);
  });

  test('template-repo/AC-2: also with only onderhoud (the template without the key) is red (template is missing)', async () => {
    expect(await templateMeldingen({ onderhoud: { repository: 'acme/vork' } })).toContainEqual(TEMPLATE_ONTBREEKT);
  });

  test.each([
    { naam: 'a string', template: 'acme/vork' },
    { naam: 'a list', template: ['acme/vork'] },
    { naam: 'null', template: null },
    { naam: 'an empty object', template: {} },
    { naam: 'repository not a string', template: { repository: 1 } },
    { naam: 'repository without owner', template: { repository: 'vork' } },
    { naam: 'repository with an extra segment', template: { repository: 'a/b/c' } },
    { naam: 'repository with a space', template: { repository: 'a b/c' } },
    { naam: 'repository empty', template: { repository: '' } },
    { naam: 'extra keys', template: { repository: 'acme/vork', extra: true } },
  ])('template-repo/AC-2: template as $naam is red (wrong shape)', async ({ template }) => {
    expect(await templateMeldingen({ template })).toContainEqual(TEMPLATE_VORM);
  });

  test('template-repo/AC-2: onderhoud.repository other than template.repository is red', async () => {
    expect(
      await templateMeldingen({ template: { repository: 'acme/two' }, onderhoud: { repository: 'acme/one' } }),
    ).toStrictEqual([
      {
        key: 'docs:gates:template-onderhoud',
        message: '.claude/gates.json: onderhoud.repository (acme/one) differs from template.repository (acme/two)',
      },
    ]);
  });

  test('template-repo/AC-2: onderhoud equal to template is green (the template)', async () => {
    expect(
      await templateMeldingen({ template: { repository: 'acme/vork' }, onderhoud: { repository: 'acme/vork' } }),
    ).toStrictEqual([]);
  });

  test('template-repo/AC-2: only template, without onderhoud, is green (an app)', async () => {
    expect(await templateMeldingen({ template: { repository: 'acme/vork' } })).toStrictEqual([]);
  });

  test('template-repo/AC-2: the real .claude/gates.json is green and has exactly { repository } as template', async () => {
    const template = prop(JSON.parse(echteGates()), 'template');
    expect(template).toStrictEqual({ repository: echteTemplateRepository() });

    const lijst = (await docsViolations(ROOT)).filter(({ key }) => key.startsWith('docs:gates:template'));
    expect(lijst).toStrictEqual([]);
  });

  test('template-repo/AC-2: in the real gates.json onderhoud, when present, equals template.repository', () => {
    const ruw: unknown = JSON.parse(echteGates());
    const onderhoud = prop(prop(ruw, 'onderhoud'), 'repository');

    expect(onderhoud === undefined || onderhoud === templateRepositoryVan(echteGates())).toBe(true);
    expect(templateRepositoryVan(echteGates())).toEqual(expect.any(String));
  });
});

// AC-6 ---------------------------------------------------------------------------------------------------------------

describe('template-repo/AC-6: functional-ui.mjs loses the dead functionalUiReason', () => {
  const BRON = readFileSync(path.join(ROOT, 'rails/hooks/lib/functional-ui.mjs'), 'utf8');

  test.each(['functionalUiReason', 'invalidUiPath', 'isUiSource'])(
    'template-repo/AC-6: %s no longer exists (no export and no function in the source)',
    (naam) => {
      expect(Reflect.get(functionalUi, naam)).toBeUndefined();
      expectAbsent(BRON, new RegExp(`\\b${naam}\\b`), {
        recognizes: [`function ${naam}(change) {`, `export function ${naam}({ changes }) {`, `${naam}(pad)`],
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
    expect(BRON).not.toContain('TEMPLATE_REPOSITORY');
  });
});

// AC-10 --------------------------------------------------------------------------------------------------------------

// `git grep --untracked`: a new file that is not yet added counts too. Exit 1 = no match.
function gitGrep(args: string[], paden: string[]): string[] {
  try {
    const uit = execFileSync('git', ['grep', '--untracked', '-n', '-I', ...args, '--', ...paden], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    return uit.split('\n').filter((regel) => regel !== '');
  } catch (error) {
    if (typeof error === 'object' && error !== null && Reflect.get(error, 'status') === 1) return [];
    throw error;
  }
}

describe('template-repo/AC-10: no literal template repo any more in rails/ and scripts/', () => {
  test.each(['TEMPLATE_REPOSITORY', 'TEMPLATE_URL'])(
    'template-repo/AC-10: %s no longer occurs in rails/ and scripts/',
    (naam) => {
      expect(gitGrep(['-w', '-F', '-e', naam], ['rails', 'scripts'])).toStrictEqual([]);
    },
  );

  test('template-repo/AC-10: the value of template.repository (from .claude/gates.json) is not in rails/ and scripts/kit/', () => {
    const repository = echteTemplateRepository();

    expect(gitGrep(['-i', '-F', '-e', repository], ['rails', 'scripts/kit'])).toStrictEqual([]);
  });

  test('template-repo/AC-10: the github URL of the template is not literally in rails/ and scripts/kit/ either', () => {
    const repository = echteTemplateRepository();

    expect(gitGrep(['-i', '-F', '-e', `github.com/${repository}`], ['rails', 'scripts/kit'])).toStrictEqual([]);
  });
});
