import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Developer conveniences 2, 5, 6 and 7: the wiring in the real configuration (.claude/settings.json, lefthook.yml and
// the stubs).

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function settings(): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync('.claude/settings.json', 'utf8'));
  if (!isRecord(parsed)) throw new Error('.claude/settings.json is not an object');
  return parsed;
}

function commandHooks(event: string): { command: string; timeout: unknown }[] {
  const hooks = settings()['hooks'];
  const groups = isRecord(hooks) ? hooks[event] : undefined;
  if (!Array.isArray(groups)) return [];
  return groups.flatMap((group: unknown) => {
    const list = isRecord(group) ? group['hooks'] : undefined;
    if (!Array.isArray(list)) return [];
    return list.flatMap((hook: unknown) =>
      isRecord(hook) && hook['type'] === 'command' && typeof hook['command'] === 'string'
        ? [{ command: hook['command'], timeout: hook['timeout'] }]
        : [],
    );
  });
}

/** The lines of a top-level key in lefthook.yml, up to the next top-level key. */
function lefthookSection(name: string): string {
  const lines = readFileSync('lefthook.yml', 'utf8').split('\n');
  const start = lines.indexOf(`${name}:`);
  if (start === -1) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^[^\s#]/.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

test('Notification hook points to the melding stub with a short timeout', () => {
  const message = commandHooks('Notification').find((hook) => hook.command.includes('notification.mjs'));

  expect(message?.command).toBe('node "$CLAUDE_PROJECT_DIR/.claude/hooks/notification.mjs"');
  expect(typeof message?.timeout).toBe('number');
  expect(Number(message?.timeout)).toBeLessThanOrEqual(10);
});

test('statusLine points to the statusregel stub', () => {
  expect(settings()['statusLine']).toStrictEqual({
    type: 'command',
    command: 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/status-line.mjs"',
  });
});

test.each(['notification', 'status-line'])(
  'stub .claude/hooks/%s.mjs loads the main version via loader.mjs',
  (name) => {
    const stub = `.claude/hooks/${name}.mjs`;

    expect(existsSync(stub)).toBe(true);
    const text = readFileSync(stub, 'utf8');
    expect(text).toContain("import { run } from './loader.mjs';");
    expect(text).toContain(`run('${name}', false);`);
    expect(existsSync(`rails/hooks/${name}.mjs`)).toBe(true);
  },
);

test('lefthook: commit-msg checks the message with the script', () => {
  expect(lefthookSection('commit-msg')).toContain('node scripts/kit/commit-msg.mjs {1}');
});

test('lefthook: pre-push reports the lag behind main next to gate-push', () => {
  const prePush = lefthookSection('pre-push');

  expect(prePush).toContain('node scripts/kit/behind-main.mjs');
  // CHANGED (framework refactor, owner decision 16 December 2026): gate:push, gate:fast scoped to the branch's changes.
  expect(prePush).toContain('name: gate-push');
  // CHANGED (lesson #1087, owner decision): the pre-push starts the gate via mise exec.
  expect(prePush).toContain('run: mise exec -- pnpm gate:push');
});

/** Every job in lefthook.yml as hook, name and run line. */
function lefthookJobs(): { hook: string; name: string; run: string }[] {
  const jobs: { hook: string; name: string; run: string }[] = [];
  let hook = '';
  let name = '';
  for (const line of readFileSync('lefthook.yml', 'utf8').split('\n')) {
    const top = /^([\w-]+):\s*$/.exec(line);
    if (top?.[1] !== undefined) hook = top[1];
    const job = /^\s+- name:\s*(\S+)/.exec(line);
    if (job?.[1] !== undefined) name = job[1];
    const run = /^\s+run:\s*(.+)$/.exec(line);
    if (run?.[1] !== undefined) jobs.push({ hook, name, run: run[1] });
  }
  return jobs;
}

// Lesson #1087: a job that touches the toolchain pre-check (gate:fast starts facts.mjs in the tests) runs on the Node
// and pnpm from mise.toml and package.json of the branch, not on those of PATH; otherwise a pin bump in the cloud
// cannot get through the pre-push. Exceptions do not touch the pre-check: a kit script that loads only node: modules,
// or a tool via `pnpm exec` without a kit script.
const WITHOUT_MISE: Record<string, string> = {
  'pre-commit/format': 'pnpm exec prettier: no kit script, no pre-check',
  'pre-commit/lint': 'pnpm exec eslint: no kit script, no pre-check',
  'commit-msg/conventional-commit': 'scripts/kit/commit-msg.mjs loads only node: modules',
  'pre-push/behind-main': 'scripts/kit/behind-main.mjs loads only node: modules',
};

describe('lesson #1087: lefthook jobs with pnpm or node run via mise exec', () => {
  const jobs = lefthookJobs().filter(({ run }) => /^(mise exec -- )?(pnpm|node) /.test(run));

  test('the list finds the jobs (safety net for the parser)', () => {
    // CHANGED (framework refactor): the pre-push job is gate-push.
    expect(jobs.map(({ hook, name }) => `${hook}/${name}`)).toContain('pre-push/gate-push');
  });

  test('every job without mise exec is in the exceptions with a reason', () => {
    const without = jobs
      .filter(({ run }) => !run.startsWith('mise exec -- '))
      .map(({ hook, name }) => `${hook}/${name}`);

    expect(without.filter((key) => WITHOUT_MISE[key] === undefined)).toStrictEqual([]);
  });

  test.each(['commit-msg', 'behind-main'])('exception scripts/kit/%s.mjs loads only node: modules', (name) => {
    const imports = [...readFileSync(`scripts/kit/${name}.mjs`, 'utf8').matchAll(/^import .* from '([^']+)';/gm)];

    expect(imports.map((m) => m[1]).filter((source) => !source?.startsWith('node:'))).toStrictEqual([]);
  });

  test('pnpm exceptions start only a tool via pnpm exec, no script', () => {
    const pnpm = jobs.filter(
      ({ hook, name, run }) => WITHOUT_MISE[`${hook}/${name}`] !== undefined && run.startsWith('pnpm '),
    );

    expect(pnpm.filter(({ run }) => !/^pnpm exec (prettier|eslint) /.test(run))).toStrictEqual([]);
  });
});
