import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { codeownersTekst } from '../../scripts/kit/codeowners.mjs';
import { STUB } from '../scripts/app-agentregels-kit';
import { NIEUW_ALTIJD_VRAGEN, nieuw } from './padtabel-kit';

// template-release/AC-1 (docs/template/specs/template-release.md): check-docs accepts a valid changelog fragment in
// docs/template-changelog.d/ and is red with `docs:changelog-fragment:<bestand>` and the reason for an invalid
// fragment.
// Temporary git repos, otherwise clean (the fixture has no other violation). `README.md` in the directory is not a
// fragment. The spec leaves the exact text of a reason open; the test checks the key word and that each reason is its
// own report.
const REPOSITORY = 'acme/template';
const MAP = 'docs/template-changelog.d';
const SLEUTEL = 'docs:changelog-fragment:';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function schrijf(root: string, bestanden: Record<string, string>) {
  for (const [file, content] of Object.entries(bestanden)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
}

/** A temporary git repo; `template: true` sets `onderhoud.repository` in `.claude/gates.json` (the template itself). */
function repo(opzet: { template: boolean; fragmenten: Record<string, string> }): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-changelog-fragment-'));
  dirs.push(root);
  const gates = {
    ...nieuw(),
    template: { repository: REPOSITORY },
    ...(opzet.template ? { onderhoud: { repository: REPOSITORY } } : {}),
  };
  schrijf(root, {
    'package.json': JSON.stringify({ scripts: {} }),
    '.github/CODEOWNERS': codeownersTekst(gates, 'eigenaar'),
    '.claude/settings.json': JSON.stringify({
      permissions: { ask: NIEUW_ALTIJD_VRAGEN.map((glob) => `Edit(${glob})`) },
    }),
    '.claude/gates.json': JSON.stringify(gates),
    ...(opzet.template ? { 'docs/app.md': STUB } : {}),
    ...Object.fromEntries(Object.entries(opzet.fragmenten).map(([naam, tekst]) => [`${MAP}/${naam}`, tekst])),
  });
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

/** The reports about fragments; any other violation in the fixture is itself an error. */
async function fragmentMeldingen(opzet: {
  template: boolean;
  fragmenten: Record<string, string>;
}): Promise<{ key: string; message: string }[]> {
  const alle = await docsViolations(repo(opzet));
  expect(alle.filter(({ key }) => !key.startsWith(SLEUTEL))).toStrictEqual([]);
  return alle.map(({ key, message }) => ({ key, message }));
}

const fragment = (soort: string, rest: string): string => `---\nsoort: ${soort}\n---\n\n${rest}`;
const GELDIG = fragment('toegevoegd', '- A change, with spec and path.\n');
const MET_UPDATE = fragment('gewijzigd', '- A change.\n\n### Bij een update\n\n- Do this in the app.\n');

describe('template-release/AC-1: a valid fragment is green', () => {
  test.each(['toegevoegd', 'gewijzigd', 'opgelost', 'verwijderd', 'documentatie'])(
    'template-release/AC-1: kind %s',
    async (soort) => {
      const meldingen = await fragmentMeldingen({
        template: false,
        fragmenten: { 'docs-spec-template-release.md': fragment(soort, '- A change.\n') },
      });

      expect(meldingen).toStrictEqual([]);
    },
  );

  test('template-release/AC-1: a fragment with "### Bij een update" and a list item below it, in the template and in an app', async () => {
    const fragmenten = { 'chore-template-release-0-3-0.md': MET_UPDATE, 'docs-spec-template-release-2.md': GELDIG };

    expect(await fragmentMeldingen({ template: true, fragmenten })).toStrictEqual([]);
    expect(await fragmentMeldingen({ template: false, fragmenten })).toStrictEqual([]);
  });

  test('template-release/AC-1: README.md in the directory is not checked as a fragment', async () => {
    const meldingen = await fragmentMeldingen({
      template: false,
      fragmenten: {
        'README.md': '# Fragments\n\nNo front matter and no kind; this is an explanation.\n',
        'one.md': GELDIG,
      },
    });

    expect(meldingen).toStrictEqual([]);
  });
});

describe('template-release/AC-1: an invalid fragment is red with docs:changelog-fragment:<bestand> and the reason', () => {
  test.each([
    { naam: 'without a kind (no front matter)', bestand: 'bare.md', tekst: '- A change.\n', reden: /kind/ },
    {
      naam: 'with an unknown kind',
      bestand: 'unknown.md',
      tekst: fragment('new', '- A change.\n'),
      reden: /kind/,
    },
    {
      naam: 'with an empty kind',
      bestand: 'empty-kind.md',
      tekst: '---\nsoort:\n---\n\n- A change.\n',
      reden: /kind/,
    },
    {
      naam: 'without a list item',
      bestand: 'without-list.md',
      tekst: fragment('opgelost', 'Only a paragraph.\n'),
      reden: /list item/,
    },
    {
      naam: 'without any content',
      bestand: 'without-content.md',
      tekst: '---\nsoort: opgelost\n---\n',
      reden: /list item/,
    },
    {
      naam: 'with a ### heading other than "Bij een update"',
      bestand: 'other-heading.md',
      tekst: fragment('toegevoegd', '- A change.\n\n### Added\n\n- One more.\n'),
      reden: /heading/,
    },
    {
      naam: 'with a ## heading',
      bestand: 'large-heading.md',
      tekst: fragment('toegevoegd', '## A heading\n\n- A change.\n'),
      reden: /heading/,
    },
    {
      naam: 'with "### Bij een update" without a list item',
      bestand: 'update-empty.md',
      tekst: fragment('toegevoegd', '- A change.\n\n### Bij een update\n\nNo list.\n'),
      reden: /Bij een update/,
    },
    {
      naam: 'with "### Bij een update" as the last line',
      bestand: 'update-end.md',
      tekst: fragment('toegevoegd', '- A change.\n\n### Bij een update\n'),
      reden: /Bij een update/,
    },
    { naam: 'with capitals in the file name', bestand: 'Capital.md', tekst: GELDIG, reden: /name/i },
    { naam: 'with an underscore in the file name', bestand: 'with_underscore.md', tekst: GELDIG, reden: /name/i },
    { naam: 'with a file name that starts with a dash', bestand: '-dash.md', tekst: GELDIG, reden: /name/i },
    { naam: 'with a dot in the file name', bestand: 'a.b.md', tekst: GELDIG, reden: /name/i },
  ])('template-release/AC-1: $naam', async ({ bestand, tekst, reden }) => {
    const meldingen = await fragmentMeldingen({ template: false, fragmenten: { [bestand]: tekst } });

    expect(meldingen).toHaveLength(1);
    expect(meldingen[0]?.key.startsWith(SLEUTEL)).toBe(true);
    expect(meldingen[0]?.key.endsWith(bestand)).toBe(true);
    expect(meldingen[0]?.message).toMatch(reden);
  });

  test('template-release/AC-1: each invalid fragment gives its own report beside the valid one', async () => {
    const meldingen = await fragmentMeldingen({
      template: true,
      fragmenten: {
        'good.md': GELDIG,
        'wrong-one.md': fragment('new', '- A change.\n'),
        'wrong-two.md': fragment('opgelost', 'No list.\n'),
      },
    });

    expect(meldingen.map(({ key }) => key.slice(key.lastIndexOf(':') + 1)).toSorted()).toStrictEqual([
      'wrong-one.md',
      'wrong-two.md',
    ]);
  });
});
