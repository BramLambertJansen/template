// Spec github-front: the files GitHub shows to a visitor (contributing page, issue forms, README) and what a new app gets
// of them. A file that does not exist yet reads as empty, so a test fails on its assertion and not on a crash.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { planAppInit } from '../../scripts/kit/app-init.mjs';
import { leesSjabloon } from '../../scripts/kit/leerpunt.mjs';
import { SEED_ACCOUNTS } from '../../src/api/dev/seed-accounts.ts';
import { SEED_ADMIN_TOTP_SLEUTEL, SEED_DEMO_WACHTWOORD } from '../../src/core/api/dev/seed-accounts.ts';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { expectAbsent } from '../support/absence.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (file: string): string =>
  existsSync(path.join(ROOT, file)) ? readFileSync(path.join(ROOT, file), 'utf8') : '';

// Only the template has `onderhoud` in its gates; an app may change or delete these files.
const gates: unknown = JSON.parse(read('.claude/gates.json'));
const IS_TEMPLATE = typeof gates === 'object' && gates !== null && 'onderhoud' in gates;

const CONTRIBUTING = 'CONTRIBUTING.md';
const CONFIG = '.github/ISSUE_TEMPLATE/config.yml';
const BUG = '.github/ISSUE_TEMPLATE/bug.yml';
const IDEA = '.github/ISSUE_TEMPLATE/idea.yml';
const NASLAG = 'docs/app-naslag.md';
const AI_OPTIONS = ['No AI used', 'AI helped, I checked it myself'];

/** The text of a `## ` section without its heading, up to the next `## ` heading; empty without the heading. */
function section(text: string, heading: string): string {
  const all = text.split('\n');
  const start = all.indexOf(heading);
  if (start === -1) return '';
  const rest = all.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

/** Wrapped lines as one line, so a sentence may break anywhere. */
const flat = (text: string): string => text.replace(/\s+/g, ' ');

/** The targets of the Markdown links in a text. */
const links = (text: string): string[] => [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1] ?? '');

/** The fields of an issue form, without its `markdown` blocks. */
function fields(file: string) {
  const text = read(file);
  const types = [...text.matchAll(/^ {2}- type: (\S+)\s*$/gm)].map((match) => match[1]);
  return leesSjabloon(text).filter((_field, index) => types[index] !== 'markdown');
}

test('github-front/AC-1: CONTRIBUTING.md has the four headings in order and limits pull requests to collaborators', () => {
  if (!IS_TEMPLATE) return;
  const text = read(CONTRIBUTING);
  expect(text.split('\n').filter((line) => /^#{1,6} /.test(line))).toEqual([
    '# Contributing',
    '## Report a bug or an idea',
    '## Pull requests',
    '## AI policy',
  ]);
  expect(flat(section(text, '## Pull requests'))).toContain('Only collaborators open pull requests.');
});

test('github-front/AC-2: the AI policy says what a reporter who used AI must do', () => {
  if (!IS_TEMPLATE) return;
  const policy = flat(section(read(CONTRIBUTING), '## AI policy'));
  for (const sentence of [
    'Say so and name the tool.',
    'Report only what you have reproduced.',
    'in your own words',
    'You are responsible for what you send, not the tool.',
    'We close reports that nobody checked',
  ]) {
    expect(policy).toContain(sentence);
  }
});

