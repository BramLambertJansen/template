import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { expectNegativeTable } from '../support/negative-table.ts';

// spec botgesprekken-sluiten (docs/template/specs/botgesprekken-sluiten.md, ADR 0098): AC-9 and AC-10, the bare
// mutations and the delete route for review comments, closed for every role. The shape follows
// test/hooks/rolhek-pr-merge.test.ts.
// CHANGED (owner decision, 2026-12-22, ADR 0120, R-TEST-02): the tests of AC-7, AC-8 and AC-11 left with the close script;
// `pnpm pr:reply` replaces it (test/hooks/rolhek-github-route-reply.test.ts).
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

// `expectNegativeTable` fails with the rows that are not guarded (since lesson #875 already as an AssertionError); here
// that becomes an assertion on that message, so that a row that is not yet refused fails as an assertion (SubagentStop
// hook) and the message names the rows.
function verwachtTabel<B>(tabel: Parameters<typeof expectNegativeTable<B>>[0]): void {
  let melding = '';
  try {
    expectNegativeTable(tabel);
  } catch (error) {
    melding = error instanceof Error ? error.message : String(error);
  }
  expect(melding, 'every row of the negative table is guarded').toBe('');
}

interface Opties {
  agent?: string;
  vertrouwd?: boolean;
  cwd?: string;
}

function beslis(command: string, opties: Opties = {}) {
  return decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: opties.agent ?? '' },
    {
      root: '/repo',
      cwd: opties.cwd ?? '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
      mergeTrusted: opties.vertrouwd ?? true,
    },
  );
}

function verdict(command: string, opties: Opties = {}) {
  const decision = beslis(command, opties);
  if (decision.deny.length > 0) return { uitslag: 'deny', reden: decision.deny.join('; ') };
  if (decision.ask.length > 0) return { uitslag: 'ask', reden: decision.ask.join('; ') };
  return { uitslag: decision.allow === true ? 'allow' : 'context', reden: '' };
}

const SUBAGENTS = ['developer', 'tester', 'architect', 'reviewer', 'docs'];
const ROLLEN = ['hoofdsessie', ...SUBAGENTS];
const alsRol = (rol: string): Opties => (rol === 'hoofdsessie' ? {} : { agent: rol });
const weigertMet = (command: string, reden: string, rol: string) =>
  beslis(command, alsRol(rol)).deny.join('; ').includes(reden);

const REDEN_MUTATIE = 'gh api: only the owner sets labels, reviews and statuses';
const REDEN_WISROUTE = 'gh api: only the owner changes or deletes a review comment, for every role (ADR 0098)';

// The bare mutations: for the main session and every subagent the same reason as for labels, reviews and statuses
// (AC-9).
const MUTATIES = [
  'resolveReviewThread',
  'unresolveReviewThread',
  'deletePullRequestReviewComment',
  'updatePullRequestReviewComment',
  'minimizeComment',
  'unminimizeComment',
];
const mutatieCommand = (naam: string) =>
  `gh api graphql -f query='mutation { ${naam}(input: {threadId: "x"}) { thread { id } } }'`;
const LEES_QUERY = "gh api graphql -f query='query { viewer { login } }'";

describe('botgesprekken-sluiten/AC-9 bare mutations on review conversations and comments are closed for every role', () => {
  describe.each(ROLLEN)('%s', (rol) => {
    test('botgesprekken-sluiten/AC-9: every mutation gives the existing reason (negative table; the read query is the base)', () => {
      verwachtTabel({
        base: LEES_QUERY,
        check: (command) => !weigertMet(command, REDEN_MUTATIE, rol),
        cases: MUTATIES.map((naam) => ({ name: naam, change: () => mutatieCommand(naam) })),
      });
    });
  });

  test.each(MUTATIES)(
    'botgesprekken-sluiten/AC-9: %s: the main session gets a deny with the existing reason',
    (naam) => {
      const uitslag = verdict(mutatieCommand(naam));
      expect(uitslag.uitslag).toBe('deny');
      expect(uitslag.reden).toContain(REDEN_MUTATIE);
    },
  );
});

