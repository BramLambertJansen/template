import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { MELDING_GEEN_BWRAP, MELDING_PROEF } from '../../scripts/kit/kooi.mjs';

// tests-naar-vermogen/AC-1: the trial of the cage gives, besides the message, a structured kind
// (`goed`, `start-niet`, `schermt-niet-af`). `oordeelProef(r, binnenGeschreven)` is the new export with the same
// input as `beoordeelProef`; it returns `{ soort, melding }`.
type Invoer = { error?: Error; stdout: string; stderr: string };
type Oordeel = { soort: string; melding: string };
type OordeelFn = (r: Invoer, binnenGeschreven: boolean) => Oordeel;

function isOordeelFn(waarde: unknown): waarde is OordeelFn {
  return typeof waarde === 'function';
}

async function laadOordeel(): Promise<OordeelFn | undefined> {
  const mod: unknown = await import(/* @vite-ignore */ path.join(import.meta.dirname, '../../scripts/kit/kooi.mjs'));
  const fn: unknown = typeof mod === 'object' && mod !== null ? Reflect.get(mod, 'oordeelProef') : undefined;
  return isOordeelFn(fn) ? fn : undefined;
}

function enoent(): Error {
  return Object.assign(new Error('spawn bwrap ENOENT'), { code: 'ENOENT' });
}

describe('kooi: kind of the trial result (tests-naar-vermogen/AC-1)', () => {
  test('AC-1: kooi.mjs exports oordeelProef', async () => {
    expect(await laadOordeel(), 'export oordeelProef of scripts/kit/kooi.mjs').toBeTypeOf('function');
  });

  test('AC-1: a trial that cannot write in the system directory is kind goed', async () => {
    const oordeel = await laadOordeel();
    expect(oordeel).toBeTypeOf('function');
    if (oordeel === undefined) return;
    expect(oordeel({ stdout: 'x: Read-only file system', stderr: '' }, true)).toStrictEqual({
      soort: 'goed',
      melding: 'goed',
    });
  });

  test('AC-1: bubblewrap missing (ENOENT) is start-niet with the installation message', async () => {
    const oordeel = await laadOordeel();
    expect(oordeel).toBeTypeOf('function');
    if (oordeel === undefined) return;
    expect(oordeel({ error: enoent(), stdout: '', stderr: '' }, false)).toStrictEqual({
      soort: 'start-niet',
      melding: MELDING_GEEN_BWRAP,
    });
  });

  test('AC-1: another spawn error is start-niet', async () => {
    const oordeel = await laadOordeel();
    expect(oordeel).toBeTypeOf('function');
    if (oordeel === undefined) return;
    const r = oordeel({ error: Object.assign(new Error('x'), { code: 'EACCES' }), stdout: '', stderr: '' }, false);
    expect(r.soort).toBe('start-niet');
    expect(r.melding).toContain('does not start');
  });

  test('AC-1: bubblewrap runs but the worktree got nothing (namespace refused) is start-niet', async () => {
    const oordeel = await laadOordeel();
    expect(oordeel).toBeTypeOf('function');
    if (oordeel === undefined) return;
    const r = oordeel({ stdout: '', stderr: 'bwrap: No permissions to create new namespace' }, false);
    expect(r.soort).toBe('start-niet');
    expect(r.melding).toContain('bubblewrap does not start');
  });

  test('AC-1: the trial wrote outside the worktree is schermt-niet-af with MELDING_PROEF', async () => {
    const oordeel = await laadOordeel();
    expect(oordeel).toBeTypeOf('function');
    if (oordeel === undefined) return;
    expect(oordeel({ stdout: '', stderr: '' }, true)).toStrictEqual({
      soort: 'schermt-niet-af',
      melding: MELDING_PROEF,
    });
    expect(oordeel({ stdout: 'Permission denied', stderr: '' }, true).soort).toBe('schermt-niet-af');
  });
});
