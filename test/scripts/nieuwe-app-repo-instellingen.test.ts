import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  EERSTE_OUDER,
  RULESET_ID,
  UPGRADE,
  checkLijst,
  endpointsVoor,
  faal,
  goedeAntwoorden,
  mainVorm,
  parameters,
  requiredChecks,
  ruimGhStubOp,
  tekst,
  zetGhStub,
  type Antwoorden,
  type Endpoints,
} from './helpers/gh-stub.ts';
import {
  draai,
  ghLog,
  git,
  leesResultaat,
  maakFixture,
  ruimOp,
  schrijvendeGhAanroepen,
  stap,
  type Fixture,
} from './nieuwe-app-kit.ts';

// Tests for `repo-instellingen` of scripts/kit/nieuwe-app.mjs (spec nieuwe-app-script, build step 2: AC-5 for the
// `repo-instellingen` parts, AC-9 and AC-10), written before the build. A fixture repo with `origin`, `gh` as a stub on
// PATH that answers per endpoint and logs every call (test/scripts/helpers/gh-stub.ts); the ruleset answers are the
// payload that scripts/github-ruleset.sh really writes. An empty `git diff origin/main -- scripts/kit/pr-merge.mjs` is
// evidence in the PR (AC-10), not a test: a test worktree has no `origin/main` to compare against.
afterEach(async () => {
  await ruimOp();
  ruimGhStubOp();
});

const REPO = 'a/b';
const ORIGIN = 'https://github.com/a/b.git';
const ID = String(RULESET_ID);
const LIJST_PAD = `repos/${REPO}/rulesets`;
const DETAIL_PAD = `repos/${REPO}/rulesets/${ID}`;
const REPO_PAD = `repos/${REPO}`;
const ACTIONS_PAD = `repos/${REPO}/actions/permissions`;

interface Opzet {
  wijzig?: (a: Antwoorden) => void;
  extra?: Endpoints;
  origin?: string;
  /**
   * The number of parents of `main` and of the first parent of `main` on GitHub; correct is 1 and 2 (rename commit on
   * top of the koppel merge). `null`: no endpoint for `commits/main` (404).
   */
  main?: [number, number] | null;
}

function opzet(opties: Opzet = {}): Fixture {
  const fx = maakFixture({
    extra: { '.claude/decisions.json': `${JSON.stringify({ version: 1, requiredChecks: requiredChecks() })}\n` },
  });
  git(fx.repo, 'remote', 'add', 'origin', opties.origin ?? ORIGIN);
  const antwoorden = goedeAntwoorden();
  opties.wijzig?.(antwoorden);
  const main = opties.main === undefined ? [1, 2] : opties.main;
  const vorm = main === null ? {} : mainVorm(REPO, main[0] ?? 1, main[1] ?? 2);
  zetGhStub(fx, endpointsVoor(REPO, antwoorden, { ...vorm, ...opties.extra }));
  return fx;
}

/** The fields (`-f`/`-F`/`--field`/`--raw-field` key=value) of one gh call, as text. */
function velden(args: string[]): Record<string, string> {
  const uit: Record<string, string> = {};
  args.forEach((arg, i) => {
    const waarde = ['-f', '-F', '--field', '--raw-field'].includes(arg) ? args[i + 1] : undefined;
    const [sleutel = '', ...rest] = (waarde ?? '').split('=');
    if (waarde !== undefined) uit[sleutel] = rest.join('=');
  });
  return uit;
}

function eindpunt(args: string[]): string {
  return (
    args.find((arg, i) => i > 0 && args[0] === 'api' && !arg.startsWith('-') && !['PUT', 'POST'].includes(arg)) ?? ''
  );
}

/** `✗ <melding>` followed by `  → <herstel>` on the next line. */
function eisRegels(stdout: string, melding: string, herstel: string): void {
  const regels = stdout.split('\n');
  const i = regels.indexOf(`✗ ${melding}`);
  expect(i, `the output contains the line "✗ ${melding}":\n${stdout}`).toBeGreaterThanOrEqual(0);
  expect(regels[i + 1]).toBe(`  → ${herstel}`);
}

