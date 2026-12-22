import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence';
import * as prMerge from '../../scripts/kit/pr-merge.mjs';
import { voorwaarden } from '../../scripts/kit/pr-merge.mjs';

// docs/specs/templateregime.md, step 3 (AC-7, AC-9 part "verdwijnt in stap 3", AC-13) and ADR 0089 point 5: the
// document safeguards of the template disappear (check-document-status, lane, diff-guard, agent-merge,
// document-status-lokaal, functional-ui-status, adr-herzien, three jobs in guard.yml, `document-status` in
// requiredChecks, the content check of `pnpm pr:merge`). What stays: check-core, the mandatory CI checks on code, the
// effect check and the mode `merge` of pr:merge, `rails/hooks/lib/document-state.mjs`.
const ROOT = path.resolve(import.meta.dirname, '../..');
const lees = (pad: string): string => readFileSync(path.join(ROOT, pad), 'utf8');

const VERWIJDERD = [
  'check-document-status',
  'lane',
  'diff-guard',
  'agent-merge',
  'document-status-lokaal',
  'functional-ui-status',
  'adr-herzien',
] as const;
const ALTERNATIEF = VERWIJDERD.join('|');

/** All files under `map` (relative to the root), without node_modules, .git and .cache. */
function bestanden(map: string): string[] {
  const volledig = path.join(ROOT, map);
  if (!existsSync(volledig)) return [];
  return readdirSync(volledig).flatMap((naam) => {
    if (['node_modules', '.git', '.cache'].includes(naam)) return [];
    const rel = path.posix.join(map, naam);
    return statSync(path.join(ROOT, rel)).isDirectory() ? bestanden(rel) : [rel];
  });
}

function job(tekst: string, naam: string): string | null {
  const start = tekst.search(new RegExp(`^ {2}${naam}:$`, 'm'));
  if (start < 0) return null;
  const rest = tekst.slice(start + 1);
  const volgende = rest.search(/^ {2}[a-z][a-z-]*:$/m);
  return volgende < 0 ? rest : rest.slice(0, volgende);
}

describe('templateregime/AC-7 the scripts of the document safeguards no longer exist', () => {
  test('templateregime/AC-7: the seven scripts of the document safeguards no longer exist in scripts/kit/', () => {
    const bestaand = (namen: readonly string[]): string[] =>
      namen.filter((naam) => existsSync(path.join(ROOT, `scripts/kit/${naam}.mjs`)));
    // Check that the test sees existing scripts: check-core stays (document-status is withdrawn by ADR 0095).
    expect(bestaand(['check-core'])).toEqual(['check-core']);
    expect(bestaand(VERWIJDERD)).toEqual([]);
  });

  test('templateregime/AC-7: rails/hooks/lib/document-state.mjs stays, with what check-docs and the role gate use', async () => {
    expect(existsSync(path.join(ROOT, 'rails/hooks/lib/document-state.mjs'))).toBe(true);
    const module: Record<string, unknown> = await import('../../rails/hooks/lib/document-state.mjs');
    for (const naam of ['documentInfo', 'documentKind', 'beslisOvergang', 'acIds', 'builtReference']) {
      expect(typeof module[naam], `document-state.mjs exports ${naam}`).toBe('function');
    }
  });
});

