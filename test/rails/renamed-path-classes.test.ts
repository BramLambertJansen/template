// english-conversion-names/AC-28: a renamed file that ships in an app keeps its class. The fixture holds, per file of the
// rename map that shipped before PR 2, its old path in the app, its new one and the class it had then.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';

const ROOT = path.join(import.meta.dirname, '../..');
const read = (file: string): unknown => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));

const ROWS = z
  .array(z.tuple([z.string(), z.string(), z.enum(['kit', 'seed', 'merged', 'generated'])]))
  .parse(read('test/rails/fixtures/renamed-path-classes.json'));

const MAP = z
  .object({ entries: z.array(z.object({ kind: z.string(), old: z.string().optional(), new: z.string().optional() })) })
  .parse(read('.kit/rename-map.json'));

/** A file of `starter/` stands in an app without that folder. */
const inApp = (file: string) => file.replace(/^starter\//, '');
const CLASSES: ReadonlyMap<string, string> = inTemplate(ROOT) ? plan(ROOT).classes : new Map();

describe('english-conversion-names/AC-28: the class of a renamed file', () => {
  test('english-conversion-names/AC-28: the fixture holds rows of the map only, the eight seed files among them', () => {
    const pairs = new Set(
      MAP.entries.flatMap(({ kind, old, new: next }) =>
        kind === 'file' && old !== undefined && next !== undefined ? [`${inApp(old)} ${inApp(next)}`] : [],
      ),
    );

    expect(ROWS.filter(([old, next]) => !pairs.has(`${old} ${next}`))).toStrictEqual([]);
    expect(ROWS.filter(([, , cls]) => cls === 'seed')).toHaveLength(8);
    expect(ROWS.length).toBeGreaterThanOrEqual(115);
  });

  test.each(ROWS)('english-conversion-names/AC-28: %s ships as %s with class %s', (_old, next, cls) => {
    expect(CLASSES.get(next)).toBe(cls);
  });

  test('english-conversion-names/AC-28: no renamed file ships that the fixture does not hold', () => {
    const known = new Set(ROWS.map(([, next]) => next));
    const arrived = MAP.entries.flatMap(({ kind, new: next }) =>
      kind === 'file' && next !== undefined && CLASSES.has(inApp(next)) && !known.has(inApp(next)) ? [next] : [],
    );

    expect(arrived).toStrictEqual([]);
  });
});
