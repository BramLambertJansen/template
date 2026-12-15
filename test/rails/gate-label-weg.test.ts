import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// compacte-kennisbasis-rails/AC-14 (label part) and AC-16: the gate label and its helper no longer exist.
describe('compacte-kennisbasis-rails/AC-14: the gate label is gone', () => {
  test('compacte-kennisbasis-rails/AC-14 package.json has no script pr:label-gate', () => {
    const tekst = readFileSync('package.json', 'utf8');

    expect(tekst).not.toContain('pr:label-gate');
    expect(tekst).not.toContain('pr-gate-label');
  });

  test('compacte-kennisbasis-rails/AC-14 scripts/kit/pr-gate-label.mjs does not exist', () => {
    expect(existsSync('scripts/kit/pr-gate-label.mjs')).toBe(false);
  });

  test('compacte-kennisbasis-rails/AC-14 guard.yml does not react to labeled or unlabeled and names no label', () => {
    const tekst = readFileSync('.github/workflows/guard.yml', 'utf8');
    const types = /pull_request_target:\s*\n\s*types:\s*\[([^\]]*)\]/.exec(tekst)?.[1] ?? '';

    expect(types).toContain('synchronize');
    expect(types).not.toMatch(/labeled/);
    expect(tekst).not.toMatch(/label/i);
  });

  test('compacte-kennisbasis-rails/AC-14 the ratchet message names no label', () => {
    expect(readFileSync('scripts/kit/ratchet.mjs', 'utf8')).not.toMatch(/label/i);
  });
});
