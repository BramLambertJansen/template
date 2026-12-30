import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { codeownersText } from '../../scripts/kit/codeowners.mjs';
import { NEW_ALWAYS_ASK, fresh, newPaths, object, repo } from './path-table-kit.ts';

// check-docs on the app file (spec app-padtabel, Design "check-docs, new rules"): key `docs:gates-app:<…>`, text
// after `.claude/gates.app.json: `. Only a tracked app file counts; the mirrors (CODEOWNERS and the Edit ask) and the
// write access run on the merged object.
const APP = '.claude/gates.app.json';
const MESSAGE = `${APP}: `;
const PATHS = '.claude/gates.json: paths.';

interface Setup {
  /** the gates.json of the repo (default `nieuw()`) */
  gates?: Record<string, unknown>;
  /** the text of the app file; missing: there is no app file */
  app?: string | object;
  /** tracked in git (default) or only in the worktree */
  tracked?: boolean;
  /** CODEOWNERS contains the app rows (default) or is generated from the gates.json alone */
  codeownersWithApp?: boolean;
  ask?: string[];
}

const textOf = (app: string | object): string => (typeof app === 'string' ? app : JSON.stringify(app, null, 2));

/** The gates.json with the rows of the app file added, as the CODEOWNERS derivation sees them for a sound app file. */
function withAppRows(gates: Record<string, unknown>, app: string | object): Record<string, unknown> {
  const parsed: unknown = JSON.parse(textOf(app));
  const rows = typeof parsed === 'object' && parsed !== null && 'paths' in parsed ? object(parsed.paths) : {};
  return { ...gates, paths: { ...object(gates['paths']), ...rows } };
}

/** CODEOWNERS for gates plus app rows, or null if not derivable (an invalid file or a glob GitHub reads otherwise). */
function codeownersFor(gates: Record<string, unknown>, app: string | object): string | null {
  try {
    return codeownersText(withAppRows(gates, app), 'owner');
  } catch {
    return null;
  }
}

