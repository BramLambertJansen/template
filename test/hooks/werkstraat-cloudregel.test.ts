import { describe, expect, test } from 'vitest';
import { sessionStart } from '../../rails/hooks/lib/werkstraat.mjs';

// Spec cloud-netwerkvorm/AC-10: `sessionStart` shows one Cloud line when the hook's environment has `CLAUDE_CODE_REMOTE=true`.
// Chosen field in `deps`: `deps.env: Record<string, string | undefined>`, the environment of the hook process (the caller
// passes `process.env`); the function reads `deps.env['CLAUDE_CODE_REMOTE']` and never `process.env` itself. Without
// `deps.env` there is no Cloud line. The deps are simulated as in sessionstart-slank.test.ts.
const CLOUD_REGEL =
  'Cloud: commit `git commit -F <bestand>`, push `git push origin HEAD`, PR via `mcp__github__create_pull_request`, each as a separate command.';

interface Opties {
  readonly env?: Readonly<Record<string, string | undefined>>;
}

function stdout(opties: Opties = {}): string {
  const deps = {
    run: (command: string, args: readonly string[]) => {
      if (command === 'git' && args[0] === 'rev-parse') return { code: 0, output: 'claude/x\n' };
      if (command === 'git' && args[0] === 'rev-list') return { code: 0, output: '0\t0' };
      return { code: 1, output: '' };
    },
    changed: () => [],
    read: () => null,
    ...(opties.env === undefined ? {} : { env: opties.env }),
  };
  return sessionStart(deps).stdout ?? '';
}

const regels = (tekst: string): string[] => tekst.split('\n');
const cloudRegels = (tekst: string): string[] => regels(tekst).filter((regel) => regel.startsWith('Cloud:'));

describe('cloud-netwerkvorm/AC-10 startmelding in de cloud', () => {
  test('cloud-netwerkvorm/AC-10 met CLAUDE_CODE_REMOTE=true in deps.env staat de Cloud-regel er letterlijk, één keer', () => {
    const tekst = stdout({ env: { CLAUDE_CODE_REMOTE: 'true' } });

    expect(cloudRegels(tekst)).toStrictEqual([CLOUD_REGEL]);
  });

  test('cloud-netwerkvorm/AC-10 de Cloud-regel komt naast de gewone feiten, die blijven staan', () => {
    const tekst = stdout({ env: { CLAUDE_CODE_REMOTE: 'true', CLAUDE_CODE_REMOTE_ENVIRONMENT_TYPE: 'cloud_default' } });

    expect(regels(tekst)).toContain('Branch: claude/x');
    expect(regels(tekst)).toContain(CLOUD_REGEL);
  });

  test.each([
    { naam: 'zonder deps.env', env: undefined },
    { naam: 'een omgeving zonder de variabele', env: { HOME: '/root' } },
    { naam: 'CLAUDE_CODE_REMOTE=false', env: { CLAUDE_CODE_REMOTE: 'false' } },
    { naam: 'CLAUDE_CODE_REMOTE leeg', env: { CLAUDE_CODE_REMOTE: '' } },
    { naam: 'CLAUDE_CODE_REMOTE=1', env: { CLAUDE_CODE_REMOTE: '1' } },
    { naam: 'CLAUDE_CODE_REMOTE niet gezet (undefined)', env: { CLAUDE_CODE_REMOTE: undefined } },
  ])('cloud-netwerkvorm/AC-10 geen regel die met Cloud: begint: $naam', ({ env }) => {
    const tekst = env === undefined ? stdout() : stdout({ env });

    expect(cloudRegels(tekst)).toStrictEqual([]);
  });
});
