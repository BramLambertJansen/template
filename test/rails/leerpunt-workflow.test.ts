import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// The issue check of the learning loop (ADR 0078, spec leerlus-bewijs AC-7): minimal permissions, no token in the
// checkout, nothing that closes, reopens or edits issues, and no event text in a shell
// line.
const CHECK = readFileSync('.github/workflows/leerpunt.yml', 'utf8');
// CHANGED (spec leerpunt-bewijs-weg, owner decision 2026-12-22): the cases for the evidence job are gone with its
// workflow; the cases for leerpunt.yml that named AC-3 now name AC-7.

/** The block under a key at a given indentation, up to the next line with that or less indentation. */
function blok(tekst: string, sleutel: string, inspring: number): string {
  const regels = tekst.split('\n');
  const start = regels.findIndex((r) => r === `${' '.repeat(inspring)}${sleutel}:`);
  if (start === -1) return '';
  const rest = regels.slice(start + 1);
  const einde = rest.findIndex((r) => r.trim() !== '' && r.length - r.trimStart().length <= inspring);
  return (einde === -1 ? rest : rest.slice(0, einde)).join('\n');
}

const rechten = (tekst: string) =>
  blok(tekst, 'permissions', 0)
    .split('\n')
    .map((r) => r.trim())
    .filter((r) => r !== '');

/** The steps of the only job, each as a text block. */
function stappen(tekst: string): string[] {
  return tekst.split(/\n(?= {6}- )/).slice(1);
}

describe('leerlus-bewijs/AC-7 permissions', () => {
  test('leerlus-bewijs/AC-7: issue-check: issues write, plus pull-requests read for closedByPullRequestsReferences', () => {
    expect(rechten(CHECK)).toEqual(['issues: write', 'pull-requests: read']);
  });

  test('leerlus-bewijs/AC-7: leerpunt.yml: no permissions per job', () => {
    expectAbsent(CHECK, /^ +permissions:/m, {
      recognizes: ['    permissions:', '  permissions:'],
      allows: ['permissions:'],
    });
  });

  test('leerlus-bewijs/AC-7: triggers', () => {
    expect(CHECK).toMatch(/issues:\n\s+types: \[opened, edited, labeled, reopened, closed\]/);
    expect(CHECK).toMatch(/issue_comment:\n\s+types: \[created\]/);
  });
});

describe('leerlus-bewijs/AC-7 nothing closes, reopens or edits', () => {
  const script = readFileSync('scripts/kit/leerpunt-check.mjs', 'utf8');

  test('leerlus-bewijs/AC-7: the issue-check sets only labels and one comment', () => {
    expectAbsent(script, /\bstate['"]?\s*:/, { recognizes: ['state: ', "'state':", 'state:'], allows: ['statement:'] });
    expectAbsent(script, /method: '(PUT|PATCH)', body: \{ (title|state|labels)/, {
      recognizes: ["method: 'PATCH', body: { state", "method: 'PUT', body: { labels", "method: 'PATCH', body: { title"],
    });
    const schrijf = [...script.matchAll(/api\(\s*(`[^`]*`|'[^']*'),\s*\{\s*method: '(POST|PATCH|PUT|DELETE)'/g)].map(
      (m) => `${m[2] ?? ''} ${m[1] ?? ''}`,
    );
    expect(schrijf).toEqual([
      "POST 'graphql'",
      'POST `${issue}/labels`',
      'DELETE `${issue}/labels/${encodeURIComponent(stap.label)}`',
      'POST `${issue}/comments`',
      "PATCH `repos/${repo}/issues/comments/${String(veld(bestaand, 'id'))}`",
    ]);
    expectAbsent(CHECK, /gh issue (close|reopen|edit)/, {
      recognizes: ['gh issue close 9', 'gh issue reopen', 'gh issue edit'],
    });
  });
});

describe('leerlus-bewijs/AC-7 no token in the environment or the checkout', () => {
  test('leerlus-bewijs/AC-7: no env at workflow or job level', () => {
    expectAbsent(CHECK, /^( {4})?env:/m, { recognizes: ['env:', '    env:'], allows: ['        env:'] });
  });

  test('leerlus-bewijs/AC-7: leerpunt.yml: checkout without a token and with persist-credentials false', () => {
    const checkouts = stappen(CHECK).filter((s) => s.includes('actions/checkout@'));
    expect(checkouts.length).toBeGreaterThan(0);
    for (const s of checkouts) {
      expect(s).toContain('persist-credentials: false');
      expectAbsent(s, /token:/, { recognizes: ['token:', '          token: ${{ secrets.X }}'] });
    }
  });
});

describe('leerlus-bewijs/AC-7 no event text in a shell line', () => {
  test('leerlus-bewijs/AC-7: leerpunt.yml', () => {
    const shell = stappen(CHECK)
      .map((s) => s.split(/\n {8}run: /)[1] ?? '')
      .filter((r) => r !== '');
    expect(shell.length).toBeGreaterThan(0);
    for (const regel of shell)
      expectAbsent(regel, /\$\{\{/, {
        recognizes: ['${{ github.event.issue.body }}', 'echo "${{ x }}"'],
        allows: ['"$RUNNER_TEMP"'],
      });
  });
});
