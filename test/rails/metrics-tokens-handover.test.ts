import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { collect, render, report } from '../../scripts/kit/metrics-tokens.mjs';

// Hand-over of scripts/kit/metrics-tokens.mjs (docs/template/specs/context-mix.md): synthetic transcripts in a temp dir.

type Entry = Record<string, unknown>;

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Writes each transcript (file name without extension to lines) into one temp directory. */
function writeDir(files: Record<string, string[]>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'meting-tokens-handover-'));
  dirs.push(dir);
  for (const [name, lines] of Object.entries(files)) {
    const file = path.join(dir, `${name}.jsonl`);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, lines.join('\n'));
  }
  return dir;
}

function measure(files: Record<string, string[]>) {
  return report(collect(writeDir(files)));
}

function asst(id: string, blocks: Entry[] = [], cacheRead = 1): string {
  const usage = { input_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: cacheRead };
  return JSON.stringify({ type: 'assistant', message: { id, model: 'model-a', usage, content: blocks } });
}

function use(id: string, name: string, input: Entry): Entry {
  return { type: 'tool_use', id, name, input };
}

function res(id: string, content: string): string {
  return JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content }] } });
}

const compact = JSON.stringify({ type: 'system', subtype: 'compact_boundary' });

function handback(uuid: string | undefined, content: string): string {
  const origin = { kind: 'peer', handback: true, from: 'helper' };
  return JSON.stringify({ type: 'user', isMeta: true, uuid, origin, message: { role: 'user', content } });
}

function notice(useId?: string): string {
  const tag = useId === undefined ? '' : `\n<tool-use-id>${useId}</tool-use-id>`;
  return `<task-notification>\n<task-id>x</task-id>${tag}\n</task-notification>`;
}

function userNotice(uuid: string, useId?: string): string {
  const origin = { kind: 'task-notification' };
  return JSON.stringify({ type: 'user', uuid, origin, message: { content: notice(useId) } });
}

function attachmentNotice(uuid: string, useId: string, type = 'queued_command'): string {
  const attachment = { type, commandMode: 'task-notification', prompt: notice(useId) };
  return JSON.stringify({ type: 'attachment', uuid, attachment });
}

test('context-mix/AC-5 weighs dispatches by the calls after the holding call, once per block id', () => {
  const agent = use('d1', 'Agent', { prompt: 'é' }); // 15 bytes
  const data = measure({
    s: [
      asst('a1', [agent]),
      asst('a2'),
      asst('a2', [use('d2', 'Task', { prompt: 'abc' })]), // 16 bytes
      asst('a3', [use('b1', 'Bash', { command: 'ls' })]),
      compact,
      asst('a4', [use('d3', 'SendMessage', { to: 'x' })]), // 10 bytes
    ],
    t: [asst('c1', [agent]), asst('c2')],
  });
  expect(data.mainHandover.dispatches).toMatchObject({ count: 3, bytes: 41, weight: 2 * 15 + 16 });
  expect(data.mainHandover.reports).toMatchObject({ count: 0, bytes: 0, weight: 0 });
});

test('context-mix/AC-6 counts launch notices, hand-backs and task notifications of dispatches', () => {
  const blocks = [use('d1', 'Agent', {}), use('b1', 'Bash', { command: 'ls' })];
  const size = Buffer.byteLength(notice('d1'));
  const before = [asst('a1', blocks), res('d1', 'launch'), asst('a2')];
  const lines = [
    ...before,
    handback('h1', 'repórt'),
    userNotice('n1', 'd1'),
    attachmentNotice('n2', 'd1'),
    userNotice('n3', 'b1'),
    userNotice('n4', 'gone'),
    userNotice('n5'),
    attachmentNotice('n6', 'd1', 'critical_system_reminder'),
    asst('a3'),
  ];
  const data = measure({ s: lines });
  expect(data.mainHandover.reports).toMatchObject({
    count: 4,
    bytes: 6 + 7 + 2 * size,
    weight: 2 * 6 + 7 + 2 * size,
  });
  expect(data.mainContextMix).toStrictEqual(measure({ s: [...before, asst('a3')] }).mainContextMix);

  const resumed = [
    asst('a1', blocks),
    res('d1', 'launch'),
    handback('h1', 'repórt'),
    userNotice('n9', 'd1'),
    handback(undefined, 'x'), // without a uuid every line counts
    handback(undefined, 'x'),
    asst('z'),
  ];
  const both = measure({ s: lines, t: resumed });
  expect(both.mainHandover.reports).toMatchObject({
    count: 7,
    bytes: 6 + 7 + 3 * size + 2,
    weight: 2 * 6 + 7 + 3 * size + 2,
  });
});

test('context-mix/AC-7 reports shares of the main cache reads and ignores subagent blocks', () => {
  const lines = (cacheRead: number) => [
    asst('a1', [use('d1', 'Agent', { p: 'a'.repeat(392) })], cacheRead), // 400 bytes
    res('d1', 'r'.repeat(100)),
    asst('a2', [], cacheRead),
    asst('a3', [], cacheRead),
  ];
  const sub = [asst('c1', [use('u1', 'Agent', { prompt: 'sub' })]), res('u1', 'sub'), asst('c2')];
  const data = measure({ s: lines(1000), 's/subagents/agent-a': sub });
  expect(data.mainHandover).toStrictEqual({
    dispatches: { count: 1, bytes: 400, weight: 800, share: 6.7 },
    reports: { count: 1, bytes: 100, weight: 200, share: 1.7 },
    share: 8.3,
  });
  expect(Object.keys(data).slice(-2)).toStrictEqual(['mainContextMix', 'mainHandover']);
  expect(render(data)).toContain(
    '\n\nMain hand-over: dispatches 1 (0 KB, 6.7%), reports 1 (0 KB, 1.7%), together 8.3% of main cache reads (estimate, 4 bytes per token)\n',
  );

  const none = measure({ s: [asst('a')] });
  const zero = { count: 0, bytes: 0, weight: 0, share: 0 };
  expect(none.mainHandover).toStrictEqual({ dispatches: zero, reports: zero, share: 0 });
  expect(render(none)).toMatch(/\n\nMain hand-over: none\n/);

  const unread = measure({ s: lines(0) }).mainHandover;
  expect([unread.dispatches.share, unread.reports.share, unread.share]).toStrictEqual([0, 0, 0]);
});
