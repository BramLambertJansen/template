// Spec starter-release (ADR 0130): the settings for the command, the ruleset for the tags of the starter, and that neither
// ships to an app.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { expectAbsent } from '../support/absence.ts';
import { assemble } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const REPO = path.join(import.meta.dirname, '../..');
const RULESET = 'scripts/kit/starter-tags-ruleset.json';
const NAMES = /starter:release|starter-release/;

const settingsFile = z.looseObject({
  permissions: z.looseObject({ allow: z.array(z.string()), ask: z.array(z.string()) }),
  sandbox: z.looseObject({ excludedCommands: z.array(z.string()) }),
});

test('starter-release/AC-23: the command runs outside the sandbox and has no allow or ask rule', () => {
  const settings = settingsFile.parse(JSON.parse(readFileSync(path.join(REPO, '.claude/settings.json'), 'utf8')));
  expect(settings.sandbox.excludedCommands).toContain('pnpm starter:release *');
  const rules = [...settings.permissions.allow, ...settings.permissions.ask];
  expect(rules.length).toBeGreaterThan(0);
  expect(rules.filter((rule) => NAMES.test(rule))).toStrictEqual([]);
});

test('starter-release/AC-24: the ruleset keeps a release tag of the starter from moving or going', () => {
  expect(existsSync(path.join(REPO, RULESET)), `${RULESET} exists`).toBe(true);
  const ruleset = z
    .looseObject({
      target: z.string(),
      enforcement: z.string(),
      conditions: z.looseObject({
        ref_name: z.looseObject({ include: z.array(z.string()), exclude: z.array(z.string()).optional() }),
      }),
      rules: z.array(z.looseObject({ type: z.string() })),
      bypass_actors: z.array(z.unknown()).optional(),
    })
    .parse(JSON.parse(readFileSync(path.join(REPO, RULESET), 'utf8')));
  expect([ruleset.target, ruleset.enforcement]).toStrictEqual(['tag', 'active']);
  expect(ruleset.conditions.ref_name.include).toStrictEqual(['refs/tags/template-v*']);
  expect(ruleset.conditions.ref_name.exclude ?? []).toStrictEqual([]);
  expect(ruleset.rules.map((rule) => rule.type).sort()).toStrictEqual(['deletion', 'update']);
  expect(ruleset.bypass_actors ?? []).toStrictEqual([]);
});

// Only the template assembles its own repository (starter-release/AC-25).
describe('the assembly of the real repository', () => {
  let target = '';
  let files: string[] = [];
  beforeAll(() => {
    if (!inTemplate(REPO)) return;

    target = mkdtempSync(path.join(tmpdir(), 'starter-release-settings-'));
    assemble(target, { repo: REPO, trial: true });
    files = readdirSync(target, { recursive: true, encoding: 'utf8' });
  });
  afterAll(() => {
    rmSync(target, { recursive: true, force: true });
  });

  test('starter-release/AC-23: holds no starter-release file and does not name the command', () => {
    if (!inTemplate(REPO)) return;

    expect(files).toEqual(expect.arrayContaining(['package.json', path.join('.claude', 'settings.json')]));
    expect(files.filter((file) => path.basename(file).includes('starter-release'))).toStrictEqual([]);
    for (const file of ['package.json', '.claude/settings.json']) {
      const text = readFileSync(path.join(target, file), 'utf8');
      expectAbsent(text, NAMES, { recognizes: ['pnpm starter:release *', 'scripts/kit/starter-release.mjs'] });
    }
  });

  test('starter-release/AC-24: does not hold the ruleset for the tags of the starter', () => {
    if (!inTemplate(REPO)) return;

    expect(existsSync(path.join(REPO, RULESET)), `${RULESET} exists`).toBe(true);
    expect(files.filter((file) => file.endsWith(path.basename(RULESET)))).toStrictEqual([]);
  });
});
