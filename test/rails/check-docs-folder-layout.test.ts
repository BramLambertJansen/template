import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { listFromRulebook, dirLayoutViolations, namesOnDisk } from '../../scripts/kit/folder-layout.mjs';

// Finding arch10-map-outdated (review 2026-12-01): check-docs rule 24. R-ARCH-10 names per layer under `src/` the
// directories and modules at the first level; the check holds that list against the tracked files in two directions.
const RULEBOOK = 'docs/framework.md';

function rulebook(layers: string) {
  return `# Framework\n\n- **R-ARCH-10** Directory layout: \`src/core/\` template with ${layers}; \`deploy/<host>/\` adapter\n`;
}

const ALL_LAYERS = [
  '`src/core/api/` route, env',
  '`src/core/web/` ui',
  '`src/core/shared/` can',
  '`src/web/` routes',
  '`src/api/` app, db (generated)',
  '`src/shared/` ids (from the first resource)',
].join('; ');

const FILES = [
  'src/core/api/route/define.ts',
  'src/core/api/env.ts',
  'src/core/api/env.test.ts',
  'src/core/web/ui/Button.tsx',
  'src/core/shared/can.ts',
  'src/web/routes/index.tsx',
  'src/web/main.tsx',
  'src/api/app.ts',
  'src/api/db/schema.ts',
  'src/shared/ids.ts',
];

function violations(files: readonly string[], text = rulebook(ALL_LAYERS), inTemplate = true) {
  return dirLayoutViolations([RULEBOOK, ...files], () => text, inTemplate).map((v) => v.key);
}

describe('mapindeling (arch10-map-outdated)', () => {
  test('the list per layer comes from the rule; an explanation in brackets is dropped', () => {
    const list = listFromRulebook(rulebook(ALL_LAYERS));
    expect([...(list?.get('src/api') ?? [])]).toEqual(['app', 'db']);
    expect([...(list?.get('src/shared') ?? [])]).toEqual(['ids']);
    expect([...(list?.get('src/core/api') ?? [])]).toEqual(['route', 'env']);
  });

  test('directories always count, single .ts modules only in a module layer and never a test', () => {
    expect([...namesOnDisk(FILES, { layer: 'src/core/api', modules: true })].sort()).toEqual(['env', 'route']);
    expect([...namesOnDisk(FILES, { layer: 'src/web', modules: false })]).toEqual(['routes']);
  });

  test('list and disk equal: green', () => {
    expect(violations(FILES)).toEqual([]);
  });

  test('a new directory or module that R-ARCH-10 does not name is red', () => {
    expect(violations([...FILES, 'src/core/api/jobs/runner.ts', 'src/api/services.ts'])).toEqual([
      'docs:folder-layout:src/core/api:jobs',
      'docs:folder-layout:src/api:services',
    ]);
  });

  test('a name in R-ARCH-10 that does not exist is red', () => {
    expect(violations(FILES.filter((file) => file !== 'src/shared/ids.ts'))).toEqual([
      'docs:folder-layout:src/shared:ids',
    ]);
  });

  test('a layer without its own list and a missing rule are red', () => {
    const withoutWeb = ALL_LAYERS.replace('`src/web/` routes; ', '');
    expect(violations(FILES, rulebook(withoutWeb))).toEqual(['docs:folder-layout:src/web']);
    expect(violations(FILES, '# Framework\n')).toEqual(['docs:folder-layout:rule']);
  });

  test('in an app the check checks nothing', () => {
    expect(violations([...FILES, 'src/api/billing/index.ts'], rulebook(ALL_LAYERS), false)).toEqual([]);
  });

  test('the rulebook of the template matches the repo', async () => {
    expect(readFileSync(RULEBOOK, 'utf8')).toContain('- **R-ARCH-10**');
    const keys = (await docsViolations('.')).map((v) => v.key).filter((key) => key.startsWith('docs:folder-layout'));
    expect(keys).toEqual([]);
  });
});
