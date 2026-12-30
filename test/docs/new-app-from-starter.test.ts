// The guide for a new app follows the starter (plan D46). Not its wording: the files, commands and texts it names must exist
// in the starter that `starter-assemble` makes, so that a change of the starter that breaks the guide is red here.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { expectAbsent } from '../support/absence.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');
const start = read('START-NEW-APP.md');
const playbook = read('docs/new-app.md');
const flat = (text: string): string => text.replace(/\s+/g, ' ');

/** The section from a heading up to the next heading of the same or a higher level. */
function section(heading: string): string {
  const level = /^#+/.exec(heading)?.[0].length ?? 1;
  const lines = playbook.split('\n');
  const begin = lines.indexOf(heading);
  expect(begin, heading).toBeGreaterThan(-1);
  const rest = lines.slice(begin + 1);
  const end = rest.findIndex((line) => new RegExp(`^#{1,${String(level)}} `).test(line));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

/** A file as the starter has it: its own version under starter/, else the one of the template. */
function starterText(file: string): string {
  const own = file.startsWith('.') ? `starter/${file.slice(1)}` : `starter/${file}`;
  try {
    return read(own);
  } catch {
    return read(file);
  }
}

test('the start guide and the playbook make the app from the starter and use no step of the old route', () => {
  expect(playbook).toContain('gh repo create <owner>/<slug> --<zichtbaarheid> --template BramLambertJansen/app-starter --clone');
  expect(start).toContain('Start een nieuwe app vanuit BramLambertJansen/app-starter.');
  const old = /app:init|app-init|doctor\.sh|doctor-(?:full|machine)|bootstrap\.json|github-ruleset\.sh|check-core|gate:fast|merge commit|merge-commit(?!=false)|-s ours|template\/main(?!\/)/g;
  for (const text of [start, playbook]) expect(text.match(old) ?? []).toStrictEqual([]);
  for (const text of [start, playbook])
    expectAbsent(text, /new-app\.mjs (?:koppel|connect|repo-instellingen|repo-settings)\b/, {
      recognizes: ['new-app.mjs koppel --dry-run', 'new-app.mjs connect', 'new-app.mjs repo-settings --repo a/b'],
      allows: ['new-app.mjs ports --env', 'new-app.mjs preflight'],
    });
});

test('every app file and every pnpm command that the playbook names exists in the assembled starter', () => {
  if (!inTemplate(ROOT)) return;
  const files = [...plan(ROOT).classes.keys()];
  // Links and raw URLs point at the template; a code span or a command is about the app.
  const text = playbook.replace(/\]\([^)]*\)/g, ']').replace(/https:\/\/\S+/g, '');
  const named = new Set(
    [
      ...text.matchAll(
        /(?<![\w/~.-])(?:(?:scripts|docs|src|db|\.github|\.claude|\.kit)\/[\w./-]*[\w/]|AGENTS\.md|CLAUDE\.md|compose\.yaml|mise\.toml|lefthook\.yml|package\.json|\.env\.example)/g,
      ),
    ].map(([file]) => file),
  );
  // This guide itself; the birth card is written when a release is assembled (app-knows-its-kit).
  for (const file of ['docs/new-app.md', '.kit/owned.json']) named.delete(file);
  expect(named.size).toBeGreaterThan(12);
  const absent = [...named].filter((file) => !files.some((known) => known === file || known.startsWith(`${file.replace(/\/$/, '')}/`)));
  expect(absent).toStrictEqual([]);

  const scripts: unknown = JSON.parse(starterText('package.json'));
  const known = typeof scripts === 'object' && scripts !== null && 'scripts' in scripts ? Object.keys(scripts.scripts ?? {}) : [];
  const commands = new Set([...text.matchAll(/\bpnpm ([a-z][\w:-]*)/g)].map(([, name = '']) => name));
  // `starter:release` runs in the template; install and exec are pnpm itself.
  for (const name of ['starter:release', 'install', 'exec']) commands.delete(name);
  expect(commands.size).toBeGreaterThan(1);
  expect([...commands].filter((name) => !known.includes(name))).toStrictEqual([]);
});

