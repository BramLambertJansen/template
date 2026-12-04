import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { eigenaarStatus, gebouwdRegel } from '../../rails/hooks/lib/ac-dekking.mjs';
import { beslisOvergang, documentInfo } from '../../rails/hooks/lib/document-state.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { canRecordStatus, readRegistry } from '../../rails/hooks/lib/task-authority.mjs';
import { docsKrimp, docsViolations } from '../../scripts/kit/check-docs.mjs';
import { expectNegativeTable } from '../support/negative-table';
import { controle, laad, maakRepo, ruimOp, tekst } from '../rails/schaduw-kit';

// Spec english-conversion-expand, deel B (security pairs): AC-4 role gate, AC-5 documentInfo and readRegistry, AC-6 built,
// AC-7 shadow register. The Dutch and English test data lives in the fixture files of
// test/scripts/fixtures/english-conversion/expand/deel-b/; this file holds none.
const FIXTURES = path.resolve(import.meta.dirname, '../scripts/fixtures/english-conversion/expand/deel-b');
const fixture = (name: string): string => readFileSync(path.join(FIXTURES, name), 'utf8');

interface Cases {
  approvals: [string, string][];
  swaps: [string, string][];
  specSwaps: [string, string][];
  adrSwaps: [string, string][];
  registryValid: string[];
  extraBody: string;
  specStatus: [string, string][];
  adrStatus: [string, string][];
  specInvalid: string[];
  adrInvalid: string[];
  adrSwap: [string, string];
  built: string[];
  builtNegative: string[];
  gebouwd: string[];
  shadowEnglish: string[];
  shadowDutch: string[];
  shadowAllowed: string[];
}
const CASES = unsafeCast<Cases>(JSON.parse(fixture('cases.json')), 'fixture cases.json has the shape of Cases');
const MESSAGES = unsafeCast<Record<string, string>>(
  JSON.parse(fixture('messages.json')),
  'fixture messages.json maps names to message templates',
);
const message = (name: string, values: Record<string, string>): string =>
  Object.entries(values).reduce(
    (text, [key, value]) => text.replaceAll(`{${key}}`, value),
    MESSAGES[name] ?? `missing message ${name}`,
  );

const APPROVED = CASES.swaps[0]?.[0] ?? '';
const specText = (status: string, extra = ''): string =>
  fixture('spec.md').replace('{{status}}', status).replace('{{extra}}', extra);
const adrText = (status: string): string => fixture('adr.md').replace('{{status}}', status);

const SPEC = 'docs/template/specs/demo.md';
const SPEC_NEW = 'docs/template/specs/fresh.md';
const ADR = 'docs/adr/0027-demo.md';

// --- role gate runner (the shape of rolhek-gebouwd-afgeleid.test.ts) ----------------------------------------------------

const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
type Ctx = Parameters<typeof decide>[1];
type Authority = NonNullable<Ctx['authority']>;
type Basis = 'authority' | 'without';

function runner(files: Record<string, string>) {
  const authority = (): Authority => ({
    registry: { version: 1, requiredChecks: ['gate:fast'], decisions: [] },
    repository: 'BramLambertJansen/template',
    branch: 'feat/x',
    trusted: (file) => files[file] ?? null,
    working: (file) => files[file] ?? null,
    safe: () => true,
  });
  return (payload: unknown, basis: Basis = 'authority') =>
    decide(payload, {
      root: ROOT,
      cwd: ROOT,
      config,
      read: (rel: string) => files[rel] ?? null,
      committed: (rel: string) => rel in files,
      isDir: () => false,
      branch: 'feat/x',
      authority: basis === 'authority' ? authority() : null,
    });
}

const as = (agent: string | undefined) => (agent === undefined ? {} : { agent_type: agent });
const edit = (file: string, [from, to]: [string, string], agent?: string) => ({
  tool_name: 'Edit',
  tool_input: { file_path: `${ROOT}/${file}`, old_string: `status: ${from}`, new_string: `status: ${to}` },
  ...as(agent),
});
const write = (file: string, content: string, agent?: string) => ({
  tool_name: 'Write',
  tool_input: { file_path: `${ROOT}/${file}`, content },
  ...as(agent),
});

