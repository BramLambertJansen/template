// Gate registry (framework §4, ADR 0045): the only gate table. Per script what it guards and whether it is fast
// (without a database or Docker, so in gate:fast). scripts/kit/gate-fast.mjs runs the fast gates (gate:fast);
// test/rails/gates.test.ts requires that those are exactly the fast gates in this order and that every script exists.
// Besides that the required checks (spec vereiste-checks): per name from `requiredChecks` in .claude/decisions.json the
// local command and what runs only in CI; test/rails/vereiste-checks.test.ts keeps both lists equal.

/** @typedef {{ script: string, bewaakt: string, snel: boolean }} Gate */
/** @typedef {{ check: string, lokaal: string | null, alleenCi: string | null }} VereisteCheck */

/** @type {readonly Gate[]} */
export const gates = [
  { script: 'format:check', bewaakt: 'opmaak (Prettier) van alle bestanden in git', snel: true },
  {
    script: 'lint',
    bewaakt: 'ESLint strictTypeChecked, geen casts, de rails (rails/*) en de ESLint-ratchet (eslint-suppressions.json)',
    snel: true,
  },
  { script: 'typecheck', bewaakt: 'TypeScript streng (framework §4), ook scripts/', snel: true },
  {
    script: 'ratchet',
    bewaakt:
      'lagen en zones (dependency-cruiser) en docs (check-docs: paden, links, statussen, spiegeling, claims "zonder prompt" tegen .claude/settings.json, voorgeschreven commando\'s in agentinstructies en docs/operations/recepten.md tegen het rolhek, pnpm-scripts in agentinstructies, framework, dod, gouden pad en docs/operations/ tegen package.json) tegen .kit/baseline.json; strikt: geen onderdrukking in eslint-suppressions.json stijgt tegenover de merge-base, geen conflictmarker in een getrackt tekstbestand, geen gewijzigd changelogfragment dat al op de merge-base staat, elk pgTAP-bestand in db/tests in de vorm van R-TEST-05, elke nieuwe of gewijzigde AC noemt zijn testbestand achter Toets:, en een AC die de PR bouwt of wijzigt heeft een bestaand Toets:-pad zonder (nieuw) dat het id noemt (ac-toets), een nieuwe of gewijzigde spec heeft elke kop van haar sjabloon met inhoud of "n.v.t. — reden" (spec-koppen) en .kit/schaduw.json heeft de vorm uit ADR 0106 zonder verlopen einddatum of skippende uitvoerder (schaduw-register, schaduw-termijn); English conversion (specs english-conversion-tools and english-conversion-expand, template only), strict: .kit/rename-map.json has a valid shape (rename-map), each SHA in .git-blame-ignore-revs is full, single, commented and on main (blame-ignore-revs), docs/glossary.md has one translation per Dutch entry, a row per rename-map token and no avoid term in an added line (glossary), every Dutch parser literal of scripts/kit and rails/hooks is in .kit/parser-keywords.json for each file that holds it, and every listed literal still occurs (parser-keywords), every pair of the shared word table in rails/hooks/lib/bilingual.mjs has a glossary row and, for a tied kind, a rename-map entry in state both (bilingual-table), and no added line cites an old R-id once its prefix is in state both or new-only (old-rids); in shadow: Dutch text units per directory do not rise against the merge-base (check-language); zonder basis (geen origin/main of merge-base, scripts/kit/basis.mjs) is elk strikt kanaal dat met main vergelijkt rood, lokaal en in CI; een pad in de index dat niet op schijf staat is strikt rood; meldingen (nooit rood): onder meer "loopt af" en treffers van controles in schaduw (schaduw-termijn, schaduw)',
    snel: true,
  },
  {
    script: 'check:catalogus',
    bewaakt:
      'AST-index van alle UI-componenten, barrel-export en bereikbare catalogusvoorbeelden met alle eindige varianten; geen uitzonderingen (framework §7)',
    snel: true,
  },
  {
    script: 'check:schillen',
    bewaakt:
      'elke schil op ShellFrame heeft een shellContract-suite, elke layoutroute rendert een geregistreerde schil en ShellFrame staat alleen in een schil in src/core/web/ui of src/web/ui (spec schillen, deel B)',
    snel: true,
  },
  {
    script: 'check:storage-adapters',
    bewaakt:
      'elke opslagadapter uit defineFileStorage, ook onder een andere naam, heeft een testbestand dat fileStorageContract op die adapter draait (spec bestandsopslag, deel A; ADR 0060 punt 2)',
    snel: true,
  },
  {
    script: 'check:migrations',
    bewaakt:
      'geen gecommitte migratie gewijzigd of verwijderd t.o.v. origin/main, namen en versies uniek (framework §10); geen SQL na migrate:down, RLS nergens uit of ongeforceerd buiten de vorm van R-DB-17 (spec migratiepoorten)',
    snel: true,
  },
  {
    script: 'check:secdef',
    bewaakt:
      "security definer in db/migrations: search_path '' (hele lijst, niet achteraf via alter), namen met schema (ook na komma en using), eigenaar app_definer; alleen de up-sectie (AGENTS.md, framework §6, spec migratiepoorten)",
    snel: true,
  },
  {
    script: 'check:roadmap',
    bewaakt:
      'een nieuw of gewijzigd [x] in docs/roadmap.md verwijst naar bewijs (testpad, checknaam of PR-nummer) en een spec die in de PR volledig gebouwd wordt (AC-dekking, ADR 0104) en een roadmap-id noemt wijzigt docs/roadmap.md in dezelfde PR, t.o.v. origin/main (framework §8); heeft docs/roadmap.md een kop ## Nu, dan gelden ook de structuurregels: vereiste koppen, hooguit 3 open items onder Nu, terug als: bij geparkeerd, geen gedateerd statusproza en aanleiding: bij een nieuw open item (ADR 0046)',
    snel: true,
  },
  { script: 'test:unit', bewaakt: 'unit-tests en de fixtures van de rails (test/rails)', snel: true },
  {
    script: 'test:db',
    bewaakt:
      'integratietests (ook de isolatietest en check-policies) en pgTAP tegen een verse database, in de runner (ADR 0044)',
    snel: false,
  },
  { script: 'ui:check', bewaakt: 'e2e met CSP aan tegen API en Vite, in de Playwright-runner (ADR 0044)', snel: false },
  {
    script: 'check:snapshot',
    bewaakt: 'db/schema.snapshot.sql en src/api/db/schema.ts gelijk aan wat de migraties opleveren (framework §6)',
    snel: false,
  },
];

