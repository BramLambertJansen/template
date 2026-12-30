import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

// Spec zonder-prompt (lesson #873): a claim "without a prompt" on a command outside the sandbox matches allow, ask and
// deny.
const ROOTS: string[] = [];

afterEach(() => {
  for (const root of ROOTS.splice(0)) rmSync(root, { recursive: true, force: true });
});

interface Settings {
  allow?: string[];
  ask?: string[];
  deny?: string[];
  excluded?: string[];
  autoAllow?: boolean;
}

function settings(options: Settings): string {
  return JSON.stringify({
    permissions: { allow: options.allow ?? [], ask: options.ask ?? [], deny: options.deny ?? [] },
    sandbox: { autoAllowBashIfSandboxed: options.autoAllow ?? true, excludedCommands: options.excluded ?? [] },
  });
}

function repo(fileList: Record<string, string>, settingsText: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-zonder-prompt-'));
  ROOTS.push(root);
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: {} }),
    '.claude/settings.json': settingsText,
    ...fileList,
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function found(fileList: Record<string, string>, options: Settings | string) {
  const text = typeof options === 'string' ? options : settings(options);
  return (await docsViolations(repo(fileList, text))).filter((v) => v.key.startsWith('docs:without-prompt'));
}

const GH = { excluded: ['gh api *'] };

test('zonder-prompt/AC-1: a claim outside the sandbox without allow fails; with allow it does not', async () => {
  const doc = { 'docs/framework.md': 'Hier draait `gh api *` without a prompt.\n' };
  const error = await found(doc, GH);

  expect(error.map((v) => v.key)).toStrictEqual(['docs:without-prompt:docs/framework.md:gh api *']);
  expect(error[0]?.message).toContain('is not in permissions.allow');
  expect(error[0]?.message).toContain('docs/framework.md:1:');
  expect(await found(doc, { ...GH, allow: ['Bash(gh api *)'] })).toStrictEqual([]);
});

test('zonder-prompt/AC-2: a covered enumeration is green; an ask hit fails', async () => {
  const doc = {
    'docs/framework.md': 'Plus `git commit`, `git push origin HEAD` en `pnpm pr:verify *` without a prompt.\n',
  };
  const base = {
    excluded: ['git commit *', 'git push origin HEAD', 'pnpm pr:verify *'],
    allow: ['Bash(git commit *)', 'Bash(git push origin HEAD)', 'Bash(pnpm pr:verify *)'],
  };

  expect(await found(doc, base)).toStrictEqual([]);
  const error = await found(doc, { ...base, ask: ['Bash(pnpm pr:verify *)'] });

  expect(error.map((v) => v.key)).toStrictEqual(['docs:without-prompt:docs/framework.md:pnpm pr:verify *']);
  expect(error[0]?.message).toContain('is in permissions.ask');
});

test('zonder-prompt/AC-2: a deny hit fails, also inside the sandbox', async () => {
  const error = await found({ 'AGENTS.md': '`docker compose up` without a prompt.\n' }, { deny: ['Bash(docker *)'] });

  expect(error[0]?.message).toContain('is in permissions.deny');
});

test('zonder-prompt/AC-3: inside the sandbox no message, except without autoAllowBashIfSandboxed', async () => {
  const doc = { 'docs/operations/x.md': '`git status --short` without a prompt.\n' };

  expect(await found(doc, {})).toStrictEqual([]);
  expect((await found(doc, { autoAllow: false })).length).toBe(1);
});

