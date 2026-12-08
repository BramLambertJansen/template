import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

// Spec release-versie (docs/template/specs/release-versie.md), design "Build-SHA": the Dockerfile gets, in the
// runtime stage, after the COPY steps, `ARG BUILD_SHA` and sets it as ENV. That the real image shows the value is
// proven only by CI or the owner (AC-9, follow-up PR); this test guards the place in the file.
const lines = readFileSync(path.join(import.meta.dirname, '../../Dockerfile'), 'utf8').split('\n');
const indexOf = (line: string) => lines.indexOf(line);
const lastIndex = (prefix: string) => lines.findLastIndex((line) => line.startsWith(prefix));

test('release-versie: ARG BUILD_SHA staat één keer in de Dockerfile, in de runtime-stage na de laatste COPY', () => {
  const arg = indexOf('ARG BUILD_SHA');
  const runtime = lines.findIndex((line) => line.endsWith(' AS runtime'));

  expect(lines.filter((line) => line.startsWith('ARG BUILD_SHA'))).toStrictEqual(['ARG BUILD_SHA']);
  expect(runtime).toBeGreaterThan(0);
  expect(lastIndex('FROM ')).toBe(runtime);
  expect(arg).toBeGreaterThan(runtime);
  expect(arg).toBeGreaterThan(lastIndex('COPY '));
});

test('release-versie: de runtime-stage zet BUILD_SHA als ENV uit de build-arg, vóór het proces start', () => {
  const env = lines.findIndex((line) => /^ENV BUILD_SHA=\$\{BUILD_SHA\}$/.test(line));

  expect(env).toBeGreaterThan(indexOf('ARG BUILD_SHA'));
  expect(indexOf('ARG BUILD_SHA')).toBeGreaterThan(0);
  expect(env).toBeLessThan(lastIndex('CMD '));
});
