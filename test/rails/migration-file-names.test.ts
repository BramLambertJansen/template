import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { migrationVerdict, migrationLines, migrationFormLines } from '../../scripts/kit/check-migrations.mjs';
import { secdefLines, viewLines } from '../../scripts/kit/check-secdef.mjs';
import { oneLine } from '../../scripts/kit/kit-card.mjs';
import { migrationSafetyLines } from '../../scripts/kit/migration-safety.mjs';
import { errorLine } from './migration-safety-kit';
import { ROOT } from './template-repo-kit';

// Spec kit-script-input (docs/template/specs/kit-script-input.md), AC-12 to AC-28: every finding of check:migrations and
// check:secdef is one line of the log, whatever a file name or a name in the SQL holds. Each line is written here by hand.

/** `<strange>` of the spec, and how it reads in a safe line. */
const STRANGE = 'a\n::error::x\n##[error]y';
const SAFE = 'a\\u{a}::error::x\\u{a}#\\u{23}[error]y';

const at = (name: string) => `db/migrations/${name}`;
const NEWEST = '20261010000000';
const OLDER = '20261008000000_old.sql';
const TEMPLATE_REF = 'refs/remotes/template/main';
const CARD = '.kit/owned.json';
const RENAME = 'give your own migration, not merged yet, a new timestamp (rename the file)';
const SLOW = { timeout: 60_000 };

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A migration file, or folder, as it is on disk and as a safe line shows it. */
interface Named {
  file: string;
  safe: string;
}
const strangeFile: Named = { file: `${STRANGE}.sql`, safe: `${SAFE}.sql` };
const plainFile: Named = { file: '20261011000000_plain.sql', safe: '20261011000000_plain.sql' };
const strangeFolder: Named = { file: STRANGE, safe: SAFE };
const plainFolder: Named = { file: 'plain', safe: 'plain' };

// The lines of one finding, as [what the check gives, what it must give].
type Lines = [string[], string[]];

const changedOrDeleted = (status: 'M' | 'D', { file, safe }: Named): Lines => [
  migrationLines([{ status, filePath: at(file) }], []),
  [`${at(safe)}: ${status === 'D' ? 'deleted' : 'changed'}; make a new migration instead (expand/contract)`],
];

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd,
    stdio: 'ignore',
  });
}

function write(root: string, files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
}

/** A repository with one migration and `main` on origin/main, and the branch `work` with `added`. */
function repo(main: Record<string, string>, added: Record<string, string> = {}): string {
  const root = mkdtempSync(path.join(tmpdir(), 'migration-file-names-'));
  dirs.push(root);
  git(root, 'init', '-q', '-b', 'main');
  write(root, { ...main, [at(`${NEWEST}_app.sql`)]: '-- migrate:up\ncreate table u ();\n' });
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'baseline');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(root, 'switch', '-q', '-c', 'work');
  write(root, added);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'work');
  return root;
}

const TEMPLATE = { '.claude/gates.json': '{ "maintenance": { "repository": "example/template" } }\n' };
const APP = { '.claude/gates.json': '{ "paths": {} }\n' };
const cardOf = (kitFiles: Record<string, string>) => `${JSON.stringify({ tag: null, kitFiles, seedFiles: {} })}\n`;
const STARTER = { '.claude/settings.json': '{}\n', [CARD]: cardOf({}) };

/** The findings on an added migration in `db/migrations/<folder>/` that is older than the newest one. */
function orderLines(main: Record<string, string>, { file }: Named, card?: (path: string) => string): string[] {
  const path = at(`${file}/${OLDER}`);
  const root = repo(main, { [path]: '-- migrate:up\ncreate table old ();\n' });
  if (card !== undefined) write(root, { [CARD]: card(path) });
  return migrationVerdict(root, 'origin/main', TEMPLATE_REF).errors;
}

const older = ({ safe }: Named) => at(`${safe}/${OLDER}`);
const notLater = `not later than the newest existing version ${NEWEST}`;