const VORM_MELDING = 'main on GitHub does not have the rename commit above the koppel merge yet';
const VORM_HERSTEL = 'first the push by the owner (docs/nieuwe-app.md, 6.1)';

describe('nieuwe-app-script/AC-9: repo-instellingen refuses without writing', () => {
  test.each([
    { naam: 'writing mode', extra: ['--beschrijving', 'x'] },
    { naam: '--controleer', extra: ['--controleer'] },
  ])('nieuwe-app-script/AC-9 $naam: another origin gives exit code 1, the text and no writing gh call', ({ extra }) => {
    const fx = opzet({ origin: 'https://github.com/x/y.git' });
    const r = draai(fx, ['repo-instellingen', '--repo', REPO, ...extra]);

    expect(r.status, r.uit).toBe(1);
    eisRegels(r.stdout, `--repo ${REPO} is not the origin of this working tree`, 'run from ~/code/b');
    expect(schrijvendeGhAanroepen(fx), 'no writing gh call').toStrictEqual([]);
  });

  test.each([
    { naam: 'main has two parents (no rename commit)', ouders: 2, ouders1: 2 },
    { naam: 'the first parent of main has one parent (no koppel merge)', ouders: 1, ouders1: 1 },
  ])('nieuwe-app-script/AC-9 $naam: exit code 1 with the text and no writing gh call', ({ ouders, ouders1 }) => {
    const fx = opzet({ main: [ouders, ouders1] });
    const r = draai(fx, ['repo-instellingen', '--repo', REPO, '--beschrijving', 'x']);

    expect(r.status, r.uit).toBe(1);
    eisRegels(r.stdout, VORM_MELDING, VORM_HERSTEL);
    expect(schrijvendeGhAanroepen(fx), 'no writing gh call').toStrictEqual([]);
  });

  test('nieuwe-app-script/AC-9 with --controleer and the same main no shape error', () => {
    const fx = opzet({ main: [2, 2] });
    const r = draai(fx, ['repo-instellingen', '--repo', REPO, '--controleer']);

    expect(r.uit).not.toContain(VORM_MELDING);
    expect(r.status, r.uit).toBe(0);
    expect(schrijvendeGhAanroepen(fx)).toStrictEqual([]);
  });

  test('nieuwe-app-script/AC-9 right origin and main shape with --beschrijving x: one repo edit and two PUT calls with the fields from how it works item 7', () => {
    const fx = opzet();
    const r = draai(fx, ['repo-instellingen', '--repo', REPO, '--beschrijving', 'x']);
    expect(r.status, r.uit).toBe(0);

    const schrijvend = schrijvendeGhAanroepen(fx);
    const edits = schrijvend.filter((args) => args[0] === 'repo' && args[1] === 'edit');
    expect(edits, 'exactly one repo edit').toHaveLength(1);
    const edit = edits[0] ?? [];
    expect(edit.slice(0, 3)).toStrictEqual(['repo', 'edit', REPO]);
    for (const vlag of [
      '--enable-merge-commit',
      '--enable-squash-merge',
      '--enable-rebase-merge=false',
      '--delete-branch-on-merge',
      '--enable-auto-merge=false',
    ])
      expect(edit, `repo edit has ${vlag}`).toContain(vlag);
    // CHANGED (spec herzien, R-TEST-02): the description goes along as one argument `--description=x`, not as
    // `--description x`.
    expect(edit, 'repo edit has --description=x as one argument').toContain('--description=x');
    expect(edit).not.toContain('--description');
    expect(r.stdout).toContain(`✓ --repo ${REPO} is the origin of this working tree`);
    expect(r.stdout).toContain('✓ main on GitHub has the rename commit above the koppel merge');
    expect(r.stdout).toContain(
      '✓ merge settings set: merge commit and squash on, rebase and auto-merge off, branch deleted after the merge; description set',
    );
    expect(r.stdout).toContain('✓ workflow permissions set: read only, no PR approval');
    expect(r.stdout).toContain('✓ Actions settings set: on, all actions, on full SHA');
    expect(
      ghLog(fx).filter((args) => args.some((arg) => arg.includes('main~1'))),
      'no call with main~1',
    ).toStrictEqual([]);
    const gelezen = ghLog(fx).map(eindpunt);
    expect(gelezen).toContain(`repos/${REPO}/commits/main`);
    expect(gelezen).toContain(`repos/${REPO}/commits/${EERSTE_OUDER}`);

    const puts = schrijvend.filter((args) => args[0] === 'api');
    expect(puts, 'exactly two writing api calls').toHaveLength(2);
    for (const args of puts) expect(args, `${args.join(' ')} is a PUT`).toEqual(expect.arrayContaining(['-X', 'PUT']));
    const workflow = puts.find((args) => eindpunt(args) === `repos/${REPO}/actions/permissions/workflow`);
    const actions = puts.find((args) => eindpunt(args) === ACTIONS_PAD);
    expect(workflow, 'PUT on actions/permissions/workflow').toBeDefined();
    expect(actions, 'PUT on actions/permissions').toBeDefined();
    expect(velden(workflow ?? [])).toStrictEqual({
      default_workflow_permissions: 'read',
      can_approve_pull_request_reviews: 'false',
    });
    expect(velden(actions ?? [])).toStrictEqual({
      enabled: 'true',
      allowed_actions: 'all',
      sha_pinning_required: 'true',
    });
    expect(schrijvend, 'nothing else writing').toHaveLength(3);
  });

  test('nieuwe-app-script/AC-9 without --beschrijving repo edit gets no --description', () => {
    const fx = opzet();
    const r = draai(fx, ['repo-instellingen', '--repo', REPO]);
    expect(r.status, r.uit).toBe(0);
    const edits = schrijvendeGhAanroepen(fx).filter((args) => args[0] === 'repo' && args[1] === 'edit');
    expect(edits).toHaveLength(1);
    expect(edits[0]?.some((arg) => arg.startsWith('--description'))).toBe(false);
    expect(r.stdout).toContain(
      '✓ merge settings set: merge commit and squash on, rebase and auto-merge off, branch deleted after the merge',
    );
    expect(r.stdout).not.toContain('description set');
  });

  const NIET_GEZET_HERSTEL = 'check gh auth status and the network; run repo-instellingen again';
  const SHA_HERSTEL = 'Settings → Actions → General → Require actions to be pinned to a full-length commit SHA';
  const FOUT_MELDING = 'gh: Resource not accessible by integration (HTTP 403)';

  test.each([
    {
      naam: 'repo edit fails',
      sleutel: `repo edit ${REPO}`,
      stap: 'merge-instellingen',
      melding: 'merge settings not set',
      schrijvend: 1,
    },
    {
      naam: 'the PUT on actions/permissions/workflow fails',
      sleutel: `PUT repos/${REPO}/actions/permissions/workflow`,
      stap: 'workflow-rechten',
      melding: 'workflow permissions not set',
      schrijvend: 2,
    },
    {
      naam: 'the PUT on actions/permissions fails',
      sleutel: `PUT ${ACTIONS_PAD}`,
      stap: 'actions',
      melding: 'Actions settings not set',
      schrijvend: 3,
    },
  ])(
    'nieuwe-app-script/AC-9 $naam: ✗ $melding with the first stderr line, exit code 1 and no writing call after it',
    ({ sleutel, stap: stapId, melding, schrijvend }) => {
      const fx = opzet({ extra: { [sleutel]: faal(`${FOUT_MELDING}\nnext line that does not belong`) } });
      const r = draai(fx, ['repo-instellingen', '--repo', REPO]);

      expect(r.status, r.uit).toBe(1);
      eisRegels(r.stdout, `${melding}: ${FOUT_MELDING}`, NIET_GEZET_HERSTEL);
      expect(r.uit).not.toContain('next line that does not belong');
      expect(schrijvendeGhAanroepen(fx), 'the failed call is in the log, nothing after it').toHaveLength(schrijvend);
      const resultaat = leesResultaat(fx.repo, 'repo-instellingen');
      expect(stap(resultaat, stapId).status).toBe('fout');
      expect(resultaat.uitslag).toBe('fout');
    },
  );

  test('nieuwe-app-script/AC-9 a failing PUT on actions/permissions with sha_pinning_required in stderr gives ✗ sha_pinning_required unknown', () => {
    const fx = opzet({
      extra: { [`PUT ${ACTIONS_PAD}`]: faal('gh: Unexpected field sha_pinning_required (HTTP 422)') },
    });
    const r = draai(fx, ['repo-instellingen', '--repo', REPO]);

    expect(r.status, r.uit).toBe(1);
    eisRegels(r.stdout, 'sha_pinning_required unknown', SHA_HERSTEL);
    expect(schrijvendeGhAanroepen(fx)).toHaveLength(3);
  });

  test('nieuwe-app-script/AC-9 a 404 on commits/main is the shape error, without a writing call', () => {
    const fx = opzet({ main: null });
    const r = draai(fx, ['repo-instellingen', '--repo', REPO]);

    expect(r.status, r.uit).toBe(1);
    eisRegels(r.stdout, VORM_MELDING, VORM_HERSTEL);
    expect(schrijvendeGhAanroepen(fx)).toStrictEqual([]);
  });

  test('nieuwe-app-script/AC-9 an HTTP 500 on commits/main is "cannot be read" with the first gh line, without a writing call', () => {
    const fx = opzet({ extra: { [`repos/${REPO}/commits/main`]: faal('gh: Server Error (HTTP 500)\nmore text') } });
    const r = draai(fx, ['repo-instellingen', '--repo', REPO]);

    expect(r.status, r.uit).toBe(1);
    eisRegels(r.stdout, 'main on GitHub cannot be read: gh: Server Error (HTTP 500)', NIET_GEZET_HERSTEL);
    expect(r.uit).not.toContain('more text');
    expect(schrijvendeGhAanroepen(fx)).toStrictEqual([]);
  });

  test('nieuwe-app-script/AC-9 an HTTP 500 on the first parent of main is also "cannot be read"', () => {
    const fx = opzet({ extra: { [`repos/${REPO}/commits/${EERSTE_OUDER}`]: faal('gh: Server Error (HTTP 500)') } });
    const r = draai(fx, ['repo-instellingen', '--repo', REPO]);

    expect(r.status, r.uit).toBe(1);
    eisRegels(r.stdout, 'main on GitHub cannot be read: gh: Server Error (HTTP 500)', NIET_GEZET_HERSTEL);
    expect(schrijvendeGhAanroepen(fx)).toStrictEqual([]);
  });

  test('nieuwe-app-script/AC-9 a --beschrijving of 351 characters gives exit code 2, the usage error and no gh call', () => {
    const fx = opzet();
    const r = draai(fx, ['repo-instellingen', '--repo', REPO, '--beschrijving', 'x'.repeat(351)]);

    expect(r.status, r.uit).toBe(2);
    expect(r.uit).toContain('✗ nieuwe-app: --beschrijving is longer than 350 characters (351)');
    expect(r.uit).toContain('Usage: node scripts/kit/nieuwe-app.mjs');
    expect(ghLog(fx)).toStrictEqual([]);
  });

  test('nieuwe-app-script/AC-9 a --beschrijving of 350 characters is set', () => {
    const fx = opzet();
    const lang = 'x'.repeat(350);
    const r = draai(fx, ['repo-instellingen', '--repo', REPO, '--beschrijving', lang]);

    expect(r.status, r.uit).toBe(0);
    const edit = schrijvendeGhAanroepen(fx).find((args) => args[1] === 'edit') ?? [];
    expect(edit).toContain(`--description=${lang}`);
  });

  test.each([
    { naam: 'without --repo', args: ['repo-instellingen'], erachter: '' },
    {
      naam: 'with an invalid --repo',
      args: ['repo-instellingen', '--repo', 'no-slash'],
      erachter: ' (no-slash)',
    },
  ])('nieuwe-app-script/AC-9 $naam gives exit code 2 and the usage error', ({ args, erachter }) => {
    const fx = opzet();
    const r = draai(fx, args);

    expect(r.status, r.uit).toBe(2);
    expect(r.uit).toContain(`✗ nieuwe-app: --repo <owner>/<slug> is missing or invalid${erachter}`);
    expect(r.uit).toContain('Usage: node scripts/kit/nieuwe-app.mjs');
    expect(ghLog(fx)).toStrictEqual([]);
  });

  test('nieuwe-app-script/AC-9 repo-instellingen exists: no "does not exist yet (build step 2)" anymore and no usage error', () => {
    const fx = opzet();
    const r = draai(fx, ['repo-instellingen', '--repo', REPO, '--controleer']);
    expect(r.status, r.uit).not.toBe(2);
    expect(r.uit).not.toContain('does not exist yet');
  });
});

