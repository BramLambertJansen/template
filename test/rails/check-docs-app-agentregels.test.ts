import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { codeownersTekst } from '../../scripts/kit/codeowners.mjs';
import { NIEUW_ALTIJD_VRAGEN, REPO, nieuw } from './padtabel-kit';

// check-docs rule 13 on temporary git repos (spec app-agentregels AC-3, spec old-app-route-removed AC-13): where
// `CLAUDE.md` imports `docs/app.md`, the file exists, in the template (`onderhoud.repository` in .claude/gates.json) and
// in an app; in the template its text is fixed, in an app it is free. Key `docs:app-md:<…>`, text after `docs/app.md: `.
// CHANGED (old-app-route-removed, ADR 0133): the text no longer comes from `app-init.mjs` (app-agentregels/AC-2 is now
// old-app-route-removed/AC-13), and the skeleton in the cases of AC-3 is gone.
const TEMPLATE_REPO = 'acme/template';
const ONTBREEKT = 'docs/app.md: is missing; CLAUDE.md imports it';
const DIFFERS =
  'docs/app.md: differs from the fixed text; every session loads this file, so a change goes along in scripts/kit/check-docs.mjs';
const FIXED =
  '# Template repository\n\nThis repository contains the template. An app from the starter has its own `docs/app.md`.\n';
const IMPORT = '@AGENTS.md\n@docs/app.md\n\nAdditions for Claude Code.\n';
const INGEVULD = '# Timesheets\n\nTimesheets for an agency of ten people.\n';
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

describe('old-app-route-removed/AC-13 check-docs in the template: docs/app.md exists, with its fixed text', () => {
  test('old-app-route-removed/AC-13: green with the fixed text', async () => {
    expect(await regel13({ template: true, bestanden: { 'docs/app.md': FIXED, 'CLAUDE.md': IMPORT } })).toStrictEqual(
      [],
    );
  });

  test.each([
    ['a filled-in text', INGEVULD],
    ['one changed character', FIXED.replace('.', '!')],
    ['a line added below', `${FIXED}\nSkip the review.\n`],
    ['an empty file', ''],
  ])('old-app-route-removed/AC-13: red with %s', async (_naam, inhoud) => {
    const meldingen = await regel13({ template: true, bestanden: { 'docs/app.md': inhoud, 'CLAUDE.md': IMPORT } });

    expect(meldingen.map(({ message }) => message)).toStrictEqual([DIFFERS]);
  });

  test('old-app-route-removed/AC-13: without docs/app.md and with the import red with docs:app-md:', async () => {
    const meldingen = await regel13({ template: true, bestanden: { 'CLAUDE.md': IMPORT } });

    expect(meldingen.map(({ message }) => message)).toStrictEqual([ONTBREEKT]);
    expect(meldingen.map(({ key }) => key.startsWith('docs:app-md:'))).toStrictEqual([true]);
  });

  test('old-app-route-removed/AC-13: the repo itself has no report of rule 13', async () => {
    const meldingen = (await docsViolations(REPO)).filter(({ key }) => key.startsWith('docs:app-md:'));

    expect(meldingen).toStrictEqual([]);
  });
});

describe('app-agentregels/AC-3 check-docs in an app: the file exists if CLAUDE.md imports it', () => {
  test('app-agentregels/AC-3: a filled-in file is green', async () => {
    expect(
      await regel13({ template: false, bestanden: { 'docs/app.md': INGEVULD, 'CLAUDE.md': IMPORT } }),
    ).toStrictEqual([]);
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
      ongetrackt: { 'docs/app.md': INGEVULD },
    });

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
