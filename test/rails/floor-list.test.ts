import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { floorViolations } from '../../scripts/kit/floor-tests.mjs';
import { FLOOR_OUTCOMES, floorShape } from '../../scripts/kit/floor.mjs';

// scripts/kit/floor.mjs and floor-tests.mjs: the shape of .kit/floor.json and the check that every listed floor test
// file and title still exists (spec floor-list).

const REPO = path.join(import.meta.dirname, '../..');
const ORDER = [
  'authentication',
  'authorization',
  'data-isolation',
  'secrets',
  'supply-chain',
  'negative-security-tests',
  'review-of-risk-work',
  'required-checks',
  'agent-boundaries',
  'data-access',
];
const SQL = { file: 'db/tests/security.sql' };
const TS_FILE = 'test/floor/sample.test.ts';

type Entries = unknown[];

// A valid list; `over` replaces the entries of single outcomes.
const outcomesWith = (over: Record<string, Entries>) =>
  Object.fromEntries(ORDER.map((name) => [name, over[name] ?? [SQL]]));
const listWith = (over: Record<string, Entries>) => ({ outcomes: outcomesWith(over) });
const tsEntry = (titles: string[], file = TS_FILE) => ({ file, titles });

const shapeText = (value: unknown) => floorShape(value).join('\n');

describe('floor-list/AC-1: shape of the floor list', () => {
  test('floor-list/AC-1: the outcome keys are the ten outcomes in order', () => {
    expect(FLOOR_OUTCOMES).toEqual(ORDER);
  });

  test('floor-list/AC-1: a valid list has no shape errors', () => {
    expect(floorShape(listWith({ secrets: [tsEntry(['a title', 'another title'])] }))).toEqual([]);
  });

  test('floor-list/AC-1: $comment is allowed as a string', () => {
    expect(floorShape({ $comment: 'why this list exists', ...listWith({}) })).toEqual([]);
  });

  test('floor-list/AC-1: a missing outcome is named', () => {
    const rest = Object.fromEntries(Object.entries(outcomesWith({})).filter(([name]) => name !== 'secrets'));
    expect(shapeText({ outcomes: rest })).toContain('secrets');
  });

  test('floor-list/AC-1: an extra outcome is named', () => {
    const outcomes = { ...outcomesWith({}), bonus: [SQL] };
    expect(shapeText({ outcomes })).toContain('bonus');
  });

  test('floor-list/AC-1: a misordered outcome is reported', () => {
    const swapped = [...ORDER.slice(0, 2).reverse(), ...ORDER.slice(2)];
    const outcomes = Object.fromEntries(swapped.map((name) => [name, [SQL]]));
    expect(shapeText({ outcomes })).toContain('out of order');
  });

  test('floor-list/AC-1: a list without outcomes is red', () => {
    expect(shapeText({})).toContain('outcomes');
    expect(shapeText({ $comment: 'only a comment' })).toContain('outcomes');
  });

  test('floor-list/AC-1: an entry without a file is named', () => {
    expect(shapeText(listWith({ secrets: [{ titles: ['t'] }] }))).toContain('needs a file');
    expect(shapeText(listWith({ secrets: [{}] }))).toContain('needs a file');
  });

  test('floor-list/AC-1: a $comment that is not a string is named', () => {
    expect(shapeText({ $comment: 1, ...listWith({}) })).toContain('$comment');
  });

  test('floor-list/AC-1: an unknown top-level key is named', () => {
    expect(shapeText({ ...listWith({}), surprise: 1 })).toContain('surprise');
  });

  test('floor-list/AC-1: an empty list for an outcome is named', () => {
    expect(shapeText(listWith({ 'supply-chain': [] }))).toContain('supply-chain');
  });

  test('floor-list/AC-1: an absolute path is rejected and named', () => {
    expect(shapeText(listWith({ secrets: [tsEntry(['t'], '/etc/x.test.ts')] }))).toContain('/etc/x.test.ts');
  });

  test('floor-list/AC-1: a path with .. is rejected and named', () => {
    expect(shapeText(listWith({ secrets: [tsEntry(['t'], '../x/y.test.ts')] }))).toContain('../x/y.test.ts');
  });

  test('floor-list/AC-1: a path with the wrong extension is rejected and named', () => {
    expect(shapeText(listWith({ secrets: [tsEntry(['t'], 'test/x.test.js')] }))).toContain('test/x.test.js');
  });

  test('floor-list/AC-1: the same file twice in one outcome is named', () => {
    const entries = [tsEntry(['one']), tsEntry(['two'])];
    expect(shapeText(listWith({ secrets: entries }))).toContain(TS_FILE);
  });

  test('floor-list/AC-1: the same file under two outcomes is allowed', () => {
    const over = { secrets: [tsEntry(['one'])], authentication: [tsEntry(['one'])] };
    expect(floorShape(listWith(over))).toEqual([]);
  });

  test('floor-list/AC-1: a duplicate title is named', () => {
    expect(shapeText(listWith({ secrets: [tsEntry(['same title', 'same title'])] }))).toContain('same title');
  });

  test('floor-list/AC-1: a .ts entry without titles is named', () => {
    expect(shapeText(listWith({ secrets: [{ file: TS_FILE }] }))).toContain(TS_FILE);
    expect(shapeText(listWith({ secrets: [tsEntry([])] }))).toContain(TS_FILE);
  });

  test('floor-list/AC-1: a .sql entry with titles is named', () => {
    const entry = { file: 'db/tests/security.sql', titles: ['x'] };
    expect(shapeText(listWith({ secrets: [entry] }))).toContain('db/tests/security.sql');
  });

  test('floor-list/AC-1: a value that is not an object gives errors', () => {
    expect(floorShape(null).length).toBeGreaterThan(0);
  });

  test('floor-list/AC-1: floor.mjs imports only Node built-ins, so a guard entry can load it', () => {
    const source = readFileSync(path.join(REPO, 'scripts/kit/floor.mjs'), 'utf8');
    const file = ts.createSourceFile('floor.mjs', source, ts.ScriptTarget.Latest, true);
    const specifiers = file.statements.flatMap((s) =>
      ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier) ? [s.moduleSpecifier.text] : [],
    );
    expect(specifiers.filter((s) => !s.startsWith('node:'))).toEqual([]);
  });
});

