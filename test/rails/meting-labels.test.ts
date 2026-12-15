import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { envWith } from '../support/env-pairs.ts'; // GEWIJZIGD (english-conversion-expand/AC-44)

// Labels in the text output of scripts/kit/meting.mjs (#320, #364) and the help about deny rules (#365).
const root = process.cwd();

type Regel = { m?: string; e: string; s?: string; b?: string; k?: string; id?: string; tool?: string };

function map(regels: Regel[]): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'metrics-labels-'));
  const inhoud = regels.map((r) => JSON.stringify({ t: '2026-10-15T10:00:00.000Z', a: 'hoofdsessie', s: 'a', ...r }));
  writeFileSync(path.join(dir, 'a.jsonl'), `${inhoud.join('\n')}\n`);
  return dir;
}

function meting(env: Record<string, string>, ...args: string[]) {
  const result = spawnSync('node', [path.join(root, 'scripts/kit/meting.mjs'), ...args], {
    cwd: root,
    encoding: 'utf8',
    env: envWith(process.env, {
      METING_DIR: undefined,
      METING_GH: path.join(root, 'does-not-exist-gh'),
      METING_GH_TIMEOUT_MS: undefined,
      ...env,
    }), // GEWIJZIGD (english-conversion-expand/AC-44)
  });
  return { status: result.status, stdout: result.stdout };
}

const tekst = (regels: Regel[]) => meting({ METING_DIR: map(regels) });

const metPermissievragen: Regel[] = [
  { e: 'UserPromptSubmit', b: 'main', m: 'default' },
  { e: 'PermissionRequest', b: 'main', tool: 'Bash', k: 'pnpm lint', m: 'default' },
  { e: 'PermissionRequest', b: 'main', tool: 'Bash', k: 'pnpm lint', m: 'default' },
  { e: 'PermissionRequest', b: 'feat/x', tool: 'Edit', k: 'src/a.ts', m: 'auto' },
  { e: 'Stop', b: 'main' },
];

test('text output calls PermissionRequest counts permissievragen, per session and per branch', () => {
  const uit = tekst(metPermissievragen);

  expect(uit.status).toBe(0);
  expect(uit.stdout).toMatch(/^ {2}permissievragen 3\b/m);
  expect(uit.stdout).toMatch(/^ {2}permissievragen per modus\b/m);
  expect(uit.stdout).toMatch(/^ {2}branch main: permissievragen 2\b/m);
  expect(uit.stdout).toMatch(/^ {2}branch feat\/x: permissievragen 1\b/m);
  expect(uit.stdout).toMatch(/^ {4}permissievragen per modus\b/m);
});

test('no line in the text output starts with the word prompts any more', () => {
  const uit = tekst(metPermissievragen);

  expect(uit.status).toBe(0);
  expect(uit.stdout).not.toMatch(/^\s*prompts\b/m);
  expect(uit.stdout).not.toMatch(/:\s*prompts\b/);
});

test('#364: only eigenaarberichten, no permissievragen, does not read as "messages not counted"', () => {
  const uit = tekst([
    { e: 'UserPromptSubmit', b: 'main', m: 'acceptEdits' },
    { e: 'UserPromptSubmit', b: 'main', m: 'acceptEdits' },
    { e: 'Stop', b: 'main', m: 'acceptEdits' },
  ]);

  expect(uit.status).toBe(0);
  expect(uit.stdout).toMatch(/^ {2}permissievragen 0\b/m);
  expect(uit.stdout).toMatch(/eigenaarberichten 1\b/);
  expect(uit.stdout).not.toMatch(/^\s*prompts\b/m);
});

test('#365: help says that a Read or Edit refusal by a deny rule gives no hook event', () => {
  const uit = meting({ METING_DIR: map([]) }, '--help');

  expect(uit.status).toBe(0);
  const regel = uit.stdout
    .split('\n')
    .find((r) => [/\bRead\b/, /\bEdit\b/, /deny/i, /\b(?:no|not)\b/i, /event/i].every((p) => p.test(r)));
  expect(regel, 'one help line about Read/Edit deny without an event').toBeDefined();
  expect(uit.stdout).not.toContain('A registered Read refusal counts');
});
