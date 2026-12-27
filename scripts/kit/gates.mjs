// Gate registry (framework §4, ADR 0045): the only gate table. Per script what it guards and whether it is fast
// (without a database or Docker, so in gate:fast). scripts/kit/gate-fast.mjs runs the fast gates (gate:fast);
// test/rails/gates.test.ts requires that those are exactly the fast gates in this order and that every script exists.
// Besides that the required checks (spec vereiste-checks): per name from `requiredChecks` in .claude/decisions.json the
// local command and what runs only in CI; test/rails/vereiste-checks.test.ts keeps both lists equal.

/** @typedef {{ script: string, bewaakt: string, snel: boolean }} Gate */
/** @typedef {{ check: string, lokaal: string | null, alleenCi: string | null }} VereisteCheck */

/** @type {readonly Gate[]} */
export const gates = [
  { script: 'format:check', bewaakt: 'formatting (Prettier) of all files in git', snel: true },
  {
    script: 'lint',
    bewaakt:
      'ESLint strictTypeChecked, no casts, the rails (rails/*) and the ESLint ratchet (eslint-suppressions.json)',
    snel: true,
  },
  { script: 'typecheck', bewaakt: 'TypeScript strict (framework §4), scripts/ too', snel: true },
  {
    script: 'ratchet',
    bewaakt:
      'layers and zones (dependency-cruiser) and docs (check-docs: paths, links, statuses, mirroring, claims "without a prompt" against .claude/settings.json, prescribed commands in agent instructions and docs/operations/recepten.md against the role gate, pnpm scripts in agent instructions, framework, dod, golden path and docs/operations/ against package.json) against .kit/baseline.json; strict: no suppression in eslint-suppressions.json rises against the merge-base, no conflict marker in a tracked text file, no changed changelog fragment that is already on the merge-base, no literal invisible code point in a tracked text file (invisible-chars), every pgTAP file in db/tests in the shape of R-TEST-05 and with a plan(n) that equals its assertions (pgtap-plan; a notice when they cannot be counted), every new or changed AC names its test file after Test:, and an AC the PR builds or changes has an existing Test: path without (new) that names the id (ac-toets) and a new or changed spec has every heading of its template with content or "n/a — reason" (spec-koppen); English conversion (specs english-conversion-tools and english-conversion-expand, template only), strict: .kit/rename-map.json has a valid shape (rename-map), each SHA in .git-blame-ignore-revs is full, single, commented and on main (blame-ignore-revs), docs/glossary.md has one translation per Dutch entry, a row per rename-map token and no avoid term in an added line (glossary), every Dutch parser literal of scripts/kit and rails/hooks is in .kit/parser-keywords.json for each file that holds it, and every listed literal still occurs (parser-keywords), every pair of the shared word table in rails/hooks/lib/bilingual.mjs has a glossary row and, for a tied kind, a rename-map entry in state both (bilingual-table), and no added line cites an old R-id once its prefix is in state both or new-only (old-rids); without a base (no origin/main or merge-base, scripts/kit/basis.mjs) every strict channel that compares with main is red, locally and in CI; a path in the index that is not on disk is strictly red; in the template, strict: the `## Sources` of a skill, plugins/sources.json and plugins/THIRD-PARTY-NOTICES.md name each other, with a pinned commit and an accepted licence (spec skill-size-credit); notices (never red): those of check-docs, the suppressions and untracked files',
    snel: true,
  },
  {
    script: 'check:catalogus',
    bewaakt:
      'AST index of all UI components, barrel export and reachable catalogue examples with all finite variants; no exceptions (framework §7)',
    snel: true,
  },
  {
    script: 'check:schillen',
    bewaakt:
      'every shell on ShellFrame has a shellContract suite, every layout route renders a registered shell and ShellFrame is only in a shell in src/core/web/ui or src/web/ui (spec schillen, part B)',
    snel: true,
  },
  {
    script: 'check:storage-adapters',
    bewaakt:
      'every storage adapter from defineFileStorage, also under another name, has a test file that runs fileStorageContract on that adapter (spec bestandsopslag, part A; ADR 0060 point 2)',
    snel: true,
  },
  {
    script: 'check:migrations',
    bewaakt:
      'no committed migration changed or removed against origin/main, names and versions unique (framework §10); no SQL after migrate:down and no line that only looks like it, RLS nowhere off or unforced outside the shape of R-DB-17 (spec migratiepoorten); an added migration that locks or loses data in a filled database gives a reason (spec migration-safety)',
    snel: true,
  },
  {
    script: 'check:secdef',
    bewaakt:
      "security definer in db/migrations: search_path '' (whole list, not afterwards via alter), names with a schema (also after a comma and using), owner app_definer; only the up section (AGENTS.md, framework §6, spec migratiepoorten)",
    snel: true,
  },
  {
    script: 'check:roadmap',
    bewaakt:
      'a new or changed [x] in docs/roadmap.md points to evidence (test path, check name or PR number) and a spec that the PR builds fully (AC coverage, ADR 0104) and that names a roadmap id changes docs/roadmap.md in the same PR, against origin/main (framework §8); if docs/roadmap.md has a heading ## Nu, the structure rules apply too: required headings, at most 3 open items under Nu, terug als: for parked, no dated status prose and aanleiding: for a new open item (ADR 0046)',
    snel: true,
  },
  {
    script: 'check:floor',
    bewaakt:
      'the floor list .kit/floor.json: shape, every listed test file and title still in the tree, and against the merge-base no entry or title dropped unless the PR body names it on a Floor-drop: line (strict only on a pull_request; a notice elsewhere) (spec floor-gate)',
    snel: true,
  },
  {
    script: 'check:budget',
    bewaakt:
      'the factory growth and the words of each skill against the merge-base: in the template net growth, a raised agent or a growing skill (or skill descriptions) on a pull request without a Factory-growth: line in the PR body, an unknown agent model or effort, or an unreadable side is red, in an app it only reports; product files, tests, docs (not the rulebook) and floor files do not count (spec budget-per-pr)',
    snel: true,
  },
  {
    script: 'check:language',
    bewaakt:
      'new Dutch per changed file against the merge-base: in the template a Dutch text that is new and did not move, in a file with more new than departed ones, is red on a pull request without a Dutch-kept: line in the PR body and a notice elsewhere; no base or an unreadable side is red; an app has nothing to check (spec english-part-tests-retired)',
    snel: true,
  },
  {
    script: 'check:brief',
    bewaakt:
      'every line under "Done when:" of the brief in the PR body names a test file that exists and holds a live test whose title says the line; without a PR body or a brief there is nothing to check (spec brief-gate)',
    snel: true,
  },
  { script: 'test:unit', bewaakt: 'unit tests and the fixtures of the rails (test/rails)', snel: true },
  {
    script: 'test:db',
    bewaakt:
      'integration tests (also the isolation test and check-policies) and pgTAP against a fresh database, in the runner (ADR 0044)',
    snel: false,
  },
  {
    script: 'ui:check',
    bewaakt: 'e2e with CSP on against API and Vite, in the Playwright runner (ADR 0044)',
    snel: false,
  },
  {
    script: 'check:snapshot',
    bewaakt:
      'db/schema.snapshot.sql, src/api/db/schema.ts and src/core/api/db/schema.ts equal to what the migrations produce (framework §6)',
    snel: false,
  },
];

