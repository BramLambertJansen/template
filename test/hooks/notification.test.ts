import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { messageCommand } from '../../rails/hooks/lib/melding.mjs';
import { envWithout } from '../support/env-pairs.ts'; // GEWIJZIGD (english-conversion-expand/AC-44)

// Developer convenience 2: a desktop notification when Claude waits for you (Notification hook). Under WSL via
// powershell.exe, with title and text only in the environment (never on the command line: no injection); on Linux via
// notify-send; otherwise nothing.

const never = () => false;
const always = () => true;

function env(env: Record<string, string | undefined>, has: (program: string) => boolean = never) {
  return { env, has };
}

describe('messageCommand', () => {
  test('KIT_MELDING=uit: no notification, not under WSL either', () => {
    expect(messageCommand({}, env({ KIT_MELDING: 'uit', WSL_DISTRO_NAME: 'Ubuntu' }, always))).toBeNull();
  });

  test('WSL: powershell.exe with a fixed script; title and text in the environment', () => {
    const command = messageCommand(
      { title: 'Permission', message: 'May I run pnpm?' },
      env({ WSL_DISTRO_NAME: 'Ubuntu' }),
    );

    expect(command?.command).toBe('powershell.exe');
    expect(command?.args.slice(0, 3)).toStrictEqual(['-NoProfile', '-NonInteractive', '-Command']);
    expect(command?.args).toHaveLength(4);
    const script = command?.args[3] ?? '';
    expect(script).toContain('$env:KIT_MELDING_TITEL');
    expect(script).toContain('$env:KIT_MELDING_TEKST');
    expect(command?.env).toStrictEqual({
      KIT_MELDING_TITEL: 'Permission',
      KIT_MELDING_TEKST: 'May I run pnpm?',
      WSLENV: 'KIT_MELDING_TITEL/w:KIT_MELDING_TEKST/w',
    });
  });

  test('WSL: a malicious title and text never reach the arguments; the script stays the same', () => {
    const title = "'; Remove-Item -Recurse C:\\ ; '";
    const text = '$(Start-Process calc) `whoami` "; exit';
    const plain = messageCommand({ title: 'a', message: 'b' }, env({ WSL_DISTRO_NAME: 'Ubuntu' }));
    const hostile = messageCommand({ title, message: text }, env({ WSL_DISTRO_NAME: 'Ubuntu' }));

    expect(hostile?.args).toStrictEqual(plain?.args);
    expect(hostile?.args.join(' ')).not.toContain('Remove-Item');
    expect(hostile?.args.join(' ')).not.toContain('calc');
    expect(hostile?.env['KIT_MELDING_TITEL']).toBe(title);
    expect(hostile?.env['KIT_MELDING_TEKST']).toBe(text);
  });

  test('WSL: an existing WSLENV stays and gets the two variables appended', () => {
    const command = messageCommand({}, env({ WSL_INTEROP: '/run/WSL/1_interop', WSLENV: 'FOO/p' }));

    expect(command?.command).toBe('powershell.exe');
    expect(command?.env['WSLENV']).toBe('FOO/p:KIT_MELDING_TITEL/w:KIT_MELDING_TEKST/w');
  });

  test('WSL goes before notify-send', () => {
    expect(messageCommand({}, env({ WSL_DISTRO_NAME: 'Ubuntu' }, always))?.command).toBe('powershell.exe');
  });

  test('Linux with notify-send: title and text after `--` as separate arguments', () => {
    const asked: string[] = [];
    const command = messageCommand(
      { title: '-t', message: 'Done' },
      env({}, (program) => {
        asked.push(program);
        return program === 'notify-send';
      }),
    );

    expect(asked).toContain('notify-send');
    expect(command).toStrictEqual({
      command: 'notify-send',
      args: ['--app-name=Claude Code', '--', '-t', 'Done'],
      env: {},
    });
  });

  test.each([
    { name: 'empty payload', payload: {} },
    { name: 'null', payload: null },
    { name: 'empty strings', payload: { title: '', message: '' } },
    { name: 'no strings', payload: { title: 42, message: ['x'] } },
  ])('default title and text with $name', ({ payload }) => {
    expect(messageCommand(payload, env({}, always))?.args).toStrictEqual([
      '--app-name=Claude Code',
      '--',
      'Claude Code',
      'Claude wacht op je',
    ]);
  });

  test('title and text cut off at 200 characters (notify-send and WSL)', () => {
    const lang = { title: 't'.repeat(300), message: 'm'.repeat(250) };
    const linux = messageCommand(lang, env({}, always));
    const wsl = messageCommand(lang, env({ WSL_DISTRO_NAME: 'Ubuntu' }));

    expect(linux?.args.slice(2)).toStrictEqual(['t'.repeat(200), 'm'.repeat(200)]);
    expect(wsl?.env['KIT_MELDING_TITEL']).toBe('t'.repeat(200));
    expect(wsl?.env['KIT_MELDING_TEKST']).toBe('m'.repeat(200));
  });

  test('an empty WSL variable does not count as WSL; without notify-send no notification', () => {
    expect(messageCommand({}, env({ WSL_DISTRO_NAME: '', WSL_INTEROP: '' }))).toBeNull();
  });
});

