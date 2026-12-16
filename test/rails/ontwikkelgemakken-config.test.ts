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
  const groepen = isRecord(hooks) ? hooks[event] : undefined;
  if (!Array.isArray(groepen)) return [];
  return groepen.flatMap((groep: unknown) => {
    const lijst = isRecord(groep) ? groep['hooks'] : undefined;
    if (!Array.isArray(lijst)) return [];
    return lijst.flatMap((hook: unknown) =>
      isRecord(hook) && hook['type'] === 'command' && typeof hook['command'] === 'string'
        ? [{ command: hook['command'], timeout: hook['timeout'] }]
        : [],
    );
  });
}

/** The lines of a top-level key in lefthook.yml, up to the next top-level key. */
function lefthookSectie(naam: string): string {
  const regels = readFileSync('lefthook.yml', 'utf8').split('\n');
  const start = regels.indexOf(`${naam}:`);
  if (start === -1) return '';
  const rest = regels.slice(start + 1);
  const einde = rest.findIndex((regel) => /^[^\s#]/.test(regel));
  return (einde === -1 ? rest : rest.slice(0, einde)).join('\n');
}

test('Notification hook points to the melding stub with a short timeout', () => {
  const melding = commandHooks('Notification').find((hook) => hook.command.includes('melding.mjs'));

  expect(melding?.command).toBe('node "$CLAUDE_PROJECT_DIR/.claude/hooks/melding.mjs"');
  expect(typeof melding?.timeout).toBe('number');
  expect(Number(melding?.timeout)).toBeLessThanOrEqual(10);
});

test('statusLine points to the statusregel stub', () => {
  expect(settings()['statusLine']).toStrictEqual({
    type: 'command',
    command: 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/statusregel.mjs"',
  });
});

test.each(['melding', 'statusregel'])('stub .claude/hooks/%s.mjs loads the main version via laden.mjs', (naam) => {
  const stub = `.claude/hooks/${naam}.mjs`;

  expect(existsSync(stub)).toBe(true);
  const tekst = readFileSync(stub, 'utf8');
  expect(tekst).toContain("import { draai } from './laden.mjs';");
  expect(tekst).toContain(`draai('${naam}', false);`);
  expect(existsSync(`rails/hooks/${naam}.mjs`)).toBe(true);
});

test('lefthook: commit-msg checks the message with the script', () => {
  expect(lefthookSectie('commit-msg')).toContain('node scripts/kit/commit-msg.mjs {1}');
});

test('lefthook: pre-push reports the lag behind main next to gate-push', () => {
  const prePush = lefthookSectie('pre-push');

  expect(prePush).toContain('node scripts/kit/main-achterstand.mjs');
  // CHANGED (framework refactor, owner decision 16 December 2026): gate:push, gate:fast scoped to the branch's changes.
  expect(prePush).toContain('name: gate-push');
  // CHANGED (lesson #1087, owner decision): the pre-push starts the gate via mise exec.
  expect(prePush).toContain('run: mise exec -- pnpm gate:push');
});

/** Every job in lefthook.yml as hook, name and run line. */
function lefthookJobs(): { hook: string; naam: string; run: string }[] {
  const jobs: { hook: string; naam: string; run: string }[] = [];
  let hook = '';
  let naam = '';
  for (const regel of readFileSync('lefthook.yml', 'utf8').split('\n')) {
    const top = /^([\w-]+):\s*$/.exec(regel);
    if (top?.[1] !== undefined) hook = top[1];
    const job = /^\s+- name:\s*(\S+)/.exec(regel);
    if (job?.[1] !== undefined) naam = job[1];
    const run = /^\s+run:\s*(.+)$/.exec(regel);
    if (run?.[1] !== undefined) jobs.push({ hook, naam, run: run[1] });
  }
  return jobs;
}

// Lesson #1087: a job that touches the toolchain pre-check (gate:fast starts feiten.mjs in the tests) runs on the Node
// and pnpm from mise.toml and package.json of the branch, not on those of PATH; otherwise a pin bump in the cloud
// cannot get through the pre-push. Exceptions do not touch the pre-check: a kit script that loads only node: modules,
// or a tool via `pnpm exec` without a kit script.
const ZONDER_MISE: Record<string, string> = {
  'pre-commit/format': 'pnpm exec prettier: no kit script, no pre-check',
  'pre-commit/lint': 'pnpm exec eslint: no kit script, no pre-check',
  'commit-msg/conventional-commit': 'scripts/kit/commit-msg.mjs loads only node: modules',
  'pre-push/main-achterstand': 'scripts/kit/main-achterstand.mjs loads only node: modules',
};

describe('lesson #1087: lefthook jobs with pnpm or node run via mise exec', () => {
  const jobs = lefthookJobs().filter(({ run }) => /^(mise exec -- )?(pnpm|node) /.test(run));

  test('the list finds the jobs (safety net for the parser)', () => {
    // CHANGED (framework refactor): the pre-push job is gate-push.
    expect(jobs.map(({ hook, naam }) => `${hook}/${naam}`)).toContain('pre-push/gate-push');
  });

  test('every job without mise exec is in the exceptions with a reason', () => {
    const zonder = jobs
      .filter(({ run }) => !run.startsWith('mise exec -- '))
      .map(({ hook, naam }) => `${hook}/${naam}`);

    expect(zonder.filter((sleutel) => ZONDER_MISE[sleutel] === undefined)).toStrictEqual([]);
  });

  test.each(['commit-msg', 'main-achterstand'])('exception scripts/kit/%s.mjs loads only node: modules', (naam) => {
    const imports = [...readFileSync(`scripts/kit/${naam}.mjs`, 'utf8').matchAll(/^import .* from '([^']+)';/gm)];

    expect(imports.map((m) => m[1]).filter((bron) => !bron?.startsWith('node:'))).toStrictEqual([]);
  });

  test('pnpm exceptions start only a tool via pnpm exec, no script', () => {
    const pnpm = jobs.filter(
      ({ hook, naam, run }) => ZONDER_MISE[`${hook}/${naam}`] !== undefined && run.startsWith('pnpm '),
    );

    expect(pnpm.filter(({ run }) => !/^pnpm exec (prettier|eslint) /.test(run))).toStrictEqual([]);
  });
});