const orderLine = (named: Named): Lines => [
  orderLines(TEMPLATE, named),
  [`${older(named)}: the version is ${notLater}; ${RENAME}`],
];
const noTemplateRef = (named: Named): Lines => [
  orderLines(APP, named),
  [
    `${TEMPLATE_REF} cannot be read, so it cannot be seen whether ${older(named)} (${notLater}) comes unchanged from the template; fetch the template (git fetch template main), or: ${RENAME}`,
  ],
];
const unreadableCard = (named: Named): Lines => [
  orderLines(STARTER, named, () => '{'),
  [
    `the birth card (${CARD}) cannot be read, so it cannot be seen whether ${older(named)} (${notLater}) comes from the kit; put the card back as the kit release has it, or: ${RENAME}`,
  ],
];
const notOnCard = (named: Named): Lines => [
  orderLines(STARTER, named),
  [
    `${older(named)}: the version is ${notLater}, and the birth card (${CARD}) does not have it as a migration of the kit; ${RENAME}`,
  ],
];
const otherOnCard = (named: Named): Lines => [
  orderLines(STARTER, named, (path) => cardOf({ [path]: `sha256:${'0'.repeat(64)}` })),
  [
    `${older(named)}: the version is ${notLater}, and this migration of the kit is not as the birth card (${CARD}) has it; put the file and the card back as the kit release has them, nobody edits a migration of the kit or gives it a new timestamp`,
  ],
];

const formLine = ({ file, safe }: Named): Lines => [
  migrationFormLines([{ name: file, sql: '-- migrate:up\ncreate table a ();\n-- migrate:down\ndrop table a;\n' }]),
  [
    `${at(safe)}:4: SQL after -- migrate:down; allowed: only comments and whitespace, because a migration has no down (R-DB-07)`,
  ],
];
const safetyLine = ({ file, safe }: Named): Lines => [
  migrationSafetyLines([{ name: file, sql: '-- migrate:up\ntruncate app.t;\n' }]),
  [errorLine(safe, ['empty-table', 2])],
];

const definer = (name: string, searchPath = "''") =>
  `create function ${name}() returns int language sql security definer set search_path = ${searchPath} as 'select 1';`;
const owner = (name: string, role = 'app_definer') => `alter function ${name}() owner to ${role};`;
const sqlOf = (...statements: string[]) => ['-- migrate:up', ...statements].join('\n');
const secdefOf = (file: string, ...statements: string[]) => secdefLines([{ name: file, sql: sqlOf(...statements) }]);
const viewsOf = (file: string, ...statements: string[]) => viewLines([{ name: file, sql: sqlOf(...statements) }]);
const noOwner = (name: string) =>
  `${name} is security definer without owner app_definer; put \`alter function ${name}(…) owner to app_definer\` in the same migration`;
const viewOwner = (name: string) =>
  `${name} reads with the rights of its owner, but that is not app_definer; put \`alter view ${name} owner to app_definer\` in the same migration`;

const wrongPath = ({ file, safe }: Named): Lines => [
  secdefOf(file, definer('app.f', 'public'), owner('app.f')),
  [`${at(safe)}:2: app.f is security definer with search_path public; use \`set search_path = ''\``],
];
const outsideCreate = ({ file, safe }: Named): Lines => [
  secdefOf(file, `do $$ begin execute 'create function app.f() security definer'; end $$;`),
  [
    `${at(safe)}:2: security definer outside a create function or procedure the check reads (e.g. in a do block or dynamic SQL); write an own create function`,
  ],
];
const missingOwner = ({ file, safe }: Named): Lines => [
  secdefOf(file, definer('app.f')),
  [`${at(safe)}:2: ${noOwner('app.f')}`],
];
const wrongOwner = ({ file, safe }: Named): Lines => [
  secdefOf(file, definer('app.f'), owner('app.f', 'app_migrator')),
  [`${at(safe)}:2: app.f is security definer with owner app_migrator; the owner is app_definer`],
];
const viewError = ({ file, safe }: Named): Lines => [
  viewsOf(
    file,
    'create view public.v with (security_barrier) as select 1 from public.t;',
    'alter view public.v owner to app_definer;',
  ),
  [
    `${at(safe)}:2: public.v does not filter on the actor: the where calls no function from schema app (e.g. \`(select app.is_mfa_admin())\`)`,
  ],
];
const viewNoOwner = ({ file, safe }: Named): Lines => [
  viewsOf(file, 'create view public.v with (security_barrier) as select 1 from public.t where (select app.is_x());'),
  [`${at(safe)}:2: ${viewOwner('public.v')}`],
];

function expectLines([found, wanted]: Lines): void {
  expect(found).toStrictEqual(wanted);
}