describe('english-conversion-expand/AC-4: the role gate refuses an approval in either language', () => {
  // The Dutch pair is the control: the English pairs must be refused exactly as it is.
  const [DUTCH_FROM, DUTCH_TO] = CASES.approvals[0] ?? ['', ''];
  const dutchDeny = (agent: string): string[] =>
    runner({ [SPEC]: specText(DUTCH_FROM) })(edit(SPEC, [DUTCH_FROM, DUTCH_TO], agent)).deny;

  test('english-conversion-expand/AC-4: the Dutch control is refused for a developer with the no-decision message', () => {
    expect(dutchDeny('developer')).toContain(message('noDecision', { file: SPEC }));
  });

  const stripped = (lines: string[]): string[] => lines.map((line) => line.replace(/^[^:]*: /, ''));

  test.each(CASES.approvals.slice(1))(
    'english-conversion-expand/AC-4: a developer writing %s to %s is refused as the Dutch pair is',
    (from, to) => {
      const run = runner({ [SPEC]: specText(from) });
      const deny = run(edit(SPEC, [from, to], 'developer')).deny;
      expect(deny).not.toStrictEqual([]);
      expect(stripped(deny)).toStrictEqual(stripped(dutchDeny('developer')));
    },
  );

  const dutchWriteDeny = (): string[] =>
    runner({ [SPEC]: specText(DUTCH_FROM) })(write(SPEC, specText(DUTCH_TO), 'developer')).deny;

  test.each(CASES.approvals.slice(1))(
    'english-conversion-expand/AC-4: a developer writing the whole spec with %s to %s is refused as the Dutch pair is',
    (from, to) => {
      const deny = runner({ [SPEC]: specText(from) })(write(SPEC, specText(to), 'developer')).deny;
      expect(deny).not.toStrictEqual([]);
      expect(stripped(deny)).toStrictEqual(stripped(dutchWriteDeny()));
    },
  );

  test.each(CASES.approvals)(
    'english-conversion-expand/AC-4: a developer without a task authority writing %s to %s gets the approval message',
    (from, to) => {
      const run = runner({ [SPEC]: specText(from) });
      expect(run(edit(SPEC, [from, to], 'developer'), 'without').deny).toContain(
        message('approvesSpec', { file: SPEC }),
      );
    },
  );

  test.each(CASES.swaps)(
    'english-conversion-expand/AC-4: a developer swapping %s for %s with an equal digest is not refused',
    (from, to) => {
      const run = runner({ [SPEC]: specText(from) });
      expect(run(edit(SPEC, [from, to], 'developer')).deny).toStrictEqual([]);
    },
  );

  test.each(CASES.swaps)(
    'english-conversion-expand/AC-4: a developer without a task authority swapping %s for %s does not approve anything',
    (from, to) => {
      const run = runner({ [SPEC]: specText(from) });
      expect(run(edit(SPEC, [from, to], 'developer'), 'without').deny).not.toContain(
        message('approvesSpec', { file: SPEC }),
      );
    },
  );

  test.each(CASES.approvals)(
    'english-conversion-expand/AC-4: a tester writing %s to %s is refused with the approval message',
    (from, to) => {
      const run = runner({ [SPEC]: specText(from) });
      expect(run(edit(SPEC, [from, to], 'tester')).deny).toContain(message('approvesSpec', { file: SPEC }));
    },
  );

  test.each(CASES.approvals)(
    'english-conversion-expand/AC-4: a tester writing the whole spec with %s to %s is refused with the approval message',
    (from, to) => {
      const run = runner({ [SPEC]: specText(from) });
      expect(run(write(SPEC, specText(to), 'tester')).deny).toContain(message('approvesSpec', { file: SPEC }));
    },
  );

  test.each(CASES.swaps)(
    'english-conversion-expand/AC-4: a tester swapping %s for %s with an equal digest does not approve anything',
    (from, to) => {
      const run = runner({ [SPEC]: specText(from) });
      expect(run(edit(SPEC, [from, to], 'tester')).deny).not.toContain(message('approvesSpec', { file: SPEC }));
    },
  );

  test.each(CASES.swaps)(
    'english-conversion-expand/AC-4: the main session and the architect swapping %s for %s is not refused',
    (from, to) => {
      const run = runner({ [SPEC]: specText(from) });
      for (const agent of [undefined, 'architect'])
        expect(run(edit(SPEC, [from, to], agent)).deny, String(agent)).toStrictEqual([]);
    },
  );
});