describe('templateregime/AC-7 guard.yml', () => {
  const workflow = lees('.github/workflows/guard.yml');

  test.each(['diff-guard', 'agent-merge', 'document-status'])(
    'templateregime/AC-7: guard.yml has no job %s',
    (naam) => {
      expect(job(workflow, naam)).toBeNull();
    },
  );

  test('templateregime/AC-7: guard.yml names no removed script and no agent-merge verdict', () => {
    const genoemd = VERWIJDERD.filter((naam) => workflow.includes(`${naam}.mjs`));
    expect(genoemd).toEqual([]);
    expectAbsent(workflow, /outputs\.agent-merge|needs: diff-guard/, {
      recognizes: [
        'needs: diff-guard',
        "if: needs.diff-guard.outputs.agent-merge == 'ja'",
        'agent-merge: ${{ steps.diff-guard.outputs.agent-merge }}',
      ],
      allows: ['needs: check-core', 'name: check-core'],
    });
  });

  test('templateregime/AC-7: guard.yml keeps the job check-core, which treats the PR as git data', () => {
    const tekst = job(workflow, 'check-core');
    expect(tekst).not.toBeNull();
    expect(tekst).toMatch(/^ {4}name: check-core$/m);
    expect(tekst).toContain('node scripts/kit/check-core.mjs');
    expect(tekst).toContain('ref: ${{ github.event.pull_request.base.sha }}');
    expect(tekst).toContain('persist-credentials: false');
    expect(workflow).toMatch(/^on:\n {2}pull_request_target:/m);
  });
});

describe('templateregime/AC-7 requiredChecks', () => {
  // CHANGED (spec leerpunt-bewijs-weg, owner decision 2026-12-22): without `leerpunt-bewijs`.
  const NEGEN = [
    'gate:fast',
    'gate:slow',
    'secrets',
    'image',
    'check:new-resource',
    'check-core',
    'codeql (javascript-typescript)',
    'codeql (actions)',
    'osv-scanner',
  ];

  function requiredChecks(): string[] {
    const ruw: unknown = JSON.parse(lees('.claude/decisions.json'));
    const lijst: unknown = typeof ruw === 'object' && ruw !== null ? Reflect.get(ruw, 'requiredChecks') : undefined;
    if (!Array.isArray(lijst)) throw new Error('requiredChecks missing in .claude/decisions.json');
    return lijst.map(String);
  }

  test('templateregime/AC-7: requiredChecks no longer holds document-status', () => {
    expect(requiredChecks()).not.toContain('document-status');
  });

  test('templateregime/AC-7: requiredChecks holds the nine other checks, no more and no fewer', () => {
    expect([...requiredChecks()].sort()).toEqual([...NEGEN].sort());
  });
});

describe('templateregime/AC-7 package.json, lefthook.yml and the rest of scripts/, rails/ and .github/', () => {
  const NAAM = new RegExp(`(?<![\\w-])(${ALTERNATIEF})\\.mjs`);

  test('templateregime/AC-7: package.json and lefthook.yml refer to no removed script', () => {
    const gevonden = ['package.json', 'lefthook.yml'].flatMap((bestand) =>
      lees(bestand)
        .split('\n')
        .filter((regel) => NAAM.test(regel) && !regel.trim().startsWith('#'))
        .map((regel) => `${bestand}: ${regel.trim()}`),
    );
    expect(gevonden).toEqual([]);
  });

  test('templateregime/AC-7: pnpm docs:status and scripts/kit/document-status.mjs no longer exist (ADR 0095)', () => {
    const ruw: unknown = JSON.parse(lees('package.json'));
    const scripts: unknown = typeof ruw === 'object' && ruw !== null ? Reflect.get(ruw, 'scripts') : undefined;
    const docsStatus: unknown =
      typeof scripts === 'object' && scripts !== null ? Reflect.get(scripts, 'docs:status') : undefined;
    expect(docsStatus).toBeUndefined();
    expect(existsSync(path.join(ROOT, 'scripts/kit/document-status.mjs'))).toBe(false);
  });

  // An import (`from './x.mjs'`, `import('./x.mjs')`) or a call (`node scripts/kit/x.mjs`, `run: … x.mjs`). A path as a
  // string in the path table or CODEOWNERS is not a call and does not count here.
  const IMPORT = new RegExp(`(?:from\\s+|import\\s*\\(\\s*)['"][^'"]*(?<![\\w-])(?:${ALTERNATIEF})\\.mjs['"]`);
  const AANROEP = new RegExp(
    `(?:\\bnode\\s|\\brun:|execFileSync\\(|spawnSync\\()[^\\n]*scripts/kit/(?:${ALTERNATIEF})\\.mjs`,
  );

  test('templateregime/AC-7: no file under scripts/, rails/ or .github/ imports or calls a removed script', () => {
    const eigen = new Set(VERWIJDERD.map((naam) => `scripts/kit/${naam}.mjs`));
    const gevonden = ['scripts', 'rails', '.github']
      .flatMap(bestanden)
      .filter((bestand) => !eigen.has(bestand) && /\.(?:mjs|js|ts|sh|ya?ml|json)$/.test(bestand))
      .flatMap((bestand) =>
        lees(bestand)
          .split('\n')
          .filter(
            (regel) => !regel.trim().startsWith('//') && !regel.trim().startsWith('*') && !regel.trim().startsWith('#'),
          )
          .filter((regel) => IMPORT.test(regel) || AANROEP.test(regel))
          .map((regel) => `${bestand}: ${regel.trim()}`),
      );
    expect(gevonden).toEqual([]);
  });
});

