import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { derived } from '../../rails/hooks/lib/path-table.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { codeownersText, firstApprover } from '../../scripts/kit/codeowners.mjs';
import {
  NEW_ALWAYS_ASK,
  NEW_GATES,
  OLD_GATES_TEXT,
  REPO,
  FLOOR,
  fresh,
  newPaths,
  object,
  repo,
  textList,
} from './path-table-kit.ts';

// check-docs on the path table (spec padtabel, How it works 6): coherence rules, duplicate and ! keys, the floor, the
// mirrors to CODEOWNERS and the Edit `ask` on the derived lists, write access against the derived gates, and the old
// shape.
const PREFIX = '.claude/gates.json: paden.';

async function result(gatesText: string, extra: { codeowners?: string[]; ask?: string[] } = {}) {
  return docsViolations(repo({ gatesText, ...extra }));
}

async function messages(paths: Record<string, unknown>, rest: Record<string, unknown> = {}): Promise<string[]> {
  return (await result(JSON.stringify({ ...fresh(paths), ...rest }))).map((v) => v.message);
}

const pathsMessages = (list: string[]) => list.filter((m) => m.startsWith(PREFIX) || m.includes('paden'));

describe('padtabel: the fixture in the new form is clean', () => {
  test('no report at all about paden, mirrors or schrijfrecht (padtabel/AC-3, AC-7, AC-8, AC-10)', async () => {
    const list = await result(JSON.stringify(fresh()));
    expect(pathsMessages(list.map((v) => v.message))).toEqual([]);
    expect(list.filter((v) => v.key.startsWith('docs:spiegel:') || v.key.startsWith('docs:schrijfrecht:'))).toEqual([]);
  });
});

describe('padtabel/AC-3 coherence between schrijven and besluit', () => {
  test('altijdVragen without besluit-pr is red (padtabel/AC-3)', async () => {
    const paths = { ...newPaths(), 'extra/**': { schrijven: 'altijdVragen', besluit: 'eigenaar' } };
    expect(await messages(paths)).toContain(`${PREFIX}extra/**: altijdVragen requires besluit besluit-pr`);
  });

  test.each(['gate', 'voorReview'])('schrijven %s with besluit agent is red (padtabel/AC-3)', async (schrijven) => {
    const paths = { ...newPaths(), 'extra/**': { schrijven, besluit: 'agent' } };
    expect(await messages(paths)).toContain(`${PREFIX}extra/**: schrijven ${schrijven} with besluit agent`);
  });
});

describe('padtabel/AC-7 CODEOWNERS and the Edit ask mirror the derived lists', () => {
  // CHANGED (templateregime, ADR 0089 point 3): one report `docs:spiegel:codeowners` for a CODEOWNERS that differs from
  // the derivation, no longer two keys per glob.
  test('CODEOWNERS lacks a derived gate and names one too many: red (padtabel/AC-7)', async () => {
    const codeowners = [...NEW_GATES.filter((g) => g !== 'src/core/**'), 'package.json', 'deploy/**'];
    const keys = (await result(JSON.stringify(fresh()), { codeowners })).map((v) => v.key);
    expect(keys).toContain('docs:spiegel:codeowners');
  });

  // CHANGED (templateregime, ADR 0089 point 3): a CODEOWNERS without package.json differs from the derivation; the key
  // is `docs:spiegel:codeowners`.
  test('CODEOWNERS without the jsonGates key package.json: red (padtabel/AC-7)', async () => {
    const keys = (await result(JSON.stringify(fresh()), { codeowners: NEW_GATES })).map((v) => v.key);
    expect(keys).toContain('docs:spiegel:codeowners');
  });

  test('Edit ask differs from the derived altijdVragen: red (padtabel/AC-7)', async () => {
    const ask = [...NEW_ALWAYS_ASK.filter((g) => g !== 'pnpm-lock.yaml'), '.claude/**'];
    const keys = (await result(JSON.stringify(fresh()), { ask })).map((v) => v.key);
    expect(keys).toContain('docs:spiegel:ask:pnpm-lock.yaml');
    expect(keys).toContain('docs:spiegel:voorreview:.claude/**');
  });

  // CHANGED (templateregime, ADR 0089 point 3): the real CODEOWNERS equals `codeownersText` (the decision column of
  // the path table), not gates plus jsonGates; the half about the Edit ask stays the same.
  test('the real CODEOWNERS is the derivation from the path table and the Edit ask exactly the derived altijdVragen (padtabel/AC-7)', () => {
    const raw = object(JSON.parse(readFileSync(path.join(REPO, '.claude/gates.json'), 'utf8')));
    const lists = derived(raw);
    const owner = firstApprover(raw) ?? '';
    expect(owner).not.toBe('');
    expect(readFileSync(path.join(REPO, '.github/CODEOWNERS'), 'utf8')).toBe(codeownersText(raw, owner));
    const settings = object(JSON.parse(readFileSync(path.join(REPO, '.claude/settings.json'), 'utf8')));
    const ask = textList(object(settings['permissions'])['ask'])
      .map((line) => /^Edit\((.+)\)$/.exec(line)?.[1])
      .filter((path) => path !== undefined);
    expect(new Set(ask)).toEqual(new Set(lists.altijdVragen));
  });
});

