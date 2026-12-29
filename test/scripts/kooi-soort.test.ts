import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { MESSAGE_NO_BWRAP, MESSAGE_TRIAL } from '../../scripts/kit/kooi.mjs';

// tests-naar-vermogen/AC-1: the trial of the cage gives, besides the message, a structured kind
// (`goed`, `start-niet`, `schermt-niet-af`). `oordeelProef(r, binnenGeschreven)` is the new export with the same
// input as `beoordeelProef`; it returns `{ soort, melding }`.
type Input = { error?: Error; stdout: string; stderr: string };
type Verdict = { kind: string; message: string };
type VerdictFn = (r: Input, writtenInside: boolean) => Verdict;

function isVerdictFn(value: unknown): value is VerdictFn {
  return typeof value === 'function';
}

async function loadVerdict(): Promise<VerdictFn | undefined> {
  const mod: unknown = await import(/* @vite-ignore */ path.join(import.meta.dirname, '../../scripts/kit/kooi.mjs'));
  const fn: unknown = typeof mod === 'object' && mod !== null ? Reflect.get(mod, 'verdictTrial') : undefined;
  return isVerdictFn(fn) ? fn : undefined;
}

function enoent(): Error {
  return Object.assign(new Error('spawn bwrap ENOENT'), { code: 'ENOENT' });
}

describe('kooi: kind of the trial result (tests-naar-vermogen/AC-1)', () => {
  test('AC-1: kooi.mjs exports verdictTrial', async () => {
    expect(await loadVerdict(), 'export verdictTrial of scripts/kit/kooi.mjs').toBeTypeOf('function');
  });

  test('AC-1: a trial that cannot write in the system directory is kind goed', async () => {
    const verdict = await loadVerdict();
    expect(verdict).toBeTypeOf('function');
    if (verdict === undefined) return;
    expect(verdict({ stdout: 'x: Read-only file system', stderr: '' }, true)).toStrictEqual({
      kind: 'goed',
      message: 'goed',
    });
  });

  test('AC-1: bubblewrap missing (ENOENT) is start-niet with the installation message', async () => {
    const verdict = await loadVerdict();
    expect(verdict).toBeTypeOf('function');
    if (verdict === undefined) return;
    expect(verdict({ error: enoent(), stdout: '', stderr: '' }, false)).toStrictEqual({
      kind: 'start-niet',
      message: MESSAGE_NO_BWRAP,
    });
  });

  test('AC-1: another spawn error is start-niet', async () => {
    const verdict = await loadVerdict();
    expect(verdict).toBeTypeOf('function');
    if (verdict === undefined) return;
    const r = verdict({ error: Object.assign(new Error('x'), { code: 'EACCES' }), stdout: '', stderr: '' }, false);
    expect(r.kind).toBe('start-niet');
    expect(r.message).toContain('does not start');
  });

  test('AC-1: bubblewrap runs but the worktree got nothing (namespace refused) is start-niet', async () => {
    const verdict = await loadVerdict();
    expect(verdict).toBeTypeOf('function');
    if (verdict === undefined) return;
    const r = verdict({ stdout: '', stderr: 'bwrap: No permissions to create new namespace' }, false);
    expect(r.kind).toBe('start-niet');
    expect(r.message).toContain('bubblewrap does not start');
  });

  test('AC-1: the trial wrote outside the worktree is schermt-niet-af with MESSAGE_TRIAL', async () => {
    const verdict = await loadVerdict();
    expect(verdict).toBeTypeOf('function');
    if (verdict === undefined) return;
    expect(verdict({ stdout: '', stderr: '' }, true)).toStrictEqual({
      kind: 'schermt-niet-af',
      message: MESSAGE_TRIAL,
    });
    expect(verdict({ stdout: 'Permission denied', stderr: '' }, true).kind).toBe('schermt-niet-af');
  });
});
