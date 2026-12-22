import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

// templateregime/AC-2 (docs/specs/templateregime.md, ADR 0089 point 2): scripts/github-ruleset.sh demands review by a
// code owner with zero required approvals, dismisses an approval on a new push, demands no up-to-date branch and
// demands exactly `requiredChecks`. Without `--bypass-beheerder` `bypass_actors` is empty; with the option there is
// exactly one actor: the admin role (RepositoryRole 5, bypass_mode pull_request), never an App (Integration).
// Same shape as test/scripts/github-ruleset.test.ts: `gh` is a stub that keeps the payload of `--input -`; nothing goes
// to GitHub.
const ROOT = path.join(import.meta.dirname, '../..');
const SCRIPT = path.join(ROOT, 'scripts/github-ruleset.sh');
const GITHUB_ACTIONS = 15368;
const dirs: string[] = [];

type Uitvoer = { status: number | null; stdout: string; stderr: string; aanroepen: string[]; payload: unknown };

// CHANGED (templateregime/AC-3, ADR 0089 point 3): the stub also knows `gh api repos/<repo>/codeowners/errors`, the
// endpoint the script requests after setting the ruleset. CODEOWNERS_MODE: empty (`{"errors":[]}`), fouten (an Unknown
// owner), mislukt (the call fails with exit 1) or rommel (output that is not JSON).
const GH = `
echo "gh $*" >> "$STUB_DIR/log"
if [[ " $* " == *"/codeowners/errors"* ]]; then
  case "$CODEOWNERS_MODE" in
    fouten) echo '{"errors":[{"kind":"Unknown owner","path":".github/CODEOWNERS","line":5}]}' ;;
    mislukt) echo 'gh: Not Found (HTTP 404)' >&2; exit 1 ;;
    rommel) echo 'dit is geen json' ;;
    *) echo '{"errors":[]}' ;;
  esac
  exit 0
fi
if [[ " $* " == *" --input - "* ]]; then cat > "$STUB_DIR/payload.json"; echo '{"id":42}'; exit 0; fi
if [[ "$GH_MODE" == bestaat ]]; then echo 42; fi
`;

type Opties = { codeowners?: string; register?: string | null };

