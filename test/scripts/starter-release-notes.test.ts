// Spec starter-release (ADR 0130), "`.kit/` in the release": the assembly holds the release notes above 0.4.0.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { assemble, classRules, globToRegExp, plan } from '../../scripts/kit/starter-assemble.mjs';

const REPO = path.join(import.meta.dirname, '../..');
const NOTES = '.kit/release-notes.md';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repository(changelog?: string): { repo: string; out: string } {
  const base = mkdtempSync(path.join(tmpdir(), 'starter-release-notes-'));
  dirs.push(base);
  const repo = path.join(base, 'repo');
  const files: Record<string, string> = {
    '.kit/starter.json': JSON.stringify({ classes: { kit: ['**'] } }),
    ...(changelog === undefined ? {} : { 'docs/template-changelog.md': changelog }),
  };
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), text);
  }
  return { repo, out: path.join(base, 'out') };
}

const section = (version: string): string => `## [${version}] - 2026-12-10\n\n### Added\n\n- Change of ${version}.`;

test('starter-release/AC-20: the assembly holds the sections above 0.4.0, verbatim and newest first, class kit', () => {
  const unreleased = '# Template changes\n\n## [Unreleased]\n\n- Not yet.';
  const changelog = `${[unreleased, section('0.6.0'), section('0.5.0'), section('0.4.0')].join('\n\n')}\n`;
  const { repo, out } = repository(changelog);

  assemble(out, { repo, trial: true });

  expect(readFileSync(path.join(out, NOTES), 'utf8')).toBe(
    `# Release notes of the kit\n\n${section('0.6.0')}\n\n${section('0.5.0')}\n`,
  );
  expect(plan(repo).classes.get(NOTES)).toBe('kit');
  const manifest: unknown = JSON.parse(readFileSync(path.join(REPO, '.kit/starter.json'), 'utf8'));
  const real = classRules(manifest).patterns.filter(({ glob }) => globToRegExp(glob).test(NOTES));
  expect(real.map(({ cls }) => cls)).toStrictEqual(['kit']);
});

test('starter-release/AC-20: without a changelog the assembly has no release notes', () => {
  const { repo, out } = repository();
  assemble(out, { repo, trial: true });
  expect(existsSync(path.join(out, NOTES))).toBe(false);
});

test('starter-release/AC-20: a changelog that is a dangling link refuses the assembly', () => {
  const { repo, out } = repository();
  mkdirSync(path.join(repo, 'docs'), { recursive: true });
  symlinkSync('nowhere.md', path.join(repo, 'docs/template-changelog.md'));
  expect(() => assemble(out, { repo, trial: true })).toThrow('docs/template-changelog.md is a symlink');
});

test('starter-release/AC-20: a changelog behind a link to another directory refuses the assembly', () => {
  const { repo, out } = repository();
  const outside = path.join(repo, '../outside');
  mkdirSync(outside);
  writeFileSync(path.join(outside, 'template-changelog.md'), section('0.6.0'));
  symlinkSync(outside, path.join(repo, 'docs'));
  expect(() => assemble(out, { repo, trial: true })).toThrow('docs/template-changelog.md is a symlink');
});
