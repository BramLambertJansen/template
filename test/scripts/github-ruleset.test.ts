import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';
import { runRulesetScript as run, requiredChecks, cleanGhStubUp } from './helpers/gh-stub.ts';

// scripts/github-ruleset.sh (docs/app-reference.md, "Ruleset and repo settings"): the ruleset `main` of a repo, with `gh` as a stub.
// The stub logs every call and keeps the payload; nothing goes to GitHub.
const ROOT = path.join(import.meta.dirname, '../..');
const WORKFLOWS = path.join(ROOT, '.github/workflows');
// `diff-guard` was never a mandatory check; the job no longer exists (ADR 0089 point 5), the mention is a leftover.
// `check-core` (ADR 0040 point 17) is mandatory in the app ruleset.
// CHANGED (templateregime AC-7, ADR 0089 point 5): `document-status` no longer exists as a job and is not in the
// ruleset.
// `agent-merge` (ADR 0069): if mandatory it would block every critical PR for the owner as well.
// CHANGED (ADR 0073, build PR 2): the job `check:app-init` no longer exists, so it is not in this list either.
// leerpunt-check (lesson.yml, ADR 0078 point 3) runs on issues, not on a PR: never a mandatory check.
// CHANGED (spec dependency-achterstand): dependency-achterstand runs weekly on main, not on a PR: never mandatory.
// CHANGED (spec toolchain-bewaking): toolchain runs weekly on main, not on a PR: never mandatory.
// CHANGED (early-tests/AC-9): the early job runs next to the required checks and is deliberately not one.
const NOT_MANDATORY = [
  'diff-guard',
  'agent-merge',
  'leerpunt-check',
  'dependency-achterstand',
  'toolchain',
  // CHANGED (spec skill-upstream): upstream runs weekly on main, not on a PR: never mandatory.
  'upstream',
  'early-tests (${{ matrix.part }})',
  // CHANGED (docs-lane/AC-7): the classifier is not a required check; the summary jobs turn red when it fails.
  'docs-lane',
];
// The matrix shards of a mandatory check with a summarising job are deliberately not a mandatory check; the summarising
// job is. CHANGED (ADR 0076, ci-in-delen/AC-8): no longer only gate:slow, also gate:fast and check:new-resource
// (AC text holds).
// Exactly these names: another new matrix name stays literal and makes the test fail.
const PART_NAMES = [
  'gate:fast (${{ matrix.deel }})',
  'gate:slow (${{ matrix.deel }})',
  'check:new-resource (${{ matrix.deel }})',
  // CHANGED (docs-lane/AC-7): the build is the part of the required check `image`.
  'image (build)',
];
const GITHUB_ACTIONS = 15368;
// CHANGED (spec leerpunt-bewijs-weg, owner decision 2026-12-22): without `leerpunt-bewijs`.
const STATEMENT_ON = [
  'gate:fast',
  'gate:slow',
  'secrets',
  'image',
  'check:new-resource',
  'check-core',
  'codeql (actions)',
  'codeql (javascript-typescript)',
  'osv-scanner',
];
const CODEQL = ['codeql (actions)', 'codeql (javascript-typescript)'];
const LINES = ['deletion', 'non_fast_forward', 'pull_request', 'required_status_checks'];
// CHANGED (spec nieuwe-app-script, build step 2, R-TEST-02): the gh stub, `run` and `requiredChecks` are now in the
// shared helper test/scripts/helpers/gh-stub.ts (also for ruleset-check.test.ts and
// ruleset-check-cli.test.ts); behaviour unchanged.
afterEach(cleanGhStubUp);

// Job names as they appear on a PR: `name:` at job level, with the matrix of codeql written out.
function checksFromWorkflows(): string[] {
  const names: string[] = [];
  for (const file of readdirSync(WORKFLOWS)) {
    if (!file.endsWith('.yml')) continue;
    const source = readFileSync(path.join(WORKFLOWS, file), 'utf8');
    const matrix = /language: \[([^\]]+)\]/.exec(source)?.[1] ?? '';
    const languages = matrix === '' ? [] : matrix.split(', ');
    for (const [, name = ''] of source.matchAll(/^ {4}name: (.+)$/gm)) {
      if (PART_NAMES.includes(name)) continue;
      if (!name.includes('${{ matrix.language }}')) {
        names.push(name);
        continue;
      }
      for (const language of languages) names.push(name.replace('${{ matrix.language }}', language));
    }
  }
  return names.filter((name) => !NOT_MANDATORY.includes(name)).toSorted();
}

type Check = { context: string; integration_id: number };
type Line = { type: string; parameters?: Record<string, unknown> };

function isLine(value: unknown): value is Line {
  return typeof value === 'object' && value !== null && 'type' in value;
}

function isCheck(value: unknown): value is Check {
  return typeof value === 'object' && value !== null && 'context' in value;
}

