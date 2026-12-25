import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { SEED_ACCOUNTS } from '../../src/api/dev/seed-accounts.ts';

// The starter has a README of its own: what it names is in the assembled app, and what it claims still holds.
const REPO = path.join(import.meta.dirname, '../..');
const LICENCE_URL = 'https://github.com/BramLambertJansen/template/blob/main/LICENSE';
const FENCE = /^[ \t]*```\w*\n([\s\S]*?)^[ \t]*```/gm;
const FILE_ENDINGS = ['.md', '.sh', '.mjs', '.json', '.ts', '.tsx', '.yml', '.toml', '.example'];

/** A code word that names a file or folder of the app: no address and no `<placeholder>`. */
const isFileName = (word: string): boolean =>
  !word.includes(':') && !word.includes('<') && (word.includes('/') || FILE_ENDINGS.includes(path.extname(word)));

function read(file: string): string {
  const full = path.join(REPO, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

const readme = (): string => read('starter/README.md');

/** The lines of the fenced blocks. */
function commands(text: string): string[] {
  return [...text.matchAll(FENCE)]
    .flatMap((block) => (block[1] ?? '').split('\n'))
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

/** The code spans outside the fenced blocks. */
function spans(text: string): string[] {
  return [...text.replace(FENCE, '').matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? '');
}

/** The relative link targets, and the code words that look like a file or a folder. */
function paths(text: string): string[] {
  const links = [...text.matchAll(/\]\(([^)#\s]+)[^)]*\)/g)]
    .map((match) => match[1] ?? '')
    .filter((target) => !URL.canParse(target));
  const words = [...spans(text), ...commands(text)]
    .flatMap((code) => code.split(/\s+/))
    .filter((word) => isFileName(word));
  return [...links, ...words];
}

/** Whether the assembled app holds the file, or a file under the folder `docs/operations/`. */
function ships(files: string[], target: string): boolean {
  if (target === 'docs/operations/') return files.some((file) => file.startsWith(target));
  return files.includes(target);
}

const assembled = (): string[] => [...plan(REPO).classes.keys()];

describe('the README of the starter', () => {
  test("the starter README lands at the root of the app and is the app's own (seed)", () => {
    if (!inTemplate(REPO)) return;
    const { overlay, classes } = plan(REPO);
    expect(overlay).toContainEqual({ from: 'starter/README.md', to: 'README.md' });
    expect(classes.get('README.md')).toBe('seed');
  });

  test('every relative link and every file path in the starter README exists in the assembled app, and the reader of paths finds known ones', () => {
    if (!inTemplate(REPO)) return;
    const named = paths(readme());
    expect(named).toEqual(
      expect.arrayContaining(['docs/app.md', '.github/CODEOWNERS', 'scripts/bootstrap.sh', 'docs/operations/']),
    );
    const files = assembled();
    expect(named.filter((target) => !ships(files, target))).toStrictEqual([]);
  });

  test('every pnpm command in the starter README is a script of the starter, and every other command a file that ships', () => {
    if (!inTemplate(REPO)) return;
    const used = [...commands(readme()), ...spans(readme()).filter((span) => span.startsWith('pnpm '))];
    expect(used).toEqual(expect.arrayContaining(['pnpm dev', 'scripts/bootstrap.sh']));
    const manifest: unknown = JSON.parse(read('starter/package.json'));
    expect(manifest).toHaveProperty('scripts');
    const files = assembled();
    for (const command of used) {
      const [first = '', second = ''] = command.split(/\s+/);
      if (first === 'pnpm') expect(manifest).toHaveProperty(['scripts', second]);
      else expect(files).toContain(first);
    }
  });

  test('the starter README names the MIT licence of the template and says to keep its text, and the template still has that licence', () => {
    if (!inTemplate(REPO)) return;
    expect(readme()).toContain(`[MIT licence](${LICENCE_URL})`);
    expect(readme()).toContain('keep its text');
    expect(readme()).toContain('the starter holds no copy');
    expect(assembled()).not.toContain('LICENSE');
    expect(read('LICENSE').startsWith('MIT License\n')).toBe(true);
  });

  test('the web port in the starter README is WEB_PORT of the env example', () => {
    if (!inTemplate(REPO)) return;
    const port = /^WEB_PORT=(\d+)$/m.exec(read('.env.example'))?.[1];
    expect(port).toBeDefined();
    expect(readme()).toContain(`http://localhost:${String(port)}`);
  });

  test('the role switcher the starter README names ships, with a user and an admin account', () => {
    if (!inTemplate(REPO)) return;
    expect(readme()).toContain('role switcher');
    expect(assembled()).toEqual(
      expect.arrayContaining(['src/web/dev/role-switcher.tsx', 'src/api/dev/seed-accounts.ts']),
    );
    expect(Object.keys(SEED_ACCOUNTS)).toEqual(expect.arrayContaining(['user', 'admin']));
  });
});
