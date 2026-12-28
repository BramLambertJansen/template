import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';

// Spec account-module, "Also affects": the screen texts of the kit are in more than one file of src/core/web/copy, so
// pnpm new:resource refuses a name that a text group has in any of them. Run as a user runs it, in a temporary root.
const script = path.resolve('scripts/kit/new-resource.mjs');
const NEEDED = [
  '.prettierrc.json',
  'db/ids.json',
  'db/migrations',
  'src/core/shared/permissions.ts',
  'src/core/web/copy/design-system.ts',
  'src/core/web/copy/account.ts',
  'src/core/web/copy/account.en.ts',
  'src/core/web/copy/account.nl.ts',
  'src/shared/permissions.ts',
  'src/shared/permissions.test.ts',
  'src/shared/contracts/index.ts',
  'src/shared/limits.ts',
  'src/api/app.ts',
  'src/web/lib/nav.ts',
  'src/web/routes',
  'src/web/routeTree.gen.ts',
];
// Without the screen texts of the app: only the kit can clash.
const UI = "export const copy = {\n  home: { title: 'Home' },\n} as const;\n";
const LATER = "export const laterTexts = {\n  teamBoards: { title: 'Borden' },\n} as const;\n";

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function write(root: string, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
}

function repo(name: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-kit-texts-'));
  dirs.push(root);
  for (const file of NEEDED) cpSync(file, path.join(root, file), { recursive: true });
  write(root, 'src/web/copy/ui.ts', UI);
  write(root, 'src/core/web/copy/later.ts', LATER);
  write(root, `docs/specs/${name}.md`, `---\nstatus: approved\nnamespace: ${name}\n---\n\n# ${name}\n`);
  return root;
}

function contents(root: string): Record<string, string> {
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((file) =>
    statSync(path.join(root, file)).isFile(),
  );
  return Object.fromEntries(files.sort().map((file) => [file, readFileSync(path.join(root, file), 'utf8')]));
}

function run(root: string, name: string) {
  return spawnSync(process.execPath, [script, name, '--rollen', 'user'], { cwd: root, encoding: 'utf8' });
}

test.each([
  { name: 'invite-dialog', group: 'inviteDialog', file: 'account.ts' },
  { name: 'team-boards', group: 'teamBoards', file: 'later.ts' },
])('new:resource refuses $name, a text group of the kit in $file, and writes nothing', ({ name, group }) => {
  const root = repo(name);
  const before = contents(root);

  const result = run(root, name);

  expect(result.status, result.stdout).toBe(1);
  expect(result.stderr).toContain(group);
  expect(contents(root)).toStrictEqual(before);
});

test('new:resource accepts a name that no kit text group has', () => {
  const result = run(repo('notes'), 'notes');

  expect(result.status, result.stderr).toBe(0);
});
