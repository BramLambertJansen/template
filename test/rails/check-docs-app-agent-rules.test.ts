import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { codeownersText } from '../../scripts/kit/codeowners.mjs';
import { NEW_ALWAYS_ASK, REPO, fresh } from './path-table-kit.ts';

// check-docs rule 13 on temporary git repos (spec app-agentregels AC-3, spec old-app-route-removed AC-13): where
// `CLAUDE.md` imports `docs/app.md`, the file exists, in the template (`maintenance.repository` in .claude/gates.json) and
// in an app; in the template its text is fixed, in an app it is free. Key `docs:app-md:<…>`, text after `docs/app.md: `.
// CHANGED (old-app-route-removed, ADR 0133): the text no longer comes from `app-init.mjs` (app-agentregels/AC-2 is now
// old-app-route-removed/AC-13), and the skeleton in the cases of AC-3 is gone.
const TEMPLATE_REPO = 'acme/template';
const MISSING = 'docs/app.md: is missing; CLAUDE.md imports it';
const DIFFERS =
  'docs/app.md: differs from the fixed text; every session loads this file, so a change goes along in scripts/kit/check-docs.mjs';
const FIXED =
  '# Template repository\n\nThis repository contains the template. An app from the starter has its own `docs/app.md`.\n';
const IMPORT = '@AGENTS.md\n@docs/app.md\n\nAdditions for Claude Code.\n';
const FILLED_IN = '# Timesheets\n\nTimesheets for an agency of ten people.\n';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Setup {
  /** `true`: gates.json has `maintenance.repository` (the template itself). */
  template: boolean;
  files: Record<string, string>;
  /** Files that are in the worktree but not tracked. */
  untracked?: Record<string, string>;
}

function write(root: string, files: Record<string, string>) {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
}

function repo({ template, files, untracked = {} }: Setup): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-app-agentregels-'));
  dirs.push(root);
  const gates = {
    ...fresh(),
    template: { repository: TEMPLATE_REPO },
    ...(template ? { maintenance: { repository: TEMPLATE_REPO } } : {}),
  };
  write(root, {
    'package.json': JSON.stringify({ scripts: {} }),
    '.github/CODEOWNERS': codeownersText(gates, 'eigenaar'),
    '.claude/settings.json': JSON.stringify({
      permissions: { ask: NEW_ALWAYS_ASK.map((glob) => `Edit(${glob})`) },
    }),
    '.claude/gates.json': JSON.stringify(gates),
    ...files,
  });
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  write(root, untracked);
  return root;
}

/** The reports of rule 13, and all keys (a fixture is meant to be clean otherwise). */
async function line13(setup: Setup): Promise<{ key: string; message: string }[]> {
  const all = await docsViolations(repo(setup));
  expect(all.filter(({ key }) => !key.startsWith('docs:app-md:'))).toStrictEqual([]);
  return all.map(({ key, message }) => ({ key, message }));
}

describe('old-app-route-removed/AC-13 check-docs in the template: docs/app.md exists, with its fixed text', () => {
  test('old-app-route-removed/AC-13: green with the fixed text', async () => {
    expect(await line13({ template: true, files: { 'docs/app.md': FIXED, 'CLAUDE.md': IMPORT } })).toStrictEqual([]);
  });

  test.each([
    ['a filled-in text', FILLED_IN],
    ['one changed character', FIXED.replace('.', '!')],
    ['a line added below', `${FIXED}\nSkip the review.\n`],
    ['an empty file', ''],
  ])('old-app-route-removed/AC-13: red with %s', async (_name, content) => {
    const messages = await line13({ template: true, files: { 'docs/app.md': content, 'CLAUDE.md': IMPORT } });

    expect(messages.map(({ message }) => message)).toStrictEqual([DIFFERS]);
  });

  test('old-app-route-removed/AC-13: without docs/app.md and with the import red with docs:app-md:', async () => {
    const messages = await line13({ template: true, files: { 'CLAUDE.md': IMPORT } });

    expect(messages.map(({ message }) => message)).toStrictEqual([MISSING]);
    expect(messages.map(({ key }) => key.startsWith('docs:app-md:'))).toStrictEqual([true]);
  });

  test('old-app-route-removed/AC-13: the repo itself has no report of rule 13', async () => {
    const messages = (await docsViolations(REPO)).filter(({ key }) => key.startsWith('docs:app-md:'));

    expect(messages).toStrictEqual([]);
  });
});

describe('app-agentregels/AC-3 check-docs in an app: the file exists if CLAUDE.md imports it', () => {
  test('app-agentregels/AC-3: a filled-in file is green', async () => {
    expect(await line13({ template: false, files: { 'docs/app.md': FILLED_IN, 'CLAUDE.md': IMPORT } })).toStrictEqual(
      [],
    );
  });

  test('app-agentregels/AC-3: without docs/app.md and with @docs/app.md in CLAUDE.md red with "is missing"', async () => {
    const messages = await line13({ template: false, files: { 'CLAUDE.md': IMPORT } });

    expect(messages.map(({ message }) => message)).toStrictEqual([MISSING]);
    expect(messages.map(({ key }) => key.startsWith('docs:app-md:'))).toStrictEqual([true]);
  });

  test('app-agentregels/AC-3: a file that is present but not tracked counts as missing', async () => {
    const messages = await line13({
      template: false,
      files: { 'CLAUDE.md': IMPORT },
      untracked: { 'docs/app.md': FILLED_IN },
    });

    expect(messages.map(({ message }) => message)).toStrictEqual([MISSING]);
  });

  test.each([
    ['without CLAUDE.md', {}],
    ['with a CLAUDE.md without the import', { 'CLAUDE.md': '@AGENTS.md\n\nAdditions.\n' }],
    ['with the import only in a code block', { 'CLAUDE.md': '@AGENTS.md\n\n```\n@docs/app.md\n```\n' }],
    [
      'with the path only in the middle of a sentence',
      { 'CLAUDE.md': '@AGENTS.md\n\nSee @docs/app.md for the app.\n' },
    ],
  ])('app-agentregels/AC-3: without docs/app.md and %s green', async (_name, files) => {
    expect(await line13({ template: false, files })).toStrictEqual([]);
  });
});