// In-memory reader: files not in the map do not exist.
const reader = (files: Record<string, string>) => (file: string) => files[file] ?? null;
const violationsFor = (titles: string[], source: string | null, extra: Record<string, string> = {}) => {
  const files = source === null ? extra : { ...extra, [TS_FILE]: source };
  return floorViolations(listWith({ secrets: [tsEntry(titles)] }), reader({ [SQL.file]: '', ...files }));
};
const missing = (title: string) => [`secrets: ${TS_FILE}: test "${title}" missing`];

describe('floor-list/AC-2: floor tests exist in the files', () => {
  test('floor-list/AC-2: a missing file gives "file missing"', () => {
    expect(violationsFor(['t'], null)).toEqual([`secrets: ${TS_FILE}: file missing`]);
  });

  test('floor-list/AC-2: a .sql file that exists counts, without titles', () => {
    expect(floorViolations(listWith({ secrets: [SQL] }), reader({ [SQL.file]: 'select 1;' }))).toEqual([]);
  });

  test('floor-list/AC-2: a .sql file that is missing gives "file missing"', () => {
    expect(floorViolations(listWith({ secrets: [SQL] }), reader({}))).toContain(`secrets: ${SQL.file}: file missing`);
  });

  test('floor-list/AC-2: a present title gives no violation', () => {
    expect(violationsFor(['a title'], "test('a title', () => {});")).toEqual([]);
    expect(violationsFor(['in suite'], "describe('s', () => { it('in suite', () => {}); });")).toEqual([]);
  });

  test('floor-list/AC-2: a missing title is named', () => {
    expect(violationsFor(['gone'], "test('other', () => {});")).toEqual(missing('gone'));
  });

  test('floor-list/AC-2: a title through test.each is read as the literal template string', () => {
    const src = "test.each([['a'], ['b']])('%s', (x) => {});";
    expect(violationsFor(['%s'], src)).toEqual([]);
  });

  test.each(['skip', 'todo', 'fixme', 'fails'])('floor-list/AC-2: test.%s counts as missing', (mod) => {
    expect(violationsFor(['off'], `test.${mod}('off', () => {});`)).toEqual(missing('off'));
  });

  test('floor-list/AC-2: xit, xtest and xdescribe count as missing', () => {
    expect(violationsFor(['off'], "xit('off', () => {});")).toEqual(missing('off'));
    expect(violationsFor(['off'], "xtest('off', () => {});")).toEqual(missing('off'));
    expect(violationsFor(['off'], "xdescribe('off', () => {});")).toEqual(missing('off'));
  });

  test('floor-list/AC-2: a test inside describe.skip counts as missing', () => {
    const src = "describe.skip('suite', () => { test('inner', () => {}); });";
    expect(violationsFor(['inner'], src)).toEqual(missing('inner'));
  });

  test('floor-list/AC-2: a test inside a live describe next to a skipped one stays present', () => {
    const src = "describe('suite', () => { test('live', () => {}); test.skip('dead', () => {}); });";
    expect(violationsFor(['live'], src)).toEqual([]);
  });

  test('floor-list/AC-2: skipIf and runIf keep a title present', () => {
    expect(violationsFor(['cond'], "test.skipIf(!process.env.X)('cond', () => {});")).toEqual([]);
    expect(violationsFor(['cond'], "test.runIf(process.env.X)('cond', () => {});")).toEqual([]);
  });

  test('floor-list/AC-2: only and concurrent keep a title present', () => {
    expect(violationsFor(['one'], "test.only('one', () => {});")).toEqual([]);
    expect(violationsFor(['two'], "test.concurrent('two', () => {});")).toEqual([]);
  });

  test('floor-list/AC-2: regex characters compare literally', () => {
    const src = "test.each([[1]])('%s (x).y', (n) => {});";
    expect(violationsFor(['%s (x).y'], src)).toEqual([]);
    expect(violationsFor(['%s (x)Zy'], src)).toEqual(missing('%s (x)Zy'));
  });

  test('floor-list/AC-2: an escaped quote compares on the cooked value', () => {
    const src = String.raw`test('it\'s', () => {});`;
    expect(violationsFor(["it's"], src)).toEqual([]);
  });

  test('floor-list/AC-2: a template literal without substitutions works', () => {
    expect(violationsFor(['plain'], 'test(`plain`, () => {});')).toEqual([]);
  });

  test('floor-list/AC-2: describe.each, test.for and test.sequential register a title', () => {
    expect(violationsFor(['d %s'], "describe.each([[1]])('d %s', () => {});")).toEqual([]);
    expect(violationsFor(['f %s'], "test.for([[1]])('f %s', () => {});")).toEqual([]);
    expect(violationsFor(['seq'], "test.sequential('seq', () => {});")).toEqual([]);
  });

  test('floor-list/AC-2: a skip two suites up and describe.skip.each count as missing', () => {
    const nested = "describe.skip('a', () => { describe('b', () => { test('deep', () => {}); }); });";
    expect(violationsFor(['deep'], nested)).toEqual(missing('deep'));
    expect(violationsFor(['e %s'], "describe.skip.each([[1]])('e %s', () => {});")).toEqual(missing('e %s'));
  });

  test('floor-list/AC-2: a .tsx file is parsed with JSX', () => {
    const file = 'src/web/sample.test.tsx';
    const list = listWith({ secrets: [tsEntry(['renders'], file)] });
    const src = "test('renders', () => { render(<Button>Go</Button>); });";
    expect(floorViolations(list, reader({ [SQL.file]: '', [file]: src }))).toEqual([]);
  });

  test('floor-list/AC-2: a string that is not a call title is not a title', () => {
    const table = "test.each([['row name', 1]])('%s', () => {});";
    expect(violationsFor(['row name'], table)).toEqual(missing('row name'));
    expect(violationsFor(['title'], "const x = 'title';")).toEqual(missing('title'));
  });

  test('floor-list/AC-2: a call that does not start at test, it, describe or suite is not a title', () => {
    expect(violationsFor(['name'], "other('name', () => {});")).toEqual(missing('name'));
  });

  test('floor-list/AC-2: every violation is one line and several are all reported', () => {
    const entries = [tsEntry(['a', 'b']), { file: 'test/none.test.ts', titles: ['c'] }];
    const out = floorViolations(
      listWith({ secrets: entries }),
      reader({ [SQL.file]: '', [TS_FILE]: "test('a', () => {});" }),
    );
    expect(out).toEqual([`secrets: ${TS_FILE}: test "b" missing`, 'secrets: test/none.test.ts: file missing']);
  });

  test('floor-list/AC-2: a valid list gives an empty result', () => {
    const src = "test('one', () => {});\ntest('two', () => {});";
    const out = floorViolations(
      listWith({ secrets: [tsEntry(['one', 'two'])] }),
      reader({ [SQL.file]: '', [TS_FILE]: src }),
    );
    expect(out).toEqual([]);
  });
});

