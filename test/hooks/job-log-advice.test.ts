// Spec github-route/AC-25: a long job log is read from the file the Bash tool saves. The call is read from the card row
// "Log of a job", the network forms from the real .claude/settings.json and the `pr:log` advice from the role gate itself.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { roleGateContext } from '../../rails/hooks/lib/role-gate-context.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { projectRoot } from '../../rails/hooks/lib/root.mjs';
import { CARD, cardRows } from '../../scripts/kit/recipes.mjs';
import { expectAbsent } from '../support/absence.ts';
import { commit, removeFixtures, repository, REPOSITORY, write } from '../support/github-route-fixture.ts';

vi.setConfig({ testTimeout: 30_000 });
afterEach(() => {
  vi.unstubAllEnvs();
  removeFixtures();
});

const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');

function logRows() {
  return cardRows(read(CARD)).filter((row) => row.task === 'Log of a job');
}

/** The job-log call as the card row has it, with its placeholders filled. */
function jobLogCall(): string {
  const spans = [...(logRows()[0]?.local ?? '').matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? '');
  const [owner = '', repo = ''] = REPOSITORY.split('/');
  return (spans.find((span) => span.startsWith('gh api ')) ?? '')
    .replace('{owner}', owner)
    .replace('{repo}', repo)
    .replace('<job-id>', '123456');
}

const settingsShape = z.object({ sandbox: z.object({ excludedCommands: z.array(z.string()) }) });
const NETWORK_FORMS = settingsShape.parse(JSON.parse(read('.claude/settings.json'))).sandbox.excludedCommands;
const config = loadConfig(read('.claude/gates.json'));

/** The main session: the payload has no `agent_type`. */
function mainSession(command: string) {
  const ctx = {
    root: '/repo',
    cwd: '/repo',
    config,
    read: () => null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
    networkForms: NETWORK_FORMS,
  };
  const decision = decide({ tool_name: 'Bash', tool_input: { command } }, ctx);
  return { deny: decision.deny, ask: decision.ask };
}

/** The refusal of `pnpm pr:log` on a branch that changes a script: the real gate on a real repository. */
function logFallback(): string {
  const { root } = repository();
  write(root, 'scripts/kit/pr-log.mjs', '// changed on the branch\n');
  commit(root, ['scripts/kit/pr-log.mjs']);
  vi.stubEnv('CLAUDE_PROJECT_DIR', root);
  vi.stubEnv('CLAUDE_CODE_REMOTE', 'true');
  vi.stubEnv('RAILS_ANCHOR', undefined);
  vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
  vi.stubEnv('GIT_CONFIG_SYSTEM', '/dev/null');
  const payload = { tool_name: 'Bash', tool_input: { command: 'pnpm pr:log 12' } };
  const decision = decide(payload, roleGateContext(projectRoot(root), root));
  return decision.deny.filter((reason) => reason.startsWith('pr:log is refused here:')).join('\n');
}

function expectNoTmpdir(text: string): void {
  expectAbsent(text, /TMPDIR/, { recognizes: ['saved under $TMPDIR', '${TMPDIR}/job.log'] });
}

// A redirect operator, not the `>` that closes a placeholder such as `<job-id>`.
function expectNoRedirect(text: string): void {
  expectAbsent(text, /(?:^|[\s`"'])(?:\d|&)?>{1,2}[|&]?\s*[\w$."'~/{<-]/, {
    recognizes: [
      'gh api x > job.log',
      'gh api x >job.log',
      'gh api x > <file>',
      'gh api x >> "$log"',
      'gh api x 2> err',
      'x &> all',
      '`> file`',
    ],
    allows: [
      'actions/jobs/<job-id>/logs',
      'read around ##[error]',
      'in the file the Bash tool names; no redirect), read',
    ],
  });
}

describe('job log advice: the role gate', () => {
  test('github-route/AC-25: the job-log call of the card row is not refused for the main session', () => {
    const call = jobLogCall();
    expect(call).toMatch(/^gh api "repos\/acme\/widget\/actions\/jobs\/123456\/logs"/);
    expect(mainSession(call)).toStrictEqual({ deny: [], ask: [] });
  });

  test.each(['> "$TMPDIR/job.log"', '> $TMPDIR/job.log', '>> "$TMPDIR/job.log"'])(
    'github-route/AC-25: the same call with %s is refused with the network-form reason',
    (redirect) => {
      expect(NETWORK_FORMS).toContain('gh api *');
      expect(mainSession(`${jobLogCall()} ${redirect}`).deny.join('\n')).toContain(
        'Network form: run this as a separate command in the form gh api …; outside this form it runs in the sandbox, ' +
          'without the token proxy and signing service (docs/ENVIRONMENT.md, "Cloud: commit, push, PR and evidence")',
      );
    },
  );
});

describe('job log advice: the texts', () => {
  const cardRow = () => {
    const rows = logRows();
    expect(rows).toHaveLength(1);
    return rows.map((row) => `${row.local}\n${row.cloud}`).join('\n');
  };

  test('github-route/AC-25: the card row names no $TMPDIR', () => {
    expectNoTmpdir(cardRow());
  });

  test('github-route/AC-25: the card row and the message name the file of the Bash tool and forbid a redirect', () => {
    expect(cardRow()).toMatch(/saved by the Bash tool itself, which names the file/);
    expect(cardRow()).toContain('no redirect (refused)');
    expect(logFallback()).toContain('in the file the Bash tool names; no redirect)');
  });

  test('github-route/AC-25: the card row names no redirect', () => {
    expectNoRedirect(cardRow());
  });

  test('github-route/AC-25: the pr:log message of the branch fallback names no $TMPDIR', () => {
    const message = logFallback();
    expect(message).toContain('Read the failed job as on the card');
    expectNoTmpdir(message);
  });

  test('github-route/AC-25: the pr:log message of the branch fallback names no redirect', () => {
    const message = logFallback();
    expect(message).toContain('Read the failed job as on the card');
    expectNoRedirect(message);
  });
});