const KOOI = 'de kooi-proef (node scripts/kit/kooi.mjs --proef met bubblewrap)';
const HELE_CHECK = 'de hele check (een CI-job zonder lokaal commando)';

/**
 * The required checks (spec vereiste-checks, decision B5: `pnpm build` stays only in CI). An agent runs `lokaal` itself;
 * what is in `alleenCi` and every check without `lokaal` it proves with `pnpm pr:verify <nr>` on the head SHA (R-CI-08).
 * @type {readonly VereisteCheck[]}
 */
export const vereisteChecks = [
  {
    check: 'gate:fast',
    lokaal: 'pnpm gate:fast',
    alleenCi: `pnpm build (tsc -b en vite build) in het deel checks en ${KOOI}`,
  },
  {
    check: 'gate:slow',
    lokaal: 'pnpm gate:slow (in de runner, R-TOOL-02; zonder runner: bewijs via pnpm pr:verify <nr>)',
    alleenCi: null,
  },
  { check: 'secrets', lokaal: null, alleenCi: HELE_CHECK },
  { check: 'image', lokaal: null, alleenCi: HELE_CHECK },
  { check: 'check:new-resource', lokaal: 'pnpm check:new-resource', alleenCi: KOOI },
  { check: 'check-core', lokaal: null, alleenCi: HELE_CHECK },
  { check: 'codeql (javascript-typescript)', lokaal: null, alleenCi: HELE_CHECK },
  { check: 'codeql (actions)', lokaal: null, alleenCi: HELE_CHECK },
  { check: 'osv-scanner', lokaal: null, alleenCi: HELE_CHECK },
  { check: 'leerpunt-bewijs', lokaal: null, alleenCi: HELE_CHECK },
];

export const BEWIJS = 'pnpm pr:verify <nr> op de head-SHA (R-CI-08)';

/** The text line of a required check in `feiten.mjs gates` (spec vereiste-checks, Hergebruik en UX). @param {VereisteCheck} rij */
export function vereisteRegel({ check, lokaal, alleenCi }) {
  if (lokaal === null) return `vereist ${check} · alleen CI · bewijs: ${BEWIJS}`;
  if (alleenCi === null) return `vereist ${check} · lokaal: ${lokaal}`;
  return `vereist ${check} · lokaal: ${lokaal} · alleen in CI: ${alleenCi}; bewijs: ${BEWIJS}`;
}
