// Spec github-route/AC-14 (ADR 0120), build PR a2: `pr:reply` runs outside the sandbox without a permission rule,
// `pr:resolve` is gone, and the ruleset of the template and of apps no longer requires resolved review threads.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';

const rules = z.array(z.string()).default([]);
const settingsShape = z.object({
  permissions: z.object({ allow: rules, ask: rules, deny: rules }),
  sandbox: z.object({ excludedCommands: rules }),
});
const settings = settingsShape.parse(JSON.parse(readFileSync('.claude/settings.json', 'utf8')));
const read = (file: string) => readFileSync(file, 'utf8');

describe('settings and package.json', () => {
  test('github-route/AC-14: excludedCommands holds pnpm pr:reply *', () => {
    expect(settings.sandbox.excludedCommands).toContain('pnpm pr:reply *');
  });

  test('github-route/AC-14: pr:reply is in neither allow nor ask', () => {
    const { allow, ask } = settings.permissions;
    expect([...allow, ...ask].filter((rule) => rule.includes('pr:reply'))).toStrictEqual([]);
  });

  test('github-route/AC-14: no list names pnpm pr:resolve', () => {
    const { allow, ask, deny } = settings.permissions;
    const all = [...allow, ...ask, ...deny, ...settings.sandbox.excludedCommands];
    expect(all.filter((rule) => rule.includes('pr:resolve'))).toStrictEqual([]);
  });

  test('github-route/AC-14: package.json has pr:reply and no pr:resolve', () => {
    const shape = z.object({ scripts: z.record(z.string(), z.string()) });
    const { scripts } = shape.parse(JSON.parse(read('package.json')));
    expect({ reply: scripts['pr:reply'], resolve: scripts['pr:resolve'] }).toStrictEqual({
      reply: 'node scripts/kit/pr-reply.mjs',
      resolve: undefined,
    });
  });

  test('github-route/AC-14: the starter settings name neither script', () => {
    const starter = read('starter/.claude/settings.json');
    expect(['pr:reply', 'pr-reply', 'pr:resolve', 'pr-resolve'].filter((name) => starter.includes(name))).toStrictEqual(
      [],
    );
  });
});

describe('ruleset', () => {
  const setting = /required_review_thread_resolution['"]?\s*[:,]\s*(true|false)/g;
  test.each(['scripts/github-ruleset.sh', 'scripts/kit/ruleset-controle.mjs'])(
    'github-route/AC-14: %s sets required_review_thread_resolution false',
    (file) => {
      expect([...read(file).matchAll(setting)].map((match) => match[1])).toStrictEqual(['false']);
    },
  );

  // The starter keeps the setting: its own merge script does not check review threads (owner decision, 2026-12-22).
  test('github-route/AC-14: starter/github/ruleset.json keeps it true', () => {
    expect([...read('starter/github/ruleset.json').matchAll(setting)].map((match) => match[1])).toStrictEqual(['true']);
  });
});
