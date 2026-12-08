// Red tests for open point D (#1316), part 2: the message of the strict channel `bilingual-table` when a status-form
// concept has no document. Today it prints `unknown document "undefined"`; the target says there is no document.
// A given but unknown document keeps `unknown document "<value>"`. The violation key `document:<name>` stays.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { bilingualTableViolations } from '../../scripts/kit/bilingual-table.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { GATES_TEMPLATE } from '../rails/schaduw-kit.ts';

const FIXTURES = path.join(import.meta.dirname, 'fixtures/english-conversion/expand');
const GLOSSARY_HEAD = readFileSync(path.join(FIXTURES, 'glossary-head.md'), 'utf8');

interface Concept {
  pairs: [string, string][];
  form?: string;
  document?: string;
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repo(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'bilingual-document-'));
  dirs.push(dir);
  for (const map of ['.claude', '.kit', 'docs']) mkdirSync(path.join(dir, map), { recursive: true });
  writeFileSync(path.join(dir, '.claude/gates.json'), GATES_TEMPLATE);
  writeFileSync(path.join(dir, 'docs/glossary.md'), `${GLOSSARY_HEAD}| alfa | alpha |\n`);
  writeFileSync(path.join(dir, '.kit/rename-map.json'), JSON.stringify({ version: 1, entries: [] }));
  return dir;
}

function violations(concept: Concept): { key: string; message: string }[] {
  const words = unsafeCast<Parameters<typeof bilingualTableViolations>[1]>({ cfg: concept }, 'test table');
  return bilingualTableViolations(repo(), words);
}

describe('open point D #1316: bilingual-table document message', () => {
  test('a status form without a document says it has no document', () => {
    const found = violations({ pairs: [['alfa', 'alpha']], form: 'status' });
    expect(found.map((v) => v.key)).toStrictEqual(['bilingual-table:document:cfg']);
    expect(found.map((v) => v.message)).toStrictEqual(['bilingual table: cfg has form "status" but has no document']);
  });

  test('a status form without a document never prints the word undefined', () => {
    const found = violations({ pairs: [['alfa', 'alpha']], form: 'status' });
    expect(found.map((v) => v.message).join('\n')).not.toContain('undefined');
  });

  test('a status form with an unknown document keeps the unknown-document message', () => {
    const found = violations({ pairs: [['alfa', 'alpha']], form: 'status', document: 'bogus' });
    expect(found.map((v) => v.key)).toStrictEqual(['bilingual-table:document:cfg']);
    expect(found.map((v) => v.message)).toStrictEqual([
      'bilingual table: cfg has form "status" but unknown document "bogus"',
    ]);
  });
});