test('zonder-prompt/AC-4: an ADR counts only when proposed or accepted; a spec and a code block do not count', async () => {
  const adr = (status: string) => `# 0001\n\nStatus: ${status}\n\nDan draait \`gh api *\` without a prompt.\n`;

  expect((await found({ 'docs/template/adr/0001-x.md': adr('accepted') }, GH)).length).toBe(1);
  expect((await found({ 'docs/adr/0001-x.md': adr('proposed') }, GH)).length).toBe(1);
  expect(await found({ 'docs/template/adr/0002-x.md': adr('superseded by 0001') }, GH)).toStrictEqual([]);
  expect(await found({ 'docs/template/specs/x.md': 'Dan `gh api *` without a prompt.\n' }, GH)).toStrictEqual([]);
  const block = { 'docs/framework.md': '```\n`gh api *` without a prompt\n```\n' };

  expect(await found(block, GH)).toStrictEqual([]);
  const lang = { 'docs/framework.md': '````\n```\n`gh api *` without a prompt\n````\n' };

  expect(await found(lang, GH)).toStrictEqual([]);
});

test('zonder-prompt: a code span with double backticks does not hide the claim after it', async () => {
  const doc = { 'docs/framework.md': 'Gebruik `` ` `` als teken. Dan draait `gh api *` without a prompt.\n' };

  expect((await found(doc, GH)).length).toBe(1);
});

test('zonder-prompt: a command between double backticks also counts as a claim', async () => {
  const doc = { 'docs/framework.md': 'Dan draait ``gh api *`` without a prompt.\n' };

  expect((await found(doc, GH)).map((v) => v.key)).toStrictEqual(['docs:without-prompt:docs/framework.md:gh api *']);
});

test('zonder-prompt: a claim with a wildcard against a narrower deny is tested literally', async () => {
  const doc = { 'docs/framework.md': '`gh api *` without a prompt.\n' };

  expect(await found(doc, { ...GH, allow: ['Bash(gh api *)'], deny: ['Bash(gh api *merge*)'] })).toStrictEqual([]);
});

test('zonder-prompt: without tracked settings no message; without the sandbox key everything counts as outside', async () => {
  const root = repo({ 'docs/framework.md': '`gh api *` without a prompt.\n' }, '{}');
  execFileSync('git', ['rm', '-q', '--cached', '.claude/settings.json'], { cwd: root });
  const without = (await docsViolations(root)).filter((v) => v.key.startsWith('docs:without-prompt'));

  expect(without).toStrictEqual([]);
  expect((await found({ 'docs/framework.md': '`git status --short` without a prompt.\n' }, '{}')).length).toBe(1);
});

test.each([
  '`git commit *` en `gh api *` draaien buiten de sandbox, de eerste en `pr:verify` without a prompt.',
  '`gh api *` volgens de regels; `git commit` without a prompt.',
  'Het rolhek staat `gh api *` toe without a prompt.',
  'Via hooks: `gh api *` without a prompt.',
  '`gh api *` zonder prompttekens.',
  '`gh api *` draait without a prompt.',
  'Gebruik `` ` `` als scheiding; met `gh api *` buiten de opsomming: `git commit` without a prompt.',
  '`gh api *`\n\nwithout a prompt na een witregel.',
  'Code `gh api * without a prompt` telt niet.',
])('zonder-prompt/AC-5: no claim in "%s"', async (sentence) => {
  const options = { excluded: ['gh api *', 'git commit *'], allow: ['Bash(git commit *)'] };

  expect(await found({ 'docs/framework.md': `${sentence}\n` }, options)).toStrictEqual([]);
});

test('zonder-prompt/AC-6: a claim broken over lines reports the line of the claim phrase; broken JSON gives one message', async () => {
  const error = await found({ 'docs/framework.md': '# Kop\n\nEerst `gh api *`\nwithout a prompt hier.\n' }, GH);

  expect(error[0]?.message).toContain('docs/framework.md:4:');
  const broken = await found({ 'docs/framework.md': 'x\n' }, '{ kapot');

  expect(broken.map((v) => v.key)).toStrictEqual(['docs:without-prompt:settings']);
});

test('zonder-prompt/AC-7: the template itself gives no message', async () => {
  const root = path.resolve(import.meta.dirname, '../..');
  const violations = await docsViolations(root);

  expect(violations.filter((v) => v.key.startsWith('docs:without-prompt'))).toStrictEqual([]);
});
