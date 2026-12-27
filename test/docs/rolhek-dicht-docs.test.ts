import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { MIN_CLAUDE_VERSIE } from '../../rails/hooks/lib/claude-versie.mjs';
import { expectAbsent } from '../support/absence';

// Spec rolhek-dicht AC-2 and AC-5: the timeout of the role gate stays 10 s, the loader's comment names closed on failure
// and ENVIRONMENT mirrors the minimum version. The tests that only pinned a wording in the rulebook or the agent-doorloop
// are gone (refactor plan step 3b, R-TEST-02).
const ROLHEK = '.claude/hooks/rolhek.mjs';

function child(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  return Object.entries(value).find(([name]) => name === key)?.[1];
}

function lijst(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** The section under `## <kop>` up to the next level-2 heading. */
function sectie(tekst: string, kop: string): string {
  const start = tekst.indexOf(`\n## ${kop}\n`);
  if (start === -1) throw new Error(`heading "## ${kop}" is missing`);
  const einde = tekst.indexOf('\n## ', start + 1);
  return tekst.slice(start, einde === -1 ? undefined : einde);
}

describe('rolhek-dicht/AC-2: timeout', () => {
  test('rolhek-dicht/AC-2: the role gate hook in .claude/settings.json has timeout 10', () => {
    const settings: unknown = JSON.parse(readFileSync('.claude/settings.json', 'utf8'));
    const hooks = lijst(child(child(settings, 'hooks'), 'PreToolUse')).flatMap((entry) => lijst(child(entry, 'hooks')));
    const rolhek = hooks.filter((hook) => {
      const command = child(hook, 'command');
      return typeof command === 'string' && command.includes(ROLHEK);
    });

    expect(rolhek).toHaveLength(1);
    expect(child(rolhek[0], 'timeout')).toBe(10);
  });
});

describe('rolhek-dicht/AC-5: docs', () => {
  test('rolhek-dicht/AC-5: laden.mjs names onFailure "block" at the timeout and no longer fail-open', () => {
    const laden = readFileSync('.claude/hooks/laden.mjs', 'utf8');
    // CHANGED (english-conversion-comments/AC-17): the JSDoc of laden.mjs is English, "timeout van 10 s" became "timeout of 10 s"
    const blok = laden.split('/**').find((stuk) => stuk.includes('timeout of 10 s'));

    expect(blok).toBeDefined();
    expect(blok).toContain('`onFailure: "block"`');
    expectAbsent(blok ?? '', /fail[- ]?open/i, {
      recognizes: ['fail-open', 'fail open', 'failopen', 'Fail-Open'],
      allows: ['fails closed', '`onFailure: "block"`'],
    });
  });

  test('rolhek-dicht/AC-5: ENVIRONMENT.md has a heading Minimum Claude Code version with MIN_CLAUDE_VERSIE', () => {
    // CHANGED (english-conversion-docs/AC-23): the heading "Minimale Claude Code-versie" became "Minimum Claude Code version"
    const tekst = sectie(readFileSync('docs/ENVIRONMENT.md', 'utf8'), 'Minimum Claude Code version');

    expect(MIN_CLAUDE_VERSIE).toBe('2.1.314');
    // CHANGED (english-conversion-docs/AC-23): "of nieuwer" became "or newer"
    expect(tekst).toContain(`Claude Code ${MIN_CLAUDE_VERSIE} or newer`);
    expect(tekst).toContain('onFailure');
  });
});

describe('rolhek-dicht/AC-3: the rulebook', () => {
  test('rolhek-dicht/AC-3: R-ROLE-09 in docs/framework.md names MIN_CLAUDE_VERSIE', () => {
    const regel = readFileSync('docs/framework.md', 'utf8')
      .split('\n')
      .find((l) => l.includes('**R-ROLE-09**'));

    expect(MIN_CLAUDE_VERSIE).toBe('2.1.314');
    expect(regel).toBeDefined();
    expect(regel).toContain(`minimum Claude Code ${MIN_CLAUDE_VERSIE}`);
  });
});