// The delete route (AC-10): `gh api` that changes or deletes a review comment, for every role, also the main session.
// The table of the spec.
const LEES_OPMERKING = 'gh api repos/o/r/pulls/comments/1';
const WEIGERINGEN = [
  'gh api -X DELETE repos/o/r/pulls/comments/1',
  'gh api -XDELETE repos/o/r/pulls/comments/1',
  'gh api -iX DELETE repos/o/r/pulls/comments/1',
  'gh api -X=DELETE repos/o/r/pulls/comments/1',
  'gh api --method=delete repos/o/r/pulls/comments/1',
  'gh api -X PUT repos/o/r/pulls/comments/1',
  'gh api --method PATCH repos/o/r/pulls/comments/1 -f body=x',
  'gh api repos/o/r/pulls/comments/1 -f body=x',
  'gh api repos/o/r/pulls/comments/1 --field body=x',
  'gh api repos/o/r/pulls/comments/1 --raw-field body=x',
  'gh api repos/o/r/pulls/comments/1 -F body=@-',
  'gh api repos/o/r/pulls/comments/1 --input f.json',
  'gh api -X DELETE /repos/O/R/Pulls/Comments/1/',
  "gh api -X DELETE 'repos/o/r/pulls/comments/1?x=1'",
  "gh api -X DELETE 'repos/o/r/pulls/comments/1#x'",
  'gh api -X DELETE https://api.github.com/repos/o/r/pulls/comments/1',
  "gh api -X DELETE 'repos/{owner}/{repo}/pulls/comments/1'",
  'gh api -X DELETE repositories/1/pulls/comments/1',
  'gh -R o/r api -X DELETE repos/o/r/pulls/comments/1',
  'gh --repo=o/r api -X DELETE repos/o/r/pulls/comments/1',
  '/usr/bin/gh api -X DELETE repos/o/r/pulls/comments/1',
  'command gh api -X DELETE repos/o/r/pulls/comments/1',
];

describe('botgesprekken-sluiten/AC-10 delete route closed: changing or deleting a review comment via gh api, for every role', () => {
  describe.each(ROLLEN)('%s', (rol) => {
    test('botgesprekken-sluiten/AC-10: every writing form gives the reason of the delete route (negative table; the read form is the base)', () => {
      verwachtTabel({
        base: LEES_OPMERKING,
        check: (command) => !weigertMet(command, REDEN_WISROUTE, rol),
        cases: WEIGERINGEN.map((command) => ({ name: command, change: () => command })),
      });
    });
  });

  // The reviewer may never run `gh api` itself (existing rule, framework §8), so it is not in this list.
  test('botgesprekken-sluiten/AC-10: the main session and the subagent may read a comment: no deny', () => {
    expect(beslis(LEES_OPMERKING).deny).toStrictEqual([]);
    for (const agent of ['developer', 'tester', 'architect', 'docs']) {
      expect(beslis(LEES_OPMERKING, { agent }).deny).toStrictEqual([]);
    }
  });

  test('botgesprekken-sluiten/AC-10: -X GET: the main session gets no deny; a subagent keeps the existing deny (only reading options), not the one of the delete route', () => {
    const command = 'gh api -X GET repos/o/r/pulls/comments/1';
    expect(beslis(command).deny).toStrictEqual([]);
    for (const agent of SUBAGENTS) {
      expect(beslis(command, { agent }).deny.length).toBeGreaterThan(0);
      expect(weigertMet(command, REDEN_WISROUTE, agent)).toBe(false);
    }
  });

  test('botgesprekken-sluiten/AC-10: the reply route of the main session gives no deny; a subagent keeps the existing deny (writing via gh api), not the one of the delete route', () => {
    const commands = [
      'gh api -X POST repos/o/r/pulls/12/comments/1/replies -F body=@antwoord.md',
      'gh api -X POST repos/BramLambertJansen/template/pulls/803/comments/4617193252/replies -F body=@antwoord.md',
    ];
    for (const command of commands) {
      expect(beslis(command).deny).toStrictEqual([]);
      for (const agent of SUBAGENTS) {
        expect(beslis(command, { agent }).deny.length).toBeGreaterThan(0);
        expect(weigertMet(command, REDEN_WISROUTE, agent)).toBe(false);
      }
    }
  });
});
