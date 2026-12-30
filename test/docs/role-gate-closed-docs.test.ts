import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { MIN_CLAUDE_VERSION } from '../../rails/hooks/lib/claude-version.mjs';
import { expectAbsent } from '../support/absence';

// Spec rolhek-dicht AC-2 and AC-5: the timeout of the role gate stays 10 s, the loader's comment names closed on failure
// and ENVIRONMENT mirrors the minimum version. The tests that only pinned a wording in the rulebook or the agent-doorloop
// are gone (refactor plan step 3b, R-TEST-02).
const ROLE_GATE = '.claude/hooks/role-gate.mjs';

function child(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  return Object.entries(value).find(([name]) => name === key)?.[1];
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** The section under `## <heading>` up to the next level-2 heading. */
function section(text: string, heading: string): string {
  const start = text.indexOf(`\n## ${heading}\n`);
  if (start === -1) throw new Error(`heading "## ${heading}" is missing`);
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start, end === -1 ? undefined : end);
}

describe('rolhek-dicht/AC-2: timeout', () => {
  test('rolhek-dicht/AC-2: the role gate hook in .claude/settings.json has timeout 10', () => {
    const settings: unknown = JSON.parse(readFileSync('.claude/settings.json', 'utf8'));
    const hooks = list(child(child(settings, 'hooks'), 'PreToolUse')).flatMap((entry) => list(child(entry, 'hooks')));
    const roleGate = hooks.filter((hook) => {
      const command = child(hook, 'command');
      return typeof command === 'string' && command.includes(ROLE_GATE);
    });

    expect(roleGate).toHaveLength(1);
    expect(child(roleGate[0], 'timeout')).toBe(10);
  });
});

describe('rolhek-dicht/AC-5: docs', () => {
  test('rolhek-dicht/AC-5: loader.mjs names onFailure "block" at the timeout and no longer fail-open', () => {
    const load = readFileSync('.claude/hooks/loader.mjs', 'utf8');
    // CHANGED (english-conversion-contract/AC-25): the JSDoc of loader.mjs is English, "timeout van 10 s" became "timeout of 10 s"
    const block = load.split('/**').find((piece) => piece.includes('timeout of 10 s'));

    expect(block).toBeDefined();
    expect(block).toContain('`onFailure: "block"`');
    expectAbsent(block ?? '', /fail[- ]?open/i, {
      recognizes: ['fail-open', 'fail open', 'failopen', 'Fail-Open'],
      allows: ['fails closed', '`onFailure: "block"`'],
    });
  });

  test('rolhek-dicht/AC-5: ENVIRONMENT.md has a heading Minimum Claude Code version with MIN_CLAUDE_VERSION', () => {
    // CHANGED (english-conversion-docs/AC-23): the heading "Minimale Claude Code-versie" became "Minimum Claude Code version"
    const text = section(readFileSync('docs/ENVIRONMENT.md', 'utf8'), 'Minimum Claude Code version');

    expect(MIN_CLAUDE_VERSION).toBe('2.1.314');
    // CHANGED (english-conversion-docs/AC-23): "of nieuwer" became "or newer"
    expect(text).toContain(`Claude Code ${MIN_CLAUDE_VERSION} or newer`);
    expect(text).toContain('onFailure');
  });
});

describe('rolhek-dicht/AC-3: the rulebook', () => {
  test('rolhek-dicht/AC-3: R-ROLE-09 in docs/framework.md names MIN_CLAUDE_VERSION', () => {
    const line = readFileSync('docs/framework.md', 'utf8')
      .split('\n')
      .find((l) => l.includes('**R-ROLE-09**'));

    expect(MIN_CLAUDE_VERSION).toBe('2.1.314');
    expect(line).toBeDefined();
    expect(line).toContain(`minimum Claude Code ${MIN_CLAUDE_VERSION}`);
  });
});