/** A temporary git repo for `docsViolations` with (optionally) an app file. */
function appRepo({ gates = fresh(), app, tracked = true, codeownersWithApp = true, ask }: Setup = {}): string {
  const root = repo({ gatesText: JSON.stringify(gates), ...(ask === undefined ? {} : { ask }) });
  if (app === undefined) return root;
  mkdirSync(path.join(root, '.claude'), { recursive: true });
  writeFileSync(path.join(root, APP), textOf(app));
  const text = codeownersWithApp ? codeownersFor(gates, app) : null;
  if (text !== null) writeFileSync(path.join(root, '.github/CODEOWNERS'), text);
  if (tracked) execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function list(setup: Setup): Promise<{ key: string; message: string }[]> {
  return docsViolations(appRepo(setup));
}

const appMessages = (result: { key: string; message: string }[]) => result.filter((v) => v.message.startsWith(MESSAGE));
const noticeList = (result: { key: string; message: string }[]) => result.map((v) => v.message);

const VALID = { paths: { 'payments/**': { write: 'beforeReview', decision: 'decision-pr' } } };

describe('app-padtabel/AC-4 a valid app file', () => {
  test('app-padtabel/AC-4: green when .claude/settings.json (ask) and CODEOWNERS match', async () => {
    const result = await list({ app: VALID, ask: NEW_ALWAYS_ASK });

    expect(appMessages(result)).toEqual([]);
    expect(result.filter((v) => /^docs:(?:gates-app|mirror|paths|writeAccess):/.test(v.key))).toEqual([]);
  });

  test('app-padtabel/AC-4: the example in docs/app-reference.md is a valid app file', async () => {
    const guide = readFileSync(path.join(import.meta.dirname, '../../docs/app-reference.md'), 'utf8');
    const example = /## A protected path of your own[^]*?```json\n([^]*?)```/.exec(guide)?.[1] ?? 'no example found';

    expect(appMessages(await list({ app: example, ask: NEW_ALWAYS_ASK }))).toEqual([]);
  });

  test('app-padtabel/AC-4: a $comment beside paths is allowed', async () => {
    const result = await list({ app: { $comment: 'our payments module', ...VALID } });

    expect(appMessages(result)).toEqual([]);
  });

  test('app-padtabel/AC-4: CODEOWNERS without the app row is red (docs:mirror:codeowners)', async () => {
    const result = await list({ app: VALID, codeownersWithApp: false });

    expect(result.map((v) => v.key)).toContain('docs:mirror:codeowners');
    expect(noticeList(result).join('\n')).toContain('payments');
  });

  test('app-padtabel/AC-4: without an app file there are no reports about the app file and CODEOWNERS is green', async () => {
    const result = await list({});

    expect(result.filter((v) => /^docs:(?:gates-app|mirror|paths|writeAccess):/.test(v.key))).toEqual([]);
  });

  test('app-padtabel/AC-4: an app file that is not tracked does not count (not even when it is invalid)', async () => {
    const result = await list({
      app: { paths: { 'src/core/**': { decision: 'agent' } }, merge: 'x' },
      tracked: false,
      codeownersWithApp: false,
    });

    expect(appMessages(result)).toEqual([]);
    expect(result.filter((v) => v.key.startsWith('docs:gates-app:'))).toEqual([]);
  });
});

describe('app-padtabel/AC-4 the shape of the file', () => {
  test.each(['merge', 'autoRunner', 'writeAccess', 'maintenance', 'approvers', 'template', 'testPaths'])(
    'app-padtabel/AC-4: key %s of gates.json is red',
    async (key) => {
      const result = await list({ app: { ...VALID, [key]: key === 'merge' ? 'owner' : 'x' } });

      expect(noticeList(result)).toContain(`${MESSAGE}unexpected key name ${key}`);
      expect(result.find((v) => v.message === `${MESSAGE}unexpected key name ${key}`)?.key).toMatch(/^docs:gates-app:/);
    },
  );

  test('app-padtabel/AC-4: a key that gates.json does not know either is red', async () => {
    const result = await list({ app: { ...VALID, unknown: 'x' } });

    expect(result.find((v) => v.message === `${MESSAGE}unknown key "unknown"`)?.key).toMatch(/^docs:gates-app:/);
  });

  test.each([
    { name: 'a list', app: { paths: [] } },
    { name: 'a text', app: { paths: 'x' } },
    { name: 'null', app: { paths: null } },
    { name: 'absent', app: { $comment: 'empty' } },
  ])('app-padtabel/AC-4: paths is $name: paths is no object', async ({ app }) => {
    const result = await list({ app });

    expect(noticeList(result)).toContain(`${MESSAGE}paths is no object`);
    expect(result.find((v) => v.message === `${MESSAGE}paths is no object`)?.key).toMatch(/^docs:gates-app:/);
  });
});

describe('app-padtabel/AC-4 the row rules (equal to those of .claude/gates.json)', () => {
  test.each([
    { name: 'an unknown column', row: { kolom: 'gate' }, message: 'unknown key kolom' },
    { name: 'an unknown value for write', row: { write: 'heavy' }, message: 'unknown value heavy' },
    { name: 'an unknown value for decision', row: { decision: 'everyone' }, message: 'unknown value everyone' },
    { name: 'a row without a column', row: {}, message: 'row without a column' },
  ])('app-padtabel/AC-4: $name is red', async ({ row, message }) => {
    const result = await list({ app: { paths: { 'payments/**': row } } });

    expect(noticeList(result)).toContain(`${MESSAGE}paths.payments/**: ${message}`);
    expect(result.find((v) => v.message === `${MESSAGE}paths.payments/**: ${message}`)?.key).toMatch(
      /^docs:gates-app:/,
    );
  });

  test('app-padtabel/AC-4: a key !x/** is red', async () => {
    const result = await list({ app: { paths: { '!x/**': { write: 'gate' } } } });

    expect(noticeList(result)).toContain(`${MESSAGE}paths.!x/**: a glob does not start with !`);
  });

  test('app-padtabel/AC-4: the same key twice in the raw text is red', async () => {
    const text = [
      '{',
      '  "paths": {',
      '    "payments/**": { "write": "gate" },',
      '    "payments/**": { "write": "beforeReview" }',
      '  }',
      '}',
    ].join('\n');
    const result = await list({ app: text });

    expect(noticeList(result)).toContain(`${MESSAGE}paths.payments/**: duplicate key`);
  });
});

describe('app-padtabel/AC-4 what an app row may not do', () => {
  test.each([{ row: { write: 'alwaysAsk', decision: 'decision-pr' } }, { row: { write: 'alwaysAsk' } }])(
    'app-padtabel/AC-4: alwaysAsk ($row) is possible only in the template',
    async ({ row }) => {
      const result = await list({ app: { paths: { 'payments/**': row } } });

      expect(noticeList(result)).toContain(
        `${MESSAGE}paths.payments/**: alwaysAsk is possible only in the template (floor and ask mirror); use beforeReview with decision-pr`,
      );
    },
  );

  test('app-padtabel/AC-4: decision agent is possible only in the template, also without write', async () => {
    const result = await list({ app: { paths: { 'payments/**': { decision: 'agent' } } } });

    expect(noticeList(result)).toContain(
      `${MESSAGE}paths.payments/**: decision agent is possible only in the template`,
    );
  });

  test.each(['gate', 'beforeReview'])(
    'app-padtabel/AC-4: write %s with decision agent: only the agent rule, not the coherence rule of the template',
    async (write) => {
      const result = await list({ app: { paths: { 'payments/**': { write, decision: 'agent' } } } });
      const messageList = noticeList(appMessages(result));

      expect(messageList).toContain(`${MESSAGE}paths.payments/**: decision agent is possible only in the template`);
      expect(messageList.filter((m) => m.includes(`write ${write} with decision agent`))).toEqual([]);
    },
  );

  test('app-padtabel/AC-4: a glob that is already in .claude/gates.json is red (narrow it with an own glob)', async () => {
    const result = await list({ app: { paths: { 'src/core/**': { decision: 'decision-pr' } } } });

    expect(noticeList(result)).toContain(
      `${MESSAGE}paths.src/core/**: is already in .claude/gates.json; narrow it with an own glob`,
    );
  });

  test('app-padtabel/AC-2: the same glob in template and app is red with is already in .claude/gates.json', async () => {
    const result = await list({ app: { paths: { '.claude/**': {}, 'docs/adr/**': { write: 'beforeReview' } } } });

    expect(noticeList(result)).toEqual(
      expect.arrayContaining([
        `${MESSAGE}paths..claude/**: is already in .claude/gates.json; narrow it with an own glob`,
        `${MESSAGE}paths.docs/adr/**: is already in .claude/gates.json; narrow it with an own glob`,
      ]),
    );
  });

  test('app-padtabel/AC-4: an app file in the template itself (maintenance.repository) is red', async () => {
    const gates = { ...fresh(), maintenance: { repository: 'acme/template' } };
    const result = await list({ gates, app: VALID });

    expect(noticeList(result)).toContain(
      `${MESSAGE}exists in the template itself (maintenance.repository is in .claude/gates.json); app rows belong in an app`,
    );
  });

  test('app-padtabel/AC-4: without maintenance.repository (an app) the same report is absent', async () => {
    const result = await list({ app: VALID });

    expect(noticeList(result).filter((m) => m.includes('exists in the template itself'))).toEqual([]);
  });
});

describe('app-padtabel/AC-4 the mirrors and the write access on the merged object', () => {
  test('app-padtabel/AC-4: an app row that overlaps the write access of a role is red (padtabel/AC-8)', async () => {
    const gates = { ...fresh(), writeAccess: { ...object(fresh()['writeAccess']), architect: ['payments/**'] } };
    const result = await list({ gates, app: { paths: { 'payments/**': { write: 'gate' } } } });

    expect(
      noticeList(result).filter((m) =>
        m.includes('writeAccess of architect (payments/**) overlaps with gate payments/**'),
      ),
    ).toHaveLength(1);
  });

  test('app-padtabel/AC-4: without an app row that write access of the architect is no overlap', async () => {
    const gates = { ...fresh(), writeAccess: { ...object(fresh()['writeAccess']), architect: ['payments/**'] } };
    const result = await list({ gates });

    expect(noticeList(result).filter((m) => m.includes('writeAccess of architect'))).toEqual([]);
  });

  test('app-padtabel/AC-4: an app glob that CODEOWNERS cannot express reports .claude/gates.app.json and not .claude/gates.json', async () => {
    const glob = 'payments/[ab]/**';
    const result = await list({
      app: { paths: { [glob]: { write: 'beforeReview', decision: 'decision-pr' } } },
      codeownersWithApp: false,
    });
    const listText = noticeList(result);

    expect(listText.some((m) => m.includes(`.claude/gates.app.json: paths.${glob}:`))).toBe(true);
    expect(listText.filter((m) => m.includes(`.claude/gates.json: paths.${glob}:`))).toEqual([]);
  });

  test('app-padtabel/AC-4: a glob that CODEOWNERS cannot express in gates.json keeps reporting .claude/gates.json', async () => {
    const gates = fresh({ ...newPaths(), 'payments/[ab]/**': { write: 'beforeReview' } });
    const result = await list({ gates });

    expect(noticeList(result).some((m) => m.includes('.claude/gates.json: paths.payments/[ab]/**:'))).toBe(true);
    expect(noticeList(result).filter((m) => m.includes('.claude/gates.app.json'))).toEqual([]);
  });
});

describe('app-padtabel/AC-6 the floor in check-docs', () => {
  const GLOB = '.claude/gates.app.json';
  const withPaths = (paths: Record<string, unknown>) => JSON.stringify(fresh(paths));

  test('app-padtabel/AC-6: without the row .claude/gates.app.json check-docs is red', async () => {
    const paths = Object.fromEntries(Object.entries(newPaths()).filter(([glob]) => glob !== GLOB));
    const result = await docsViolations(repo({ gatesText: withPaths(paths) }));

    expect(noticeList(result)).toContain(`${PATHS}${GLOB}: floor: needs alwaysAsk and decision-pr`);
  });

  test.each([
    ['beforeReview', 'decision-pr'],
    ['alwaysAsk', 'owner'],
    ['gate', 'decision-pr'],
  ])('app-padtabel/AC-6: the row with %s and %s is below the floor: red', async (write, decision) => {
    const result = await docsViolations(repo({ gatesText: withPaths({ ...newPaths(), [GLOB]: { write, decision } }) }));

    expect(noticeList(result)).toContain(`${PATHS}${GLOB}: floor: needs alwaysAsk and decision-pr`);
  });

  test('app-padtabel/AC-6: the floor counts only an own row: .claude/** with alwaysAsk does not cover the app file', async () => {
    const rest = Object.fromEntries(Object.entries(newPaths()).filter(([glob]) => glob !== GLOB));
    const paths = { ...rest, '.claude/**': { write: 'alwaysAsk', decision: 'decision-pr' } };
    const result = await docsViolations(repo({ gatesText: withPaths(paths) }));

    expect(noticeList(result)).toContain(`${PATHS}${GLOB}: floor: needs alwaysAsk and decision-pr`);
  });

  test('app-padtabel/AC-6: with the row the floor is green', async () => {
    const result = await docsViolations(repo({ gatesText: withPaths(newPaths()) }));

    expect(noticeList(result).filter((m) => m.includes('floor'))).toEqual([]);
  });

  test('app-padtabel/AC-6: the Edit ask lacks the rule for the app file: mirror report (docs:mirror:ask:.claude/gates.app.json)', async () => {
    const ask = NEW_ALWAYS_ASK.filter((glob) => glob !== GLOB);
    const result = await docsViolations(repo({ gatesText: withPaths(newPaths()), ask }));

    expect(result.map((v) => v.key)).toContain(`docs:mirror:ask:${GLOB}`);
  });
});

describe('app-padtabel/AC-5 without an app file check-docs does not change', () => {
  test('app-padtabel/AC-5: the fixture without an app file has no report at all with .claude/gates.app.json and no docs:gates-app key', async () => {
    const result = await list({});

    expect(
      result.filter((v) => v.key.startsWith('docs:gates-app:') || v.message.includes('.claude/gates.app.json: ')),
    ).toEqual([]);
  });
});
