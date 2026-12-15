import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { APP_STUB } from '../../scripts/kit/app-init.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { codeownersTekst } from '../../scripts/kit/codeowners.mjs';
import { IN_TE_VULLEN, STUB, skelet } from '../scripts/app-agentregels-kit';
import { NIEUW_ALTIJD_VRAGEN, REPO, nieuw } from './padtabel-kit';

// app-agentregels/AC-2 and AC-3 (docs/template/specs/app-agentregels.md): check-docs rule 13 on temporary git repos. In
// the template (`onderhoud.repository` in .claude/gates.json) `docs/app.md` is byte-equal to the stub; everywhere the
// file exists if `CLAUDE.md` imports it. Key `docs:app-md:<…>`, text after `docs/app.md: `.
const TEMPLATE_REPO = 'acme/template';
const AFWIJKING =
  'docs/app.md: differs from the stub; the template does not change this file (an app rewrites it, spec app-agentregels)';
const ONTBREEKT = 'docs/app.md: is missing; CLAUDE.md imports it';
const IMPORT = '@AGENTS.md\n@docs/app.md\n\nAdditions for Claude Code.\n';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Opzet {
  /** `true`: gates.json has `onderhoud.repository` (the template itself). */
  template: boolean;
  bestanden: Record<string, string>;
  /** Files that are in the worktree but not tracked. */
  ongetrackt?: Record<string, string>;
}

function schrijf(root: string, bestanden: Record<string, string>) {
  for (const [file, content] of Object.entries(bestanden)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
}

function repo({ template, bestanden, ongetrackt = {} }: Opzet): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-app-agentregels-'));
  dirs.push(root);
  const gates = {
    ...nieuw(),
    template: { repository: TEMPLATE_REPO },
    ...(template ? { onderhoud: { repository: TEMPLATE_REPO } } : {}),
  };
  schrijf(root, {
    'package.json': JSON.stringify({ scripts: {} }),
    '.github/CODEOWNERS': codeownersTekst(gates, 'eigenaar'),
    '.claude/settings.json': JSON.stringify({
      permissions: { ask: NIEUW_ALTIJD_VRAGEN.map((glob) => `Edit(${glob})`) },
    }),
    '.claude/gates.json': JSON.stringify(gates),
    ...bestanden,
  });
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  schrijf(root, ongetrackt);
  return root;
}

/** The reports of rule 13, and all keys (a fixture is meant to be clean otherwise). */
async function regel13(opzet: Opzet): Promise<{ key: string; message: string }[]> {
  const alle = await docsViolations(repo(opzet));
  expect(alle.filter(({ key }) => !key.startsWith('docs:app-md:'))).toStrictEqual([]);
  return alle.map(({ key, message }) => ({ key, message }));
}

describe('app-agentregels/AC-2 check-docs in the template: docs/app.md is the stub', () => {
  test('app-agentregels/AC-2: green with the stub, with and without the import in CLAUDE.md', async () => {
    expect(await regel13({ template: true, bestanden: { 'docs/app.md': STUB } })).toStrictEqual([]);
    expect(await regel13({ template: true, bestanden: { 'docs/app.md': STUB, 'CLAUDE.md': IMPORT } })).toStrictEqual(
      [],
    );
  });

  test.each([
    ['one character changed', STUB.replace('Template repository', 'Template Repository')],
    ['one character added at the end', `${STUB}\n`],
    ['the final newline removed', STUB.trimEnd()],
    ['the skeleton of an app', skelet('Timesheets')],
  ])('app-agentregels/AC-2: %s is red with "differs from the stub"', async (_naam, inhoud) => {
    const meldingen = await regel13({ template: true, bestanden: { 'docs/app.md': inhoud } });

    expect(meldingen.map(({ message }) => message)).toStrictEqual([AFWIJKING]);
    expect(meldingen.map(({ key }) => key.startsWith('docs:app-md:'))).toStrictEqual([true]);
  });

  test('app-agentregels/AC-2: APP_STUB from scripts/kit/app-init.mjs is exactly the stub from the spec', () => {
    expect(APP_STUB).toBe(STUB);
  });

  test('app-agentregels/AC-2: docs/app.md in the repo itself is byte-equal to APP_STUB (in the template)', () => {
    const gates: unknown = JSON.parse(readFileSync(path.join(REPO, '.claude/gates.json'), 'utf8'));
    const inTemplate = typeof gates === 'object' && gates !== null && 'onderhoud' in gates;
    const bestand = (() => {
      try {
        return readFileSync(path.join(REPO, 'docs/app.md'));
      } catch {
        return null;
      }
    })();

    expect(bestand).not.toBeNull();
    // In an app the file has been rewritten (check:new-resource runs this test after app:init); the stub does not apply
    // there.
    if (inTemplate) expect(bestand?.equals(Buffer.from(APP_STUB))).toBe(true);
  });

  test('app-agentregels/AC-2: the repo itself has no report of rule 13', async () => {
    const meldingen = (await docsViolations(REPO)).filter(({ key }) => key.startsWith('docs:app-md:'));

    expect(meldingen).toStrictEqual([]);
  });
});

