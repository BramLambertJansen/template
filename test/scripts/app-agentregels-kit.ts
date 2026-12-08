// Shared texts for the tests of spec app-agentregels (no test itself): the stub and the skeleton are here literally as in
// the "Design" of docs/template/specs/app-agentregels.md, apart from the code that writes them (`APP_STUB` and
// `appAgentregels()` in scripts/kit/app-init.mjs). That way a test fails when code and spec drift apart.
export const STUB = [
  '# Template repository',
  '',
  'This repository contains the template. In an app, `pnpm app:init` replaces this file with an outline for describing the app.',
  '',
].join('\n');

/** The skeleton `app:init` writes, with the app name in the heading. */
export function skelet(naam: string): string {
  return [
    `# ${naam}`,
    '',
    "Feiten van deze app, geen regels (die staan in `docs/framework.md` en de app-ADR's in `docs/adr/`). Elke sessie laadt dit bestand: houd het kort en werk het bij in de PR die een feit wijzigt.",
    '',
    '## Wat de app is',
    '',
    'Nog in te vullen na de intake: doel en gebruikers in één alinea.',
    '',
    '## Provider en host',
    '',
    'Nog geen app-ADR.',
    '',
    '## Rollen',
    '',
    'Register: `src/shared/roles.ts`; rechten per rol: `src/shared/permissions.ts`.',
    '',
    '## Begrippen',
    '',
    'Nog geen.',
    '',
    "## Eigen commando's en valkuilen",
    '',
    'Nog geen.',
    '',
  ].join('\n');
}

/** The line in the skeleton that the main session replaces after the intake. */
export const IN_TE_VULLEN = 'Nog in te vullen na de intake: doel en gebruikers in één alinea.';

/** The input of `planAppInit`: a template copy with the stub of `docs/app.md`. */
export const TEMPLATE_BESTANDEN: Readonly<Record<string, string>> = {
  'package.json': '{\n  "name": "app-template",\n  "type": "module"\n}\n',
  'README.md':
    '# App-template\n\nFundering voor apps.\n\n## Nieuwe app starten\n\nSetup.\n\n## Lokaal draaien\n\nStart.\n',
  'CHANGELOG.md': '# Changelog\n\nDe wijzigingen van de template staan in docs/template-changelog.md.\n',
  'docs/app.md': STUB,
  'src/shared/app.ts': "export const APP_NAME = 'App-template';\n",
  'src/web/index.html': '<!doctype html><html lang="nl"><head><title>App-template</title></head></html>\n',
  '.claude/gates.json': '{\n  "template": { "repository": "acme/sjabloon" }\n}\n',
};
