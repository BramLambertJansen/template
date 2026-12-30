// english-conversion-names/AC-13: every `pnpm` name that `sandbox.excludedCommands` takes out of the sandbox has its script
// in package.json.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';

const ROOT = path.resolve(import.meta.dirname, '../..');
const json = (file: string): unknown => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const scripts = z.object({ scripts: z.record(z.string(), z.string()) }).parse(json('package.json')).scripts;
const excluded = z
  .object({ sandbox: z.object({ excludedCommands: z.array(z.string()) }) })
  .parse(json('.claude/settings.json')).sandbox.excludedCommands;

/** The script names of the `pnpm <name> …` patterns. */
const names = excluded.flatMap((pattern) => {
  const name = /^pnpm (?:run )?([^\s*]+)/.exec(pattern)?.[1];
  return name === undefined ? [] : [name];
});

describe('english-conversion-names/AC-13: the pnpm names of excludedCommands', () => {
  test('english-conversion-names/AC-13: every name has a script in package.json', () => {
    expect(names).toContain('pr:merge');
    expect(names.filter((name) => scripts[name] === undefined)).toEqual([]);
  });

  test.each(['metrics', 'issue:lesson'])(
    'english-conversion-names/AC-13: %s is in the list and runs a script',
    (name) => {
      expect(excluded).toContain(`pnpm ${name} *`);
      expect(scripts[name]).toBeDefined();
    },
  );
});
