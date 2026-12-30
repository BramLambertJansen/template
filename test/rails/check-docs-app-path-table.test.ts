import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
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
const PATHS = '.claude/gates.json: paden.';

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
  const rows = typeof parsed === 'object' && parsed !== null && 'paden' in parsed ? object(parsed.paden) : {};
  return { ...gates, paden: { ...object(gates['paden']), ...rows } };
}

/** CODEOWNERS for gates plus app rows, or null if not derivable (an invalid file or a glob GitHub reads otherwise). */
function codeownersFor(gates: Record<string, unknown>, app: string | object): string | null {
  try {
    return codeownersText(withAppRows(gates, app), 'eigenaar');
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

const VALID = { paden: { 'payments/**': { schrijven: 'voorReview', besluit: 'besluit-pr' } } };

describe('app-padtabel/AC-4 a valid app file', () => {
  test('app-padtabel/AC-4: green when .claude/settings.json (ask) and CODEOWNERS match', async () => {
    const result = await list({ app: VALID, ask: NEW_ALWAYS_ASK });

    expect(appMessages(result)).toEqual([]);
    expect(result.filter((v) => /^docs:(?:gates-app|spiegel|paden|schrijfrecht):/.test(v.key))).toEqual([]);
  });

  test('app-padtabel/AC-4: a $comment beside paden is allowed', async () => {
    const result = await list({ app: { $comment: 'our payments module', ...VALID } });

    expect(appMessages(result)).toEqual([]);
  });

  test('app-padtabel/AC-4: CODEOWNERS without the app row is red (docs:spiegel:codeowners)', async () => {
    const result = await list({ app: VALID, codeownersWithApp: false });

    expect(result.map((v) => v.key)).toContain('docs:spiegel:codeowners');
    expect(noticeList(result).join('\n')).toContain('payments');
  });

  test('app-padtabel/AC-4: without an app file there are no reports about the app file and CODEOWNERS is green', async () => {
    const result = await list({});

    expect(result.filter((v) => /^docs:(?:gates-app|spiegel|paden|schrijfrecht):/.test(v.key))).toEqual([]);
  });

  test('app-padtabel/AC-4: an app file that is not tracked does not count (not even when it is invalid)', async () => {
    const result = await list({
      app: { paden: { 'src/core/**': { besluit: 'agent' } }, merge: 'x' },
      tracked: false,
      codeownersWithApp: false,
    });

    expect(appMessages(result)).toEqual([]);
    expect(result.filter((v) => v.key.startsWith('docs:gates-app:'))).toEqual([]);
  });
});

describe('app-padtabel/AC-4 the shape of the file', () => {
  test.each(['merge', 'autoRunner', 'schrijfrecht', 'maintenance', 'goedkeurders', 'template', 'testpaden', 'unknown'])(
    'app-padtabel/AC-4: unknown key %s is red',
    async (key) => {
      const result = await list({ app: { ...VALID, [key]: 'x' } });

      expect(noticeList(result)).toContain(`${MESSAGE}unexpected key name ${key}`);
      expect(result.find((v) => v.message === `${MESSAGE}unexpected key name ${key}`)?.key).toMatch(/^docs:gates-app:/);
    },
  );

  test.each([
    { name: 'a list', app: { paden: [] } },
    { name: 'a text', app: { paden: 'x' } },
    { name: 'null', app: { paden: null } },
    { name: 'absent', app: { $comment: 'empty' } },
  ])('app-padtabel/AC-4: paden is $name: paden is no object', async ({ app }) => {
    const result = await list({ app });

    expect(noticeList(result)).toContain(`${MESSAGE}paden is no object`);
    expect(result.find((v) => v.message === `${MESSAGE}paden is no object`)?.key).toMatch(/^docs:gates-app:/);
  });
});

describe('app-padtabel/AC-4 the row rules (equal to those of .claude/gates.json)', () => {
  test.each([
    { name: 'an unknown column', row: { kolom: 'gate' }, message: 'unknown key kolom' },
    { name: 'an unknown value for schrijven', row: { schrijven: 'heavy' }, message: 'unknown value heavy' },
    { name: 'an unknown value for besluit', row: { besluit: 'everyone' }, message: 'unknown value everyone' },
    { name: 'a row without a column', row: {}, message: 'row without a column' },
  ])('app-padtabel/AC-4: $name is red', async ({ row, message }) => {
    const result = await list({ app: { paden: { 'payments/**': row } } });

    expect(noticeList(result)).toContain(`${MESSAGE}paden.payments/**: ${message}`);
    expect(result.find((v) => v.message === `${MESSAGE}paden.payments/**: ${message}`)?.key).toMatch(
      /^docs:gates-app:/,
    );
  });

  test('app-padtabel/AC-4: a key !x/** is red', async () => {
    const result = await list({ app: { paden: { '!x/**': { schrijven: 'gate' } } } });

    expect(noticeList(result)).toContain(`${MESSAGE}paden.!x/**: a glob does not start with !`);
  });

  test('app-padtabel/AC-4: the same key twice in the raw text is red', async () => {
    const text = [
      '{',
      '  "paden": {',
      '    "payments/**": { "schrijven": "gate" },',
      '    "payments/**": { "schrijven": "voorReview" }',
      '  }',
      '}',
    ].join('\n');
    const result = await list({ app: text });

    expect(noticeList(result)).toContain(`${MESSAGE}paden.payments/**: duplicate key`);
  });
});

describe('app-padtabel/AC-4 what an app row may not do', () => {
  test.each([{ row: { schrijven: 'altijdVragen', besluit: 'besluit-pr' } }, { row: { schrijven: 'altijdVragen' } }])(
    'app-padtabel/AC-4: altijdVragen ($row) is possible only in the template',
    async ({ row }) => {
      const result = await list({ app: { paden: { 'payments/**': row } } });

      expect(noticeList(result)).toContain(
        `${MESSAGE}paden.payments/**: altijdVragen is possible only in the template (floor and ask mirror); use voorReview with besluit-pr`,
      );
    },
  );

  test('app-padtabel/AC-4: besluit agent is possible only in the template, also without schrijven', async () => {
    const result = await list({ app: { paden: { 'payments/**': { besluit: 'agent' } } } });

    expect(noticeList(result)).toContain(`${MESSAGE}paden.payments/**: besluit agent is possible only in the template`);
  });

  test.each(['gate', 'voorReview'])(
    'app-padtabel/AC-4: schrijven %s with besluit agent: only the agent rule, not the coherence rule of the template',
    async (schrijven) => {
      const result = await list({ app: { paden: { 'payments/**': { schrijven, besluit: 'agent' } } } });
      const messageList = noticeList(appMessages(result));

      expect(messageList).toContain(`${MESSAGE}paden.payments/**: besluit agent is possible only in the template`);
      expect(messageList.filter((m) => m.includes(`schrijven ${schrijven} with besluit agent`))).toEqual([]);
    },
  );

  test('app-padtabel/AC-4: a glob that is already in .claude/gates.json is red (narrow it with an own glob)', async () => {
    const result = await list({ app: { paden: { 'src/core/**': { besluit: 'besluit-pr' } } } });

    expect(noticeList(result)).toContain(
      `${MESSAGE}paden.src/core/**: is already in .claude/gates.json; narrow it with an own glob`,
    );
  });

  test('app-padtabel/AC-2: the same glob in template and app is red with is already in .claude/gates.json', async () => {
    const result = await list({ app: { paden: { '.claude/**': {}, 'docs/adr/**': { schrijven: 'voorReview' } } } });

    expect(noticeList(result)).toEqual(
      expect.arrayContaining([
        `${MESSAGE}paden..claude/**: is already in .claude/gates.json; narrow it with an own glob`,
        `${MESSAGE}paden.docs/adr/**: is already in .claude/gates.json; narrow it with an own glob`,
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
    const gates = { ...fresh(), schrijfrecht: { ...object(fresh()['schrijfrecht']), architect: ['payments/**'] } };
    const result = await list({ gates, app: { paden: { 'payments/**': { schrijven: 'gate' } } } });

    expect(
      noticeList(result).filter((m) =>
        m.includes('schrijfrecht of architect (payments/**) overlaps with gate payments/**'),
      ),
    ).toHaveLength(1);
  });

  test('app-padtabel/AC-4: without an app row that write access of the architect is no overlap', async () => {
    const gates = { ...fresh(), schrijfrecht: { ...object(fresh()['schrijfrecht']), architect: ['payments/**'] } };
    const result = await list({ gates });

    expect(noticeList(result).filter((m) => m.includes('schrijfrecht of architect'))).toEqual([]);
  });

  test('app-padtabel/AC-4: an app glob that CODEOWNERS cannot express reports .claude/gates.app.json and not .claude/gates.json', async () => {
    const glob = 'payments/[ab]/**';
    const result = await list({
      app: { paden: { [glob]: { schrijven: 'voorReview', besluit: 'besluit-pr' } } },
      codeownersWithApp: false,
    });
    const listText = noticeList(result);

    expect(listText.some((m) => m.includes(`.claude/gates.app.json: paden.${glob}:`))).toBe(true);
    expect(listText.filter((m) => m.includes(`.claude/gates.json: paden.${glob}:`))).toEqual([]);
  });

  test('app-padtabel/AC-4: a glob that CODEOWNERS cannot express in gates.json keeps reporting .claude/gates.json', async () => {
    const gates = fresh({ ...newPaths(), 'payments/[ab]/**': { schrijven: 'voorReview' } });
    const result = await list({ gates });

    expect(noticeList(result).some((m) => m.includes('.claude/gates.json: paden.payments/[ab]/**:'))).toBe(true);
    expect(noticeList(result).filter((m) => m.includes('.claude/gates.app.json'))).toEqual([]);
  });
});

describe('app-padtabel/AC-6 the floor in check-docs', () => {
  const GLOB = '.claude/gates.app.json';
  const withPaths = (paden: Record<string, unknown>) => JSON.stringify(fresh(paden));

  test('app-padtabel/AC-6: without the row .claude/gates.app.json check-docs is red', async () => {
    const paden = Object.fromEntries(Object.entries(newPaths()).filter(([glob]) => glob !== GLOB));
    const result = await docsViolations(repo({ gatesText: withPaths(paden) }));

    expect(noticeList(result)).toContain(`${PATHS}${GLOB}: floor: needs altijdVragen and besluit-pr`);
  });

  test.each([
    ['voorReview', 'besluit-pr'],
    ['altijdVragen', 'eigenaar'],
    ['gate', 'besluit-pr'],
  ])('app-padtabel/AC-6: the row with %s and %s is below the floor: red', async (schrijven, besluit) => {
    const result = await docsViolations(
      repo({ gatesText: withPaths({ ...newPaths(), [GLOB]: { schrijven, besluit } }) }),
    );

    expect(noticeList(result)).toContain(`${PATHS}${GLOB}: floor: needs altijdVragen and besluit-pr`);
  });

  test('app-padtabel/AC-6: the floor counts only an own row: .claude/** with altijdVragen does not cover the app file', async () => {
    const rest = Object.fromEntries(Object.entries(newPaths()).filter(([glob]) => glob !== GLOB));
    const paden = { ...rest, '.claude/**': { schrijven: 'altijdVragen', besluit: 'besluit-pr' } };
    const result = await docsViolations(repo({ gatesText: withPaths(paden) }));

    expect(noticeList(result)).toContain(`${PATHS}${GLOB}: floor: needs altijdVragen and besluit-pr`);
  });

  test('app-padtabel/AC-6: with the row the floor is green', async () => {
    const result = await docsViolations(repo({ gatesText: withPaths(newPaths()) }));

    expect(noticeList(result).filter((m) => m.includes('floor'))).toEqual([]);
  });

  test('app-padtabel/AC-6: the Edit ask lacks the rule for the app file: mirror report (docs:spiegel:ask:.claude/gates.app.json)', async () => {
    const ask = NEW_ALWAYS_ASK.filter((glob) => glob !== GLOB);
    const result = await docsViolations(repo({ gatesText: withPaths(newPaths()), ask }));

    expect(result.map((v) => v.key)).toContain(`docs:spiegel:ask:${GLOB}`);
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
