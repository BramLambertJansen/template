import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { exportVan, roep, testpaden } from '../hooks/follow-up-kit';
import { expectAbsent } from '../support/absence';

// B2 (docs/specs/taakmandaat-vervolg.md, mandate-follow-up/AC-10 to AC-13 and AC-22): for a spec that goes to
// `gebouwd`, `check:roadmap` reads only `status: gebouwd # #<PR>; gevalideerd: <40 hex>`, with the same code as the
// role gate (`documentInfo` and `builtReference` in `rails/hooks/lib/document-state.mjs`). Inline input: every line of
// AC-10 is one status line in a spec that goes to built.
// The changed existing cases are in test/rails/check-roadmap.test.ts (spec "Bestaande tests die wijzigen").
const ROADMAP_MODULE = ['../../scripts/kit', 'check-roadmap.mjs'].join('/');
const DOCUMENT_STATE_MODULE = ['../../rails/hooks/lib', 'document-state.mjs'].join('/');
const SCRIPT = path.join(import.meta.dirname, '../../scripts/kit/check-roadmap.mjs');

const SHA = 'a'.repeat(40);
const GOEDGEKEURD = '---\nstatus: goedgekeurd\n---\n\n# Spec A\n\nA spec without a reference.\n';

function specMet(statusregel: string, extra = ''): string {
  return `---\n${statusregel}\n---\n\n# Spec A\n\nA spec without a reference.\n${extra}`;
}

interface Melding {
  key: string;
  message: string;
}

function alsMeldingen(resultaat: unknown): Melding[] {
  if (!Array.isArray(resultaat)) throw new Error('not a list of messages');
  const lijst: unknown[] = resultaat;
  return lijst.map((item) => {
    if (
      typeof item === 'object' &&
      item !== null &&
      'key' in item &&
      typeof item.key === 'string' &&
      'message' in item &&
      typeof item.message === 'string'
    )
      return { key: item.key, message: item.message };
    throw new Error('not a { key, message }');
  });
}

interface Opties {
  basis: string | null;
  head: string;
  bestanden?: string[];
  hernoemd?: Record<string, string>;
  pad?: string;
}

async function meldingen(opties: Opties): Promise<Melding[]> {
  const pad = opties.pad ?? 'docs/specs/a.md';
  const oud = Object.values(opties.hernoemd ?? {})[0] ?? pad;
  const basis = {
    lees: (p: string) => (p === oud ? opties.basis : null),
    bestanden: opties.basis === null ? [] : [oud],
  };
  const head = {
    lees: (p: string) => (p === pad ? opties.head : null),
    bestanden: [pad, ...(opties.bestanden ?? [])],
    hernoemd: opties.hernoemd ?? {},
  };
  const resultaat = await roep(ROADMAP_MODULE, 'roadmapMeldingen', {
    basis,
    head,
    scripts: { 'test:unit': 'vitest' },
    testpaden: testpaden(),
  });
  return alsMeldingen(resultaat);
}

const STATUSREGELS: [regel: string, geldig: boolean, bestanden?: string[]][] = [
  [`status: gebouwd # #130; gevalideerd: ${SHA}`, true],
  // CHANGED (gebouwd-zonder-nummer/AC-13, ADR 0062): `gebouwd # #<PR>` without a SHA is build evidence in its own PR;
  // no check tests the PR number any more (ADR 0089 point 5), check:roadmap and builtReference read the shape with the
  // same code.
  ['status: gebouwd # #130', true],
  ['status: gebouwd # test/rails/x.test.ts', false],
  ['status: gebouwd # db/tests/x.sql', false, ['db/tests/x.sql']],
  ['status: gebouwd # `pnpm test:unit`', false],
  ['status: gebouwd # gebouwd in PR #51', false],
  ['status: gebouwd', false],
  [`status: gebouwd # #130; gevalideerd: ${'a'.repeat(39)}`, false],
];

// CHANGED (gebouwd-zonder-nummer/AC-1, ADR 0095): every status line `status: gebouwd` is build evidence, with or
// without a comment; no input gives spec:bewijs any more.
describe('mandate-follow-up/AC-10: every built line is evidence, no input gives spec:bewijs (gebouwd-zonder-nummer/AC-1)', () => {
  test.each(STATUSREGELS)('%s', async (regel, _geldig, bestanden = []) => {
    const keys = (await meldingen({ basis: GOEDGEKEURD, head: specMet(regel), bestanden })).map((m) => m.key);
    expect(keys).toStrictEqual([]);
  });

  test('the message spec:bewijs no longer exists', async () => {
    const resultaat = await meldingen({ basis: GOEDGEKEURD, head: specMet('status: gebouwd') });
    expect(resultaat.map((m) => m.message)).toStrictEqual([]);
  });
});