describe('templateregime/AC-9 check-docs after step 3', () => {
  const bron = lees('scripts/kit/check-docs.mjs');

  test('templateregime/AC-9: check-docs.mjs no longer exports or uses adrHerzienViolations', async () => {
    expectAbsent(bron, /adrHerzienViolations|adr-herzien/, {
      recognizes: ['adrHerzienViolations', "from './adr-herzien.mjs'", 'docs:adr-herzien:<A>:<B>'],
      allows: ['agentMergeViolations', 'docsViolations'],
    });
    const module: Record<string, unknown> = await import('../../scripts/kit/check-docs.mjs');
    expect('adrHerzienViolations' in module).toBe(false);
  });

  test('templateregime/AC-9: the archive name rule ("een naam komt niet terug", ADR 0080) is gone from check-docs', () => {
    expectAbsent(bron, /de naam staat ook in docs\/specs\/archief\/|een naam komt niet terug/, {
      recognizes: [
        'de naam staat ook in docs/specs/archief/; een naam komt niet terug (ADR 0080)',
        'een naam komt niet terug',
      ],
      allows: ['docs/specs/archief/'],
    });
  });

  test('templateregime/AC-9: check-docs imports nothing from a removed script', () => {
    const imports = bron
      .split('\n')
      .filter((regel) => /^\s*(?:import\b|\} from)/.test(regel))
      .filter((regel) => new RegExp(`(?<![\\w-])(?:${ALTERNATIEF})\\.mjs`).test(regel));
    expect(imports).toEqual([]);
  });
});

