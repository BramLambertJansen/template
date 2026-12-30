import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { expectAbsent } from '../support/absence';

// PR #1264, finding 6: the reviewer stays read-only (R-WORK-11). The main session runs `review-package.mjs`
// and passes the path; the reviewer only reads the package file under `.reviewpakket/`.
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

function verdict(command: string, agent: string) {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: agent },
    {
      root: '/repo',
      cwd: '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
    },
  );
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return 'allow';
}

const COMMANDS = ['node scripts/kit/review-package.mjs', 'node scripts/kit/review-package.mjs --sinds 1234567'];

describe('role gate: review-package.mjs is for the main session, not the reviewer', () => {
  test.each(COMMANDS)('reviewer: %s → deny', (command) => {
    expect(verdict(command, 'reviewer')).toBe('deny');
  });

  test.each(COMMANDS)('main session: %s → allow', (command) => {
    expect(verdict(command, '')).toBe('allow');
  });
});

// R-TEST-02: structure, not a whole sentence.
describe('reviewer.md step 1: read the package, do not make it', () => {
  const reviewer = readFileSync('.claude/agents/reviewer.md', 'utf8');
  const step1 = reviewer.split('\n').find((line) => line.startsWith('1. ')) ?? '';

  test('step 1 names a path under .reviewpakket/', () => {
    expect(step1).toMatch(/\.reviewpakket\//);
  });

  test('step 1 does not prescribe running node scripts/kit/review-package.mjs', () => {
    expectAbsent(step1, /node\s+(?:\.\/)?scripts\/kit\/review-package\.mjs/, {
      recognizes: [
        'node scripts/kit/review-package.mjs',
        'node scripts/kit/review-package.mjs --sinds <sha>',
        'node ./scripts/kit/review-package.mjs',
      ],
      allows: [
        'the main session runs `review-package.mjs`',
        'the package file `.reviewpakket/<branch>-<sha>.md`',
        'the review package (reviewpakket)',
      ],
    });
  });

  test('step 1 keeps the facts command and the diff fallback', () => {
    expect(step1).toMatch(/node scripts\/kit\/facts\.mjs gates specs phase/);
    expect(step1).toMatch(/git diff origin\/main\.\.\.HEAD/);
  });
});
