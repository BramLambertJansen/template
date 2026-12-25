// pnpm app:init <slug> "<App-naam>" [--owner <login>] [--dry-run] (roadmap part 6): the rename step of docs/nieuwe-app.md
// (phase 5.2) as a script, so every new app does it the same way. Once, directly after connecting to the template; it
// refuses when the app is already renamed. Touches only the files of the table in nieuwe-app.md, plus the two places with
// the app name (src/shared/app.ts for mails, src/web/index.html for the page title) and docs/app.md, the facts of the app
// that CLAUDE.md imports (spec app-agentregels). It removes LICENSE: that covers the template, an app chooses its own. With --owner the handle goes in one place,
// `goedkeurders` in .claude/gates.json; .github/CODEOWNERS is generated from it and from the path table (ADR 0089,
// scripts/kit/codeowners.mjs), not by text replacement.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
// The template version the app starts on (spec release-versie). When the file is missing, the script does not load and
// Node names the path in the error.
import { TEMPLATE_VERSION } from '../../src/core/shared/template-version.ts';
import { CODEOWNERS, codeownersTekst } from './codeowners.mjs';
import { canonical, readWords } from '../../rails/hooks/lib/bilingual.mjs';
import { templateUitGates } from '../../rails/hooks/lib/padtabel.mjs';

const TEMPLATE_NAME = 'app-template';
const TEMPLATE_TITLE = 'App-template';
const SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const MAX_SLUG = 50;
// A GitHub login or a team (org/team).
const LOGIN = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}(?:\/[A-Za-z0-9][A-Za-z0-9_.-]*)?$/;
const GATES = '.claude/gates.json';
// The keys under their Dutch or English name (spec english-conversion-expand, deel F).
const GOEDKEURDERS = /"(goedkeurders|approvers)"\s*:\s*\[[^\]]*\]/;
const ONDERHOUD = /** @type {const} */ (['onderhoud', 'maintenance']);

/**
 * The maintenance line of the template; `pnpm app:init` removes it (ADR 0045 point 8).
 * @param {string} naam `onderhoud` or `maintenance` @param {string} repository
 */
const onderhoudRegel = (naam, repository) => `  "${naam}": { "repository": "${repository}" },\n`;

/**
 * The gates.json of the fresh copy and `template.repository` from it (spec template-repo AC-9); without a file or without
 * a valid key app:init stops.
 * @param {string | null} gates
 * @returns {{ gates: string, template: string }}
 */
function gatesMetTemplate(gates) {
  if (gates === null) throw new AppInitError(`${GATES} is missing; template.repository cannot be read`);
  /** @type {{ repository: string } | undefined} */
  let template;
  try {
    template = templateUitGates(gates);
  } catch (error) {
    if (error instanceof SyntaxError) throw new AppInitError(`${GATES} is no valid JSON`);
    throw new AppInitError(error instanceof Error ? error.message : String(error));
  }
  if (template === undefined) throw new AppInitError(`${GATES}: template.repository is missing`);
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
      `slug "${slug}": lower-case letters, digits and hyphens, starts with a letter, at most ${String(MAX_SLUG)} characters`,
    );
  }
  if (name.trim() === '' || name !== name.trim() || /[\r\n<>"`\\]/.test(name)) {
    throw new AppInitError('App name: not empty, no spaces at the edges, no line breaks or < > " ` \\');
  }
  if (!/^[0-9a-f]{7,40}$/.test(sha)) throw new AppInitError(`template SHA "${sha}" is no git hash`);
  if (owner !== undefined && !LOGIN.test(owner)) throw new AppInitError(`--owner "${owner}" is no GitHub login`);
}

/** @param {{ file: string, source: string }} target @param {string} search @param {string} replacement */
function replaceOnce({ file, source }, search, replacement) {
  if (!source.includes(search)) throw new AppInitError(`${file}: "${search}" not found; is the app already renamed?`);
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
    throw new AppInitError('README.md: does not start with "# App-template", a blank line and "Foundation …"');
  }
  const start = setupSection(lines);
  const end = start === -1 ? -1 : lines.findIndex((line, index) => index > start && line.startsWith('## '));
  const kept = start === -1 ? lines : [...lines.slice(0, start), ...(end === -1 ? [] : lines.slice(end))];
  // Replace the heading and first paragraph (line 3); the rest stays.
  kept[0] = `# ${name}`;
  // English origin sentence (spec english-conversion-docs, deel W, owner decision 2026-12-06): the app README is checked
  // against the verbatim file of the template README, so app:init writes no Dutch line into it.
  kept[2] = `Built on [${template}](https://github.com/${template}).`;
  return `${kept.join('\n').trimEnd()}\n`;
}

/**
 * CHANGELOG.md belongs to the app (spec release-versie): rewritten, with the template version and commit the app starts
 * on. The changes of the template itself are in docs/template-changelog.md; that file stays untouched.
 * @param {string} sha
 */
function appChangelog(sha) {
  return `# Changelog\n\n## [Unreleased]\n\n- Started from template v${TEMPLATE_VERSION} (${sha}).\n`;
}

/**
 * `docs/app.md` in the template: a fixed stub, the target of the import in CLAUDE.md (spec app-agentregels). The text
 * lives only here; check-docs rule 13 compares the file with it.
 */
export const APP_STUB =
  '# Template repository\n\nThis repository contains the template. In an app, `pnpm app:init` replaces this file with an outline for describing the app.\n';

