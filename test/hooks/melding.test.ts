import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { meldingOpdracht } from '../../rails/hooks/lib/melding.mjs';
import { envWithout } from '../support/env-pairs.ts'; // GEWIJZIGD (english-conversion-expand/AC-44)

// Developer convenience 2: a desktop notification when Claude waits for you (Notification hook). Under WSL via
// powershell.exe, with title and text only in the environment (never on the command line: no injection); on Linux via
// notify-send; otherwise nothing.

const nooit = () => false;
const altijd = () => true;

function omgeving(env: Record<string, string | undefined>, heeft: (programma: string) => boolean = nooit) {
  return { env, heeft };
}

describe('meldingOpdracht', () => {
  test('KIT_MELDING=uit: no notification, not under WSL either', () => {
    expect(meldingOpdracht({}, omgeving({ KIT_MELDING: 'uit', WSL_DISTRO_NAME: 'Ubuntu' }, altijd))).toBeNull();
  });

  test('WSL: powershell.exe with a fixed script; title and text in the environment', () => {
    const opdracht = meldingOpdracht(
      { title: 'Permission', message: 'May I run pnpm?' },
      omgeving({ WSL_DISTRO_NAME: 'Ubuntu' }),
    );

    expect(opdracht?.command).toBe('powershell.exe');
    expect(opdracht?.args.slice(0, 3)).toStrictEqual(['-NoProfile', '-NonInteractive', '-Command']);
    expect(opdracht?.args).toHaveLength(4);
    const script = opdracht?.args[3] ?? '';
    expect(script).toContain('$env:KIT_MELDING_TITEL');
    expect(script).toContain('$env:KIT_MELDING_TEKST');
    expect(opdracht?.env).toStrictEqual({
      KIT_MELDING_TITEL: 'Permission',
      KIT_MELDING_TEKST: 'May I run pnpm?',
      WSLENV: 'KIT_MELDING_TITEL/w:KIT_MELDING_TEKST/w',
    });
  });

  test('WSL: a malicious title and text never reach the arguments; the script stays the same', () => {
    const titel = "'; Remove-Item -Recurse C:\\ ; '";
    const tekst = '$(Start-Process calc) `whoami` "; exit';
    const gewoon = meldingOpdracht({ title: 'a', message: 'b' }, omgeving({ WSL_DISTRO_NAME: 'Ubuntu' }));
    const vijandig = meldingOpdracht({ title: titel, message: tekst }, omgeving({ WSL_DISTRO_NAME: 'Ubuntu' }));

    expect(vijandig?.args).toStrictEqual(gewoon?.args);
    expect(vijandig?.args.join(' ')).not.toContain('Remove-Item');
    expect(vijandig?.args.join(' ')).not.toContain('calc');
    expect(vijandig?.env['KIT_MELDING_TITEL']).toBe(titel);
    expect(vijandig?.env['KIT_MELDING_TEKST']).toBe(tekst);
  });

  test('WSL: an existing WSLENV stays and gets the two variables appended', () => {
    const opdracht = meldingOpdracht({}, omgeving({ WSL_INTEROP: '/run/WSL/1_interop', WSLENV: 'FOO/p' }));

    expect(opdracht?.command).toBe('powershell.exe');
    expect(opdracht?.env['WSLENV']).toBe('FOO/p:KIT_MELDING_TITEL/w:KIT_MELDING_TEKST/w');
  });

  test('WSL goes before notify-send', () => {
    expect(meldingOpdracht({}, omgeving({ WSL_DISTRO_NAME: 'Ubuntu' }, altijd))?.command).toBe('powershell.exe');
  });

  test('Linux with notify-send: title and text after `--` as separate arguments', () => {
    const gevraagd: string[] = [];
    const opdracht = meldingOpdracht(
      { title: '-t', message: 'Done' },
      omgeving({}, (programma) => {
        gevraagd.push(programma);
        return programma === 'notify-send';
      }),
    );

    expect(gevraagd).toContain('notify-send');
    expect(opdracht).toStrictEqual({
      command: 'notify-send',
      args: ['--app-name=Claude Code', '--', '-t', 'Done'],
      env: {},
    });
  });

  test.each([
    { naam: 'empty payload', payload: {} },
    { naam: 'null', payload: null },
    { naam: 'empty strings', payload: { title: '', message: '' } },
    { naam: 'no strings', payload: { title: 42, message: ['x'] } },
  ])('default title and text with $naam', ({ payload }) => {
    expect(meldingOpdracht(payload, omgeving({}, altijd))?.args).toStrictEqual([
      '--app-name=Claude Code',
      '--',
      'Claude Code',
      'Claude wacht op je',
    ]);
  });

  test('title and text cut off at 200 characters (notify-send and WSL)', () => {
    const lang = { title: 't'.repeat(300), message: 'm'.repeat(250) };
    const linux = meldingOpdracht(lang, omgeving({}, altijd));
    const wsl = meldingOpdracht(lang, omgeving({ WSL_DISTRO_NAME: 'Ubuntu' }));

    expect(linux?.args.slice(2)).toStrictEqual(['t'.repeat(200), 'm'.repeat(200)]);
    expect(wsl?.env['KIT_MELDING_TITEL']).toBe('t'.repeat(200));
    expect(wsl?.env['KIT_MELDING_TEKST']).toBe('m'.repeat(200));
  });

  test('an empty WSL variable does not count as WSL; without notify-send no notification', () => {
    expect(meldingOpdracht({}, omgeving({ WSL_DISTRO_NAME: '', WSL_INTEROP: '' }))).toBeNull();
  });
});

// The real entry script via stdin: never writes to stdout, always ends with 0 and starts the command detached.
const root = process.cwd();
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function entry(input: string, env: Record<string, string>) {
  const basis = envWithout(process.env, 'WSL_DISTRO_NAME', 'WSL_INTEROP', 'KIT_MELDING'); // GEWIJZIGD (english-conversion-expand/AC-44)
  const result = spawnSync(process.execPath, [path.join(root, 'rails/hooks/melding.mjs')], {
    cwd: root,
    input,
    encoding: 'utf8',
    env: { ...basis, ...env },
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
    const nep = path.join(dir, 'notify-send');
    writeFileSync(nep, `#!/bin/sh\nprintf '%s\\n' "$@" > '${log}'\n`);
    chmodSync(nep, 0o755);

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
    const nep = path.join(dir, 'notify-send');
    writeFileSync(nep, `#!/bin/sh\nprintf '%s\\n' "$@" > '${log}'\n`);
    chmodSync(nep, 0o755);

    expect(entry('{broken', { PATH: `${dir}:${process.env['PATH'] ?? ''}` })).toStrictEqual({ status: 0, stdout: '' });
    await vi.waitFor(() => {
      expect(existsSync(log) ? readFileSync(log, 'utf8') : '').toContain('Claude wacht op je');
    });
  });
});
