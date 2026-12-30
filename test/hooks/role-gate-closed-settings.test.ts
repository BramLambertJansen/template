import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// Spec rolhek-dicht (ADR 0045 point 3, revised): the role gate fails closed when the stub does not start, crashes or
// hits its timeout. `onFailure: "block"` on the hook object of the PreToolUse entry that starts
// `.claude/hooks/role-gate.mjs` arranges that; on no other hook object, under any event (workflow, effect, metrics hook,
// notification stay open on a failure).
const ROLE_GATE = '.claude/hooks/role-gate.mjs';

function child(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  return Object.entries(value).find(([name]) => name === key)?.[1];
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function hasKey(value: unknown, key: string): boolean {
  return typeof value === 'object' && value !== null && Object.keys(value).includes(key);
}

function commandOf(hook: unknown): string {
  const command = child(hook, 'command');
  return typeof command === 'string' ? command : '';
}

interface HookSpot {
  readonly event: string;
  readonly entry: number;
  readonly hook: number;
  readonly command: string;
  readonly value: unknown;
}

function allHooks(): HookSpot[] {
  const settings: unknown = JSON.parse(readFileSync('.claude/settings.json', 'utf8'));
  const events = child(settings, 'hooks');
  if (typeof events !== 'object' || events === null) return [];
  return Object.entries(events).flatMap(([event, entries]) =>
    list(entries).flatMap((entry, i) =>
      list(child(entry, 'hooks')).map((value, j) => ({ event, entry: i, hook: j, command: commandOf(value), value })),
    ),
  );
}

function roleGateEntry(): unknown {
  const settings: unknown = JSON.parse(readFileSync('.claude/settings.json', 'utf8'));
  return list(child(child(settings, 'hooks'), 'PreToolUse')).find((entry) =>
    list(child(entry, 'hooks')).some((hook) => commandOf(hook).includes(ROLE_GATE)),
  );
}

test('rolhek-dicht/AC-1: the PreToolUse entry of the role gate has onFailure "block" on hooks[0]', () => {
  const first = list(child(roleGateEntry(), 'hooks'))[0];

  expect(commandOf(first)).toContain(ROLE_GATE);
  expect(child(first, 'onFailure')).toBe('block');
});

test('rolhek-dicht/AC-1: the test sees hook objects under every event, also outside PreToolUse', () => {
  const events = new Set(allHooks().map((spot) => spot.event));

  for (const event of ['PreToolUse', 'PostToolUse', 'Stop', 'SubagentStop', 'SessionStart', 'Notification'])
    expect(events).toContain(event);
});

test('rolhek-dicht/AC-1: no other hook object, under any event, has the key onFailure', () => {
  const spots = allHooks();
  const roleGate = spots.filter((spot) => spot.event === 'PreToolUse' && spot.command.includes(ROLE_GATE));
  const otherWith = spots
    .filter((spot) => !roleGate.includes(spot) && hasKey(spot.value, 'onFailure'))
    .map((spot) => `${spot.event}[${String(spot.entry)}].hooks[${String(spot.hook)}] ${spot.command}`);

  expect(roleGate).toHaveLength(1);
  expect(spots.length).toBeGreaterThan(roleGate.length);
  expect(otherWith).toStrictEqual([]);
});

test('rolhek-dicht/AC-1: the entry itself (beside hooks) carries no onFailure', () => {
  expect(hasKey(roleGateEntry(), 'onFailure')).toBe(false);
});