// The agent follows a copy in ~/setup, next to two other files: a relative link in a step leads nowhere.
test('a step of the playbook needs no file that only the template holds', () => {
  const steps = playbook.slice(playbook.indexOf('\n## Phase 1 '), playbook.indexOf('\n## After the setup'));
  expect(steps.length).toBeGreaterThan(10_000);
  const targets = [...steps.matchAll(/\]\(([^)\s]+)\)/g)].map(([, target = '']) => target);
  expect(targets.length).toBeGreaterThan(0);
  expect(targets.filter((target) => !/^(?:https:|#)/.test(target))).toStrictEqual([]);
  // An app has no LICENSE of the template, so only the template can check the files behind the two addresses.
  if (!inTemplate(ROOT)) return;
  for (const file of ['LICENSE', 'docs/app-reference.md']) {
    expect(steps).toContain(`https://raw.githubusercontent.com/BramLambertJansen/template/main/${file}`);
    expect(read(file)).not.toBe('');
  }
  expect(read('docs/app-reference.md')).toContain('\n## Local accounts\n');
});

test('every text that the playbook lets the agent replace stands in the assembled starter', () => {
  if (!inTemplate(ROOT)) return;
  const phase = section('## Phase 5 — Making the app yours (local, no push yet)');
  const texts: [string, string][] = [
    ['src/shared/app.ts', "'App-template'"],
    ['src/web/index.html', '<title>App-template</title>'],
    ['docs/app.md', 'To fill in at the start: purpose and users in one paragraph.'],
    ['.github/CODEOWNERS', '@OWNER'],
  ];
  for (const [file, text] of texts) {
    const row = phase.split('\n').find((line) => line.startsWith(`| \`${file}\` |`)) ?? '';
    expect(row, file).toContain(text);
    expect(starterText(file), file).toContain(text);
  }
});

test('the first push comes before the ruleset and the ruleset before the bootstrap, in the form without pnpm', () => {
  const at = (text: string): number => playbook.indexOf(text);
  const push = at('cd ~/code/<slug> && git push origin main');
  const ruleset = at('~/.local/bin/mise exec node -- node scripts/github-ruleset.mjs <owner>/<slug>');
  const bootstrap = at('cd ~/code/<slug> && scripts/bootstrap.sh');
  expect(push).toBeGreaterThan(-1);
  expect(ruleset).toBeGreaterThan(push);
  expect(bootstrap).toBeGreaterThan(ruleset);
  expect(playbook).not.toContain('pnpm github:ruleset');
});

test('the playbook sets the same workflow and Actions rights as the setup script did, and squash as the only merge method', () => {
  const settings = section('### 6.2 Repo settings') + section('### 6.3 Ruleset on `main` (owner step)');
  for (const text of [
    '--enable-squash-merge ',
    '--enable-merge-commit=false',
    '--enable-rebase-merge=false',
    '--enable-auto-merge=false',
    '--delete-branch-on-merge',
    'default_workflow_permissions=read',
    'can_approve_pull_request_reviews=false',
    'enabled=true',
    'allowed_actions=all',
    'sha_pinning_required=true',
  ])
    expect(settings, text).toContain(text);
});

test('a private repo without a paid plan goes to the owner before the repo exists, and missing CodeQL does not stop the setup', () => {
  const login = flat(section('### 4.1 Logging in'));
  expect(login).toContain('**Private visibility (before 4.3).**');
  expect(login).toContain('put the choice through the question prompt');
  expect(login).toContain('`pnpm pr:merge` refuses every merge');
  expect(login).toContain('CodeQL is off in the starter and not required: its absence stops nothing');
});

test('after the ruleset the playbook checks that it is active, that CODEOWNERS has no errors, and reads the settings back', () => {
  const step = section('### 6.3 Ruleset on `main` (owner step)');
  const script = step.indexOf('node scripts/github-ruleset.mjs');
  for (const text of ['holds only rules that are active', 'rules/branches/main --jq', 'repos/<owner>/<slug>/codeowners/errors', '^(allow|delete)_', '`allow_squash_merge` and `delete_branch_on_merge` true', 'actions/permissions\n', 'actions/permissions/workflow'])
    expect(step.indexOf(text), text).toBeGreaterThan(script);
});

// Spec kit-update-apply, "Docs, 2b": the route exists, so both guides name it where they used to say that there is none.
test('both guides say up front how a newer kit release reaches an app from the starter', () => {
  for (const text of [start, playbook]) {
    const opening = flat(text.slice(0, text.indexOf('\n## Guidance')));
    expect(opening).toContain('pnpm kit:update <tag> --apply');
    expect(opening).toContain('"Updating the kit"');
    expect(opening).toContain('docs/landing-boundary.md');
  }
});

// CHANGED (old-app-route-removed, ADR 0133): the page of the old route is gone. The two places that
// scripts/check-snapshot.sh sends the reader to link to the section that took over its rows on a red migration check.
test('both places that check-snapshot.sh names link to the section on a red check on a migration', () => {
  for (const heading of ['## Een template-update binnenhalen', '## Fout → oorzaak'])
    expect(section(heading), heading).toContain('operations/running-tests.md#a-red-check-on-a-migration)');
  const [, after = ''] = read('docs/operations/running-tests.md').split('\n## A red check on a migration\n');
  const moved = after.split('\n## ')[0] ?? '';
  // One text per row, each found in that row only: the names of the checks also stand in the prose around the table.
  for (const text of [
    'not later than the newest existing version',
    'this unsafe-ok covers nothing',
    '"changed" or "deleted"',
    '"does not start with kit_"',
    '"kept for the kit" or "is a name of the kit"',
    'fix it with a new migration',
    'The generated schema is behind the migrations',
    'the build in version order fails',
    'the schema differs',
    'the build in order of arrival fails',
    'permission denied for database app',
  ])
    expect(moved.split(text), text).toHaveLength(2);
});

test('the playbook has the owner of a public repo allow check:kit before the ruleset, and says that this worked, with the way back', () => {
  const text = flat(section('### 6.3 Ruleset on `main` (owner step)'));
  const allow = text.indexOf('Settings → Actions → Policies');
  expect(allow).toBeGreaterThan(-1);
  expect(allow).toBeLessThan(text.indexOf('node scripts/github-ruleset.mjs <owner>/<slug>'));
  for (const part of [
    'Skip this step for a private repo.',
    'The setting below solved that in a public app on 27 December 2026.',
    '`.github/workflows/kit.yml`',
    '`pull_request_target`',
    'Never leave out required checks to get this step green. One exception:',
    '"When check:kit does not start"',
  ])
    expect(text, part).toContain(part);
});
