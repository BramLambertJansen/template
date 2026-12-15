// Lesson #808: `template:status` (scripts/kit/template-status.mjs) puts a note "Bij een update" with the marker
// "eerst in een eigen PR" (docs/template-changelog.d/README.md) separately at the top under
// "Vóór de merge (eigen PR):" and the rest under "Na de merge:". Without a marked note the output stays as in
// template-status.test.ts (AC-6). Setup as there: a fixture template and app without network; the changelog on
// template/main gets its own notes here.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  CHANGELOG,
  STATUS_SCRIPT,
  TEMPLATE_RELEASES,
  bouwApp,
  bouwTemplate,
  changelogTekst,
  draai,
  git,
  maakSchim,
  ruimOp,
  schrijf,
  tijdelijkeMap,
  toestand,
} from './template-release-kit';
import type { Uitkomst } from './template-release-kit';

afterEach(ruimOp);

/** An app at `versie` with a template up to and including 0.4.0, with these notes per release on template/main. */
function appMetNotities(versie: string, notities: Record<string, string[]>): string {
  const basis = tijdelijkeMap('template-status-vooraf');
  const template = `${basis}/template`;
  mkdirSync(template);
  const shas = bouwTemplate(template, { totEnMet: '0.4.0' });
  const app = bouwApp({ template, shas, root: `${basis}/app`, versie });
  const releases = TEMPLATE_RELEASES.map((release) => ({ ...release, notities: notities[release.versie] ?? [] }));
  schrijf(template, { [CHANGELOG]: changelogTekst(releases.toReversed()) });
  git(template, 'commit', '-q', '-am', 'notes');
  git(app, 'fetch', '-q', '--no-tags', path.resolve(template), 'main:refs/remotes/template/main');
  return app;
}

/** Runs `template:status` with the git shim and checks that it fetched or wrote nothing. */
function status(root: string): Uitkomst {
  const schim = maakSchim();
  const voor = toestand(root);
  const uit = draai(STATUS_SCRIPT, [], { cwd: root, env: schim.env });
  expect(toestand(root)).toStrictEqual(voor);
  expect(schim.netwerkPogingen()).toStrictEqual([]);
  return uit;
}

const regels = (uit: Uitkomst): string[] => uit.uit.trimEnd().split('\n');
const VOORAF = 'Voeg eerst in een eigen PR SLEUTEL-0.3.0 toe aan .claude/gates.json.';

describe('lesson #808: template:status puts a note "eerst in een eigen PR" before the merge', () => {
  test('lesson #808: the marked note is at the top under "Before the merge (own PR):", the rest under "After the merge:"', () => {
    const app = appMetNotities('0.2.0', {
      '0.2.0': ['OLD-NOTE of 0.2.0.'],
      '0.3.0': ['Run NOTE-0.3.0.', VOORAF],
    });

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(0);
    expect(regels(uit).slice(2)).toStrictEqual([
      'Pending releases: 0.3.0, 0.4.0',
      '',
      'Before the merge (own PR):',
      'When updating to 0.3.0:',
      `- ${VOORAF}`,
      '',
      'After the merge:',
      'When updating to 0.3.0:',
      '- Run NOTE-0.3.0.',
      'When updating to 0.4.0: no notes.',
    ]);
  });

  test('lesson #808: the marker also counts with a capital and over a wrapped line; after the merge "no notes" stays', () => {
    const app = appMetNotities('0.2.0', { '0.4.0': ['Eerst in een eigen\n  PR: zet SLEUTEL-0.4.0.'] });

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(0);
    expect(regels(uit).slice(2)).toStrictEqual([
      'Pending releases: 0.3.0, 0.4.0',
      '',
      'Before the merge (own PR):',
      'When updating to 0.4.0:',
      '- Eerst in een eigen PR: zet SLEUTEL-0.4.0.',
      '',
      'After the merge:',
      'When updating to 0.3.0: no notes.',
      'When updating to 0.4.0: no notes.',
    ]);
  });

  test('lesson #808: without a marked note the output stays one list without the headings', () => {
    const app = appMetNotities('0.2.0', { '0.3.0': ['Run NOTE-0.3.0.'] });

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(0);
    expect(regels(uit).slice(2)).toStrictEqual([
      'Pending releases: 0.3.0, 0.4.0',
      '',
      'When updating to 0.3.0:',
      '- Run NOTE-0.3.0.',
      'When updating to 0.4.0: no notes.',
    ]);
  });
});