describe('templateregime/AC-7 pnpm pr:merge without content check', () => {
  const REPO = 'BramLambertJansen/template';
  const HEAD = 'a'.repeat(40);
  const MAIN = 'b'.repeat(40);
  const ACTIONS = 15368;
  const VEREIST = ['gate:fast', 'secrets'];
  const b64 = (waarde: unknown): string => Buffer.from(JSON.stringify(waarde)).toString('base64');
  type Wereld = Record<string, unknown>;

  const check = (name: string, sha: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: 1,
    name,
    head_sha: sha,
    status: 'completed',
    conclusion: 'success',
    app: { id: ACTIONS },
    ...extra,
  });
  const PR = { state: 'open', draft: false, base: { ref: 'main' }, head: { sha: HEAD, repo: { full_name: REPO } } };

  /** A mergeable world without file list, block `agentMerge`, job `agent-merge` or workflow runs. */
  function goed(): Wereld {
    return {
      [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } },
      [`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`]: {
        content: b64({
          merge: 'niet-kritiek',
          onderhoud: { repository: REPO },
          paden: { 'src/**': { besluit: 'agent' } },
        }),
      },
      // CHANGED (agent-samenvoegen AC-3 en AC-4, ADR 0093; R-TEST-02): the script reads the path table and the files
      // of the PR again; an app file that does not exist (404) counts as empty. The endpoints of the boundary check
      // (AC-14) are gone.
      [`repos/${REPO}/contents/.claude/gates.app.json?ref=${MAIN}`]: new Error('gh: Not Found (HTTP 404)'),
      [`repos/${REPO}/contents/.claude/decisions.json?ref=${MAIN}`]: { content: b64({ requiredChecks: VEREIST }) },
      [`repos/${REPO}/pulls/7`]: { ...PR, additions: 9000, deletions: 9000 },
      [`repos/${REPO}/pulls/7/files`]: [{ filename: 'src/web/x.tsx', status: 'modified' }],
      [`repos/${REPO}/compare/${MAIN}...${HEAD}`]: { behind_by: 0 },
      [`repos/${REPO}/commits/${HEAD}/check-runs`]: { check_runs: VEREIST.map((naam) => check(naam, HEAD)) },
      [`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`]: { check_runs: [check('gate:fast', MAIN)] },
      [`repos/${REPO}/issues/7/comments`]: [
        { user: { login: 'BramLambertJansen' }, body: `Review ${HEAD}: no blocking findings` },
      ],
    };
  }

  function api(wereld: Wereld, gelezen: string[] = []) {
    return (endpoint: string): unknown => {
      const sleutel = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
      gelezen.push(sleutel);
      if (!(sleutel in wereld)) throw new Error(`unknown endpoint ${sleutel}`);
      const antwoord = wereld[sleutel];
      if (antwoord instanceof Error) throw antwoord;
      return antwoord;
    };
  }

  function redenen(aanpassing: (w: Wereld) => void = () => {}): string {
    const wereld = goed();
    aanpassing(wereld);
    return voorwaarden(api(wereld), { repo: REPO, nummer: 7, head: HEAD }).join('\n');
  }

  const zet = (sleutel: string, waarde: unknown) => (w: Wereld) => {
    w[`repos/${REPO}/${sleutel}`] = waarde;
  };

  test('templateregime/AC-7: pr:merge does no content check: a PR of 18.000 lines without agentMerge block, file list or job agent-merge is mergeable', () => {
    expect(redenen()).toBe('');
  });

  test('templateregime/AC-7: pr:merge no longer exports omvangRedenen and guardRedenen and no longer reads agent-merge.mjs', () => {
    expect(Reflect.has(prMerge, 'omvangRedenen')).toBe(false);
    expect(Reflect.has(prMerge, 'guardRedenen')).toBe(false);
    expectAbsent(lees('scripts/kit/pr-merge.mjs'), /agent-merge\.mjs|maxBytes|maxRegels|agentMerge/, {
      recognizes: ["} from './agent-merge.mjs';", 'agentMerge.maxBytes', 'agentMerge.maxRegels', 'agentMerge'],
      allows: ['niet-kritiek', 'leesModus', 'beoordeelMerge'],
    });
  });

  test('templateregime/AC-7: pr:merge still refuses a head other than the local HEAD', () => {
    expect(redenen(zet('pulls/7', { ...PR, head: { sha: 'c'.repeat(40), repo: { full_name: REPO } } }))).toMatch(
      /local HEAD/,
    );
  });

  test('templateregime/AC-7: pr:merge sets the head SHA as condition of the squash merge', () => {
    expect(lees('scripts/kit/pr-merge.mjs')).toMatch(/`sha=\$\{head\}`/);
  });

  test('templateregime/AC-7: pr:merge still refuses a required check that is not green', () => {
    const rood = zet(`commits/${HEAD}/check-runs`, {
      check_runs: [check('gate:fast', HEAD, { conclusion: 'failure' }), check('secrets', HEAD)],
    });
    expect(redenen(rood)).toMatch(/required checks not green/);
  });

  test('templateregime/AC-7: pr:merge still refuses when main is not green', () => {
    const rood = zet(`commits/${MAIN}/check-runs?filter=all`, {
      check_runs: [check('gate:fast', MAIN, { conclusion: 'failure' })],
    });
    expect(redenen(rood)).toMatch(/main is not green/);
  });

  test.each([
    ['mode eigenaar', { content: b64({ merge: 'eigenaar' }) }],
    ['mode missing', { content: b64({}) }],
    ['gates.json unreadable', { content: 'broken' }],
  ])('templateregime/AC-7: pr:merge keeps the mode merge from gates.json: %s refuses', (_naam, gates) => {
    expect(redenen(zet(`contents/.claude/gates.json?ref=${MAIN}`, gates))).toMatch(/mode/);
  });

  // CHANGED (ADR 0091): the test "pr:merge doet de effecttoets vóór de merge-aanroep" is gone with the effect check;
  // that pr:merge no longer calls it is tested by test/hooks/effecttoets-weg.test.ts.
});

