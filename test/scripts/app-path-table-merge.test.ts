import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { pathLevel } from '../../rails/hooks/lib/path-table.mjs';
import { codeownersText } from '../../scripts/kit/codeowners.mjs';
import { APP_PAYMENTS, loadLoadConfig, loadCombined } from '../rails/app-path-table-kit.ts';
import { object } from '../rails/path-table-kit.ts';
import { MAINTENANCE_LINE, run, gatesText, git, copyKit, newDir, write } from './app-path-table-fixture.ts';

// app-padtabel/AC-12: an app starts with its own gates.json (`goedkeurders` changed, `onderhoud` gone) and has its own
// `.claude/gates.app.json`. The template adds a row to `.claude/gates.json` and the app runs `git merge template/main`:
// no conflict in gates.json, both rows apply.
// CODEOWNERS can conflict; the repair is generating it again (docs/nieuwe-app.md).
const dirs: string[] = [];
const APP_OWNER = 'appowner';
const TEMPLATE_ROW = '"deploy/**": { "schrijven": "gate" }';

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const read = (dir: string, rel: string) => readFileSync(path.join(dir, rel), 'utf8');
const json = (text: string): Record<string, unknown> => object(JSON.parse(text));

/** The edits of an app on gates.json: the onderhoud line gone and the owner's handle in one place. */
function asApp(text: string): string {
  expect(text).toContain(MAINTENANCE_LINE);
  return text
    .replace(MAINTENANCE_LINE, '')
    .replace(/"goedkeurders"\s*:\s*\[[^\]]*\]/, `"goedkeurders": ["${APP_OWNER}"]`);
}

/** CODEOWNERS for a gates text, with the rows from an app text added (independent of `combined`). */
function codeowners(gates: string, app: string | null, owner: string): string {
  const raw = json(gates);
  const rows = app === null ? {} : object(json(app)['paden']);
  return codeownersText({ ...raw, paden: { ...object(raw['paden']), ...rows } }, owner);
}

interface Combination {
  app: string;
  merge: { status: number | null; stderr: string; stdout: string };
  unmerged: string[];
}

/** Template (commit 1 and 2) and app (init, app row), then `git merge template/main` in the app. */
function build(): Combination {
  const template = newDir('app-padtabel-template-', dirs);
  const base = gatesText();
  git(template, 'init', '-q', '-b', 'main');
  copyKit(template);
  write(template, { '.claude/gates.json': base, '.github/CODEOWNERS': codeowners(base, null, 'bramlambertjansen') });
  git(template, 'add', '-A');
  git(template, 'commit', '-q', '-m', 'template: base');

  const app = path.join(newDir('app-padtabel-app-', dirs), 'app');
  git(template, 'clone', '-q', '-o', 'template', template, app);
  const init = asApp(base);
  write(app, { '.claude/gates.json': init, '.github/CODEOWNERS': codeowners(init, null, APP_OWNER) });
  git(app, 'commit', '-q', '-am', 'chore: start the app');
  const appText = `${JSON.stringify(APP_PAYMENTS, null, 2)}\n`;
  write(app, { '.claude/gates.app.json': appText, '.github/CODEOWNERS': codeowners(init, appText, APP_OWNER) });
  git(app, 'add', '-A');
  git(app, 'commit', '-q', '-m', 'feat: payments protected path');

  const newBase = gatesText(TEMPLATE_ROW);
  write(template, {
    '.claude/gates.json': newBase,
    '.github/CODEOWNERS': codeowners(newBase, null, 'bramlambertjansen'),
  });
  git(template, 'commit', '-q', '-am', 'template: row for deploy/**');
  git(app, 'fetch', '-q', 'template');
  const merge = run(app, ['git', 'merge', '--no-edit', 'template/main']);
  const unmerged = git(app, 'diff', '--name-only', '--diff-filter=U').split('\n').filter(Boolean);
  return { app, merge, unmerged };
}

describe('app-padtabel/AC-12 a template update in an app with an app file', () => {
  test('app-padtabel/AC-12: .claude/gates.json gives no conflict; only CODEOWNERS may conflict', () => {
    const { app, unmerged } = build();
    const gates = read(app, '.claude/gates.json');

    expect(unmerged.filter((file) => file !== '.github/CODEOWNERS')).toEqual([]);
    expect(gates.split('\n').filter((line) => /^(?:<<<<<<<|>>>>>>>)/.test(line))).toEqual([]);
    // The template row has come in and the changes of the app have stayed.
    expect(gates).toContain(TEMPLATE_ROW);
    expect(gates).toContain(`"goedkeurders": ["${APP_OWNER}"]`);
    expect(gates).not.toContain('"onderhoud"');
    expect(read(app, '.claude/gates.app.json')).toContain('payments/**');
  });

  test('app-padtabel/AC-12: the new template row and the app row both apply (pathLevel on the merged object)', async () => {
    const { app } = build();
    const together = (await loadCombined())(
      json(read(app, '.claude/gates.json')),
      json(read(app, '.claude/gates.app.json')),
    );

    expect(pathLevel('deploy/x.ts', together)).toMatchObject({ schrijven: 'gate' });
    expect(pathLevel('payments/x.ts', together)).toMatchObject({ schrijven: 'voorReview', besluit: 'besluit-pr' });
    // A template update without the app row does not solve payments: without merging, payments/x.ts is free.
    expect(pathLevel('payments/x.ts', json(read(app, '.claude/gates.json'))).schrijven).toBe('vrij');
  });

  test('app-padtabel/AC-12: the role gate reads both: loadConfig(gates, app) has deploy/** and payments/** as gate', async () => {
    const { app } = build();
    const config = (await loadLoadConfig())(read(app, '.claude/gates.json'), read(app, '.claude/gates.app.json'));

    expect(config.gates).toEqual(expect.arrayContaining(['deploy/**', 'payments/**']));
    expect(config.voorReview).toContain('payments/**');
    expect(config.kritiek).toContain('payments/**');
  });

  test('app-padtabel/AC-12: the repair is generating CODEOWNERS again: the CLI gives the derivation from both files', () => {
    const { app } = build();

    const out = run(app, [process.execPath, 'scripts/kit/codeowners.mjs', '--schrijf']);

    expect(out.status).toBe(0);
    const expected = codeowners(read(app, '.claude/gates.json'), read(app, '.claude/gates.app.json'), APP_OWNER);
    expect(read(app, '.github/CODEOWNERS')).toBe(expected);
    expect(expected.split('\n').some((line) => /^\/payments\/\s+@appowner$/.test(line))).toBe(true);
    expect(expected.split('\n').some((line) => /^\/deploy\/\s+@appowner$/.test(line))).toBe(true);
  });
});
