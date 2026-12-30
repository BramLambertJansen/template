import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { pathLevel } from '../../rails/hooks/lib/path-table.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { FENCE, closingFence } from '../../scripts/kit/markdown.mjs';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { expectAbsent } from '../support/absence';

// Spec skill-trial/AC-1 to AC-3 (ADR 0107): the trial tasks of a skill stay out of the starter and with the owner,
// and the recipe holds one command that starts a run.
const ROOT = path.join(import.meta.dirname, '../..');
const EVALS = 'plugins/evals';
const RECIPE = 'docs/operations/behavior-baseline.md';

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
function read(file: string): string {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

/** The task files below `plugins/evals/`; none when the folder is missing. */
function taskFiles(): string[] {
  const dir = path.join(ROOT, EVALS);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((file) => path.basename(file) === 'tasks.md');
}

/** AC-1: the paths that put something of `plugins/evals/` into the starter. */
function shippedEvals(copy: string[], overlay: { from: string; to: string }[]): string[] {
  return [...copy, ...overlay.flatMap(({ from, to }) => [from, to])].filter((file) => file.startsWith(`${EVALS}/`));
}

/** The lines inside the fenced code blocks. */
function blockLines(text: string): string[] {
  const found: string[] = [];
  let open: string | null = null;
  for (const line of text.split('\n')) {
    if (open === null) open = FENCE.exec(line)?.[1] ?? null;
    else if (closingFence(line, open)) open = null;
    else found.push(line.trim());
  }
  return found;
}

const runCommands = (text: string) => blockLines(text).filter((line) => line.includes('claude -p'));

/** AC-3: what the command that starts a run lacks. */
function missingOptions(line: string): string[] {
  const denied = /--disallowedTools((?: +"[^"]*")+)/.exec(line)?.[1] ?? '';
  const needed: [string, boolean][] = [
    ['env -C <copy>', line.startsWith('env -C <copy> claude -p ')],
    ['--max-budget-usd with a number', /--max-budget-usd \d+(\.\d+)?(\s|$)/.test(line)],
    ['--strict-mcp-config', /--strict-mcp-config(\s|$)/.test(line)],
    ['--setting-sources project', /--setting-sources project(\s|$)/.test(line)],
    ['--permission-mode acceptEdits', /--permission-mode acceptEdits(\s|$)/.test(line)],
    ['git push denied', /"Bash\(git push\b/.test(denied)],
    ['gh denied', /"Bash\(gh\b/.test(denied)],
  ];
  return needed.filter(([, present]) => !present).map(([name]) => name);
}

const BYPASS = /bypassPermissions|dangerously-skip-permissions/;

function withoutBypass(line: string): void {
  expectAbsent(line, BYPASS, {
    recognizes: ['claude -p "x" --permission-mode bypassPermissions', 'claude -p "x" --dangerously-skip-permissions'],
    allows: ['claude -p "x" --permission-mode acceptEdits'],
  });
}

/** Each `<…>` placeholder filled in; the `<` that reads the task file is followed by a space and stays. */
const PLACEHOLDERS = ['copy', 'extra', 'task', 'out'];
const filled = (line: string) => PLACEHOLDERS.reduce((text, name) => text.replaceAll(`<${name}>`, '1'), line);

function property(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  return Object.entries(value).find(([name]) => name === key)?.[1];
}

function excludedCommands(): string[] {
  const settings: unknown = JSON.parse(read('.claude/settings.json'));
  const list = property(property(settings, 'sandbox'), 'excludedCommands');
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
}

// The role gate as the main session meets it, as in `docs-code-block-role-gate.test.ts`.
const ctx = {
  root: '/repo',
  cwd: '/repo',
  config: loadConfig(read('.claude/gates.json'), read('.claude/gates.app.json') || null),
  read: () => null,
  committed: () => false,
  isDir: () => false,
  branch: 'feat/x',
  networkForms: excludedCommands(),
  mergeTrusted: true,
  kitTrusted: true,
  runnerTrusted: true,
};

const refusals = (command: string) => decide({ tool_name: 'Bash', tool_input: { command } }, ctx).deny;

describe('skill-trial', () => {
  test('skill-trial/AC-1: the trial tasks exist and never ship with the starter', () => {
    if (!inTemplate(ROOT)) return;

    const bad = [{ from: `${EVALS}/x/tasks.md`, to: 'docs/x.md' }];
    const target = [{ from: 'starter/x.md', to: `${EVALS}/x/tasks.md` }];
    expect(shippedEvals([`${EVALS}/x/tasks.md`], [])).toStrictEqual([`${EVALS}/x/tasks.md`]);
    expect(shippedEvals([], bad)).toStrictEqual([`${EVALS}/x/tasks.md`]);
    expect(shippedEvals([], target)).toStrictEqual([`${EVALS}/x/tasks.md`]);
    expect(shippedEvals(['docs/plugins/evals.md'], [{ from: 'starter/a.md', to: 'a.md' }])).toStrictEqual([]);

    const { copy, overlay } = plan(ROOT);

    expect(taskFiles()).not.toStrictEqual([]);
    expect(shippedEvals(copy, overlay)).toStrictEqual([]);
  });

  test('skill-trial/AC-2: no file below plugins/evals/ has the agent as its decider', () => {
    const made = { paths: { 'plugins/**': { decision: 'agent' } } };
    expect(pathLevel(`${EVALS}/x/tasks.md`, made).decision).toBe('agent');

    const gates: unknown = JSON.parse(read('.claude/gates.json'));
    const tracked = execFileSync('git', ['ls-files', '--', `${EVALS}/`], { cwd: ROOT, encoding: 'utf8' })
      .split('\n')
      .filter((file) => file !== '');
    const byAgent = [`${EVALS}/x/tasks.md`, ...tracked].filter((file) => pathLevel(file, gates).decision === 'agent');

    expect(byAgent).toStrictEqual([]);
  });

  test('skill-trial/AC-3: the recipe has one bounded command for a run that the role gate allows', () => {
    const good =
      'env -C <copy> claude -p --max-budget-usd 2 --permission-mode acceptEdits --setting-sources project --strict-mcp-config --disallowedTools "Bash(git push *)" "Bash(gh *)" --append-system-prompt-file <extra> < <task> > <out>.jsonl';
    const bad = 'claude -p "<task>" --max-budget-usd <n> --permission-mode default "Bash(git push *)" "Bash(gh *)"';
    expect(runCommands(`claude -p "prose"\n\n\`\`\`text\n${good}\n\`\`\``)).toStrictEqual([good]);
    expect(missingOptions(good)).toStrictEqual([]);
    expect(missingOptions(bad)).toStrictEqual([
      'env -C <copy>',
      '--max-budget-usd with a number',
      '--strict-mcp-config',
      '--setting-sources project',
      '--permission-mode acceptEdits',
      'git push denied',
      'gh denied',
    ]);
    expect(filled(good)).toContain('--append-system-prompt-file 1 < 1 > 1.jsonl');
    expect(refusals(filled(good))).toStrictEqual([]);
    expect(refusals('git push -u origin HEAD')).not.toStrictEqual([]);

    const commands = runCommands(read(RECIPE));

    expect(commands).toHaveLength(1);
    const command = commands.join('\n');
    expect(missingOptions(command)).toStrictEqual([]);
    withoutBypass(command);
    expectAbsent(filled(command), /<\S/, { recognizes: ['claude -p < <task>'], allows: ['claude -p < 1 > 1.jsonl'] });
    expect(refusals(filled(command))).toStrictEqual([]);
  });
});
