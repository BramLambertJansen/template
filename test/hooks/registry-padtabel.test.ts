import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { readRegistry } from '../../rails/hooks/lib/task-authority.mjs';
import { OUDE_DECISIONS_TEKST, REPO, object } from '../rails/padtabel-kit';

// padtabel/AC-14 (ADR 0079 point 8, spec Werking 8): .claude/decisions.json without dead records; readRegistry reads
// the new form and the old registry of 30cc352.
const OUD = object(JSON.parse(OUDE_DECISIONS_TEKST));
const TEKST = readFileSync(path.join(REPO, '.claude/decisions.json'), 'utf8');

describe('padtabel/AC-14 decisions.json with only version and requiredChecks', () => {
  // After 30cc352 main may add a mandatory check (ADR 0078: leerpunt-bewijs); no check of 30cc352 may drop out.
  // CHANGED (templateregime AC-7, ADR 0089 point 5): `document-status` is the one check that dropped out on purpose;
  // GitHub guards the decision.
  test('exactly version and requiredChecks, without losing a required check of 30cc352 (padtabel/AC-14)', () => {
    const ruw = object(JSON.parse(TEKST));
    expect(Object.keys(ruw).sort()).toEqual(['requiredChecks', 'version']);
    expect(ruw['version']).toBe(OUD['version']);
    const oud: unknown[] = Array.isArray(OUD['requiredChecks']) ? OUD['requiredChecks'] : [null];
    expect(oud).toContain('document-status');
    expect(ruw['requiredChecks']).not.toContain('document-status');
    expect(ruw['requiredChecks']).toEqual(expect.arrayContaining(oud.filter((check) => check !== 'document-status')));
  });

  test('readRegistry reads the current registry, decisions empty (padtabel/AC-14)', () => {
    const ruw = object(JSON.parse(TEKST));
    expect(readRegistry(TEKST)).toEqual({ version: 1, requiredChecks: ruw['requiredChecks'], decisions: [] });
  });

  test('readRegistry also reads the registry of 30cc352 with its 26 records (padtabel/AC-14)', () => {
    const registry = readRegistry(OUDE_DECISIONS_TEKST);
    expect(registry.decisions).toHaveLength(26);
    expect(registry.requiredChecks).toEqual(OUD['requiredChecks']);
  });

  test('another key stays an error (padtabel/AC-14)', () => {
    const tekst = JSON.stringify({ version: 1, requiredChecks: ['gate:fast'], extra: [] });
    expect(() => readRegistry(tekst)).toThrow();
  });
});
