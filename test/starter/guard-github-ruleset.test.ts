import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide } from '../../starter/hooks/guard.mjs';

// Spec kit-update-text, "The ruleset", "Who": only the owner starts scripts/github-ruleset.mjs. The guard of an app
// refuses it for every role and in every form; reading the file stays as it was.
const env = {
  root: '/repo',
  cwd: '/repo',
  tmp: '/tmp/t',
  migrations: () => ['db/migrations/20260101000000_init.sql'],
  branch: () => 'feat/x',
  ownRoot: () => true,
};

const REFUSAL = 'the owner runs github-ruleset.mjs in a terminal of their own: it changes what main demands';
const ROLES = [undefined, 'developer', 'tester', 'reviewer', 'architect', 'general-purpose'];

function judged(command: string, role?: string, at: typeof env = env) {
  return decide(
    { tool_name: 'Bash', tool_input: { command }, ...(role === undefined ? {} : { agent_type: role }) },
    at,
  );
}

/** The roles for which the command is not refused with the line on the ruleset. */
const notRefused = (command: string, at: typeof env = env) =>
  ROLES.filter((role) => !judged(command, role, at).deny.some((why) => why.includes(REFUSAL))).map(
    (role) => role ?? 'main session',
  );

const SCRIPT = 'scripts/github-ruleset.mjs';

describe('the guard of the starter and github-ruleset.mjs', () => {
  test.each([
    `node ${SCRIPT} acme/app`,
    `node ${SCRIPT} acme/app --without 'lint' 'gate:fast'`,
    `node ${SCRIPT} <owner>/<repo>`,
    `node ${SCRIPT}`,
    `node ./${SCRIPT} acme/app`,
    'node scripts/GitHub-Ruleset.mjs acme/app',
    'node SCRIPTS/GITHUB-RULESET.MJS acme/app',
    `pnpm exec node ${SCRIPT} acme/app`,
    `env node ${SCRIPT} acme/app`,
    `git status && node ${SCRIPT} acme/app`,
    `pnpm lint; node ${SCRIPT} acme/app | cat`,
  ])('kit-update-text/AC-21: %s is refused to every role', (command) => {
    expect(notRefused(command)).toStrictEqual([]);
  });

  test.each([
    'pnpm github:ruleset',
    'pnpm github:ruleset acme/app',
    'pnpm run github:ruleset acme/app',
    'npm run github:ruleset -- acme/app',
    'yarn github:ruleset acme/app',
    'node --run github:ruleset',
    'node --run=github:ruleset -- acme/app',
  ])('kit-update-text/AC-21: %s, by its name in package.json, is refused to every role', (command) => {
    expect(notRefused(command)).toStrictEqual([]);
  });

  // "In every form": other ways to the same file and the same script.
  test.each([
    `node /repo/${SCRIPT} acme/app`,
    `node --no-warnings ${SCRIPT} acme/app`,
    `./${SCRIPT} acme/app`,
    'npm run-script github:ruleset',
    'pnpm --silent github:ruleset acme/app',
    `bash ${SCRIPT} acme/app`,
    `node < ${SCRIPT}`,
    `pnpm node ${SCRIPT} acme/app`,
    'cd scripts && node github-ruleset.mjs acme/app',
    `npx tsx ${SCRIPT} acme/app`,
    `mise exec -- node ${SCRIPT} acme/app`,
    `npm exec node ${SCRIPT} acme/app`,
    `npm exec -- node ${SCRIPT} acme/app`,
    `yarn exec node ${SCRIPT} acme/app`,
    `pnpm dlx tsx ${SCRIPT} acme/app`,
    'pnpm run "/^github:/"',
    'pnpm "/ruleset/"',
  ])('kit-update-text/AC-21: %s is refused to every role too', (command) => {
    expect(notRefused(command)).toStrictEqual([]);
  });

  // A pattern from the command is not run when it can take long.
  test.each(['pnpm run "/(((.*)*)*)*z/"', 'pnpm "/^(g|lint)/"', 'pnpm run "/[g/"'])(
    'kit-update-text/AC-21: %s, a pattern that is more than text, is refused at once',
    (command) => {
      const before = performance.now();
      expect(notRefused(command)).toStrictEqual([]);
      expect(performance.now() - before).toBeLessThan(2000);
    },
  );

  test.each([
    'pnpm --dir /home/claude/app lint',
    'pnpm -C /repo/app install',
    'pnpm test:unit /repo/src/',
    'pnpm --prefix /repo/app/ lint',
    'pnpm lint "/^github/"',
  ])('kit-update-text/AC-21: %s, a path or a pattern that is no script name, is not refused', (command) => {
    expect(notRefused(command)).toHaveLength(ROLES.length);
  });

  test('kit-update-text/AC-21: a pattern that is only text and does not fit is not refused', () => {
    expect(notRefused('pnpm run "/^lint/"')).toHaveLength(ROLES.length);
  });

  test.each(['node scripts/setup.mjs acme/app', './scripts/setup.mjs acme/app'])(
    'kit-update-text/AC-21: %s, a link to the script under another name, is refused to every role',
    (command) => {
      const root = mkdtempSync(path.join(tmpdir(), 'guard-ruleset-'));
      mkdirSync(path.join(root, 'scripts'));
      writeFileSync(path.join(root, SCRIPT), '');
      symlinkSync('github-ruleset.mjs', path.join(root, 'scripts/setup.mjs'));
      try {
        expect(notRefused(command, { ...env, root, cwd: root })).toStrictEqual([]);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
  );

  test.each([
    `cat ${SCRIPT}`,
    `git diff -- ${SCRIPT}`,
    `git diff origin/main -- ${SCRIPT}`,
    `git show HEAD:${SCRIPT}`,
    'grep -n github:ruleset package.json',
  ])('kit-update-text/AC-21: %s stays as it was', (command) => {
    // The neighbour shows that the guard knows the script, so that no refusal below is not an empty answer.
    expect(notRefused(`node ${SCRIPT} acme/app`)).toStrictEqual([]);
    for (const role of ['developer', undefined]) expect(judged(command, role)).toStrictEqual({ deny: [], ask: [] });
    expect(notRefused(command)).toHaveLength(ROLES.length);
  });

  test.each(['node scripts/other.mjs acme/app', 'node scripts/github-rules.mjs', 'pnpm lint'])(
    'kit-update-text/AC-21: another script, %s, stays as it was',
    (command) => {
      expect(notRefused(`node ${SCRIPT} acme/app`)).toStrictEqual([]);
      for (const role of ['developer', undefined]) expect(judged(command, role)).toStrictEqual({ deny: [], ask: [] });
    },
  );
});
