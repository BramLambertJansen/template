// pnpm app:init <slug> "<App-naam>" [--owner <login>] [--dry-run] (roadmap stuk 6): de hernoemstap uit docs/nieuwe-app.md
// (fase 5.2) als script, zodat elke nieuwe app hem hetzelfde doet. Eén keer, direct na de koppeling met de template; hij
// weigert als de app al hernoemd is. Raakt alleen de bestanden uit de tabel in nieuwe-app.md, plus de twee plekken met de
// app-naam (src/shared/app.ts voor mails, src/web/index.html voor de paginatitel) en docs/app.md, de feiten van de app die
// CLAUDE.md importeert (spec app-agentregels). Met --owner komt de handle op één plek,
// `goedkeurders` in .claude/gates.json; .github/CODEOWNERS wordt daaruit en uit de padtabel gegenereerd (ADR 0089,
// scripts/kit/codeowners.mjs), niet met tekstvervanging.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
// De templateversie waar de app op start (spec release-versie). Ontbreekt het bestand, dan laadt het script niet en noemt
// Node het pad in de fout.
import { TEMPLATE_VERSION } from '../../src/core/shared/template-version.ts';
import { CODEOWNERS, codeownersTekst } from './codeowners.mjs';
import { canonical, readWords } from '../../rails/hooks/lib/bilingual.mjs';
import { templateUitGates } from '../../rails/hooks/lib/padtabel.mjs';

const TEMPLATE_NAME = 'app-template';
const TEMPLATE_TITLE = 'App-template';
const SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const MAX_SLUG = 50;
// Een GitHub-login of een team (org/team).
const LOGIN = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}(?:\/[A-Za-z0-9][A-Za-z0-9_.-]*)?$/;
const GATES = '.claude/gates.json';
// De sleutels onder hun Nederlandse of Engelse naam (spec english-conversion-expand, deel F).
const GOEDKEURDERS = /"(goedkeurders|approvers)"\s*:\s*\[[^\]]*\]/;
const ONDERHOUD = /** @type {const} */ (['onderhoud', 'maintenance']);

/**
 * De onderhoud-regel van de template; `pnpm app:init` haalt hem weg (ADR 0045 punt 8).
 * @param {string} naam `onderhoud` of `maintenance` @param {string} repository
 */
const onderhoudRegel = (naam, repository) => `  "${naam}": { "repository": "${repository}" },\n`;

/**
 * De gates.json van de verse kopie en `template.repository` daaruit (spec template-repo AC-9); zonder bestand of zonder
 * geldige sleutel stopt app:init.
 * @param {string | null} gates
 * @returns {{ gates: string, template: string }}
 */
function gatesMetTemplate(gates) {
  if (gates === null) throw new AppInitError(`${GATES} ontbreekt; template.repository is niet te lezen`);
  /** @type {{ repository: string } | undefined} */
  let template;
  try {
    template = templateUitGates(gates);
  } catch (error) {
    if (error instanceof SyntaxError) throw new AppInitError(`${GATES} is geen geldige JSON`);
    throw new AppInitError(error instanceof Error ? error.message : String(error));
  }
  if (template === undefined) throw new AppInitError(`${GATES}: template.repository ontbreekt`);
  return { gates, template: template.repository };
}