describe('templateregime/AC-13 no test still checks removed code', () => {
  // Only what a removed script loads or reads counts: a path as a sample value (path table, role gate) does not.
  const GEBRUIK = new RegExp(
    `(?:from\\s+|import\\s*\\(\\s*|resolve\\(\\s*|readFileSync\\(\\s*|existsSync\\(\\s*|\\[\\s*)['"](?:[^'"]*[/])?(?:scripts/kit['"]\\s*,\\s*['"])?(?:${ALTERNATIEF})\\.mjs['"]`,
  );
  const ZELF = 'test/scripts/schrap-documentbewaking-templateregime.test.ts';

  test('templateregime/AC-13: no test file or test helper imports, reads or starts a removed script', () => {
    const gevonden = ['test', 'e2e']
      .flatMap(bestanden)
      .filter((bestand) => bestand !== ZELF && /\.(?:ts|tsx|mjs|js)$/.test(bestand))
      .flatMap((bestand) =>
        lees(bestand)
          .split('\n')
          .filter((regel) => GEBRUIK.test(regel))
          .map((regel) => `${bestand}: ${regel.trim()}`),
      );
    expect(gevonden).toEqual([]);
  });

  test('templateregime/AC-13: the test helper follow-up-kit no longer runs check-document-status', () => {
    const kit = lees('test/hooks/follow-up-kit.ts');
    expect(kit).not.toContain('check-document-status');
    expect(kit).not.toContain('draaiChecker');
  });

  test('templateregime/AC-13: the tests of the removed scripts are gone, the tests of what stays are not', () => {
    const weg = [
      'test/rails/adr-herzien.test.ts',
      'test/rails/agent-merge.test.ts',
      'test/rails/agent-merge-bytegrens.test.ts',
      'test/rails/agent-merge-omvang.test.ts',
      'test/rails/diff-guard.test.ts',
      'test/rails/diff-guard-bytegrens.test.ts',
      'test/rails/diff-guard-risico.test.ts',
      'test/rails/lane.test.ts',
      'test/rails/lane-security.test.ts',
      'test/rails/lane-status.test.ts',
      'test/rails/lane-status-a4.test.ts',
      'test/rails/functional-ui-status.test.ts',
      'test/rails/document-status-lokaal-config.test.ts',
      'test/rails/archief-guard.test.ts',
      'test/rails/specarchief-guard.test.ts',
      'test/rails/bouwvorm-levende-spec.test.ts',
      'test/hooks/beslisroute-review.test.ts',
      'test/scripts/document-status-lokaal.test.ts',
      'test/scripts/pr-merge-bytegrens.test.ts',
      'test/docs/agent-merge-bytegrens-docs.test.ts',
    ];
    const blijft = [
      'test/rails/check-core.test.ts',
      'test/rails/check-docs.test.ts',
      'test/rails/check-roadmap.test.ts',
      'test/rails/padtabel.test.ts',
      'test/hooks/rolhek.test.ts',
      'test/hooks/built-evidence.test.ts',
    ];
    expect(weg.filter((bestand) => existsSync(path.join(ROOT, bestand)))).toEqual([]);
    expect(blijft.filter((bestand) => !existsSync(path.join(ROOT, bestand)))).toEqual([]);
  });
});