describe('mandate-follow-up/AC-12: the same parser as the role gate (document-state.mjs)', () => {
  // CHANGED (gebouwd-zonder-nummer/AC-1, ADR 0095): builtReference still reads only the old `# #<PR>` shape;
  // check:roadmap no longer demands it, so the outcome of check:roadmap no longer depends on builtReference.
  test.each(STATUSREGELS)(
    'builtReference keeps reading the old shape and check:roadmap reports nothing for %s',
    async (regel, geldig, bestanden = []) => {
      const tekst = specMet(regel);
      const reference = await roep(DOCUMENT_STATE_MODULE, 'builtReference', tekst);
      const resultaat = await meldingen({ basis: GOEDGEKEURD, head: tekst, bestanden });
      expect(reference !== null).toBe(geldig);
      expect(resultaat).toStrictEqual([]);
    },
  );

  test('a built line in the front matter and a second line that starts with status: no message', async () => {
    const tekst = specMet(`status: gebouwd # #130; gevalideerd: ${SHA}`, '\nstatus: voorstel\n');
    const keys = (await meldingen({ basis: GOEDGEKEURD, head: tekst })).map((m) => m.key);
    expect(keys).toStrictEqual([]);
  });

  // CHANGED (ADR 0104, gebouwd-zonder-nummer/AC-24): check-roadmap reads the state from the shared AC coverage
  // (`acDekking`, rails/hooks/lib/ac-dekking.mjs) and no longer from `documentInfo` or `builtReference`.
  test('check-roadmap.mjs has no status parser of its own and uses acDekking', () => {
    const bron = readFileSync(SCRIPT, 'utf8');
    expect(bron).toContain('acDekking');
    expect(bron).not.toContain('documentInfo');
    expect(bron).not.toContain('builtReference');
    expectAbsent(bron, /\bstatus:/, {
      recognizes: ['status: gebouwd', 'const STATUS = /^status:\\s*(voorstel)/m'],
      allows: ['// the status of the spec', 'eigenaarStatus'],
    });
    expect(bron).not.toContain('statusBewijs');
    expect(bron).not.toContain('roadmapBewijs');
  });

  test('heeftBewijs and leesItems are exported (reuse by the B1 check)', async () => {
    expect(typeof (await exportVan(ROADMAP_MODULE, 'heeftBewijs'))).toBe('function');
    expect(typeof (await exportVan(ROADMAP_MODULE, 'leesItems'))).toBe('function');
  });
});

describe('mandate-follow-up/AC-13: only the transition is checked', () => {
  const OUD = specMet('status: gebouwd # gebouwd in PR #51');

  test('the base was already built in an old shape and head changes it: no message', async () => {
    const head = specMet('status: gebouwd # gebouwd in PR #51', '\nEdited.\n');
    expect(await meldingen({ basis: OUD, head })).toStrictEqual([]);
  });

  test('renamed, already built in an old shape in the base: no message', async () => {
    const resultaat = await meldingen({
      basis: OUD,
      head: OUD,
      pad: 'docs/specs/b.md',
      hernoemd: { 'docs/specs/b.md': 'docs/specs/a.md' },
    });
    expect(resultaat).toStrictEqual([]);
  });

  test('the base was built and head has two status lines (documentInfo rejects it): still no message', async () => {
    const head = specMet('status: gebouwd # gebouwd in PR #51', '\nstatus: voorstel\n');
    expect(await meldingen({ basis: OUD, head })).toStrictEqual([]);
  });
});

describe('mandate-follow-up/AC-22: evidence on an indented continuation line of the item of the task', () => {
  test('check:roadmap passes: item with (#130) on a new continuation line and a spec with a valid built line', async () => {
    const bestanden = ['docs/roadmap.md', 'docs/specs/a.md'];
    const kop = '# Roadmap\n\n## Part\n\n';
    const basisTekst = `${kop}- [ ] Task: \`docs/specs/a.md\`\n`;
    const headTekst = `${kop}- [x] Task: \`docs/specs/a.md\`\n  (#130)\n`;
    const spec = specMet(`status: gebouwd # #130; gevalideerd: ${SHA}`);
    const resultaat = await roep(ROADMAP_MODULE, 'roadmapMeldingen', {
      basis: {
        lees: (p: string) => (p === 'docs/roadmap.md' ? basisTekst : p === 'docs/specs/a.md' ? GOEDGEKEURD : null),
        bestanden,
      },
      head: {
        lees: (p: string) => (p === 'docs/roadmap.md' ? headTekst : p === 'docs/specs/a.md' ? spec : null),
        bestanden,
        hernoemd: {},
      },
      scripts: {},
      testpaden: testpaden(),
    });
    expect(alsMeldingen(resultaat)).toStrictEqual([]);
  });
});