/**
 * `docs/app.md` of an app (spec app-agentregels): the skeleton the main session fills after the intake. Facts, no rules;
 * rewritten like CHANGELOG.md, so the content of the template does not matter.
 * @param {string} naam
 */
export function appAgentregels(naam) {
  return [
    `# ${naam}`,
    "Facts of this app, no rules (those are in `docs/framework.md` and in the app's ADRs in `docs/adr/`). Every session loads this file: keep it short and update it in the PR that changes a fact.",
    '## What the app is',
    'To fill in after the intake: purpose and users in one paragraph.',
    '## Provider and host',
    'No app ADR yet.',
    '## Roles',
    'Registry: `src/shared/roles.ts`; permissions per role: `src/shared/permissions.ts`.',
    '## Terms',
    'None yet.',
    '## Own commands and pitfalls',
    'None yet.\n',
  ].join('\n\n');
}

/**
 * The owner in one place: `goedkeurders` in gates.json gets the handle, CODEOWNERS is the derivation from the path table
 * for that handle. Without `goedkeurders` there is no derivation: error.
 * @param {string} gates the text of gates.json, after removing the maintenance line
 * @param {string} owner
 * @returns {Wijziging[]}
 */
function eigenaarWijzigingen(gates, owner) {
  if (!GOEDKEURDERS.test(gates)) throw new AppInitError(`${GATES}: no approvers key found`);
  const inhoud = gates.replace(GOEDKEURDERS, (_regel, naam) => `"${String(naam)}": [${JSON.stringify(owner)}]`);
  try {
    return [
      { pad: GATES, inhoud },
      { pad: CODEOWNERS, inhoud: codeownersTekst(JSON.parse(inhoud), owner) },
    ];
  } catch (error) {
    throw new AppInitError(
      `${CODEOWNERS} cannot be derived: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * The changes to .claude/gates.json and, with --owner, .github/CODEOWNERS. The `template` line stays.
 * @param {{ gates: string, template: string }} bron the text of gates.json and `template.repository` from it
 * @param {string | undefined} owner
 * @returns {Wijziging[]}
 */
function gatesWijzigingen({ gates, template }, owner) {
  // The maintenance mode belongs to the template repo, not to an app (ADR 0045 point 8).
  const namen = ONDERHOUD.filter((naam) => new RegExp(`"${naam}"\\s*:`).test(gates));
  if (namen.length > 1) throw new AppInitError(`${GATES}: key "onderhoud" and "maintenance" both present`);
  const regel = onderhoudRegel(namen[0] ?? 'onderhoud', template);
  const metOnderhoud = namen.length === 1;
  if (metOnderhoud && !gates.includes(regel)) throw new AppInitError(`${GATES}: the maintenance line is not found`);
  const zonder = metOnderhoud ? gates.replace(regel, '') : gates;
  if (owner !== undefined) return eigenaarWijzigingen(zonder, owner);
  return metOnderhoud ? [{ pad: GATES, inhoud: zonder }] : [];
}

/**
 * The changes for a new app, without writing anything.
 * @param {string} root
 * @param {Options} options
 * @returns {Wijziging[]}
 */
export function planAppInit(root, options) {
  validate(options);
  const read = (/** @type {string} */ file) => readFileSync(path.join(root, file), 'utf8');
  const pkg = read('package.json');
  if (!pkg.includes(`"name": "${TEMPLATE_NAME}"`)) {
    throw new AppInitError(`package.json is no longer named "${TEMPLATE_NAME}": app:init runs only once`);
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

/** Writes a file of the plan; a directory the copy does not have yet (`docs/` for `docs/app.md`) is created. @param {string} file @param {string} inhoud */
function schrijf(file, inhoud) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, inhoud);
}

/**
 * Removes the licence of the template from the copy; a licence with another text is of the app and stays.
 * @param {string} root @param {boolean} dryRun
 */
function removeLicence(root, dryRun) {
  const file = path.join(root, 'LICENSE');
  if (!existsSync(file)) return;
  let template;
  try {
    template = execFileSync('git', ['show', 'template/main:LICENSE'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return;
  }
  if (readFileSync(file, 'utf8') !== template) return;
  if (!dryRun) rmSync(file);
  console.info(`${dryRun ? '(dry-run) ' : ''}✓ LICENSE (removed: it covers the template)`);
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { owner: { type: 'string' }, 'dry-run': { type: 'boolean', default: false } },
  });
  const [slug, name] = positionals;
  if (slug === undefined || name === undefined || positionals.length !== 2) {
    console.error('Usage: pnpm app:init <slug> "<App name>" [--owner <github-login>] [--dry-run]');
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
    console.error('✗ app:init: remote template is missing; connect first (docs/nieuwe-app.md, phase 5.1)');
    process.exit(1);
  }
  try {
    const plan = planAppInit(root, { slug, name, sha, owner: values.owner });
    for (const { pad, inhoud } of plan) {
      if (!values['dry-run']) schrijf(path.join(root, pad), inhoud);
      console.info(`${values['dry-run'] ? '(dry-run) ' : ''}✓ ${pad}`);
    }
    removeLicence(root, values['dry-run']);
    if (!values['dry-run'])
      // Like the runbook (docs/nieuwe-app.md, 5.2): `-a` misses a new file, such as docs/app.md in a copy without docs/.
      console.info(
        '\nCheck with git diff and commit: git add -A and then git commit -m "chore: rename to ' + slug + '"',
      );
  } catch (error) {
    if (!(error instanceof AppInitError)) throw error;
    console.error(`✗ app:init: ${error.message}`);
    process.exit(1);
  }
}

if (import.meta.main) main();
