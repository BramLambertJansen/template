import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// Sandbox exceptions match package.json (WS-03): every pattern names an existing script, and every script that starts
// Docker (runner.sh or docker, directly or through another script) is in excludedCommands and in ask.
type Json = Record<string, unknown>;
interface Config {
  excluded: string[];
  ask: string[];
  scripts: Record<string, string>;
}

function readJson(file: string): Json {
  const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {};
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function section(value: unknown): Json {
  return typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {};
}

function load(settingsFile: string, packageFile: string): Config {
  const settings = readJson(settingsFile);
  const scripts = Object.fromEntries(
    Object.entries(section(readJson(packageFile)['scripts'])).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
  return {
    excluded: strings(section(settings['sandbox'])['excludedCommands']),
    ask: strings(section(settings['permissions'])['ask']),
    scripts,
  };
}

function startsDocker(line: string, base: string): boolean {
  if (/\brunner\.sh\b|\bdocker\b/.test(line)) return true;
  const file = /(?:^|\s)(scripts\/[\w./-]+\.sh)\b/.exec(line)?.[1];
  if (file === undefined) return false;
  try {
    return /\brunner\.sh\b|\bdocker\b/.test(readFileSync(path.join(base, path.basename(file)), 'utf8'));
  } catch {
    return false;
  }
}

function references(line: string): string[] {
  return [...line.matchAll(/\bpnpm (?:run )?([\w:-]+)/g)].flatMap((match) =>
    match[1] === undefined ? [] : [match[1]],
  );
}

function dockerScripts(scripts: Record<string, string>, shellDir: string): string[] {
  const memo = new Map<string, boolean>();
  const visit = (name: string, seen: string[]): boolean => {
    const cached = memo.get(name);
    if (cached !== undefined) return cached;
    const line = scripts[name] ?? '';
    const result =
      startsDocker(line, shellDir) ||
      references(line).some((other) => !seen.includes(other) && visit(other, [...seen, name]));
    memo.set(name, result);
    return result;
  };
  return Object.keys(scripts).filter((name) => visit(name, [name]));
}

// The cloud route (spec cloud-pr-route, ADR 0061 point 5): three exceptions that are not a pnpm script. Exactly these
// three; every other pattern without a pnpm script stays a finding. Changed by that spec (R-TEST-02).
// CHANGED (spec retro, AC-13 and OV-4, R-TEST-02): exactly the two read-only `node` commands of the retro are added.
const GEEN_SCRIPT = new Set([
  'git commit *',
  'git push origin HEAD',
  'gh api *',
  'node scripts/kit/signal-search.mjs *',
  'node scripts/kit/retro.mjs *',
]);

function problems(config: Config, shellDir: string): string[] {
  const missing = config.excluded.flatMap((pattern) => {
    if (GEEN_SCRIPT.has(pattern)) return [];
    const name = /^pnpm ([\w:-]+) \*$/.exec(pattern)?.[1];
    return name !== undefined && name in config.scripts
      ? []
      : [`excludedCommands "${pattern}": script does not exist in package.json`];
  });
  const uncovered = dockerScripts(config.scripts, shellDir).flatMap((name) => [
    ...(config.excluded.includes(`pnpm ${name} *`)
      ? []
      : [`${name}: starts Docker but is missing from excludedCommands`]),
    ...(config.ask.includes(`Bash(pnpm ${name} *)`)
      ? []
      : [`${name}: starts Docker but is missing from permissions.ask`]),
  ]);
  return [...missing, ...uncovered];
}

describe('excludedCommands: the checker itself (fixture)', () => {
  const dir = path.resolve('test/rails/fixtures/excluded-commands');
  const config = load(path.join(dir, 'settings.json'), path.join(dir, 'package.json'));

  test('reports a missing runner script and a pattern for a script that does not exist', () => {
    expect(problems(config, dir)).toStrictEqual([
      'excludedCommands "pnpm db:reset *": script does not exist in package.json',
      'gate:slow: starts Docker but is missing from excludedCommands',
      'gate:slow: starts Docker but is missing from permissions.ask',
      'check:snapshot: starts Docker but is missing from excludedCommands',
      'check:snapshot: starts Docker but is missing from permissions.ask',
    ]);
  });
});

describe('excludedCommands: the cloud route (spec cloud-pr-route)', () => {
  test('only the three named patterns without a pnpm script; a broader pattern stays a finding', () => {
    const config: Config = {
      // retro/AC-13: a broader `node` pattern stays a finding.
      excluded: ['git commit *', 'git push origin HEAD', 'gh api *', 'git push *', 'gh *', 'node scripts/kit/*'],
      ask: [],
      scripts: {},
    };
    expect(problems(config, 'scripts')).toStrictEqual([
      'excludedCommands "git push *": script does not exist in package.json',
      'excludedCommands "gh *": script does not exist in package.json',
      'excludedCommands "node scripts/kit/*": script does not exist in package.json',
    ]);
  });
});

describe('excludedCommands: .claude/settings.json against package.json', () => {
  const config = load('.claude/settings.json', 'package.json');

  test('every pattern names a script that exists', () => {
    // CHANGED (ADR 0091 point 4, step 2): the takeover pattern is out of .claude/settings.json; the exception is gone
    // again.
    expect(problems(config, 'scripts').filter((line) => line.includes('does not exist'))).toStrictEqual([]);
  });

  test('every script that starts Docker is in excludedCommands and in ask', () => {
    expect(problems(config, 'scripts').filter((line) => line.includes('starts Docker'))).toStrictEqual([]);
  });
});