// `register`: the content of a temporary .claude/decisions.json (null: the file is missing). The script reads it
// relative to itself (`$(dirname "${BASH_SOURCE[0]}")/../.claude/decisions.json`), so it then runs as a copy in
// <dir>/scripts/.
function run(args: string[], mode = '', opties: Opties = {}): Uitvoer {
  const dir = mkdtempSync(path.join(tmpdir(), 'github-ruleset-regime-'));
  dirs.push(dir);
  writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env bash\n${GH}`);
  chmodSync(path.join(dir, 'gh'), 0o755);
  writeFileSync(path.join(dir, 'log'), '');
  let script = SCRIPT;
  if (opties.register !== undefined) {
    script = path.join(dir, 'scripts/github-ruleset.sh');
    mkdirSync(path.join(dir, 'scripts'));
    mkdirSync(path.join(dir, '.claude'));
    copyFileSync(SCRIPT, script);
    if (opties.register !== null) writeFileSync(path.join(dir, '.claude/decisions.json'), opties.register);
  }
  const result = spawnSync('bash', [script, ...args], {
    encoding: 'utf8',
    env: {
      HOME: dir,
      PATH: `${dir}:/usr/bin:/bin`,
      STUB_DIR: dir,
      GH_MODE: mode,
      CODEOWNERS_MODE: opties.codeowners ?? '',
    },
  });
  let payload: unknown;
  try {
    payload = JSON.parse(readFileSync(path.join(dir, 'payload.json'), 'utf8'));
  } catch {
    payload = null;
  }
  const aanroepen = readFileSync(path.join(dir, 'log'), 'utf8').split('\n').filter(Boolean);
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, aanroepen, payload };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function veld(value: unknown, sleutel: string): unknown {
  return isRecord(value) ? value[sleutel] : undefined;
}

function regelParameters(payload: unknown, type: string): unknown {
  const regels = veld(payload, 'rules');
  const regel: unknown = Array.isArray(regels)
    ? regels.find((kandidaat) => veld(kandidaat, 'type') === type)
    : undefined;
  return veld(regel, 'parameters');
}

function checks(payload: unknown): { context: string; integration_id: unknown }[] {
  const lijst = veld(regelParameters(payload, 'required_status_checks'), 'required_status_checks');
  if (!Array.isArray(lijst)) return [];
  return lijst.map((check) => ({
    context: String(veld(check, 'context')),
    integration_id: veld(check, 'integration_id'),
  }));
}

function requiredChecks(): string[] {
  const register: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/decisions.json'), 'utf8'));
  const lijst = veld(register, 'requiredChecks');
  return Array.isArray(lijst) ? lijst.map(String) : [];
}

// CHANGED (agent-samenvoegen AC-5, ADR 0093; owner approval via that spec, R-TEST-02): `require_code_owner_review` is
// `false`, `bypass_actors` is always empty, the option `--bypass-beheerder` no longer exists and the check for errors
// in CODEOWNERS after setting the ruleset is dropped. The other rules of the payload stay the same.
describe('templateregime/AC-2 the review rules of the ruleset', () => {
  test('agent-samenvoegen/AC-5 templateregime/AC-2 the ruleset demands no review by a code owner: require_code_owner_review false, zero approvals, no up-to-date branch, empty bypass_actors', () => {
    const { status, payload } = run(['eigenaar/app']);

    expect(status).toBe(0);
    expect(regelParameters(payload, 'pull_request')).toMatchObject({
      require_code_owner_review: false,
      required_approving_review_count: 0,
      dismiss_stale_reviews_on_push: true,
      require_last_push_approval: false,
      // CHANGED (spec github-route/AC-14, ADR 0120, R-TEST-02; AC-tekst klopt): `pnpm pr:merge` checks the threads itself.
      required_review_thread_resolution: false,
      allowed_merge_methods: ['merge', 'squash'],
    });
    expect(regelParameters(payload, 'required_status_checks')).toMatchObject({
      strict_required_status_checks_policy: false,
    });
    expect(veld(payload, 'bypass_actors')).toStrictEqual([]);
  });

  test('templateregime/AC-2 the mandatory checks are exactly requiredChecks, all from GitHub Actions', () => {
    const { status, payload } = run(['eigenaar/app']);

    expect(status).toBe(0);
    // CHANGED (templateregime AC-7, ADR 0089 point 5): `document-status` is no longer a mandatory check.
    // CHANGED (spec leerpunt-bewijs-weg, owner decision 2026-12-22): without `leerpunt-bewijs`.
    expect(requiredChecks()).toEqual(expect.arrayContaining(['check-core', 'codeql (javascript-typescript)']));
    expect(requiredChecks()).not.toContain('document-status');
    expect(checks(payload).toSorted((a, b) => a.context.localeCompare(b.context))).toStrictEqual(
      requiredChecks()
        .toSorted((a, b) => a.localeCompare(b))
        .map((context) => ({ context, integration_id: GITHUB_ACTIONS })),
    );
    // Together with the review rule, so that this test is only green when the whole pull_request rule is correct.
    expect(veld(regelParameters(payload, 'pull_request'), 'require_code_owner_review')).toBe(false);
  });
});

// CHANGED (agent-samenvoegen AC-5, ADR 0093): the option `--bypass-beheerder` no longer exists; the four cases about
// the admin bypass are converted to what holds now: exit 2 with the usage line, and always an empty `bypass_actors`.
describe('templateregime/AC-2 the admin bypass', () => {
  const GEBRUIK = 'Usage: scripts/github-ruleset.sh <owner>/<repo> [--zonder-codeql]';

  test('agent-samenvoegen/AC-5 templateregime/AC-2 with --bypass-beheerder: exit 2 with the usage line, without the option, and no call of gh', () => {
    const { status, stderr, aanroepen, payload } = run(['eigenaar/app', '--bypass-beheerder']);

    expect(status).toBe(2);
    expect(stderr).toContain(GEBRUIK);
    expect(stderr).not.toContain('bypass-beheerder');
    expect(aanroepen).toStrictEqual([]);
    expect(payload).toBeNull();
  });

  test('agent-samenvoegen/AC-5 templateregime/AC-2 the payload has an empty bypass_actors and never contains an App, also with --zonder-codeql', () => {
    for (const args of [['eigenaar/app'], ['eigenaar/app', '--zonder-codeql']]) {
      const { status, payload } = run(args);

      expect(status).toBe(0);
      expect(veld(payload, 'bypass_actors')).toStrictEqual([]);
      expect(JSON.stringify(payload)).not.toContain('Integration');
      expect(JSON.stringify(payload)).not.toContain('RepositoryRole');
    }
  });

  test('agent-samenvoegen/AC-5 templateregime/AC-2 --bypass-beheerder also gives exit 2 with an existing ruleset and combined with --zonder-codeql, in both orders', () => {
    const uitvoeren = [
      run(['eigenaar/app', '--bypass-beheerder'], 'bestaat'),
      run(['eigenaar/app', '--zonder-codeql', '--bypass-beheerder']),
      run(['eigenaar/app', '--bypass-beheerder', '--zonder-codeql']),
    ];

    for (const uitvoer of uitvoeren) {
      expect(uitvoer.status).toBe(2);
      expect(uitvoer.stderr).toContain(GEBRUIK);
      expect(uitvoer.aanroepen).toStrictEqual([]);
    }
  });

  test('agent-samenvoegen/AC-5 templateregime/AC-2 --zonder-codeql leaves bypass_actors empty, sets no code owner review and keeps the other rules', () => {
    const { status, payload } = run(['eigenaar/app', '--zonder-codeql']);

    expect(status).toBe(0);
    expect(veld(payload, 'bypass_actors')).toStrictEqual([]);
    expect(veld(regelParameters(payload, 'pull_request'), 'require_code_owner_review')).toBe(false);
    expect(regelParameters(payload, 'pull_request')).toMatchObject({
      required_approving_review_count: 0,
      dismiss_stale_reviews_on_push: true,
      allowed_merge_methods: ['merge', 'squash'],
    });
  });
});

// New (templateregime/AC-2, ADR 0089 point 2): the stop paths of reading `requiredChecks`. The script reads
// .claude/decisions.json and stops, without writing anything to GitHub, if the list cannot be read or is not usable.
describe('templateregime/AC-2 the script stops at an unusable requiredChecks', () => {
  const schrijft = (aanroepen: string[]) => aanroepen.filter((aanroep) => /-X (POST|PUT)/.test(aanroep));

  const GEVALLEN: [string, string | null, RegExp][] = [
    ['no JSON', '{ this is not json', /requiredChecks is missing/],
    ['the file is missing', null, /not readable/],
    ['without requiredChecks', JSON.stringify({ version: 1 }), /requiredChecks is missing/],
    ['an empty list', JSON.stringify({ requiredChecks: [] }), /requiredChecks .* is empty/],
    ['a check name with a quote', JSON.stringify({ requiredChecks: ['gate"fast'] }), /unexpected check name/],
    ['a check name with a line ending', JSON.stringify({ requiredChecks: ['gate\nfast'] }), /unexpected check name/],
    // A literal line ending in the file text (no JSON escape): `tr` turns it into a space, which is not allowed in a
    // check name.
    ['a check name with a literal line ending', '{ "requiredChecks": ["gate\nfast"] }', /unexpected check name/],
  ];

  test.each(GEVALLEN)('templateregime/AC-2 %s: exit code not 0 and no POST or PUT', (_naam, register, melding) => {
    const { status, stderr, aanroepen } = run(['eigenaar/app'], '', { register });

    expect(status).not.toBe(0);
    expect(stderr).toMatch(melding);
    expect(schrijft(aanroepen)).toStrictEqual([]);
  });
});

// CHANGED (agent-samenvoegen AC-5, ADR 0093; owner approval via that spec, R-TEST-02): the check for errors in
// CODEOWNERS after setting the ruleset (templateregime AC-3, ADR 0089 point 3) is dropped. The stub still answers with
// errors, a failed call or garbage: the script no longer requests `codeowners/errors` and so does not end red either.
describe('templateregime/AC-3 the script no longer checks CODEOWNERS at GitHub', () => {
  const codeownersAanroepen = (aanroepen: string[]) =>
    aanroepen.filter((aanroep) => aanroep.includes('/codeowners/errors'));

  test('agent-samenvoegen/AC-5 templateregime/AC-3 an empty errors list: exit 0, no call of codeowners/errors and no message about CODEOWNERS', () => {
    const { status, stdout, stderr, aanroepen } = run(['eigenaar/app']);

    expect(status).toBe(0);
    expect(aanroepen.filter((aanroep) => aanroep.includes('-X '))).toStrictEqual([
      'gh api -X POST repos/eigenaar/app/rulesets --input -',
    ]);
    expect(codeownersAanroepen(aanroepen)).toStrictEqual([]);
    expect(`${stdout}\n${stderr}`).not.toContain('CODEOWNERS');
  });

  test('agent-samenvoegen/AC-5 templateregime/AC-3 the last call sets the ruleset, with an existing ruleset the PUT', () => {
    const nieuw = run(['eigenaar/app']);
    const bijgewerkt = run(['eigenaar/app'], 'bestaat');

    expect(nieuw.aanroepen.at(-1)).toBe('gh api -X POST repos/eigenaar/app/rulesets --input -');
    expect(bijgewerkt.aanroepen.at(-1)).toBe('gh api -X PUT repos/eigenaar/app/rulesets/42 --input -');
  });

  test.each([
    ['errors not empty (Unknown owner)', 'fouten'],
    ['the call itself fails', 'mislukt'],
    ['the output is not JSON', 'rommel'],
  ])('agent-samenvoegen/AC-5 templateregime/AC-3 %s: exit 0 and no call of codeowners/errors', (_naam, modus) => {
    const { status, stdout, stderr, aanroepen } = run(['eigenaar/app'], '', { codeowners: modus });

    expect(codeownersAanroepen(aanroepen)).toStrictEqual([]);
    expect(status).toBe(0);
    expect(`${stdout}\n${stderr}`).not.toContain('CODEOWNERS');
  });
});