describe('nieuwe-app-script/AC-5: repo-instellingen --dry-run changes nothing', () => {
  test('nieuwe-app-script/AC-5 repo-instellingen --dry-run leaves HEAD, remotes, refs/remotes and .env.local equal and does not call gh to write', () => {
    const fx = opzet();
    const envLocal = path.join(fx.repo, '.env.local');
    writeFileSync(envLocal, 'PG_PORT=54322\nAPI_PORT=8787\n');
    const voor = {
      head: git(fx.repo, 'rev-parse', 'HEAD'),
      remotes: git(fx.repo, 'remote', '-v'),
      refs: git(fx.repo, 'for-each-ref', 'refs/remotes'),
      env: readFileSync(envLocal, 'utf8'),
    };

    const r = draai(fx, ['repo-instellingen', '--repo', REPO, '--beschrijving', 'x', '--dry-run']);

    expect(r.status, r.uit).toBe(0);
    expect(r.stdout).toMatch(/^\(dry-run\) /m);
    expect({
      head: git(fx.repo, 'rev-parse', 'HEAD'),
      remotes: git(fx.repo, 'remote', '-v'),
      refs: git(fx.repo, 'for-each-ref', 'refs/remotes'),
      env: readFileSync(envLocal, 'utf8'),
    }).toStrictEqual(voor);
    const aanroepen = ghLog(fx).map((args) => args.join(' '));
    expect(
      aanroepen.filter((regel) => /-X (PUT|POST)|\bPOST\b|repo edit/.test(regel)),
      'no PUT, POST or repo edit',
    ).toStrictEqual([]);
    expect(schrijvendeGhAanroepen(fx)).toStrictEqual([]);
    expect(leesResultaat(fx.repo, 'repo-instellingen').dryRun).toBe(true);
  });

  test('nieuwe-app-script/AC-5 repo-instellingen --dry-run with another origin also refuses, without a writing gh call', () => {
    const fx = opzet({ origin: 'https://github.com/x/y.git' });
    const r = draai(fx, ['repo-instellingen', '--repo', REPO, '--dry-run']);
    expect(r.status, r.uit).toBe(1);
    expect(schrijvendeGhAanroepen(fx)).toStrictEqual([]);
  });
});