describe('padtabel/AC-8 schrijfrecht of the roles against the derived gates', () => {
  test('docs with docs/** overlaps with gate docs/adr/** (padtabel/AC-8)', async () => {
    const config = fresh();
    const schrijfrecht = { ...object(config['schrijfrecht']), docs: ['docs/**'] };
    expect(await messages(newPaths(), { schrijfrecht })).toContain(
      '.claude/gates.json: schrijfrecht of docs (docs/**) overlaps with gate docs/adr/**',
    );
  });

  test.each(['architect', 'tester', 'reviewer', 'docs'])(
    '%s with src/core/** overlaps with gate src/core/** (padtabel/AC-8)',
    async (role) => {
      const config = fresh();
      const schrijfrecht = { ...object(config['schrijfrecht']), [role]: ['src/core/**'] };
      expect(await messages(newPaths(), { schrijfrecht })).toContain(
        `.claude/gates.json: schrijfrecht of ${role} (src/core/**) overlaps with gate src/core/**`,
      );
    },
  );

  test('a free row (src/**, agent) does not count as a gate (padtabel/AC-8)', async () => {
    const config = fresh();
    const schrijfrecht = { ...object(config['schrijfrecht']), docs: ['src/web/**'] };
    expect((await messages(newPaths(), { schrijfrecht })).filter((m) => m.includes('schrijfrecht'))).toEqual([]);
  });
});

describe('padtabel/AC-9 duplicate keys and ! globs', () => {
  test('the same key twice in the raw text is red (padtabel/AC-9)', async () => {
    const text = JSON.stringify(fresh(), null, 2).replace(
      '"src/**": {',
      '"src/**": {\n      "schrijven": "gate"\n    },\n    "src/**": {',
    );
    expect(text.match(/"src\/\*\*":/g)).toHaveLength(2);
    expect((await result(text)).map((v) => v.message)).toContain(`${PREFIX}src/**: duplicate key`);
  });

  test('a key !x/** is red (padtabel/AC-9)', async () => {
    const paths = { ...newPaths(), '!x/**': { schrijven: 'gate' } };
    expect(await messages(paths)).toContain(`${PREFIX}!x/**: a glob does not start with !`);
  });
});

describe('padtabel/AC-10 the floor', () => {
  test.each(FLOOR)('row %s is missing: red (padtabel/AC-10)', async (glob) => {
    const paths = Object.fromEntries(Object.entries(newPaths()).filter(([key]) => key !== glob));
    expect(await messages(paths)).toContain(`${PREFIX}${glob}: floor: needs altijdVragen and besluit-pr`);
  });

  test.each(
    FLOOR.flatMap((glob) => [
      [glob, 'voorReview', 'besluit-pr'],
      [glob, 'altijdVragen', 'eigenaar'],
    ]),
  )('row %s below the floor (%s, %s): red (padtabel/AC-10)', async (glob = '', schrijven, besluit) => {
    const paths = { ...newPaths(), [glob]: { schrijven, besluit } };
    expect(await messages(paths)).toContain(`${PREFIX}${glob}: floor: needs altijdVragen and besluit-pr`);
  });

  test('the floor counts only an own row: .claude/** with altijdVragen does not cover .claude/gates.json (padtabel/AC-10)', async () => {
    const rest = Object.fromEntries(Object.entries(newPaths()).filter(([key]) => key !== '.claude/gates.json'));
    const paths = { ...rest, '.claude/**': { schrijven: 'altijdVragen', besluit: 'besluit-pr' } };
    expect(await messages(paths)).toContain(`${PREFIX}.claude/gates.json: floor: needs altijdVragen and besluit-pr`);
  });
});

describe('padtabel/AC-11 the old form in check-docs', () => {
  test('gates.json of 30cc352 gives the migration report (padtabel/AC-11)', async () => {
    const raw = object(JSON.parse(OLD_GATES_TEXT));
    const codeowners = [...textList(raw['gates']), 'package.json'];
    const list = (await result(OLD_GATES_TEXT, { codeowners, ask: textList(raw['altijdVragen']) })).map(
      (v) => v.message,
    );
    expect(list).toContain('.claude/gates.json: old form without paden; convert the lists to paden (ADR 0079)');
  });

  test('paden next to the old lists is red (padtabel/AC-11)', async () => {
    const list = await messages(newPaths(), { gates: ['src/core/**'] });
    expect(list).toContain('.claude/gates.json: paden next to the old lists');
  });
});