const readReal = (file: string): string | null => {
  const full = path.join(REPO, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : null;
};

const floorFile = z.object({
  outcomes: z.object({
    'supply-chain': z.array(z.object({ file: z.string(), titles: z.array(z.string()).optional() })),
  }),
});
const readList = (): unknown => JSON.parse(readFileSync(path.join(REPO, '.kit/floor.json'), 'utf8'));

describe('floor-list/AC-3: the real floor list', () => {
  test('floor-list/AC-3: .kit/floor.json has a valid shape', () => {
    expect(floorShape(readList())).toEqual([]);
  });

  test('floor-list/AC-3: every listed floor test file and title exists in the working tree', () => {
    expect(floorViolations(readList(), readReal)).toEqual([]);
  });

  test('floor-list/AC-3: the supply-chain pin is on the list', () => {
    const entry = floorFile
      .parse(readList())
      .outcomes['supply-chain'].find((e) => e.file === 'test/rails/claude-sandbox-werkstraat.test.ts');
    expect(entry?.titles).toContain('supplychain and refusal of a deviating install stay intact');
  });
});

// The files of the two tables of AC-4. Titles are not compared here: AC-3 proves that the listed ones exist.
const AC4_FILES = {
  'agent-boundaries': [
    'test/hooks/refusal-rule-id.test.ts',
    'test/hooks/rolhek-developer.test.ts',
    'test/hooks/rolhek.test.ts',
    'test/hooks/rolhek-gh-allowlist.test.ts',
    'test/hooks/rolhek-indirect-writes.test.ts',
    'test/hooks/rolhek-aanvalscorpus.test.ts',
    'test/hooks/rolhek-label.test.ts',
    'test/hooks/rolhek-git-config.test.ts',
    'test/hooks/rolhek-voorreview.test.ts',
    'test/hooks/rolhek-onbekende-rol.test.ts',
    'test/hooks/authority-git.test.ts',
    'test/scripts/database-guard.test.ts',
    'test/rails/database-guard-scripts.test.ts',
  ],
  'data-access': ['test/rails/depcruise.test.ts', 'test/rails/eslint.test.ts', 'test/datapad/with-user.int.test.ts'],
};
const AC4_ROWS = Object.entries(AC4_FILES).flatMap(([outcome, files]) => files.map((file) => ({ outcome, file })));
const anyOutcomes = z.object({
  outcomes: z.record(z.string(), z.array(z.object({ file: z.string(), titles: z.array(z.string()).optional() }))),
});

describe('floor-list/AC-4: the tests of agent-boundaries and data-access', () => {
  test.each(AC4_ROWS)('floor-list/AC-4: $outcome lists $file with at least one title', ({ outcome, file }) => {
    const entry = anyOutcomes.parse(readList()).outcomes[outcome]?.find((e) => e.file === file);
    expect(entry?.titles?.length ?? 0, `${file} under ${outcome}`).toBeGreaterThan(0);
  });
});

// The table "Security outcomes of the product and of the landing" of AC-5 (ticket 40). Titles are compared here.
const AC5_ROWS = [
  {
    outcome: 'authentication',
    file: 'src/core/api/http/csrf.test.ts',
    titles: [
      'row $nr: $method site=$site origin=$origin type=$type → allowed: $allowed',
      'without appOrigin the app refuses every Origin header (safe default)',
    ],
  },
  {
    outcome: 'authentication',
    file: 'test/auth/eenmalig.int.test.ts',
    titles: [
      'inloggat-dichten/AC-1: the same code on a second sign-in attempt: 401 INVALID_CODE, no session cookie and no new session',
      'inloggat-dichten/AC-2: two attempts at the same time with the same code: exactly one gets a session',
      'inloggat-dichten/AC-5: a series of different wrong codes counts per code and leads to the lockout after ten',
      'inloggat-dichten/AC-6: the same link in another spelling of the signature: 409 EMAIL_LINK_INVALID and one mail 2',
    ],
  },
  {
    outcome: 'authentication',
    file: 'test/auth/backup-codes.int.test.ts',
    titles: [
      'accounts/AC-17: with a recovery code instead of TOTP: session with strength mfa; the same code afterwards INVALID_BACKUP_CODE',
    ],
  },
  {
    outcome: 'authentication',
    file: 'test/auth/auth.int.test.ts',
    titles: [
      '$method $path returns 404',
      'rate limit counts per client IP from CLIENT_IP_HEADER (framework §6, Hardening)',
      'trustDevice is refused',
      'turning off 2FA sets the session back to password',
    ],
  },
  {
    outcome: 'authentication',
    file: 'src/core/api/http/dev-login.test.ts',
    titles: ['without devLogin (outside local): 404'],
  },
  {
    outcome: 'authentication',
    file: 'src/core/api/server/compose.test.ts',
    titles: [
      'create-server/AC-2: %s leaves the key devLogin out of deps and the route gives 404',
      'test-password-hashing/AC-6: the config composeServer gives parts.createAuth has no passwordHashing key',
    ],
  },
  {
    outcome: 'authentication',
    file: 'test/rails/test-password-hashing.test.ts',
    titles: [
      'test-password-hashing/AC-7: a fixture line that mentions the value or imports auth/testing.ts is reported',
      'test-password-hashing/AC-7: the exclusion points at an existing file and the real source tree is clean',
    ],
  },
  {
    outcome: 'authentication',
    file: 'test/auth/session-policy.int.test.ts',
    titles: ['an absolutely expired session cannot enroll TOTP'],
  },
  {
    outcome: 'authentication',
    file: 'src/core/api/auth/session-policy.test.ts',
    titles: ['the absolute end time has the same limit at every entry point'],
  },
  {
    outcome: 'data-isolation',
    file: 'test/security/ownership.int.test.ts',
    titles: [
      'security/AC-10: directly on the database an insert or update with owner_id of B, its own owner_id, id or created_at fails with 42501',
      'security/AC-10: via the API input owner_id, id and created_at give 400 VALIDATION and nothing changes',
    ],
  },
  {
    outcome: 'data-isolation',
    file: 'test/rails/check-secdef.test.ts',
    titles: [
      '%s faalt',
      'setting security definer through alter function fails',
      'the migrations in db/migrations are green, and without `owner to app_definer` they are not',
      'view wrong: %s',
    ],
  },
  {
    outcome: 'data-isolation',
    file: 'test/rails/check-secdef-poorten.test.ts',
    titles: [
      'migratiepoorten/AC-8: alter function … set search_path, reset search_path and reset all fail after a good definer function',
    ],
  },
  { outcome: 'secrets', file: 'src/core/api/env-schema.test.ts', titles: ['refuses in production: %s'] },
  {
    outcome: 'secrets',
    file: 'src/core/api/env-jobs.test.ts',
    titles: ['jobs/AC-16: password %s (DEMO_DB_PASSWORDS) fails in production'],
  },
  {
    outcome: 'supply-chain',
    file: 'test/rails/action-pins.test.ts',
    titles: [
      'floor-list/AC-7: every external action in the workflows is pinned to a full SHA',
      'floor-list/AC-7: a tag, a branch, a short SHA or no ref is reported with file and line',
    ],
  },
  {
    outcome: 'review-of-risk-work',
    file: 'test/scripts/pr-merge-vloer.test.ts',
    titles: [
      'each own file of the floor mechanism is a floor file',
      'the landing script, the attack corpora and the security registry are floor files: %s',
      'a file listed in the floor list on main is a floor file',
      'a floor file is refused while the temporary exception is active',
      'a hard path stays refused while the temporary exception is active; the owner path moves to notes',
      'a deleted test is refused while the temporary exception is active',
    ],
  },
  {
    outcome: 'agent-boundaries',
    file: 'test/starter/guard.test.ts',
    titles: [
      '#$n $name: refused',
      '#1 secrets: refused for Read, Edit and Grep',
      'S8 `git push origin @` from main is a push from main',
      'm4 file tools outside the worktree are refused like Bash #18',
      'a secret path in any string input is refused, other text is not',
      'an internal error fails closed (exit 2)',
    ],
  },
];

describe('floor-list/AC-5: the security outcomes of the product and of the landing', () => {
  test.each(AC5_ROWS)('floor-list/AC-5: $outcome lists the titles of $file', ({ outcome, file, titles }) => {
    const entry = anyOutcomes.parse(readList()).outcomes[outcome]?.find((e) => e.file === file);
    const listed = new Set(entry?.titles);
    expect(
      titles.filter((title) => !listed.has(title)),
      `titles not listed for ${file} under ${outcome}`,
    ).toEqual([]);
  });
});

// The files of the table "Keep list for cleanup candidate 10" of AC-6 (ticket 40). Titles are not compared.
const AC6_FILES = {
  'data-isolation': [
    'test/rails/check-migrations.test.ts',
    'test/rails/check-migrations-vorm.test.ts',
    'test/rails/check-migrations-dynamisch.test.ts',
    'test/rails/check-policies-poorten.test.ts',
    'test/rails/pgtap-plan.test.ts',
    'test/rails/check-migrations-venster.test.ts',
    'test/rails/check-secdef-quotes.test.ts',
  ],
  secrets: ['test/scripts/runner-inputs.test.ts', 'test/rails/eslint-netwerk.test.ts'],
  'supply-chain': [
    'test/scripts/pnpm-installeer.test.ts',
    'test/rails/guard-imports.test.ts',
    'test/scripts/dockerfile.test.ts',
    'test/scripts/guard-workflow.test.ts',
  ],
  'review-of-risk-work': [
    'test/hooks/rolhek-beslisroute.test.ts',
    'test/hooks/rolhek-gesprekken-sluiten.test.ts',
    'test/hooks/expand-security.test.ts',
    'test/scripts/merge-specstatus.test.ts',
  ],
  'agent-boundaries': [
    'test/hooks/authority.test.ts',
    'test/hooks/hooks-van-main.test.ts',
    'test/hooks/vertrouwde-basis-anker.test.ts',
    'test/hooks/rolhek-onderhoud.test.ts',
    'test/hooks/rolhek-vertrouwde-basis.test.ts',
    'test/hooks/rolhek-vertrouwde-basis-env.test.ts',
    'test/hooks/rolhek-git-map.test.ts',
    'test/hooks/rolhek-zelfladend.test.ts',
    'test/hooks/rolhek-volledig-pad.test.ts',
    'test/hooks/rolhek-netwerkvorm.test.ts',
    'test/hooks/rolhek-schrijfgaten.test.ts',
    'test/hooks/rolhek-nieuwe-test.test.ts',
    'test/hooks/testteller.test.ts',
    'test/hooks/rolhek-railgaten.test.ts',
    'test/hooks/rolhek-reviewer-opties.test.ts',
    'test/hooks/rolhek-migratie-basis.test.ts',
    'test/hooks/rolhek-padcorpus-vooraf.test.ts',
    'test/hooks/shell-lezer-differentieel.test.ts',
    'test/hooks/rolhek-script.test.ts',
    'test/hooks/rolhek-dicht-settings.test.ts',
    'test/hooks/runner-authority.test.ts',
    'test/rails/gh-api-deny.test.ts',
    'test/rails/check-core.test.ts',
    'test/rails/onderdrukkingen-ratchet.test.ts',
    'test/scripts/kooi.test.ts',
    'test/scripts/runner-guard.test.ts',
    'test/scripts/runner-trusted-base.test.ts',
    'test/scripts/db-migrate.test.ts',
    'test/hooks/app-padtabel-anker.test.ts',
    'test/hooks/laden-commondir.test.ts',
    'test/hooks/shell-glob-klasse-bash.test.ts',
    'test/rails/check-core-zones.test.ts',
    'test/rails/check-core-downgrade.test.ts',
    'test/scripts/runner-trusted-base-bypass.test.ts',
    'test/scripts/runner-host-files.test.ts',
    'test/scripts/snapshot-symlink.test.ts',
  ],
  'data-access': ['test/rails/eslint-server-db.test.ts', 'test/rails/create-server-compose-imports.test.ts'],
};
const AC6_ROWS = Object.entries(AC6_FILES).flatMap(([outcome, files]) => files.map((file) => ({ outcome, file })));

describe('floor-list/AC-6: the keep list for cleanup candidate 10', () => {
  test.each(AC6_ROWS)('floor-list/AC-6: $outcome lists $file with at least one title', ({ outcome, file }) => {
    const entry = anyOutcomes.parse(readList()).outcomes[outcome]?.find((e) => e.file === file);
    expect(entry?.titles?.length ?? 0, `${file} under ${outcome}`).toBeGreaterThan(0);
  });
});