test('github-front/AC-3: every relative link in CONTRIBUTING.md points at a file that exists', () => {
  if (!IS_TEMPLATE) return;
  const targets = links(read(CONTRIBUTING))
    .filter((target) => !/^(?:[a-z]+:|#)/i.test(target))
    .map((target) => target.split('#')[0] ?? '');
  expect(targets).toEqual(
    expect.arrayContaining(['SECURITY.md', 'AGENTS.md', 'docs/dod.md', '.github/pull_request_template.md']),
  );
  expect(targets.filter((target) => !existsSync(path.join(ROOT, target)))).toEqual([]);
});

test('github-front/AC-4: config.yml only turns blank issues off', () => {
  if (!IS_TEMPLATE) return;
  const settings = read(CONFIG)
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trimStart().startsWith('#'));
  expect(settings).toEqual(['blank_issues_enabled: false']);
});

test('github-front/AC-5: the bug form has its label, its fields in order and the two AI options', () => {
  if (!IS_TEMPLATE) return;
  expect(read(BUG).split('\n')).toContain('labels: [bug]');
  const form = fields(BUG);
  expect(form.map((field) => [field.label, field.verplicht])).toEqual([
    ['What happens', true],
    ['What you expected', true],
    ['Steps to reproduce', true],
    ['Version or commit', false],
    ['Use of AI', true],
  ]);
  expect(form.find((field) => field.label === 'Use of AI')?.opties).toEqual(AI_OPTIONS);
});

test('github-front/AC-6: the idea form has its label, its fields in order and the two AI options', () => {
  if (!IS_TEMPLATE) return;
  expect(read(IDEA).split('\n')).toContain('labels: [enhancement]');
  const form = fields(IDEA);
  expect(form.map((field) => [field.label, field.verplicht])).toEqual([
    ['The problem', true],
    ['The proposal', true],
    ['What you do now instead', false],
    ['Use of AI', true],
  ]);
  expect(form.find((field) => field.label === 'Use of AI')?.opties).toEqual(AI_OPTIONS);
});

test('github-front/AC-7: the contributing page and the form files hold no web or mail address', () => {
  if (!IS_TEMPLATE) return;
  for (const file of [CONTRIBUTING, CONFIG, BUG, IDEA]) {
    const text = read(file);
    expect(text, `${file} has content`).not.toBe('');
    expectAbsent(text, /https?:\/\/|github\.com|\S@\S/, {
      recognizes: ['https://example.com', 'github.com/owner/repo', 'security@example.com'],
    });
  }
});

test('github-front/AC-8: both forms start with the warning that sends a security weakness to the Security tab', () => {
  if (!IS_TEMPLATE) return;
  for (const file of [BUG, IDEA]) {
    const first =
      read(file)
        .split(/^body:\s*$/m)[1]
        ?.split(/^ {2}- type: /m)[1] ?? '';
    expect(first.split('\n')[0], `${file}: type of the first body item`).toBe('markdown');
    for (const part of ['do not open an issue', '**Security**', '**Report a vulnerability**']) {
      expect(flat(first), file).toContain(part);
    }
  }
});

test('github-front/AC-9: README.md opens with the status and links the contributing and security pages', () => {
  if (!IS_TEMPLATE) return;
  const text = read('README.md');
  expect(text.split('\n')[4]?.startsWith('The foundation is still in development.'), 'line 5').toBe(true);
  const intro = text.split(/^## /m)[0] ?? '';
  expect(links(intro)).toEqual(expect.arrayContaining(['CONTRIBUTING.md', 'SECURITY.md']));
});

const APP_INIT_INPUTS = [
  'package.json',
  'README.md',
  'CHANGELOG.md',
  'docs/app.md',
  'src/shared/app.ts',
  'src/web/index.html',
  '.github/CODEOWNERS',
  '.claude/gates.json',
];
const plan = unsafeCast<(root: string, options: Record<string, string>) => { pad: string; inhoud: string }[]>(
  planAppInit,
  'JS module without types',
);
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The README that `app:init` plans, computed on a temp copy of its inputs. */
function plannedReadme(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'github-front-'));
  dirs.push(dir);
  for (const file of APP_INIT_INPUTS) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    cpSync(path.join(ROOT, file), path.join(dir, file));
  }
  const changes = plan(dir, { slug: 'front-app', name: 'Front app', owner: 'example/owner', sha: 'abc1234' });
  return changes.find((change) => change.pad === 'README.md')?.inhoud ?? '';
}

test('github-front/AC-10: the template README links the licence, the README of a new app only the contributing page', () => {
  if (!IS_TEMPLATE) return;
  expect(links(read('README.md'))).toContain('LICENSE');
  const planned = plannedReadme();
  expect(links(planned)).toContain('CONTRIBUTING.md');
  expectAbsent(planned, /\]\(LICENSE\)/, { recognizes: ['The template has the [MIT licence](LICENSE).'] });
});

test('github-front/AC-11: README.md holds no authenticator URI, demo password or port script', () => {
  if (!IS_TEMPLATE) return;
  const text = read('README.md');
  expect(text).not.toBe('');
  expectAbsent(text, /otpauth:|lokaal-demo-wachtwoord|poorten --env/, {
    recognizes: [
      'otpauth://totp/localhost:someone',
      `The password is \`${SEED_DEMO_WACHTWOORD}\`.`,
      'node scripts/kit/nieuwe-app.mjs poorten --env',
    ],
  });
});

/** RFC 4648 base32 without padding, as an otpauth URI carries the secret. */
function fromBase32(input: string): string {
  const bits = Array.from(input, (char) =>
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(char).toString(2).padStart(5, '0'),
  ).join('');
  const bytes = (bits.match(/[01]{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2));
  return Buffer.from(bytes).toString('utf8');
}

test('github-front/AC-12: the local accounts section of the reference holds the addresses, password and TOTP URI', () => {
  if (!IS_TEMPLATE) return;
  const accounts = section(read(NASLAG), '## Local accounts');
  for (const value of [SEED_ACCOUNTS.admin.email, SEED_ACCOUNTS.user.email, SEED_DEMO_WACHTWOORD]) {
    expect(accounts).toContain(value);
  }
  const secret = /otpauth:\/\/\S*[?&]secret=([A-Z2-7]+)/.exec(accounts)?.[1] ?? '';
  expect(fromBase32(secret)).toBe(SEED_ADMIN_TOTP_SLEUTEL);
});

test('github-front/AC-13: the anchors that the README links in the reference and environment docs exist', () => {
  if (!IS_TEMPLATE) return;
  expect(links(read('README.md'))).toEqual(
    expect.arrayContaining([
      'docs/app-naslag.md#reference-daily-work',
      'docs/app-naslag.md#local-accounts',
      'docs/ENVIRONMENT.md#opzetten',
    ]),
  );
  expect(read(NASLAG).split('\n')).toContain('## Reference: daily work');
  expect(read(NASLAG).split('\n')).toContain('## Local accounts');
  expect(read('docs/ENVIRONMENT.md').split('\n')).toContain('## Opzetten');
});
