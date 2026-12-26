import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// Two versions that a file of the kit ties to package.json. Renovate in an app does not propose them: they come with a kit
// release. This test ships, so that a release that moves only one side is red in the app too.
const read = (file: string): string => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

function match(source: string, pattern: RegExp): string[] {
  const found = pattern.exec(source);
  if (found === null) throw new Error(`not found: ${String(pattern)}`);
  return found.slice(1);
}

test('the Playwright image in compose.yaml has the version of @playwright/test', () => {
  const [version] = match(read('package.json'), /"@playwright\/test":\s*"(\d+\.\d+\.\d+)"/);
  const images = [...read('compose.yaml').matchAll(/image: mcr\.microsoft\.com\/playwright:v([\d.]+)-/g)];

  expect(images.map((image) => image[1])).toStrictEqual([version]);
});

test('Node in mise.toml fits engines.node in package.json', () => {
  // The form of the kit: a lowest version and the major that is too new.
  const range = match(read('package.json'), /"engines":\s*\{\s*"node":\s*">=(\d+)\.(\d+) <(\d+)"/).map(Number);
  const [major = 0, minor = 0] = match(read('mise.toml'), /^node = "(\d+)\.(\d+)\.\d+"/m).map(Number);
  const [lowestMajor = 0, lowestMinor = 0, tooNew = 0] = range;

  expect(major > lowestMajor || (major === lowestMajor && minor >= lowestMinor), 'not below the range').toBe(true);
  expect(major, 'not above the range').toBeLessThan(tooNew);
});
