import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

// The real hook script (rails/hooks/rolhek.mjs) with real stdin payloads: exit code and output as Claude Code reads
// them.
// Exit 2 blocks; an internal error is exit 2 too (fails closed, framework §8).
const root = process.cwd();
// The test does not depend on the real origin: in the template repo maintenance mode is on (ADR 0045 point 8) and a
// voorReview path gives no ask. This way the script sees the origin of an app, where the mode is off.
const APP_ORIGIN = {
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'remote.origin.url',
  GIT_CONFIG_VALUE_0: 'https://github.com/acme/app.git',
};

function run(
  input: string,
  origin: Record<string, string> = APP_ORIGIN,
): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync('node', ['rails/hooks/rolhek.mjs'], {
    input,
    encoding: 'utf8',
    env: { ...process.env, ...origin, CLAUDE_PROJECT_DIR: root },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const bash = (command: string) => JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: root });

test('verboden: exit 2 met de reden op stderr', () => {
  const result = run(bash('git push origin main'));

  // cloud-netwerkvorm/AC-16 (R-TEST-02): `git push origin main` gives only the main reason; the network-form notice
  // dropped off (follow-up to the review of #890, N-5).
  expect([result.status, result.stderr.trim()]).toStrictEqual([
    2,
    ['rolhek: push naar main is verboden; open een PR'].join('\n'),
  ]);
});

test('beschermd pad in voorReview voor de hoofdsessie: permissionDecision ask', () => {
  const result = run(bash('echo x > scripts/x.ts'));
  const output: unknown = JSON.parse(result.stdout);

  expect(result.status).toBe(0);
  expect(output).toMatchObject({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask' } });
});

test('beschermd pad in voorReview in de template-repo (onderhoudsmodus): alleen een melding, geen ask', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rolhek-onderhoud-'));
  try {
    mkdirSync(path.join(dir, '.claude'));
    writeFileSync(
      path.join(dir, '.claude/gates.json'),
      JSON.stringify({
        ...loadConfig(readFileSync('.claude/gates.json', 'utf8')),
        onderhoud: { repository: 'BramLambertJansen/template' },
      }),
    );
    for (const args of [
      ['init', '-q'],
      ['add', '.'],
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-qm', 'test: maintenance fixture'],
      ['update-ref', 'refs/remotes/origin/main', 'HEAD'],
    ])
      execFileSync('git', args, { cwd: dir });
    const template = { ...APP_ORIGIN, GIT_CONFIG_VALUE_0: 'https://github.com/BramLambertJansen/template.git' };
    const input = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'echo x > scripts/x.ts' }, cwd: dir });
    const result = run(input, template);

    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).not.toContain('"permissionDecision":"ask"');
    expect(result.stdout).toContain('noem het in de PR');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('bestaande test wijzigen: door, met context voor de PR', () => {
  const payload = JSON.stringify({
    tool_name: 'Edit',
    tool_input: { file_path: `${root}/test/hooks/rolhek.test.ts`, old_string: 'Rolhek', new_string: 'Het rolhek' },
    cwd: root,
  });
  const result = run(payload);

  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ hookSpecificOutput: { hookEventName: 'PreToolUse' } });
  expect(result.stdout).toContain('is een bestaande test: noem de wijziging met reden in de PR');
});

test('gewoon commando: door, zonder uitvoer', () => {
  expect(run(bash('ls'))).toStrictEqual({ status: 0, stdout: '', stderr: '' });
});

// ADR 0047 (consequences): paths count from the git root of the session (a worktree), not from CLAUDE_PROJECT_DIR. From
// CLAUDE_PROJECT_DIR, src/core/ of the worktree lay outside the repo (or under .claude/**) and the verdict was wrong.
test('in een andere worktree: scripts/ van die worktree is een gate in voorReview (ask)', () => {
  const worktree = mkdtempSync(path.join(tmpdir(), 'rolhek-worktree-'));
  spawnSync('git', ['init', '-q'], { cwd: worktree });
  cpSync('.claude/gates.json', path.join(worktree, '.claude/gates.json'));
  const payload = JSON.stringify({
    tool_name: 'Write',
    tool_input: { file_path: path.join(worktree, 'scripts/x.ts'), content: 'export {};\n' },
    cwd: worktree,
  });
  const result = run(payload);

  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ hookSpecificOutput: { permissionDecision: 'ask' } });
});