// The real entry script via stdin: never writes to stdout, always ends with 0 and starts the command detached.
const root = process.cwd();
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function entry(input: string, env: Record<string, string>) {
  const base = envWithout(process.env, 'WSL_DISTRO_NAME', 'WSL_INTEROP', 'KIT_MELDING'); // GEWIJZIGD (english-conversion-expand/AC-44, AC text holds)
  const result = spawnSync(process.execPath, [path.join(root, 'rails/hooks/melding.mjs')], {
    cwd: root,
    input,
    encoding: 'utf8',
    env: { ...base, ...env },
    timeout: 10_000,
  });
  return { status: result.status, stdout: result.stdout };
}

describe('entry rails/hooks/melding.mjs', () => {
  test.each(['', 'broken{', JSON.stringify({ title: 'x', message: 'y' })])(
    'KIT_MELDING=uit: exit 0 and nothing on stdout (stdin %j)',
    (input) => {
      expect(entry(input, { KIT_MELDING: 'uit' })).toStrictEqual({ status: 0, stdout: '' });
    },
  );

  test('starts notify-send detached with title and text; stdout stays empty', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'melding-'));
    dirs.push(dir);
    const log = path.join(dir, 'log');
    const fake = path.join(dir, 'notify-send');
    writeFileSync(fake, `#!/bin/sh\nprintf '%s\\n' "$@" > '${log}'\n`);
    chmodSync(fake, 0o755);

    const result = entry(JSON.stringify({ title: 'Title', message: 'Wait' }), {
      PATH: `${dir}:${process.env['PATH'] ?? ''}`,
    });

    expect(result).toStrictEqual({ status: 0, stdout: '' });
    await vi.waitFor(() => {
      expect(existsSync(log)).toBe(true);
    });
    await vi.waitFor(() => {
      expect(readFileSync(log, 'utf8').split('\n')).toStrictEqual([
        '--app-name=Claude Code',
        '--',
        'Title',
        'Wait',
        '',
      ]);
    });
  });

  test('broken JSON counts as an empty payload: default notification', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'melding-'));
    dirs.push(dir);
    const log = path.join(dir, 'log');
    const fake = path.join(dir, 'notify-send');
    writeFileSync(fake, `#!/bin/sh\nprintf '%s\\n' "$@" > '${log}'\n`);
    chmodSync(fake, 0o755);

    expect(entry('{broken', { PATH: `${dir}:${process.env['PATH'] ?? ''}` })).toStrictEqual({ status: 0, stdout: '' });
    await vi.waitFor(() => {
      expect(existsSync(log) ? readFileSync(log, 'utf8') : '').toContain('Claude wacht op je');
    });
  });
});