test.each([
  { which: 'changed', status: 'M' as const },
  { which: 'deleted', status: 'D' as const },
])('kit-script-input/AC-12: the line of a $which migration is safe', ({ status }) => {
  expectLines(changedOrDeleted(status, strangeFile));
});

test('kit-script-input/AC-13: the line about a strange name is safe', () => {
  expect(migrationLines([], [strangeFile.file])).toStrictEqual([
    `${at(strangeFile.safe)}: name is not <14 digits>_<name>.sql (dbmate new <name>)`,
  ]);
});

test('kit-script-input/AC-14: the order line of a migration in a strange folder is safe', SLOW, () => {
  expectLines(orderLine(strangeFolder));
});

test('kit-script-input/AC-15: without a readable template ref the line that names it is safe', SLOW, () => {
  expectLines(noTemplateRef(strangeFolder));
});

test('kit-script-input/AC-30: a strange migration that is unchanged from the template gives no line', SLOW, () => {
  const path = at(`${strangeFolder.file}/${OLDER}`);
  const root = repo(APP, { [path]: '-- migrate:up\ncreate table old ();\n' });
  expect(migrationVerdict(root, 'origin/main', TEMPLATE_REF).errors).toHaveLength(1);
  // The work commit stands in for the template: it holds the same file with the same content.
  git(root, 'update-ref', TEMPLATE_REF, 'HEAD');
  expect(migrationVerdict(root, 'origin/main', TEMPLATE_REF).errors).toStrictEqual([]);
});

test('kit-script-input/AC-16: without a readable birth card the line that names it is safe', SLOW, () => {
  expectLines(unreadableCard(strangeFolder));
});

test.each([
  { which: 'the card does not have the migration', lines: notOnCard },
  { which: 'the card has another value', lines: otherOnCard },
])('kit-script-input/AC-17: the line is safe when $which', SLOW, ({ lines }) => {
  expectLines(lines(strangeFolder));
});

test('kit-script-input/AC-18: the form line is safe and ends with the right line number', () => {
  expectLines(formLine(strangeFile));
});

test('kit-script-input/AC-19: the safety line is safe', () => {
  expectLines(safetyLine(strangeFile));
});

test.each([
  { which: 'a wrong search path', lines: wrongPath },
  { which: 'security definer outside a create function', lines: outsideCreate },
  { which: 'no owner', lines: missingOwner },
  { which: 'another owner', lines: wrongOwner },
])('kit-script-input/AC-20: the function line is safe for $which', ({ lines }) => {
  expectLines(lines(strangeFile));
});

test.each([
  { which: 'an error in the view', lines: viewError },
  { which: 'the owner', lines: viewNoOwner },
])('kit-script-input/AC-21: the view line is safe for $which', ({ lines }) => {
  expectLines(lines(strangeFile));
});

/** A repository with a strange migration that is a symlink to nothing, and a run of this check in it. */
function checkBrokenLink(script: string) {
  const root = repo(TEMPLATE);
  symlinkSync(path.join(root, 'nowhere'), path.join(root, at(strangeFile.file)));
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit', script)], {
    cwd: root,
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...process.env, GIT_ALLOW_PROTOCOL: 'file', GIT_TERMINAL_PROMPT: '0' },
  });
  return { status: result.status, stderr: result.stderr };
}

const readError = `  - ENOENT: no such file or directory, open '${at(strangeFile.safe)}'\n`;

test('kit-script-input/AC-22: check:migrations prints the heading and one safe line with the error', SLOW, () => {
  expect(checkBrokenLink('check-migrations.mjs')).toStrictEqual({
    status: 1,
    stderr: `✗ check:migrations\n${readError}`,
  });
});

test('kit-script-input/AC-23: check:secdef prints the heading and one safe line with the error', SLOW, () => {
  expect(checkBrokenLink('check-secdef.mjs')).toStrictEqual({ status: 1, stderr: `✗ check:secdef\n${readError}` });
});

