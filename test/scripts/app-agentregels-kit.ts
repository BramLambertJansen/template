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
    "Facts of this app, no rules (those are in `docs/framework.md` and in the app's ADRs in `docs/adr/`). Every session loads this file: keep it short and update it in the PR that changes a fact.",
    '',
    '## What the app is',
    '',
    'To fill in after the intake: purpose and users in one paragraph.',
    '',
    '## Provider and host',
    '',
    'No app ADR yet.',
    '',
    '## Roles',
    '',
    'Registry: `src/shared/roles.ts`; permissions per role: `src/shared/permissions.ts`.',
    '',
    '## Terms',
    '',
    'None yet.',
    '',
    "## Eigen commando's en valkuilen",
    '',
    'None yet.',
    '',
  ].join('\n');
}

/** The line in the skeleton that the main session replaces after the intake. */
export const IN_TE_VULLEN = 'To fill in after the intake: purpose and users in one paragraph.';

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