describe('app-agentregels/AC-3 check-docs in an app: the file exists if CLAUDE.md imports it', () => {
  test('app-agentregels/AC-3: the skeleton of app:init is green', async () => {
    const bestanden = { 'docs/app.md': skelet('Timesheets'), 'CLAUDE.md': IMPORT };

    expect(await regel13({ template: false, bestanden })).toStrictEqual([]);
  });

  test('app-agentregels/AC-3: a filled-in file is green', async () => {
    const ingevuld = skelet('Timesheets').replace(IN_TE_VULLEN, 'Timesheets for an agency of ten people.');
    expect(ingevuld).not.toBe(skelet('Timesheets'));

    expect(
      await regel13({ template: false, bestanden: { 'docs/app.md': ingevuld, 'CLAUDE.md': IMPORT } }),
    ).toStrictEqual([]);
  });

  test('app-agentregels/AC-3: the stub of the template is green in an app too (existing app before the skeleton)', async () => {
    expect(await regel13({ template: false, bestanden: { 'docs/app.md': STUB, 'CLAUDE.md': IMPORT } })).toStrictEqual(
      [],
    );
  });

  test('app-agentregels/AC-3: without docs/app.md and with @docs/app.md in CLAUDE.md red with "is missing"', async () => {
    const meldingen = await regel13({ template: false, bestanden: { 'CLAUDE.md': IMPORT } });

    expect(meldingen.map(({ message }) => message)).toStrictEqual([ONTBREEKT]);
    expect(meldingen.map(({ key }) => key.startsWith('docs:app-md:'))).toStrictEqual([true]);
  });

  test('app-agentregels/AC-3: a file that is present but not tracked counts as missing', async () => {
    const meldingen = await regel13({
      template: false,
      bestanden: { 'CLAUDE.md': IMPORT },
      ongetrackt: { 'docs/app.md': skelet('Timesheets') },
    });

    expect(meldingen.map(({ message }) => message)).toStrictEqual([ONTBREEKT]);
  });

  test('app-agentregels/AC-3: "is missing" applies everywhere, in the template too', async () => {
    const meldingen = await regel13({ template: true, bestanden: { 'CLAUDE.md': IMPORT } });

    expect(meldingen.map(({ message }) => message)).toStrictEqual([ONTBREEKT]);
  });

  test.each([
    ['without CLAUDE.md', {}],
    ['with a CLAUDE.md without the import', { 'CLAUDE.md': '@AGENTS.md\n\nAdditions.\n' }],
    ['with the import only in a code block', { 'CLAUDE.md': '@AGENTS.md\n\n```\n@docs/app.md\n```\n' }],
    [
      'with the path only in the middle of a sentence',
      { 'CLAUDE.md': '@AGENTS.md\n\nSee @docs/app.md for the app.\n' },
    ],
  ])('app-agentregels/AC-3: without docs/app.md and %s green', async (_naam, bestanden) => {
    expect(await regel13({ template: false, bestanden })).toStrictEqual([]);
  });
});