function lines(payload: unknown): Line[] {
  if (typeof payload !== 'object' || payload === null || !('rules' in payload) || !Array.isArray(payload.rules)) {
    throw new Error('payload without rules');
  }
  return payload.rules.filter(isLine);
}

function checks(payload: unknown): Check[] {
  const line = lines(payload).find((candidate) => candidate.type === 'required_status_checks');
  const list = line?.parameters?.['required_status_checks'];
  if (!Array.isArray(list)) return [];
  return list.filter(isCheck);
}

// What the payload lacks compared to the expected checks (empty = complete, all from GitHub Actions).
function missing(payload: unknown, expected: string[]): string[] {
  const fromActions = checks(payload).filter((check) => check.integration_id === GITHUB_ACTIONS);
  const present = new Set(fromActions.map((check) => check.context));
  return expected.filter((name) => !present.has(name));
}

describe('check names', () => {
  test('the workflows deliver exactly the checks from the assignment', () => {
    expect(checksFromWorkflows()).toStrictEqual(STATEMENT_ON.toSorted());
  });

  // CHANGED (old-app-route-removed/AC-12, ADR 0133): was "the setup playbook names exactly the mandatory checks from the
  // ruleset payload", read from the page of the old route; the list moved to docs/app-reference.md.
  test('old-app-route-removed/AC-12 docs/app-reference.md names exactly the required checks of the ruleset payload', () => {
    const { status, payload } = run(['eigenaar/app']);
    const page = readFileSync(path.join(ROOT, 'docs/app-reference.md'), 'utf8');
    const rulesetSection = page.split(/^## Ruleset and repo settings$/m)[1]?.split(/^## /m)[0] ?? '';
    const list = /\((`[^`]+`(?:,\s*`[^`]+`)*), all from GitHub Actions\)/.exec(rulesetSection)?.[1] ?? '';
    const documented = [...list.matchAll(/`([^`]+)`/g)].map(([, name = '']) => name);

    expect(status).toBe(0);
    expect(documented.toSorted()).toStrictEqual(
      checks(payload)
        .map((check) => check.context)
        .toSorted(),
    );
  });

  // CHANGED (templateregime AC-7, ADR 0089 point 5): was "de ruleset eist document-status"; the job is gone.
  test('templateregime/AC-7 the ruleset no longer demands document-status and stays in step with the workflows', () => {
    const { status, payload } = run(['eigenaar/app']);

    expect(status).toBe(0);
    expect(checksFromWorkflows()).not.toContain('document-status');
    expect(checks(payload).map((check) => check.context)).not.toContain('document-status');
    expect(missing(payload, checksFromWorkflows())).toStrictEqual([]);
  });

  test('the check catches a payload with a missing check', () => {
    const { payload } = run(['eigenaar/app']);
    const withoutOsv = checks(payload).filter((check) => check.context !== 'osv-scanner');
    const broken = { rules: [{ type: 'required_status_checks', parameters: { required_status_checks: withoutOsv } }] };

    expect(missing(broken, checksFromWorkflows())).toStrictEqual(['osv-scanner']);
  });
});

describe('samenhang-checks-rollen/AC-1: requiredChecks is the only list', () => {
  test('samenhang-checks-rollen/AC-1 requiredChecks contains check-core', () => {
    expect(requiredChecks()).toContain('check-core');
  });

  test('samenhang-checks-rollen/AC-1 the ruleset sets exactly requiredChecks', () => {
    const { status, payload } = run(['eigenaar/app']);
    expect(status).toBe(0);
    expect(
      checks(payload)
        .map((check) => check.context)
        .toSorted(),
    ).toStrictEqual(requiredChecks().toSorted());
  });

  test('samenhang-checks-rollen/AC-1 with --zonder-codeql exactly requiredChecks without CodeQL', () => {
    const { payload } = run(['eigenaar/app', '--zonder-codeql']);
    expect(
      checks(payload)
        .map((check) => check.context)
        .toSorted(),
    ).toStrictEqual(
      requiredChecks()
        .filter((name) => !CODEQL.includes(name))
        .toSorted(),
    );
  });

  test('samenhang-checks-rollen/AC-1 every workflow job is in requiredChecks or deliberately not mandatory, and vice versa', () => {
    expect(checksFromWorkflows()).toStrictEqual(requiredChecks().toSorted());
  });

  test('ci-in-delen/AC-8 every matrix shard belongs to a mandatory check with a summarizing job', () => {
    const ci = readFileSync(path.join(WORKFLOWS, 'ci.yml'), 'utf8');
    for (const part of PART_NAMES) {
      const check = part.slice(0, part.indexOf(' ('));
      expect(requiredChecks()).toContain(check);
      expect(ci).toContain(`    name: ${part}\n`);
      expect(ci).toContain(`    name: ${check}\n`);
    }
  });
});

describe('scripts/github-ruleset.sh', () => {
  test('new ruleset: POST with the rules from framework §10 and all checks from GitHub Actions', () => {
    const { status, calls, payload } = run(['eigenaar/app']);
    const pullRequest = lines(payload).find((line) => line.type === 'pull_request');

    expect(status).toBe(0);
    // CHANGED (templateregime, ADR 0089 point 3): the POST is no longer the last call (codeowners/errors follows it);
    // there is exactly one writing call.
    expect(calls.filter((call) => call.includes('-X '))).toStrictEqual([
      'gh api -X POST repos/eigenaar/app/rulesets --input -',
    ]);
    expect(missing(payload, checksFromWorkflows())).toStrictEqual([]);
    expect(checks(payload)).toHaveLength(checksFromWorkflows().length);
    expect(payload).toMatchObject({
      name: 'main',
      target: 'branch',
      enforcement: 'active',
      bypass_actors: [],
      conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
    });
    expect(lines(payload).map((line) => line.type)).toStrictEqual(LINES);
    expect(pullRequest?.parameters).toMatchObject({
      required_approving_review_count: 0,
      // CHANGED (spec github-route/AC-14, ADR 0120, R-TEST-02; AC-tekst klopt): `pnpm pr:merge` checks the threads itself.
      required_review_thread_resolution: false,
      allowed_merge_methods: ['merge', 'squash'],
    });
  });

  test('existing ruleset `main`: PUT on the same id (running again is safe)', () => {
    const { status, calls } = run(['eigenaar/app'], 'bestaat');

    expect(status).toBe(0);
    // CHANGED (templateregime, ADR 0089 point 3): the PUT is no longer the last call (codeowners/errors follows it);
    // there is exactly one writing call.
    expect(calls.filter((call) => call.includes('-X '))).toStrictEqual([
      'gh api -X PUT repos/eigenaar/app/rulesets/42 --input -',
    ]);
  });

  test('--zonder-codeql: only the two CodeQL checks drop out', () => {
    const { status, payload, stderr } = run(['eigenaar/app', '--zonder-codeql']);

    expect(status).toBe(0);
    expect(missing(payload, checksFromWorkflows())).toStrictEqual(CODEQL);
    expect(checks(payload)).toHaveLength(checksFromWorkflows().length - CODEQL.length);
    expect(stderr).toContain('not codeql.yml or the required checks of pr:verify');
    expect(stderr).toContain('do not finish the setup');
  });

  test('private repo without Pro/Team: clear message, no visibility changed', () => {
    const { status, stderr, calls } = run(['eigenaar/app'], 'upgrade');

    expect(status).not.toBe(0);
    expect(stderr).toContain('GitHub Pro');
    expect(stderr).toContain('visibility');
    expect(calls.some((line) => /visibility|repo edit/.test(line))).toBe(false);
  });

  test('without or with an invalid repo: usage message, no call of gh', () => {
    for (const args of [[], ['no-slash'], ['eigenaar/app', '--unknown']]) {
      const { status, stderr, calls } = run(args);

      expect([status, stderr.includes('Usage:'), calls]).toStrictEqual([2, true, []]);
    }
  });
});

describe('vereiste-checks/AC-5: the runner is in R-CI-01 and in every workflow', () => {
  const RUNNER = 'ubuntu-26.04';

  function runners(source: string): string[] {
    return [...source.matchAll(/^\s*runs-on:\s*(\S+)\s*$/gm)].map(([, name = '']) => name);
  }

  function lineRCI01(): string {
    const framework = readFileSync(path.join(ROOT, 'docs/framework.md'), 'utf8');
    return framework.split('\n').find((line) => line.startsWith('- **R-CI-01**')) ?? '';
  }

  test('vereiste-checks/AC-5 R-CI-01 names the runner ubuntu-26.04 and no other Ubuntu version', () => {
    const line = lineRCI01();
    expect(line).toContain(`runner \`${RUNNER}\``);
    expectAbsent(line, /ubuntu-(?!26\.04)\d/, {
      recognizes: ['ubuntu-24.04', 'ubuntu-22.04'],
      allows: ['ubuntu-26.04'],
    });
  });

  test('vereiste-checks/AC-5 every runs-on in .github/workflows/*.yml is exactly ubuntu-26.04', () => {
    const files = readdirSync(WORKFLOWS).filter((file) => file.endsWith('.yml'));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const found = runners(readFileSync(path.join(WORKFLOWS, file), 'utf8'));
      expect(found.length, file).toBeGreaterThan(0);
      expect(new Set(found), file).toStrictEqual(new Set([RUNNER]));
    }
  });

  test('vereiste-checks/AC-5 the check catches another or a missing runner', () => {
    expect(runners('jobs:\n  a:\n    runs-on: ubuntu-24.04\n  b:\n    runs-on: ubuntu-latest\n')).toStrictEqual([
      'ubuntu-24.04',
      'ubuntu-latest',
    ]);
    expect(runners('jobs:\n  a:\n    runs-on: ${{ matrix.os }}\n')).not.toContain(RUNNER);
    expect(runners('name: x\n')).toStrictEqual([]);
  });
});
