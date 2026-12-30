import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { readRegistry } from '../../rails/hooks/lib/task-authority.mjs';
import { OLD_DECISIONS_TEXT, REPO, object } from '../rails/path-table-kit.ts';

// padtabel/AC-14 (ADR 0079 point 8, spec Werking 8): .claude/decisions.json without dead records; readRegistry reads
// the new form and the old registry of 30cc352.
const OLD = object(JSON.parse(OLD_DECISIONS_TEXT));
const TEXT = readFileSync(path.join(REPO, '.claude/decisions.json'), 'utf8');

describe('padtabel/AC-14 decisions.json with only version and requiredChecks', () => {
  // After 30cc352 main may add a mandatory check (ADR 0078: leerpunt-bewijs); no check of 30cc352 may drop out.
  // CHANGED (templateregime AC-7, ADR 0089 point 5): `document-status` is the one check that dropped out on purpose;
  // GitHub guards the decision.
  test('exactly version and requiredChecks, without losing a required check of 30cc352 (padtabel/AC-14)', () => {
    const raw = object(JSON.parse(TEXT));
    expect(Object.keys(raw).sort()).toEqual(['requiredChecks', 'version']);
    expect(raw['version']).toBe(OLD['version']);
    const old: unknown[] = Array.isArray(OLD['requiredChecks']) ? OLD['requiredChecks'] : [null];
    expect(old).toContain('document-status');
    expect(raw['requiredChecks']).not.toContain('document-status');
    expect(raw['requiredChecks']).toEqual(expect.arrayContaining(old.filter((check) => check !== 'document-status')));
  });

  test('readRegistry reads the current registry, decisions empty (padtabel/AC-14)', () => {
    const raw = object(JSON.parse(TEXT));
    expect(readRegistry(TEXT)).toEqual({ version: 1, requiredChecks: raw['requiredChecks'], decisions: [] });
  });

  // CHANGED (english-conversion-contract, rule 4): the frozen records carry the Dutch status words of then, which no
  // reader knows any more; the form with records is read with the words of now.
  test('readRegistry also reads the registry of 30cc352 with its 26 records (padtabel/AC-14)', () => {
    const text = OLD_DECISIONS_TEXT.replaceAll('"geaccepteerd"', '"accepted"')
      .replaceAll('"goedgekeurd"', '"approved"')
      .replaceAll('"vervangen door ', '"superseded by ');
    const registry = readRegistry(text);
    expect(registry.decisions).toHaveLength(26);
    expect(registry.requiredChecks).toEqual(OLD['requiredChecks']);
  });

  test('another key stays an error (padtabel/AC-14)', () => {
    const text = JSON.stringify({ version: 1, requiredChecks: ['gate:fast'], extra: [] });
    expect(() => readRegistry(text)).toThrow();
  });
});