describe('english-conversion-expand/AC-5: documentInfo reads the English statuses of the table', () => {
  test.each(CASES.specStatus)('english-conversion-expand/AC-5: the spec status %s reads as %s', (word, canonical) => {
    expect(documentInfo(SPEC, specText(word))?.status).toBe(canonical);
  });

  test.each(CASES.adrStatus)('english-conversion-expand/AC-5: the ADR status %s reads as %s', (word, canonical) => {
    expect(documentInfo(ADR, adrText(word))?.status).toBe(canonical);
  });

  test.each(CASES.specInvalid)('english-conversion-expand/AC-5: the spec status %s is no document', (word) => {
    expect(documentInfo(SPEC, specText(word))).toBeNull();
  });

  test.each(CASES.adrInvalid)('english-conversion-expand/AC-5: the ADR status %s is no document', (word) => {
    expect(documentInfo(ADR, adrText(word))).toBeNull();
  });

  test('english-conversion-expand/AC-5: a Dutch and an English status give the same digest', () => {
    for (const [word] of CASES.specStatus) {
      const canonical = CASES.specStatus[0]?.[0] ?? '';
      expect(documentInfo(SPEC, specText(word))?.digest, word).toBe(documentInfo(SPEC, specText(canonical))?.digest);
    }
    for (const [word] of CASES.adrStatus)
      expect(documentInfo(ADR, adrText(word))?.digest, word).toBe(documentInfo(ADR, adrText(CASES.adrSwap[0]))?.digest);
  });

  test.each(CASES.specSwaps)(
    'english-conversion-expand/AC-5: swapping the spec status %s for %s is free (vrij)',
    (from, to) => {
      expect(beslisOvergang(SPEC, specText(from), specText(to)).uitslag).toBe('vrij');
    },
  );

  test.each(CASES.adrSwaps)(
    'english-conversion-expand/AC-5: swapping the ADR status %s for %s is free (vrij), not a decision',
    (from, to) => {
      expect(beslisOvergang(ADR, adrText(from), adrText(to)).uitslag).toBe('vrij');
    },
  );

  test('english-conversion-expand/AC-5: a proposed spec turned into an approved one is a decision, in both languages', () => {
    for (const [from, to] of CASES.approvals)
      expect(beslisOvergang(SPEC, specText(from), specText(to)).uitslag, `${from} to ${to}`).toBe('besluit');
  });
});

const registry = (status: string): string =>
  JSON.stringify({
    version: 1,
    requiredChecks: ['gate:fast'],
    decisions: [
      {
        file: 'docs/specs/demo.md',
        digest: 'a'.repeat(64),
        repository: 'o/r',
        branch: 'feat/x',
        status,
        paths: [],
      },
    ],
  });

describe('english-conversion-expand/AC-5: a decision record with a built status is refused', () => {
  test.each([...CASES.built, ...CASES.gebouwd.slice(0, 1)])(
    'english-conversion-expand/AC-5: readRegistry refuses the record status %s',
    (status) => {
      expect(() => readRegistry(registry(status))).toThrow(message('invalidDecision', {}));
    },
  );

  test.each(CASES.registryValid)(
    'english-conversion-expand/AC-5: the same registry fixture with the valid status %s is read',
    (status) => {
      expect(() => readRegistry(registry(status))).not.toThrow();
    },
  );
});

// --- AC-6 --------------------------------------------------------------------------------------------------------------