const KOOI = 'the cage trial (node scripts/kit/kooi.mjs --proef with bubblewrap)';
const HELE_CHECK = 'the whole check (a CI job without a local command)';

/**
 * The required checks (spec vereiste-checks, decision B5: `pnpm build` stays only in CI). An agent runs `lokaal` itself;
 * what is in `alleenCi` and every check without `lokaal` it proves with `pnpm pr:verify <nr>` on the head SHA (R-CI-08).
 * @type {readonly VereisteCheck[]}
 */
export const vereisteChecks = [
  {
    check: 'gate:fast',
    lokaal: 'pnpm gate:fast',
    alleenCi: `pnpm build (tsc -b and vite build) in the part checks and ${KOOI}`,
  },
  {
    check: 'gate:slow',
    lokaal: 'pnpm gate:slow (in the runner, R-TOOL-02; without a runner: evidence via pnpm pr:verify <nr>)',
    alleenCi: null,
  },
  { check: 'secrets', lokaal: null, alleenCi: HELE_CHECK },
  { check: 'image', lokaal: null, alleenCi: HELE_CHECK },
  { check: 'check:new-resource', lokaal: 'pnpm check:new-resource', alleenCi: KOOI },
  { check: 'check-core', lokaal: null, alleenCi: HELE_CHECK },
  { check: 'codeql (javascript-typescript)', lokaal: null, alleenCi: HELE_CHECK },
  { check: 'codeql (actions)', lokaal: null, alleenCi: HELE_CHECK },
  { check: 'osv-scanner', lokaal: null, alleenCi: HELE_CHECK },
];

export const BEWIJS = 'pnpm pr:verify <nr> on the head SHA (R-CI-08)';

/** The text line of a required check in `feiten.mjs gates` (spec vereiste-checks, Hergebruik en UX). @param {VereisteCheck} rij */
export function vereisteRegel({ check, lokaal, alleenCi }) {
  if (lokaal === null) return `required ${check} · CI only · evidence: ${BEWIJS}`;
  if (alleenCi === null) return `required ${check} · local: ${lokaal}`;
  return `required ${check} · local: ${lokaal} · only in CI: ${alleenCi}; evidence: ${BEWIJS}`;
}
