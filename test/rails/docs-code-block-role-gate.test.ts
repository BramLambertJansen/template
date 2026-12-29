import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { FENCE, closingFence } from '../../scripts/kit/markdown.mjs';

// Spec cloud-netwerkvorm/AC-17 (follow-up to the review of #890, B-3): a corpus test on the code blocks in `docs/**`
// and `.claude/skills/**`. A code block line that reads as a command (as in spec agent-recepten: starts with `git `,
// `gh `, `pnpm ` or `node `; no `*`, `…` or `...`; no line broken with `\`; `<…>` becomes `1`) passes the role
// gate for the main session. A block for the owner's terminal sits directly below the line
// `<!-- terminal: eigenaar -->`.

const ROOT = path.resolve(import.meta.dirname, '../..');
const MARKING = '<!-- terminal: eigenaar -->';
const PROGRAM = /^(?:git|gh|pnpm|node) /;
const SHORTENED = /[*…]|\.\.\./;

function kind(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  return Object.entries(value).find(([name]) => name === key)?.[1];
}

function networkForms(): string[] {
  const settings: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8'));
  const list = kind(kind(settings, 'sandbox'), 'excludedCommands');
  return Array.isArray(list) ? list.filter((line): line is string => typeof line === 'string') : [];
}

const ctx = {
  root: '/repo',
  cwd: '/repo',
  // In an app also `.claude/gates.app.json`, like the real role gate (spec agent-recepten,
  // "3. The check: `docs:recept-rolhek`" point 5).
  config: loadConfig(
    readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'),
    existsSync(path.join(ROOT, '.claude/gates.app.json'))
      ? readFileSync(path.join(ROOT, '.claude/gates.app.json'), 'utf8')
      : null,
  ),
  read: () => null,
  committed: () => false,
  isDir: () => false,
  branch: 'feat/x',
  networkForms: networkForms(),
  mergeTrusted: true,
  kitTrusted: true,
  runnerTrusted: true,
};

interface Line {
  readonly line: number;
  readonly command: string;
}

/** The command lines from code blocks, except from a block directly below the marker. */
function blockCommands(text: string): Line[] {
  const found: Line[] = [];
  let open: string | null = null;
  let owner = false;
  let previous = '';
  text.split('\n').forEach((raw, index) => {
    if (open === null) {
      open = FENCE.exec(raw)?.[1] ?? null;
      if (open !== null) owner = previous === MARKING;
      if (raw.trim() !== '') previous = raw.trim();
      return;
    }
    if (closingFence(raw, open)) {
      open = null;
      previous = '';
      return;
    }
    const command = raw.trim();
    if (owner || !PROGRAM.test(command) || SHORTENED.test(command) || command.endsWith('\\')) return;
    found.push({ line: index + 1, command });
  });
  return found;
}

/** The refusals of the role gate, as `<bestand>:<regel>: <commando> → <reden>`. */
function messages(file: string, text: string): string[] {
  return blockCommands(text).flatMap(({ line, command }) => {
    const filledIn = command.replace(/<[^>]+>/g, '1');
    const reason = decide({ tool_name: 'Bash', tool_input: { command: filledIn } }, ctx).deny[0];
    return reason === undefined ? [] : [`${file}:${String(line)}: ${command} → ${reason}`];
  });
}

const corpus = execFileSync('git', ['ls-files', '--', 'docs/**.md', '.claude/skills/**.md', '.claude/repo.md'], {
  cwd: ROOT,
  encoding: 'utf8',
})
  .split('\n')
  .filter((file) => file !== '');

describe('cloud-netwerkvorm/AC-17 corpus test: code blocks in docs/** and .claude/skills/** against the role gate', () => {
  test('cloud-netwerkvorm/AC-17 the corpus is not empty and holds skills and docs', () => {
    expect(corpus.some((file) => file.startsWith('.claude/skills/'))).toBe(true);
    expect(corpus.some((file) => file.startsWith('docs/operations/'))).toBe(true);
  });

  test('cloud-netwerkvorm/AC-17 no code block prescribes a form that the role gate refuses', () => {
    const errors = corpus.flatMap((file) => messages(file, readFileSync(path.join(ROOT, file), 'utf8')));
    expect(errors).toStrictEqual([]);
  });

  test('cloud-netwerkvorm/AC-17 the test catches a refused form, a comment and a pipe', () => {
    const text = [
      '```bash',
      'git push -u origin HEAD',
      'gh api user --jq .x    # explanation',
      'pnpm test:db | tail',
      '```',
    ].join('\n');
    expect(messages('x.md', text).map((message) => message.split(' → ')[0])).toStrictEqual([
      'x.md:2: git push -u origin HEAD',
      'x.md:3: gh api user --jq .x    # explanation',
      'x.md:4: pnpm test:db | tail',
    ]);
  });

  test('cloud-netwerkvorm/AC-17 a block directly below the marker does not count, the next block does', () => {
    const text = [
      MARKING,
      '',
      '```bash',
      'git push -u origin HEAD',
      '```',
      '',
      '```bash',
      'git push -u origin HEAD',
      '```',
    ].join('\n');
    expect(messages('x.md', text).map((message) => message.split(' → ')[0])).toStrictEqual([
      'x.md:8: git push -u origin HEAD',
    ]);
  });

  test('cloud-netwerkvorm/AC-17 marker with text in between does not count; a ~~~ block below the marker does', () => {
    const text = [
      MARKING,
      'Explanation.',
      '```bash',
      'git push -u origin HEAD',
      '```',
      MARKING,
      '~~~bash',
      'git push -u origin HEAD',
      '~~~',
    ].join('\n');
    expect(messages('x.md', text).map((message) => message.split(' → ')[0])).toStrictEqual([
      'x.md:4: git push -u origin HEAD',
    ]);
  });

  test('cloud-netwerkvorm/AC-17 allowed forms and abbreviations give no report', () => {
    const text = ['```bash', 'git push origin HEAD', 'git commit -F <file>', 'gh pr …', 'git push \\', '```'].join(
      '\n',
    );
    expect(messages('x.md', text)).toStrictEqual([]);
  });
});