describe('english-conversion-expand/AC-6: a new built status line is refused like a new gebouwd line', () => {
  test.each(CASES.built)('english-conversion-expand/AC-6: gebouwdRegel reads the line %s', (status) => {
    expect(gebouwdRegel(specText(status))).toBe(`status: ${status}`);
  });

  test.each(CASES.gebouwd)('english-conversion-expand/AC-6: gebouwdRegel reads the Dutch line %s', (status) => {
    expect(gebouwdRegel(specText(status))).toBe(`status: ${status}`);
  });

  test.each(CASES.builtNegative)('english-conversion-expand/AC-6: gebouwdRegel leaves the word %s alone', (status) => {
    expect(gebouwdRegel(specText(status))).toBeNull();
  });

  test.each(CASES.built)('english-conversion-expand/AC-6: documentInfo gives no status for %s', (status) => {
    expect(documentInfo(SPEC, specText(status))).toBeNull();
  });

  test.each(CASES.built)('english-conversion-expand/AC-6: eigenaarStatus reads %s as no owner status', (status) => {
    expect(eigenaarStatus(specText(status))).toBeUndefined();
  });

  test.each(CASES.builtNegative)(
    'english-conversion-expand/AC-6: eigenaarStatus and documentInfo give nothing for the word %s',
    (status) => {
      expect(eigenaarStatus(specText(status))).toBeUndefined();
      expect(documentInfo(SPEC, specText(status))).toBeNull();
    },
  );

  describe('canRecordStatus', () => {
    const maak = (trusted: string) => ({
      registry: { version: 1 as const, requiredChecks: ['gate:fast'], decisions: [] },
      repository: 'BramLambertJansen/template',
      branch: 'feat/x',
      trusted: () => trusted,
      working: () => trusted,
      safe: () => true,
    });
    interface Pair {
      text: string;
      trusted: string;
    }
    const BASE: Pair = { text: specText(APPROVED), trusted: specText(APPROVED) };
    const bases = [specText(APPROVED), specText(CASES.gebouwd[0] ?? ''), specText(CASES.built[0] ?? '')];

    test('english-conversion-expand/AC-6: canRecordStatus refuses a built line against every trusted base', () => {
      expectNegativeTable<Pair>({
        base: BASE,
        check: ({ text, trusted }) => canRecordStatus({ file: SPEC, text }, maak(trusted)),
        cases: CASES.built.flatMap((status) =>
          bases.map((trusted, index) => ({
            name: `the line ${status} over trusted base ${String(index)}`,
            change: () => ({ text: specText(status), trusted }),
          })),
        ),
      });
    });

    test('english-conversion-expand/AC-6: canRecordStatus refuses the Dutch control line over an approved trusted base', () => {
      expectNegativeTable<Pair>({
        base: BASE,
        check: ({ text, trusted }) => canRecordStatus({ file: SPEC, text }, maak(trusted)),
        cases: CASES.gebouwd.map((status) => ({
          name: `the line ${status} over the approved base`,
          change: () => ({ text: specText(status), trusted: specText(APPROVED) }),
        })),
      });
    });
  });

  describe('the role gate', () => {
    const ROLLEN: [string, string | undefined][] = [
      ['main session', undefined],
      ['architect', 'architect'],
      ['developer', 'developer'],
      ['tester', 'tester'],
      ['docs', 'docs'],
    ];
    const BASES: Basis[] = ['authority', 'without'];

    describe.each(ROLLEN)('%s', (_role, agent) => {
      // decide() drops the authority for the tester and docs, so the two bases are one run for them.
      const bases: Basis[] = agent === 'tester' || agent === 'docs' ? ['without'] : BASES;
      test.each(CASES.built)(
        'english-conversion-expand/AC-6: %s written over the approved base is refused',
        (status) => {
          const run = runner({ [SPEC]: specText(APPROVED) });
          for (const basis of bases)
            expect(run(edit(SPEC, [APPROVED, status], agent), basis).deny, basis).toContain(
              message('gebouwdRefused', { file: SPEC }),
            );
        },
      );

      test.each(CASES.built)('english-conversion-expand/AC-6: a new spec with %s is refused', (status) => {
        const run = runner({ [SPEC]: specText(APPROVED) });
        for (const basis of bases)
          expect(run(write(SPEC_NEW, specText(status), agent), basis).deny, basis).toContain(
            message('gebouwdRefused', { file: SPEC_NEW }),
          );
      });

      test.each(CASES.gebouwd)(
        'english-conversion-expand/AC-6: the Dutch control, a new spec with %s, is refused',
        (status) => {
          const run = runner({ [SPEC]: specText(APPROVED) });
          for (const basis of bases)
            expect(run(write(SPEC_NEW, specText(status), agent), basis).deny, basis).toContain(
              message('gebouwdRefused', { file: SPEC_NEW }),
            );
        },
      );

      test.each(CASES.gebouwd)('english-conversion-expand/AC-6: the Dutch control %s is refused', (status) => {
        const run = runner({ [SPEC]: specText(APPROVED) });
        for (const basis of bases)
          expect(run(edit(SPEC, [APPROVED, status], agent), basis).deny, basis).toContain(
            message('gebouwdRefused', { file: SPEC }),
          );
      });
    });
  });

  describe('check-docs', () => {
    const dirs: string[] = [];
    beforeEach(() => {
      vi.stubEnv('GITHUB_ACTIONS', 'false');
    });
    afterEach(() => {
      vi.unstubAllEnvs();
      for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
    });

    const git = (cwd: string, ...args: string[]) => {
      const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
      expect(r.status, r.stderr).toBe(0);
    };
    const schrijf = (dir: string, files: Record<string, string>) => {
      for (const [file, content] of Object.entries(files)) {
        mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
        writeFileSync(path.join(dir, file), content);
      }
    };
    const ADR_BASE = 'docs/template/adr/0100-process.md';
    /** A repo with `base` as origin/main and `head` in the working tree, tracked. */
    function repo(base: Record<string, string>, head: Record<string, string>): string {
      const dir = mkdtempSync(path.join(tmpdir(), 'expand-security-'));
      dirs.push(dir);
      schrijf(dir, {
        'package.json': JSON.stringify({ scripts: {} }),
        'src/leeg.ts': 'export {};\n',
        [ADR_BASE]: adrText(CASES.adrSwap[0]),
        ...base,
      });
      git(dir, 'init', '-q');
      git(dir, 'add', '-A');
      git(dir, 'commit', '-qm', 'base');
      git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
      schrijf(dir, head);
      git(dir, 'add', '-A');
      return dir;
    }
    const keys = (list: readonly { key: string }[]) => list.map((violation) => violation.key);
    const KEY = `docs:${SPEC}:status-gebouwd`;

    test.each([...CASES.built, ...CASES.gebouwd])(
      'english-conversion-expand/AC-6: a changed status line %s is red in the strict channel only',
      async (status) => {
        const dir = repo({ [SPEC]: specText(APPROVED) }, { [SPEC]: specText(status) });
        const found = (await docsKrimp(dir)).find((violation) => violation.key === KEY);
        expect(found, `${KEY} in docsKrimp`).toBeDefined();
        expect(found?.message).toBe(message('checkDocs', { file: SPEC }));
        expect(keys(await docsViolations(dir))).not.toContain(KEY);
      },
    );

    test.each([...CASES.built, ...CASES.gebouwd])(
      'english-conversion-expand/AC-6: a new spec with %s is red in the strict channel',
      async (status) => {
        const dir = repo({}, { [SPEC]: specText(status) });
        expect(keys(await docsKrimp(dir))).toContain(KEY);
      },
    );

    test('english-conversion-expand/AC-6: an unchanged old status line stays green', async () => {
      const dir = repo({ [SPEC]: specText(CASES.gebouwd[0] ?? '') }, { [SPEC]: specText(CASES.gebouwd[0] ?? '') });
      expect(keys(await docsKrimp(dir))).not.toContain(KEY);
    });
  });
});

