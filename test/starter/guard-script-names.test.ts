// Spec starter-guard-commands, part C: a repo script by its path goes by the name it has in package.json.
import { readFileSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';

import { decide } from '../../starter/hooks/guard.mjs';
import { ALLOW, hook, put, sandbox } from '../support/guard-entry.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

const MANIFEST = z.object({ scripts: z.record(z.string(), z.string()) });
const STARTER = MANIFEST.parse(JSON.parse(readFileSync(path.resolve('starter/package.json'), 'utf8'))).scripts;

const base = { root: '/repo', cwd: '/repo', tmp: '/tmp/t', migrations: () => [], branch: () => 'feat/x' };
const withScripts = (scripts: Record<string, string>) => ({ ...base, scripts: () => ({ ...scripts }) });
const app = withScripts(STARTER);

function judge(command: string, env: Parameters<typeof decide>[1] = app) {
  return decide({ tool_name: 'Bash', tool_input: { command } }, env);
}

const nameText = (run: string, name: string) =>
  `${run} is what pnpm ${name} starts, and that is not a script the guard knows by name: confirm`;
const MERGE = 'node scripts/kit/pr-merge.mjs';
const merge = (file = 'scripts/kit/pr-merge.mjs') => nameText(`node ${file}`, 'pr:merge');

/** The command, the script as typed with its program, and the first name of starter/package.json that asks. */
const ASKED: readonly (readonly [command: string, run: string, name: string])[] = [
  [`${MERGE} 12`, MERGE, 'pr:merge'],
  ['node ./scripts/kit/pr-merge.mjs 12', 'node ./scripts/kit/pr-merge.mjs', 'pr:merge'],
  ['node scripts/kit/PR-Merge.mjs 12', 'node scripts/kit/PR-Merge.mjs', 'pr:merge'],
  [`cd . && ${MERGE} 12`, MERGE, 'pr:merge'],
  [`timeout 60 ${MERGE} 12`, MERGE, 'pr:merge'],
  [`pnpm exec ${MERGE} 12`, MERGE, 'pr:merge'],
  [`echo 12 | xargs ${MERGE}`, MERGE, 'pr:merge'],
  ['node scripts/kit/schema-from-ci.mjs', 'node scripts/kit/schema-from-ci.mjs', 'schema:from-ci'],
  ['node scripts/seed.mjs', 'node scripts/seed.mjs', 'db:seed'],
  ['node scripts/admin-create.mjs', 'node scripts/admin-create.mjs', 'admin:create'],
  ['bash scripts/db-generate.sh', 'bash scripts/db-generate.sh', 'db:generate'],
  ['sh scripts/db-generate.sh', 'sh scripts/db-generate.sh', 'db:generate'],
];

describe('a repo script whose pnpm name asks', () => {
  test.each(ASKED)('starter-guard-commands/AC-28: `%s` asks', (command, run, name) => {
    expect(judge(command)).toStrictEqual({ deny: [], ask: [nameText(run, name)] });
  });

  // Asked until spec guard-fewer-questions, which lets `new:resource` pass in its own form.
  test('guard-fewer-questions/AC-9: `node scripts/kit/new-resource.mjs invoices` passes by its name', () => {
    expect(judge('node scripts/kit/new-resource.mjs invoices')).toStrictEqual({ deny: [], ask: [] });
  });

  // Spec kit-update-text refuses this one to every agent; the question on its name stays beside that.
  test('starter-guard-commands/AC-28: `node scripts/github-ruleset.mjs o/r` is refused, and asks too', () => {
    expect(judge('node scripts/github-ruleset.mjs o/r')).toStrictEqual({
      deny: ['the owner runs github-ruleset.mjs in a terminal of their own: it changes what main demands'],
      ask: [nameText('node scripts/github-ruleset.mjs', 'github:ruleset')],
    });
  });

  test('starter-guard-commands/AC-28: `bash scripts/runner.sh db` asks with ui:check', () => {
    const out = judge('bash scripts/runner.sh db');
    expect(out.deny).toStrictEqual([]);
    expect(out.ask).toStrictEqual([`${nameText('bash scripts/runner.sh', 'ui:check')}, or use pnpm test:db`]);
  });
});

const AS_BEFORE: readonly (readonly [command: string, text: string])[] = [
  ['node --check scripts/kit/pr-merge.mjs', "node --check is not a repo script under the repo's scripts/: confirm"],
  ['scripts/kit/pr-merge.mjs 12', "pr-merge.mjs is not on the guard's allow-list: confirm"],
  ['pnpm pr:merge 12', 'pnpm pr:merge is not a script the guard knows by name: confirm'],
  ['node src/api/server.ts', "node src/api/server.ts is not a repo script under the repo's scripts/: confirm"],
];

const REFUSED: readonly (readonly [command: string, text: string])[] = [
  ['node scripts/kit/app-lesson.mjs', '(#34)'],
  ['node --env-file=.env.local scripts/seed.mjs', 'secrets and .env files are not read or written (#1)'],
];

describe('the other forms', () => {
  test.each([
    'node scripts/kit/check-migrations.mjs',
    'node scripts/kit/check-secdef.mjs',
    'node scripts/kit/catalogus.mjs',
    'bash scripts/check-snapshot.sh',
    'node scripts/dev.mjs',
    'node scripts/kit/code-map.mjs invoice',
    'node scripts/kit/kooi.mjs --proef',
    'node scripts/kit/check-kit.mjs',
    'node scripts/kit/commit-msg.mjs msg.txt',
    'cat scripts/kit/pr-merge.mjs',
    'git diff -- scripts/kit/pr-merge.mjs',
    'pnpm exec eslint scripts/kit/pr-merge.mjs',
    'pnpm test:db',
  ])('starter-guard-commands/AC-29: `%s` passes', (command) => {
    expect(judge(command)).toStrictEqual({ deny: [], ask: [] });
  });

  test.each(AS_BEFORE)('starter-guard-commands/AC-29: `%s` asks as before', (command, text) => {
    expect(judge(command)).toStrictEqual({ deny: [], ask: [text] });
  });

  test.each(REFUSED)('starter-guard-commands/AC-29: `%s` stays refused', (command, text) => {
    expect(judge(command).deny.join('\n')).toContain(text);
  });
});

describe('a file that two scripts start', () => {
  const safe = ['test:merge', MERGE] as const;
  const other = ['pr:merge', `${MERGE} --yes`] as const;

  test.each([
    ['the safe name first', [safe, other]],
    ['the safe name last', [other, safe]],
  ])('starter-guard-commands/AC-30: %s', (_order, entries) => {
    const out = judge(`${MERGE} 12`, withScripts(Object.fromEntries(entries)));
    expect(out).toStrictEqual({ deny: [], ask: [`${merge()}, or use pnpm test:merge`] });
  });

  test('starter-guard-commands/AC-30: the first name that asks and the first that passes, in order', () => {
    const scripts = { 'z:one': MERGE, 'a:two': MERGE, 'test:z': MERGE, lint: MERGE };
    const out = judge(`${MERGE} 12`, withScripts(scripts));
    expect(out.ask).toStrictEqual([`${nameText(MERGE, 'z:one')}, or use pnpm test:z`]);
  });

  test('starter-guard-commands/AC-30: the runner of starter/package.json names pnpm test:db', () => {
    expect(judge('bash scripts/runner.sh db').ask.join()).toMatch(/, or use pnpm test:db$/);
  });
});

describe('the path as a word of a script text', () => {
  test.each([
    'node scripts/kit/pr-merge.mjs.bak',
    'node x/scripts/kit/pr-merge.mjs',
    'node scripts/kit/pr-merge.mjs-old',
    'node my_scripts/kit/pr-merge.mjs',
    'node scripts/kit/pr-merge.mjs/x',
  ])('starter-guard-commands/AC-31: `%s` is another path', (text) => {
    expect(judge(`${MERGE} 12`, withScripts({ 'pr:merge': text }))).toStrictEqual({ deny: [], ask: [] });
  });

  test.each([
    'node scripts/kit/pr-merge.mjs;echo',
    'node "scripts/kit/pr-merge.mjs"',
    'node ./scripts/kit/pr-merge.mjs',
    'X=scripts/kit/pr-merge.mjs',
  ])('starter-guard-commands/AC-31: control, `%s` holds the path as a word', (text) => {
    expect(judge(`${MERGE} 12`, withScripts({ 'pr:merge': text })).ask).toStrictEqual([merge()]);
  });
});

describe('the entry point', () => {
  const box = sandbox();
  afterAll(() => {
    box.remove();
  });
  const files = {
    'package.json': JSON.stringify({ name: 'app', scripts: { 'pr:merge': MERGE } }),
    'scripts/kit/pr-merge.mjs': '// merge\n',
  };
  let root = '';
  beforeAll(() => {
    root = box.repository(files);
    symlinkSync(path.join(root, 'scripts/kit/pr-merge.mjs'), path.join(root, 'scripts/short.mjs'));
    symlinkSync(path.join(root, 'scripts/kit'), path.join(root, 'scripts/linked'));
  });

  test.each(['scripts/kit/pr-merge.mjs', 'scripts/short.mjs', 'scripts/linked/pr-merge.mjs'])(
    'starter-guard-commands/AC-32: `node %s 12` asks',
    async (file) => {
      expect(await hook(root, `node ${file} 12`)).toStrictEqual({ verdict: 'ask', reason: merge(file) });
    },
  );

  const noPackage = (file: string) =>
    `package.json cannot be read, so the guard does not know the name of ${file}: confirm`;

  test.each([
    ['missing', null],
    ['no JSON', '{ no json\n'],
    ['an array', '[]\n'],
    ['null', 'null\n'],
    ['a string', '"x"\n'],
  ])('starter-guard-commands/AC-33: package.json is %s', async (_what, content) => {
    const copy = box.repository(files);
    if (content === null) rmSync(path.join(copy, 'package.json'));
    else put(copy, 'package.json', content);
    const answer = await hook(copy, `${MERGE} 12`);
    expect(answer).toStrictEqual({ verdict: 'ask', reason: noPackage('scripts/kit/pr-merge.mjs') });
  });

  test('starter-guard-commands/AC-34: a package.json without scripts', async () => {
    const copy = box.repository(files);
    put(copy, 'package.json', '{"name":"app"}\n');
    expect(await hook(copy, `${MERGE} 12`)).toStrictEqual(ALLOW);
  });
});

describe('an environment without scripts', () => {
  test('starter-guard-commands/AC-35: a repo script passes', () => {
    expect(judge(`${MERGE} 12`, base)).toStrictEqual({ deny: [], ask: [] });
  });
});