describe('kit-script-input/AC-24: an ordinary name stays as it is', () => {
  test.each([
    { which: 'changed', lines: () => changedOrDeleted('M', plainFile) },
    { which: 'deleted', lines: () => changedOrDeleted('D', plainFile) },
    { which: 'the order line', lines: () => orderLine(plainFolder) },
    { which: 'no template ref', lines: () => noTemplateRef(plainFolder) },
    { which: 'no readable card', lines: () => unreadableCard(plainFolder) },
    { which: 'not on the card', lines: () => notOnCard(plainFolder) },
    { which: 'another value on the card', lines: () => otherOnCard(plainFolder) },
    { which: 'the form line', lines: () => formLine(plainFile) },
    { which: 'the safety line', lines: () => safetyLine(plainFile) },
    { which: 'a wrong search path', lines: () => wrongPath(plainFile) },
    { which: 'outside a create function', lines: () => outsideCreate(plainFile) },
    { which: 'no owner', lines: () => missingOwner(plainFile) },
    { which: 'another owner', lines: () => wrongOwner(plainFile) },
    { which: 'an error in a view', lines: () => viewError(plainFile) },
    { which: 'the owner of a view', lines: () => viewNoOwner(plainFile) },
  ])('kit-script-input/AC-24: $which', SLOW, ({ lines }) => {
    expectLines(lines());
  });
});

test.each([
  { which: 'a line break', text: 'a\nb', wanted: 'a\\u{a}b' },
  { which: 'a carriage return', text: 'a\rb', wanted: 'a\\u{d}b' },
  { which: 'a tab', text: 'a\tb', wanted: 'a\\u{9}b' },
  { which: 'a null', text: 'a\u0000b', wanted: 'a\\u{0}b' },
  { which: 'an escape', text: 'a\u001bb', wanted: 'a\\u{1b}b' },
  { which: 'a delete', text: 'a\u007fb', wanted: 'a\\u{7f}b' },
  { which: 'a next line (C1)', text: 'a\u0085b', wanted: 'a\\u{85}b' },
  { which: 'U+2028', text: 'a\u2028b', wanted: 'a\\u{2028}b' },
  { which: 'U+2029', text: 'a\u2029b', wanted: 'a\\u{2029}b' },
  { which: 'every ##[', text: '##[a] x ##[b]', wanted: '#\\u{23}[a] x #\\u{23}[b]' },
])('kit-script-input/AC-25: oneLine writes $which as an escape', ({ text, wanted }) => {
  expect(oneLine(text)).toBe(wanted);
});

test('kit-script-input/AC-25: oneLine does not cut and changes nothing else', () => {
  const text = `${'x'.repeat(250)}… é #[ ## :: \\ "y"`;

  expect(oneLine(text)).toBe(text);
});

test('kit-script-input/AC-26: each function line is safe for a quoted function name', () => {
  const file = plainFile.file;
  const create = `create function app."${STRANGE}"() returns int language sql security definer as 'select 1';`;

  expect(secdefOf(file, create)).toStrictEqual([
    `${at(file)}:2: app.${SAFE} is security definer without \`set search_path = ''\``,
    `${at(file)}:2: ${noOwner(`app.${SAFE}`)}`,
  ]);
});

test('kit-script-input/AC-26: each function line is safe for a quoted search_path value', () => {
  const file = plainFile.file;

  expect(secdefOf(file, definer('app.f', `'${STRANGE}'`), owner('app.f'))).toStrictEqual([
    `${at(file)}:2: app.f is security definer with search_path '${SAFE}'; use \`set search_path = ''\``,
  ]);
});

test('kit-script-input/AC-27: each view line is safe for a quoted view name', () => {
  const file = plainFile.file;
  const shown = `public.${SAFE}`;

  expect(
    viewsOf(file, `create view public."${STRANGE}" as select 1 from public.t where (select app.is_x());`),
  ).toStrictEqual([
    `${at(file)}:2: ${shown} reads with the rights of its owner without \`security_barrier\`; write \`with (security_barrier)\``,
    `${at(file)}:2: ${viewOwner(shown)}`,
  ]);
});

const NAME_RULE = 'name is not <14 digits>_<name>.sql (dbmate new <name>)';

test.each([
  // `db/migrations/` is 14 characters.
  { which: 'cut after 200', file: `${'b'.repeat(250)}.sql`, wanted: `db/migrations/${'b'.repeat(186)}…` },
  {
    which: 'cut and still one line',
    file: `a\n${'b'.repeat(250)}.sql`,
    wanted: `db/migrations/a\\u{a}${'b'.repeat(184)}…`,
  },
  { which: 'whole at exactly 200', file: `${'c'.repeat(182)}.sql`, wanted: `db/migrations/${'c'.repeat(182)}.sql` },
])('kit-script-input/AC-28: a long path in the name line is $which', ({ file, wanted }) => {
  expect(migrationLines([], [file])).toStrictEqual([`${wanted}: ${NAME_RULE}`]);
});