interface Code {
  code: string;
  /** The step id (the code in lower case, `-` for `_`). */
  id: string;
  melding: string;
  herstel: string;
  /** The ruleset step or the settings step is the other function, which stays ok. */
  anderId: 'ruleset' | 'instellingen';
  opzet: Opzet;
}

const RULESET_HERSTEL = `the owner runs scripts/github-ruleset.sh ${REPO} again (docs/nieuwe-app.md, 6.2)`;
const INSTELLINGEN_HERSTEL = `node scripts/kit/nieuwe-app.mjs repo-instellingen --repo ${REPO}`;
const LEES_HERSTEL = 'check gh auth status and run again; if it persists, ask the owner';

const CODES: { naam: string; c: Code }[] = [
  {
    naam: 'a ruleset list that fails with "Upgrade to GitHub Pro"',
    c: {
      code: 'RULESETS_NIET_BESCHIKBAAR',
      id: 'rulesets-niet-beschikbaar',
      melding: `GitHub gives no rulesets on ${REPO}: a private repo needs GitHub Pro or Team`,
      herstel: `the owner chooses Pro, an organisation with Team, or public; then they run scripts/github-ruleset.sh ${REPO} (docs/nieuwe-app.md, 6.2)`,
      anderId: 'instellingen',
      opzet: { extra: { [LIJST_PAD]: faal(UPGRADE) } },
    },
  },
  {
    naam: 'no ruleset main',
    c: {
      code: 'GEEN_RULESET',
      id: 'geen-ruleset',
      melding: `no ruleset main on ${REPO}`,
      herstel: `the owner runs scripts/github-ruleset.sh ${REPO} (docs/nieuwe-app.md, 6.2)`,
      anderId: 'instellingen',
      opzet: {
        wijzig: (a) => {
          a.lijst = [];
        },
      },
    },
  },
  {
    naam: 'enforcement disabled',
    c: {
      code: 'RULESET_NIET_ACTIEF',
      id: 'ruleset-niet-actief',
      melding: 'ruleset main is not active on the default branch: enforcement',
      herstel: RULESET_HERSTEL,
      anderId: 'instellingen',
      opzet: {
        wijzig: (a) => {
          a.detail['enforcement'] = 'disabled';
        },
      },
    },
  },
  {
    naam: 'a non-empty bypass_actors',
    c: {
      code: 'BYPASS',
      id: 'bypass',
      melding: 'ruleset main has a bypass: bypass_actors',
      herstel: RULESET_HERSTEL,
      anderId: 'instellingen',
      opzet: {
        wijzig: (a) => {
          a.detail['bypass_actors'] = [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' }];
        },
      },
    },
  },
  {
    naam: 'current_user_can_bypass always',
    c: {
      code: 'BYPASS',
      id: 'bypass',
      melding: 'ruleset main has a bypass: current_user_can_bypass',
      herstel: RULESET_HERSTEL,
      anderId: 'instellingen',
      opzet: {
        wijzig: (a) => {
          a.detail['current_user_can_bypass'] = 'always';
        },
      },
    },
  },
  {
    naam: 'require_code_owner_review true',
    c: {
      code: 'REGELS',
      id: 'regels',
      melding: 'rules of ruleset main differ: pull_request.require_code_owner_review',
      herstel: RULESET_HERSTEL,
      anderId: 'instellingen',
      opzet: {
        wijzig: (a) => {
          parameters(a, 'pull_request')['require_code_owner_review'] = true;
        },
      },
    },
  },
  {
    naam: 'a check list with one name fewer than requiredChecks',
    c: {
      code: 'CHECKS',
      id: 'checks',
      melding: 'required checks on main differ from requiredChecks: osv-scanner',
      herstel: RULESET_HERSTEL,
      anderId: 'instellingen',
      opzet: {
        wijzig: (a) => {
          parameters(a, 'required_status_checks')['required_status_checks'] = checkLijst(a).filter(
            (check) => check['context'] !== 'osv-scanner',
          );
        },
      },
    },
  },
  {
    naam: 'a check list with one name more than requiredChecks',
    c: {
      code: 'CHECKS',
      id: 'checks',
      melding: 'required checks on main differ from requiredChecks: extra-check',
      herstel: RULESET_HERSTEL,
      anderId: 'instellingen',
      opzet: {
        wijzig: (a) => {
          parameters(a, 'required_status_checks')['required_status_checks'] = [
            ...checkLijst(a),
            { context: 'extra-check', integration_id: 15368 },
          ];
        },
      },
    },
  },
  {
    naam: 'an unreadable rules API',
    c: {
      code: 'RULESET_ONLEESBAAR',
      id: 'ruleset-onleesbaar',
      melding: `ruleset main cannot be read: ${DETAIL_PAD}`,
      herstel: LEES_HERSTEL,
      anderId: 'instellingen',
      opzet: { extra: { [DETAIL_PAD]: faal('gh: Not Found (HTTP 404)') } },
    },
  },
  {
    naam: 'allow_rebase_merge true',
    c: {
      code: 'MERGE_METHODEN',
      id: 'merge-methoden',
      melding: 'merge settings differ: allow_rebase_merge',
      herstel: INSTELLINGEN_HERSTEL,
      anderId: 'ruleset',
      opzet: {
        wijzig: (a) => {
          a.repo['allow_rebase_merge'] = true;
        },
      },
    },
  },
  {
    naam: 'default_workflow_permissions write',
    c: {
      code: 'WORKFLOW_RECHTEN',
      id: 'workflow-rechten',
      melding: 'workflow permissions differ: default_workflow_permissions',
      herstel: INSTELLINGEN_HERSTEL,
      anderId: 'ruleset',
      opzet: {
        wijzig: (a) => {
          a.workflow['default_workflow_permissions'] = 'write';
        },
      },
    },
  },
  {
    naam: 'allowed_actions selected',
    c: {
      code: 'ACTIONS',
      id: 'actions',
      melding: 'Actions settings differ: allowed_actions',
      herstel: INSTELLINGEN_HERSTEL,
      anderId: 'ruleset',
      opzet: {
        wijzig: (a) => {
          a.actions['allowed_actions'] = 'selected';
        },
      },
    },
  },
  {
    naam: 'no sha_pinning_required',
    c: {
      code: 'SHA_PINNING_ONBEKEND',
      id: 'sha-pinning-onbekend',
      melding: 'sha_pinning_required unknown',
      herstel: 'Settings → Actions → General → Require actions to be pinned to a full-length commit SHA',
      anderId: 'ruleset',
      opzet: {
        wijzig: (a) => {
          Reflect.deleteProperty(a.actions, 'sha_pinning_required');
        },
      },
    },
  },
  {
    naam: 'a failing actions/permissions',
    c: {
      code: 'INSTELLINGEN_ONLEESBAAR',
      id: 'instellingen-onleesbaar',
      melding: `repo settings cannot be read: ${ACTIONS_PAD}`,
      herstel: LEES_HERSTEL,
      anderId: 'ruleset',
      opzet: { extra: { [ACTIONS_PAD]: faal('gh: boom (HTTP 500)') } },
    },
  },
];

describe('nieuwe-app-script/AC-10: repo-instellingen --controleer', () => {
  test.each(CODES)('nieuwe-app-script/AC-10 $naam gives $c.code with the ✗ and → line and a fout step', ({ c }) => {
    const fx = opzet(c.opzet);
    const r = draai(fx, ['repo-instellingen', '--repo', REPO, '--controleer']);

    expect(r.status, r.uit).toBe(1);
    eisRegels(r.stdout, c.melding, c.herstel);
    expect(r.stdout).toMatch(
      /^✗ nieuwe-app repo-instellingen: 1 error\(s\) → \.template\/nieuwe-app-repo-instellingen\.json$/m,
    );
    expect(r.uit).not.toContain('the owner lands it');
    expect(r.uit).not.toContain('--bypass-beheerder');
    expect(schrijvendeGhAanroepen(fx), 'no writing gh call with --controleer').toStrictEqual([]);
    expect(ghLog(fx).filter((args) => args[0] === 'repo' && args[1] === 'edit')).toHaveLength(0);

    const resultaat = leesResultaat(fx.repo, 'repo-instellingen');
    expect(resultaat.uitslag).toBe('fout');
    expect(resultaat.stappen.filter((s) => s.status === 'fout').map((s) => s.id)).toStrictEqual([c.id]);
    expect(stap(resultaat, c.id).melding).toBe(c.melding);
    expect(stap(resultaat, c.id).herstel).toBe(c.herstel);
    expect(stap(resultaat, c.anderId).status, `the step ${c.anderId} is ok: the other function found nothing`).toBe(
      'ok',
    );
  });

  test('nieuwe-app-script/AC-10 the result file is under .template/ in the git root', () => {
    const fx = opzet({ extra: { [LIJST_PAD]: faal(UPGRADE) } });
    draai(fx, ['repo-instellingen', '--repo', REPO, '--controleer'], { cwd: path.join(fx.repo, 'db', 'migrations') });
    expect(stap(leesResultaat(fx.repo, 'repo-instellingen'), 'rulesets-niet-beschikbaar').status).toBe('fout');
    expect(readdirSync(path.join(fx.repo, 'db', 'migrations'))).not.toContain('.template');
  });

  test('nieuwe-app-script/AC-10 a ruleset equal to github-ruleset.sh and settings equal to 6.2: exit code 0 with the steps ruleset and instellingen ok', () => {
    const fx = opzet();
    const r = draai(fx, ['repo-instellingen', '--repo', REPO, '--controleer']);

    expect(r.status, r.uit).toBe(0);
    expect(r.stdout).toContain('✓ ruleset main equal to scripts/github-ruleset.sh');
    expect(r.stdout).toContain('✓ repo settings equal to docs/nieuwe-app.md 6.2');
    expect(r.stdout).toMatch(
      /^nieuwe-app repo-instellingen: ok \(\d+ steps\) → \.template\/nieuwe-app-repo-instellingen\.json$/m,
    );
    const resultaat = leesResultaat(fx.repo, 'repo-instellingen');
    expect(resultaat.uitslag).toBe('ok');
    expect(stap(resultaat, 'ruleset').status).toBe('ok');
    expect(stap(resultaat, 'instellingen').status).toBe('ok');
    expect(schrijvendeGhAanroepen(fx)).toStrictEqual([]);
  });

  test('nieuwe-app-script/AC-10 also when main has more commits than the rename commit and the koppel merge: exit code 0', () => {
    const fx = opzet({ main: [1, 1] });
    const r = draai(fx, ['repo-instellingen', '--repo', REPO, '--controleer']);
    expect(r.status, r.uit).toBe(0);
    expect(r.uit).not.toContain(VORM_MELDING);
  });

  test('nieuwe-app-script/AC-10 --controleer only reads: every gh call starts with api and contains no writing flag', () => {
    const fx = opzet();
    draai(fx, ['repo-instellingen', '--repo', REPO, '--controleer']);
    const log = ghLog(fx);
    expect(log.length, 'gh was called').toBeGreaterThan(0);
    for (const args of log) {
      expect(args[0], `gh ${args.join(' ')}`).toBe('api');
      expect(args.filter((arg) => ['-X', '--method', '--input', '-f', '-F', '--field'].includes(arg))).toStrictEqual(
        [],
      );
    }
    // Both functions always run: the list, the ruleset and the three settings endpoints have been read.
    const gelezen = log.map(eindpunt);
    for (const pad of [LIJST_PAD, DETAIL_PAD, REPO_PAD, `${REPO_PAD}/actions/permissions/workflow`, ACTIONS_PAD])
      expect(gelezen, `${pad} was read`).toContain(pad);
  });

  test('nieuwe-app-script/AC-10 both functions always run: a ruleset and a settings deviation give two fout steps', () => {
    const fx = opzet({
      wijzig: (a) => {
        a.detail['enforcement'] = 'disabled';
        a.repo['allow_rebase_merge'] = true;
      },
    });
    const r = draai(fx, ['repo-instellingen', '--repo', REPO, '--controleer']);
    expect(r.status, r.uit).toBe(1);
    expect(r.stdout).toMatch(/^✗ nieuwe-app repo-instellingen: 2 error\(s\) → /m);
    const resultaat = leesResultaat(fx.repo, 'repo-instellingen');
    expect(
      resultaat.stappen
        .filter((s) => s.status === 'fout')
        .map((s) => s.id)
        .toSorted(),
    ).toStrictEqual(['merge-methoden', 'ruleset-niet-actief']);
  });

  test('nieuwe-app-script/AC-10 an org ruleset main beside the repo ruleset does not count', () => {
    const fx = opzet({
      wijzig: (a) => {
        a.lijst = [{ id: 7, name: 'main', source_type: 'Organization' }, ...a.lijst];
      },
    });
    const r = draai(fx, ['repo-instellingen', '--repo', REPO, '--controleer']);
    expect(r.status, r.uit).toBe(0);
  });

  test('nieuwe-app-script/AC-10 a private repo without Pro in stdout instead of stderr gives the same code', () => {
    const fx = opzet({ extra: { [LIJST_PAD]: { stdout: UPGRADE, stderr: '', exit: 1 } } });
    const r = draai(fx, ['repo-instellingen', '--repo', REPO, '--controleer']);
    expect(r.status, r.uit).toBe(1);
    expect(r.stdout).toContain(`✗ GitHub gives no rulesets on ${REPO}: a private repo needs GitHub Pro or Team`);
  });

  test('nieuwe-app-script/AC-10 a ruleset list that gives no JSON is RULESET_ONLEESBAAR with the list as endpoint', () => {
    const fx = opzet({ extra: { [LIJST_PAD]: tekst('no json') } });
    const r = draai(fx, ['repo-instellingen', '--repo', REPO, '--controleer']);
    expect(r.status, r.uit).toBe(1);
    eisRegels(r.stdout, `ruleset main cannot be read: ${LIJST_PAD}`, LEES_HERSTEL);
    expect(leesResultaat(fx.repo, 'repo-instellingen').uitslag).toBe('fout');
  });
});