/** @param {string} file */
function readOptional(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

export class AppInitError extends Error {}

/**
 * @typedef {{ slug: string, name: string, sha: string, owner?: string | undefined }} Options
 * @typedef {{ pad: string, inhoud: string }} Wijziging
 */

/** @param {Options} options */
function validate({ slug, name, sha, owner }) {
  if (!SLUG.test(slug) || slug.length > MAX_SLUG) {
    throw new AppInitError(
      `slug "${slug}": kleine letters, cijfers en streepjes, begint met een letter, hooguit ${String(MAX_SLUG)} tekens`,
    );
  }
  if (name.trim() === '' || name !== name.trim() || /[\r\n<>"`\\]/.test(name)) {
    throw new AppInitError('App-naam: niet leeg, geen spaties aan de randen, geen regeleinden of < > " ` \\');
  }
  if (!/^[0-9a-f]{7,40}$/.test(sha)) throw new AppInitError(`template-SHA "${sha}" is geen git-hash`);
  if (owner !== undefined && !LOGIN.test(owner)) throw new AppInitError(`--owner "${owner}" is geen GitHub-login`);
}

/** @param {{ file: string, source: string }} target @param {string} search @param {string} replacement */
function replaceOnce({ file, source }, search, replacement) {
  if (!source.includes(search)) throw new AppInitError(`${file}: "${search}" niet gevonden; is de app al hernoemd?`);
  return source.replace(search, () => replacement);
}

/** The first word of the line when it is `Fundering` or `Foundation` (spec english-conversion-expand, deel J). @param {string | undefined} line */
const fundering = (line) =>
  readWords('readmeHeading').some((word) => canonical('readmeHeading', word) === 'Fundering' && line?.startsWith(word));

/** The canonical (Dutch) setup heading of the README; English `## Starting a new app` comes from the word table. */
const SETUP_HEADING = '## Nieuwe app starten';

/**
 * The line of `## Nieuwe app starten` or `## Starting a new app`, or -1; both at once is an error (D23).
 * @param {string[]} lines
 */
function setupSection(lines) {
  const found = lines.flatMap((line, index) =>
    line.startsWith('## ') && `## ${canonical('readmeHeading', line.slice(3)) ?? ''}` === SETUP_HEADING ? [index] : [],
  );
  // Dutch first, then English, whatever the order in the README (D23 message format).
  const forms = readWords('readmeHeading')
    .filter((word) => canonical('readmeHeading', word) === SETUP_HEADING.slice(3))
    .map((word) => `## ${word}`)
    .filter((heading) => found.some((index) => lines[index] === heading))
    .toSorted((a, b) => Number(a !== SETUP_HEADING) - Number(b !== SETUP_HEADING));
  if (forms.length > 1) throw new AppInitError(`README.md: heading "${forms.join('" and "')}" both present`);
  return found[0] ?? -1;
}

/** @param {string} readme @param {{ name: string, template: string }} app */
function renameReadme(readme, { name, template }) {
  const lines = readme.split('\n');
  if (lines[0] !== `# ${TEMPLATE_TITLE}` || lines[1] !== '' || !fundering(lines[2])) {
    throw new AppInitError('README.md: begint niet met "# App-template", een lege regel en de alinea "Fundering …"');
  }
  const start = setupSection(lines);
  const end = start === -1 ? -1 : lines.findIndex((line, index) => index > start && line.startsWith('## '));
  const kept = start === -1 ? lines : [...lines.slice(0, start), ...(end === -1 ? [] : lines.slice(end))];
  // Kop en eerste alinea (regel 3) vervangen; de rest blijft.
  kept[0] = `# ${name}`;
  // English origin sentence (spec english-conversion-docs, deel W, owner decision 2026-12-06): the app README is checked
  // against the verbatim file of the template README, so app:init writes no Dutch line into it.
  kept[2] = `Built on [${template}](https://github.com/${template}).`;
  return `${kept.join('\n').trimEnd()}\n`;
}

/**
 * CHANGELOG.md is van de app (spec release-versie): opnieuw geschreven, met de templateversie en -commit waar de app op
 * start. De wijzigingen van de template zelf staan in docs/template-changelog.md; dat bestand blijft ongemoeid.
 * @param {string} sha
 */
function appChangelog(sha) {
  return `# Changelog\n\n## [Unreleased]\n\n- Gestart vanaf template v${TEMPLATE_VERSION} (${sha}).\n`;
}

/**
 * `docs/app.md` in de template: een vaste stub, het doel van de import in CLAUDE.md (spec app-agentregels). De tekst staat
 * alleen hier; check-docs regel 13 vergelijkt het bestand ermee.
 */
export const APP_STUB =
  '# Template repository\n\nThis repository contains the template. In an app, `pnpm app:init` replaces this file with an outline for describing the app.\n';

/**
 * `docs/app.md` van een app (spec app-agentregels): het skelet dat de hoofdsessie na de intake vult. Feiten, geen regels;
 * opnieuw geschreven zoals CHANGELOG.md, dus de inhoud van de template doet er niet toe.
 * @param {string} naam
 */
export function appAgentregels(naam) {
  return [
    `# ${naam}`,
    "Feiten van deze app, geen regels (die staan in `docs/framework.md` en de app-ADR's in `docs/adr/`). Elke sessie laadt dit bestand: houd het kort en werk het bij in de PR die een feit wijzigt.",
    '## Wat de app is',
    'Nog in te vullen na de intake: doel en gebruikers in één alinea.',
    '## Provider en host',
    'Nog geen app-ADR.',
    '## Rollen',
    'Register: `src/shared/roles.ts`; rechten per rol: `src/shared/permissions.ts`.',
    '## Begrippen',
    'Nog geen.',
    "## Eigen commando's en valkuilen",
    'Nog geen.\n',
  ].join('\n\n');
}

/**
 * De eigenaar op één plek: `goedkeurders` in gates.json krijgt de handle, CODEOWNERS is de afleiding uit de padtabel
 * voor die handle. Zonder `goedkeurders` is er geen afleiding: fout.
 * @param {string} gates de tekst van gates.json, na het weghalen van de onderhoud-regel
 * @param {string} owner
 * @returns {Wijziging[]}
 */
function eigenaarWijzigingen(gates, owner) {
  if (!GOEDKEURDERS.test(gates)) throw new AppInitError(`${GATES}: goedkeurders niet gevonden`);
  const inhoud = gates.replace(GOEDKEURDERS, (_regel, naam) => `"${String(naam)}": [${JSON.stringify(owner)}]`);
  try {
    return [
      { pad: GATES, inhoud },
      { pad: CODEOWNERS, inhoud: codeownersTekst(JSON.parse(inhoud), owner) },
    ];
  } catch (error) {
    throw new AppInitError(
      `${CODEOWNERS} is niet af te leiden: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * De wijzigingen aan .claude/gates.json en, met --owner, .github/CODEOWNERS. De `template`-regel blijft staan.
 * @param {{ gates: string, template: string }} bron de tekst van gates.json en `template.repository` daaruit
 * @param {string | undefined} owner
 * @returns {Wijziging[]}
 */
function gatesWijzigingen({ gates, template }, owner) {
  // De onderhoudsmodus hoort bij de template-repo, niet bij een app (ADR 0045 punt 8).
  const namen = ONDERHOUD.filter((naam) => new RegExp(`"${naam}"\\s*:`).test(gates));
  if (namen.length > 1) throw new AppInitError(`${GATES}: key "onderhoud" and "maintenance" both present`);
  const regel = onderhoudRegel(namen[0] ?? 'onderhoud', template);
  const metOnderhoud = namen.length === 1;
  if (metOnderhoud && !gates.includes(regel)) throw new AppInitError(`${GATES}: de onderhoud-regel is niet gevonden`);
  const zonder = metOnderhoud ? gates.replace(regel, '') : gates;
  if (owner !== undefined) return eigenaarWijzigingen(zonder, owner);
  return metOnderhoud ? [{ pad: GATES, inhoud: zonder }] : [];
}

/**
 * De wijzigingen voor een nieuwe app, zonder iets te schrijven.
 * @param {string} root
 * @param {Options} options
 * @returns {Wijziging[]}
 */
export function planAppInit(root, options) {
  validate(options);
  const read = (/** @type {string} */ file) => readFileSync(path.join(root, file), 'utf8');
  const pkg = read('package.json');
  if (!pkg.includes(`"name": "${TEMPLATE_NAME}"`)) {
    throw new AppInitError(`package.json heet niet meer "${TEMPLATE_NAME}": app:init draait maar één keer`);
  }
  const { gates, template } = gatesMetTemplate(readOptional(path.join(root, GATES)));
  /** @type {Wijziging[]} */
  const plan = [
    {
      pad: 'package.json',
      inhoud: replaceOnce(
        { file: 'package.json', source: pkg },
        `"name": "${TEMPLATE_NAME}"`,
        `"name": "${options.slug}"`,
      ),
    },
    { pad: 'README.md', inhoud: renameReadme(read('README.md'), { name: options.name, template }) },
    { pad: 'CHANGELOG.md', inhoud: appChangelog(options.sha) },
    { pad: 'docs/app.md', inhoud: appAgentregels(options.name) },
    {
      pad: 'src/shared/app.ts',
      inhoud: replaceOnce(
        { file: 'src/shared/app.ts', source: read('src/shared/app.ts') },
        `'${TEMPLATE_TITLE}'`,
        `'${options.name.replaceAll("'", "\\'")}'`,
      ),
    },
    {
      pad: 'src/web/index.html',
      inhoud: replaceOnce(
        { file: 'src/web/index.html', source: read('src/web/index.html') },
        `<title>${TEMPLATE_TITLE}</title>`,
        `<title>${options.name.replaceAll('&', '&amp;')}</title>`,
      ),
    },
  ];
  plan.push(...gatesWijzigingen({ gates, template }, options.owner));
  return plan;
}

/** Schrijft een bestand uit het plan; een map die de kopie nog niet heeft (`docs/` voor `docs/app.md`) ontstaat. @param {string} file @param {string} inhoud */
function schrijf(file, inhoud) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, inhoud);
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { owner: { type: 'string' }, 'dry-run': { type: 'boolean', default: false } },
  });
  const [slug, name] = positionals;
  if (slug === undefined || name === undefined || positionals.length !== 2) {
    console.error('Gebruik: pnpm app:init <slug> "<App-naam>" [--owner <github-login>] [--dry-run]');
    process.exit(2);
  }
  const root = process.cwd();
  let sha;
  try {
    sha = execFileSync('git', ['rev-parse', '--short', 'template/main'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    console.error('✗ app:init: remote template ontbreekt; koppel eerst (docs/nieuwe-app.md, fase 5.1)');
    process.exit(1);
  }
  try {
    const plan = planAppInit(root, { slug, name, sha, owner: values.owner });
    for (const { pad, inhoud } of plan) {
      if (!values['dry-run']) schrijf(path.join(root, pad), inhoud);
      console.info(`${values['dry-run'] ? '(dry-run) ' : ''}✓ ${pad}`);
    }
    if (!values['dry-run'])
      // Zoals het draaiboek (docs/nieuwe-app.md, 5.2): `-a` mist een nieuw bestand, zoals docs/app.md in een kopie zonder docs/.
      console.info(
        '\nControleer met git diff en commit: git add -A en daarna git commit -m "chore: rename to ' + slug + '"',
      );
  } catch (error) {
    if (!(error instanceof AppInitError)) throw error;
    console.error(`✗ app:init: ${error.message}`);
    process.exit(1);
  }
}

if (import.meta.main) main();
