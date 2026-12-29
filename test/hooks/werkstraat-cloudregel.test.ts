import { describe, expect, test } from 'vitest';
import { sessionStart } from '../../rails/hooks/lib/werkstraat.mjs';

// Spec cloud-netwerkvorm/AC-10: `sessionStart` shows one Cloud line when the hook's environment has `CLAUDE_CODE_REMOTE=true`.
// Chosen field in `deps`: `deps.env: Record<string, string | undefined>`, the environment of the hook process (the caller
// passes `process.env`); the function reads `deps.env['CLAUDE_CODE_REMOTE']` and never `process.env` itself. Without
// `deps.env` there is no Cloud line. The deps are simulated as in sessionstart-slank.test.ts.
const CLOUD_LINE =
  'Cloud: commit `git commit -F <bestand>`, push `git push origin HEAD`, PR via `pnpm pr:create <title-file> <body-file>`, each as a separate command. All GitHub forms: docs/operations/recepten.md.';

interface Options {
  readonly env?: Readonly<Record<string, string | undefined>>;
}

function stdout(options: Options = {}): string {
  const deps = {
    run: (command: string, args: readonly string[]) => {
      if (command === 'git' && args[0] === 'rev-parse') return { code: 0, output: 'claude/x\n' };
      if (command === 'git' && args[0] === 'rev-list') return { code: 0, output: '0\t0' };
      return { code: 1, output: '' };
    },
    changed: () => [],
    read: () => null,
    ...(options.env === undefined ? {} : { env: options.env }),
  };
  return sessionStart(deps).stdout ?? '';
}

const lines = (text: string): string[] => text.split('\n');
const cloudLines = (text: string): string[] => lines(text).filter((line) => line.startsWith('Cloud:'));

describe('cloud-netwerkvorm/AC-10 start message in the cloud', () => {
  test('cloud-netwerkvorm/AC-10 with CLAUDE_CODE_REMOTE=true in deps.env the Cloud line is there verbatim, once', () => {
    const text = stdout({ env: { CLAUDE_CODE_REMOTE: 'true' } });

    expect(cloudLines(text)).toStrictEqual([CLOUD_LINE]);
  });

  test('cloud-netwerkvorm/AC-10 the Cloud line comes next to the usual facts, which stay', () => {
    const text = stdout({ env: { CLAUDE_CODE_REMOTE: 'true', CLAUDE_CODE_REMOTE_ENVIRONMENT_TYPE: 'cloud_default' } });

    expect(lines(text)).toContain('Branch: claude/x');
    expect(lines(text)).toContain(CLOUD_LINE);
  });

  test.each([
    { name: 'without deps.env', env: undefined },
    { name: 'an environment without the variable', env: { HOME: '/root' } },
    { name: 'CLAUDE_CODE_REMOTE=false', env: { CLAUDE_CODE_REMOTE: 'false' } },
    { name: 'CLAUDE_CODE_REMOTE empty', env: { CLAUDE_CODE_REMOTE: '' } },
    { name: 'CLAUDE_CODE_REMOTE=1', env: { CLAUDE_CODE_REMOTE: '1' } },
    { name: 'CLAUDE_CODE_REMOTE not set (undefined)', env: { CLAUDE_CODE_REMOTE: undefined } },
  ])('cloud-netwerkvorm/AC-10 no line that starts with Cloud: $name', ({ env }) => {
    const text = env === undefined ? stdout() : stdout({ env });

    expect(cloudLines(text)).toStrictEqual([]);
  });
});