test('kapotte invoer: faalt dicht (exit 2)', () => {
  const result = run('geen json');

  expect([result.status, result.stderr.startsWith('rolhek: internal error, therefore refused')]).toStrictEqual([
    2,
    true,
  ]);
});

test('.claude/settings.json registreert het rolhek voor Edit, Write en Bash', () => {
  const settings = readFileSync('.claude/settings.json', 'utf8');

  expect(settings).toContain('"matcher": "Edit|Write|MultiEdit|NotebookEdit|Bash|mcp__.*"');
  expect(settings).toContain('.claude/hooks/rolhek.mjs');
});

// WS-06: MCP tools under the role gate. A subagent may not use them (exit 2); the main session asks the owner (ask).
const mcpCall = (tool: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ tool_name: tool, tool_input: {}, cwd: root, ...extra });

test('MCP-tool door een subagent: exit 2 met de reden op stderr', () => {
  const result = run(mcpCall('mcp__claude_ai_Supabase__apply_migration', { agent_type: 'developer' }));

  expect([result.status, result.stderr.startsWith('rolhek: ')]).toStrictEqual([2, true]);
  expect(result.stderr).not.toContain('internal error');
});

test('MCP-tool door de hoofdsessie: permissionDecision ask', () => {
  const result = run(mcpCall('mcp__claude_ai_Supabase__apply_migration'));

  expect(result.status).toBe(0);
  expect(result.stdout).toContain('permissionDecision');
  expect(JSON.parse(result.stdout)).toMatchObject({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask' },
  });
});

test('.claude/settings.json: de rolhek-matcher vangt mcp__.*', () => {
  const settings: unknown = JSON.parse(readFileSync('.claude/settings.json', 'utf8'));
  const hooks = JSON.stringify(settings);

  expect(hooks).toMatch(/"matcher":"[^"]*\|mcp__\.\*"[^}]*rolhek\.mjs/);
});

test('.claude/gates.json: mcpLezen is een lijst van toolnamen (standaard leeg)', () => {
  const gates: unknown = JSON.parse(readFileSync('.claude/gates.json', 'utf8'));

  expect(gates).toMatchObject({ mcpLezen: [] });
});

// Fail-closed: without a readable gates.json an MCP tool may never pass.
function inTempRepo(gatesText: string | null): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'rolhek-mcp-'));
  spawnSync('git', ['init', '-q'], { cwd: dir });
  if (gatesText !== null) {
    mkdirSync(path.join(dir, '.claude'));
    writeFileSync(path.join(dir, '.claude/gates.json'), gatesText);
  }
  return dir;
}

test.each([
  { name: 'ontbrekende gates.json', text: null },
  { name: 'onleesbare gates.json', text: '{kapot' },
])('MCP-tool met $name: exit 2, ook voor de hoofdsessie', ({ text }) => {
  const dir = inTempRepo(text);
  const result = run(mcpCall('mcp__claude_ai_Supabase__execute_sql', { cwd: dir }));

  expect(result.status).toBe(2);
});

test('MCP-tool in een worktree zonder mcpLezen-sleutel: nooit stilzwijgend door', () => {
  const dir = inTempRepo(readFileSync('.claude/gates.json', 'utf8').replace(/"mcpLezen"\s*:\s*\[[^\]]*\]\s*,?/, ''));
  const sub = run(mcpCall('mcp__claude_ai_Supabase__execute_sql', { cwd: dir, agent_type: 'developer' }));
  const main = run(mcpCall('mcp__claude_ai_Supabase__execute_sql', { cwd: dir }));

  expect(sub.status).toBe(2);
  expect(main.status === 2 || main.stdout.includes('"permissionDecision":"ask"')).toBe(true);
});
