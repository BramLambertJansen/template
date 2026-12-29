import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { retro, retroText } from '../../scripts/kit/retro.mjs';
import { envWith } from '../support/env-pairs.ts';

// Spec retro (docs/template/specs/retro.md), AC-9, ticket 87: the `Skills loaded:` line of the `## Retro` block.
const script = path.join(process.cwd(), 'scripts/kit/retro.mjs');
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'retro-skills-'));
  dirs.push(dir);
  return dir;
}

function write(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

const B = 'feat-x';
const KNOWN = ['debug', 'handoff', 'spec', 'tdd'];

let ids = 0;
const nextId = (): string => `toolu_${String((ids += 1))}`;

const user = (content: unknown) => ({ type: 'user', message: { role: 'user', content } });
const use = (id: string, name: string, input: Record<string, string>) => ({
  type: 'assistant',
  message: { content: [{ type: 'tool_use', id, name, input }] },
});
const result = (id: string, extra: Record<string, unknown> = {}) =>
  user([{ type: 'tool_result', tool_use_id: id, content: 'ok', ...extra }]);
/** A tool call with its result; `is_error` is absent on success, as Claude Code stores it. */
const called = (name: string, input: Record<string, string>, extra: Record<string, unknown> = {}) => {
  const id = nextId();
  return [use(id, name, input), result(id, extra)];
};
const load = (skill: string) => called('Skill', { skill });
const readFile = (file: string) => called('Read', { file_path: file });
const skillFile = (name: string): string => `/home/x/repo/.claude/skills/${name}/SKILL.md`;
const typed = (name: string) =>
  user(`<command-message>${name}</command-message>\n<command-name>/${name}</command-name>`);

/** A branch session: its main transcript and subagent transcripts, or null for a session without a transcript. */
type Session = { main: unknown[]; subagents?: unknown[][] } | null;

function fixture(sessions: Session[]): { measurementDir: string; transcriptDir: string } {
  const measurementDir = tmp();
  const transcriptDir = tmp();
  const events = sessions.map((_, i) => ({
    e: 'UserPromptSubmit',
    s: `s${String(i)}`,
    b: B,
    t: new Date(Date.UTC(2026, 11, 1, 10, i)).toISOString(),
  }));
  write(path.join(measurementDir, 'm.jsonl'), events.map((e) => `${JSON.stringify(e)}\n`).join(''));
  const jsonl = (lines: unknown[]): string => lines.map((line) => `${JSON.stringify(line)}\n`).join('');
  for (const [i, session] of sessions.entries()) {
    if (session === null) continue;
    write(path.join(transcriptDir, `s${String(i)}.jsonl`), jsonl(session.main));
    for (const [j, lines] of (session.subagents ?? []).entries())
      write(path.join(transcriptDir, `s${String(i)}`, 'subagents', `agent-${String(j)}.jsonl`), jsonl(lines));
  }
  return { measurementDir, transcriptDir };
}

const skillsLine = (text: string): string | undefined => /^- Skills loaded: (.*)$/m.exec(text)?.[1];

function line(...sessions: Session[]): string | undefined {
  const input = { ...fixture(sessions), branch: B, runs: () => null, skills: KNOWN };
  return skillsLine(retroText(retro(input), B));
}

const one = (...main: unknown[]): string | undefined => line({ main });

function command(args: string[], env: Record<string, string>, cwd: string) {
  return spawnSync('node', [script, ...args], {
    cwd,
    encoding: 'utf8',
    env: envWith(process.env, { METING_DIR: undefined, METING_GH: undefined, ...env }),
  });
}

describe('retro/AC-9 skills loaded', () => {
  test('the retro names the skills of this repository that the branch sessions loaded, subagents included, once each and sorted', () => {
    const sessions: Session[] = [
      { main: [...load('tdd'), ...load('tdd')], subagents: [load('spec')] },
      { main: [...load('debug'), ...load('tdd')] },
    ];
    expect(line(...sessions)).toBe('debug, spec, tdd');

    // The command takes the known skills from the folders with a SKILL.md in the worktree root, also from below it.
    const repo = tmp();
    expect(spawnSync('git', ['init', '-q'], { cwd: repo }).status).toBe(0);
    for (const name of ['debug', 'spec', 'tdd']) write(path.join(repo, '.claude/skills', name, 'SKILL.md'), '# x\n');
    write(path.join(repo, '.claude/skills/handoff/notes.md'), 'no SKILL.md\n');
    mkdirSync(path.join(repo, 'src'));
    const { measurementDir, transcriptDir } = fixture([...sessions, { main: load('handoff') }]);
    const run = command(
      ['--branch', B, '--transcripts', transcriptDir],
      { METING_DIR: measurementDir, METING_GH: '/does/not/exist/gh' },
      path.join(repo, 'src'),
    );
    expect(run.status).toBe(0);
    expect(skillsLine(run.stdout)).toBe('debug, spec, tdd; 1 other');
  });

  test('a skill typed as a command counts in both stored forms, a built-in command or the same text inside a tool result does not', () => {
    const bare = '<command-name>/debug</command-name>\n<command-message>debug</command-message>';
    expect(one(typed('handoff')), 'message first').toBe('handoff');
    expect(one(user(bare)), 'name first').toBe('debug');
    expect(one(user('<command-name>/clear</command-name>')), 'built-in').toBe('none');
    expect(one(typed('plugin:thing')), 'typed name that is no skill here').toBe('none');
    const text = '<command-message>tdd</command-message>\n<command-name>/tdd</command-name>';
    const inResult = (content: unknown) => user([{ type: 'tool_result', tool_use_id: nextId(), content }]);
    expect(one(inResult(text)), 'tool result, string').toBe('none');
    expect(one(inResult([{ type: 'text', text }])), 'tool result, parts').toBe('none');
    expect(one(user(`he typed ${text}`)), 'not at the start').toBe('none');
  });

  test('a skill call that failed or has no result does not count', () => {
    expect(one(...called('Skill', { skill: 'tdd' }, { is_error: true })), 'failed').toBe('none');
    expect(one(use(nextId(), 'Skill', { skill: 'tdd' })), 'no result').toBe('none');
    expect(one(...called('Skill', { skill: 'x:y' }, { is_error: true })), 'failed other').toBe('none');
    expect(one(...called('Skill', { skill: 'tdd' }, { is_error: false })), 'loaded').toBe('tdd');
  });

  test('a skill file that was read with Read stands apart, as read as a file, unless that skill was also loaded', () => {
    expect(one(...readFile(skillFile('tdd')), ...readFile(skillFile('debug')))).toBe('read as a file: debug, tdd');
    expect(one(...readFile('.claude/skills/tdd/SKILL.md')), 'relative path').toBe('read as a file: tdd');
    expect(one(...readFile(skillFile('tdd')), ...load('tdd')), 'loaded after').toBe('tdd');
    expect(line({ main: load('tdd'), subagents: [readFile(skillFile('tdd'))] }), 'loaded elsewhere').toBe('tdd');
    expect(one(...load('spec'), ...readFile(skillFile('tdd')))).toBe('spec; read as a file: tdd');
    expect(one(...called('Read', { file_path: skillFile('tdd') }, { is_error: true })), 'failed read').toBe('none');
    expect(one(...readFile(skillFile('unknown'))), 'no skill here').toBe('none');
    expect(one(...readFile('/r/.claude/skills/tdd/extra.md')), 'another file').toBe('none');
  });

  test('a loaded skill that is not in .claude/skills/ is not named, only counted as other', () => {
    expect(one(...load('plugin:secret')), 'one').toBe('1 other');
    const two = [...load('plugin:secret'), ...load('mine'), ...load('mine')];
    expect(one(...two), 'distinct names').toBe('2 others');
    expect(one(...load('tdd'), ...load('mine'))).toBe('tdd; 1 other');
  });

  test('the retro says none only when every session was read, and otherwise how many sessions were not read', () => {
    expect(line({ main: [] }, { main: [] }), 'all read').toBe('none');
    expect(line({ main: [] }, { main: [] }, null), 'one not read').toBe('1 of 3 sessions not read');
    expect(line({ main: load('tdd') }, null), 'loaded').toBe('tdd; 1 of 2 sessions not read');
    const all = [...load('spec'), ...load('debug'), ...readFile(skillFile('tdd')), ...load('a:b'), ...load('c:d')];
    expect(line({ main: all }, { main: [] }, null), 'every part').toBe(
      'debug, spec; read as a file: tdd; 2 others; 1 of 3 sessions not read',
    );
  });

  test('the retro leaves [fill in] when no session or no transcript was read, and the help says to write the known names or not measured', () => {
    expect(line(), 'no session').toBe('[fill in]');
    expect(line(null, null), 'no transcript').toBe('[fill in]');
    const { status, stdout } = command(['--help'], {}, process.cwd());
    expect(status).toBe(0);
    expect(stdout.replace(/\s+/g, ' ')).toContain(
      'Skills loaded: [fill in]` stays; then write the names you know of skills of this repository, always followed by `; not measured`, or only `not measured`',
    );
  });
});
