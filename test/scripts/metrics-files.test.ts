import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { isMeasured, sessionFiles } from '../../scripts/kit/metrics-files.mjs';

// Spec retro, AC-7 (lesson #1622): the file of events without a session id is no measurement.
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function dirWith(...names: string[]): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'metrics-files-'));
  dirs.push(dir);
  for (const name of names) writeFileSync(path.join(dir, name), '{}\n');
  return dir;
}

describe('retro/AC-7 which metrics files count', () => {
  test('retro/AC-7 session files in code-unit order, without onbekend.jsonl and other extensions', () => {
    expect(sessionFiles(dirWith('s1.jsonl', 'S9.jsonl', 'onbekend.jsonl', 'notes.txt'))).toEqual([
      'S9.jsonl',
      's1.jsonl',
    ]);
  });

  test('retro/AC-7 measured: an empty directory or a session file; not: missing or only onbekend.jsonl', () => {
    expect(isMeasured(dirWith())).toBe(true);
    expect(isMeasured(dirWith('s1.jsonl', 'onbekend.jsonl'))).toBe(true);
    expect(isMeasured(dirWith('onbekend.jsonl'))).toBe(false);
    expect(isMeasured(path.join(dirWith(), 'missing'))).toBe(false);
    expect(isMeasured(null)).toBe(false);
    expect(sessionFiles(null)).toEqual([]);
    // METING_DIR on a file is no directory; any other read error is thrown, never read as zero.
    expect(sessionFiles(path.join(dirWith('s1.jsonl'), 's1.jsonl'))).toEqual([]);
    expect(() => sessionFiles('\0')).toThrow();
  });
});
