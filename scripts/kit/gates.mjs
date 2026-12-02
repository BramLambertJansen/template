// Gate-register (framework §4, ADR 0045): de enige gate-tabel. Per script wat het bewaakt en of het snel is
// (zonder database of Docker, dus in gate:fast). scripts/kit/gate-fast.mjs draait de snelle gates (gate:fast);
// test/rails/gates.test.ts eist dat dat precies de snelle gates in deze volgorde zijn en dat elk script bestaat;
// check-docs neemt dat over (roadmap stuk 4).

/** @typedef {{ script: string, bewaakt: string, snel: boolean }} Gate */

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
      'lagen en zones (dependency-cruiser) en docs (check-docs: paden, links, statussen, spiegeling, claims "zonder prompt" tegen .claude/settings.json, voorgeschreven commando\'s in agentinstructies en docs/operations/recepten.md tegen het rolhek) tegen .kit/baseline.json; strikt: geen onderdrukking in eslint-suppressions.json stijgt tegenover de merge-base, geen conflictmarker in een getrackt tekstbestand, geen gewijzigd changelogfragment dat al op de merge-base staat, elk pgTAP-bestand in db/tests in de vorm van R-TEST-05, elke nieuwe of gewijzigde AC noemt zijn testbestand achter Toets:, en een AC die de PR bouwt of wijzigt heeft een bestaand Toets:-pad zonder (nieuw) dat het id noemt (ac-toets), een nieuwe of gewijzigde spec heeft elke kop van haar sjabloon met inhoud of "n.v.t. — reden" (spec-koppen) en .kit/schaduw.json heeft de vorm uit ADR 0106 zonder verlopen einddatum of skippende uitvoerder (schaduw-register, schaduw-termijn); zonder basis (geen origin/main of merge-base, scripts/kit/basis.mjs) is elk strikt kanaal dat met main vergelijkt rood, lokaal en in CI; een pad in de index dat niet op schijf staat is strikt rood; meldingen (nooit rood): onder meer "loopt af" en treffers van controles in schaduw (schaduw-termijn, schaduw)',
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
