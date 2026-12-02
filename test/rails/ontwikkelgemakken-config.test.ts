import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Ontwikkelgemakken 2, 5, 6 en 7: de bedrading in de echte configuratie (.claude/settings.json, lefthook.yml en de stubs).

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function settings(): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync('.claude/settings.json', 'utf8'));
  if (!isRecord(parsed)) throw new Error('.claude/settings.json is geen object');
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

/** De regels van een top-level sleutel in lefthook.yml, tot de volgende top-level sleutel. */
function lefthookSectie(naam: string): string {
  const regels = readFileSync('lefthook.yml', 'utf8').split('\n');
  const start = regels.indexOf(`${naam}:`);
  if (start === -1) return '';
  const rest = regels.slice(start + 1);
  const einde = rest.findIndex((regel) => /^[^\s#]/.test(regel));
  return (einde === -1 ? rest : rest.slice(0, einde)).join('\n');
}

test('Notification-hook wijst naar de melding-stub met een korte timeout', () => {
  const melding = commandHooks('Notification').find((hook) => hook.command.includes('melding.mjs'));

  expect(melding?.command).toBe('node "$CLAUDE_PROJECT_DIR/.claude/hooks/melding.mjs"');
  expect(typeof melding?.timeout).toBe('number');
  expect(Number(melding?.timeout)).toBeLessThanOrEqual(10);
});

test('statusLine wijst naar de statusregel-stub', () => {
  expect(settings()['statusLine']).toStrictEqual({
    type: 'command',
    command: 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/statusregel.mjs"',
  });
});

test.each(['melding', 'statusregel'])('stub .claude/hooks/%s.mjs laadt de main-versie via laden.mjs', (naam) => {
  const stub = `.claude/hooks/${naam}.mjs`;

  expect(existsSync(stub)).toBe(true);
  const tekst = readFileSync(stub, 'utf8');
  expect(tekst).toContain("import { draai } from './laden.mjs';");
  expect(tekst).toContain(`draai('${naam}', false);`);
  expect(existsSync(`rails/hooks/${naam}.mjs`)).toBe(true);
});

test('lefthook: commit-msg controleert het bericht met het script', () => {
  expect(lefthookSectie('commit-msg')).toContain('node scripts/kit/commit-msg.mjs {1}');
});

test('lefthook: pre-push meldt de achterstand op main naast gate-fast', () => {
  const prePush = lefthookSectie('pre-push');

  expect(prePush).toContain('node scripts/kit/main-achterstand.mjs');
  expect(prePush).toContain('name: gate-fast');
  // GEWIJZIGD (leerpunt #1087, eigenaarbesluit): de pre-push start gate:fast via mise exec.
  expect(prePush).toContain('run: mise exec -- pnpm gate:fast');
});

/** Elke job in lefthook.yml als hook, naam en run-regel. */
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

// Leerpunt #1087: een job die de toolchain-voorcontrole raakt (gate:fast start feiten.mjs in de tests), draait op de Node
// en pnpm uit mise.toml en package.json van de branch, niet op die van PATH; anders kan een pin-bump in de cloud niet door
// de pre-push. Uitzonderingen raken de voorcontrole niet: een kit-script dat alleen node:-modules laadt, of een tool via
// `pnpm exec` zonder kit-script.
const ZONDER_MISE: Record<string, string> = {
  'pre-commit/format': 'pnpm exec prettier: geen kit-script, geen voorcontrole',
  'pre-commit/lint': 'pnpm exec eslint: geen kit-script, geen voorcontrole',
  'commit-msg/conventional-commit': 'scripts/kit/commit-msg.mjs laadt alleen node:-modules',
  'pre-push/main-achterstand': 'scripts/kit/main-achterstand.mjs laadt alleen node:-modules',
};

describe('leerpunt #1087: lefthook-jobs met pnpm of node lopen via mise exec', () => {
  const jobs = lefthookJobs().filter(({ run }) => /^(mise exec -- )?(pnpm|node) /.test(run));

  test('de lijst vindt de jobs (vangnet voor de parser)', () => {
    expect(jobs.map(({ hook, naam }) => `${hook}/${naam}`)).toContain('pre-push/gate-fast');
  });

  test('elke job zonder mise exec staat met reden in de uitzonderingen', () => {
    const zonder = jobs
      .filter(({ run }) => !run.startsWith('mise exec -- '))
      .map(({ hook, naam }) => `${hook}/${naam}`);

    expect(zonder.filter((sleutel) => ZONDER_MISE[sleutel] === undefined)).toStrictEqual([]);
  });

  test.each(['commit-msg', 'main-achterstand'])(
    'uitzondering scripts/kit/%s.mjs laadt alleen node:-modules',
    (naam) => {
      const imports = [...readFileSync(`scripts/kit/${naam}.mjs`, 'utf8').matchAll(/^import .* from '([^']+)';/gm)];

      expect(imports.map((m) => m[1]).filter((bron) => !bron?.startsWith('node:'))).toStrictEqual([]);
    },
  );

  test('pnpm-uitzonderingen starten alleen een tool via pnpm exec, geen script', () => {
    const pnpm = jobs.filter(
      ({ hook, naam, run }) => ZONDER_MISE[`${hook}/${naam}`] !== undefined && run.startsWith('pnpm '),
    );

    expect(pnpm.filter(({ run }) => !/^pnpm exec (prettier|eslint) /.test(run))).toStrictEqual([]);
  });
});