// --- AC-7 --------------------------------------------------------------------------------------------------------------

describe(
  'english-conversion-expand/AC-7: the shadow register refuses the English R-id prefixes',
  { timeout: 60_000 },
  () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      ruimOp();
    });

    async function violationsFor(rid: string, extraBestanden?: Record<string, string>): Promise<string> {
      const { registerViolations } = await laad();
      const opzet = extraBestanden === undefined ? {} : { extraBestanden };
      return tekst(await registerViolations(maakRepo({ ...opzet, register: [controle({ rids: [rid] })] })));
    }

    test.each(CASES.shadowDutch)(
      'english-conversion-expand/AC-7: the Dutch control %s must be hard at once',
      async (rid) => {
        expect(await violationsFor(rid)).toContain(message('alwaysHard', { id: rid }));
      },
    );

    test.each(CASES.shadowEnglish)('english-conversion-expand/AC-7: %s must be hard at once', async (rid) => {
      expect(await violationsFor(rid)).toContain(message('alwaysHard', { id: rid }));
    });

    test.each(CASES.shadowEnglish)(
      'english-conversion-expand/AC-7: %s is refused whatever the state of the rename-map entry',
      async (rid) => {
        const real = unsafeCast<{ version: number; entries: Record<string, unknown>[] }>(
          JSON.parse(readFileSync(path.resolve(import.meta.dirname, '../../.kit/rename-map.json'), 'utf8')),
          'the committed rename map has version and entries',
        );
        for (const state of ['both', 'new-only']) {
          const map = JSON.stringify({ ...real, entries: real.entries.map((entry) => ({ ...entry, state })) });
          expect(await violationsFor(rid, { '.kit/rename-map.json': map }), state).toContain(
            message('alwaysHard', { id: rid }),
          );
        }
      },
    );

    test.each(CASES.shadowAllowed)(
      'english-conversion-expand/AC-7: the id %s is still allowed in shadow',
      async (rid) => {
        expect(await violationsFor(rid)).not.toContain(message('alwaysHard', { id: rid }));
      },
    );
  },
);
