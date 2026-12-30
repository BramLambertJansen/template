// check-docs (framework §10, ADR 0045), through the ratchet (scripts/kit/ratchet.mjs): prose may not point to something
// that does not exist, and the mirrored lists may not drift apart. The files come from `git ls-files -z` (also
// non-ASCII); a path in the index that is not on disk is strictly red (`docs:index-zonder-bestand`, spec gate-basis).
//  1. Every path and every `pnpm <script>` between backticks in AGENTS.md, CLAUDE.md and .claude/**/*.md exists
//     (a bare name or relative path counts when a file in git ends with it; `/route` is a URL, not a path); in
//     docs/framework.md, docs/dod.md, docs/golden-path.md and docs/operations/**/*.md only the script (spec vereiste-checks).
//  2. Relative links in docs/**/*.md and README.md point to an existing file.
//  3. ADR and spec statuses come from the fixed word list; an approved spec (also an old `status: gebouwd`, which counts
//     as `goedgekeurd`, ADR 0104) has "Hergebruik en UX".
//     An ADR number is unique per directory and is in the heading (`:adr-kop`). Rules 2, 3, 6 and 7 apply equally in
//     docs/adr/, docs/specs/, docs/template/adr/ and docs/template/specs/ (ADR 0089 points 4 and 6, templateregime/AC-9).
//  4. The path table `paden` in .claude/gates.json (ADR 0079, spec padtabel Werking 6): coherence (altijdVragen ⇒
//     besluit-pr, schrijven ≥ gate ⇒ not agent), no unknown column or value, no `{}`, duplicate or `!` key, and the floor
//     (VLOER); the old form is red. CODEOWNERS equals the derivation from the path table for the first handle of
//     `goedkeurders` (ADR 0089, scripts/kit/codeowners.mjs; key `docs:spiegel:codeowners`), the Edit rules in `ask` of
//     .claude/settings.json are exactly the derived `altijdVragen` (ADR 0045 point 9). `onderhoud` has the form { repository }.
//     `template` is mandatory with the same form, and `maintenance.repository` equals `template.repository` (spec template-repo).
//     The app file `.claude/gates.app.json` (spec app-padtabel), only when it is tracked: form (`$comment` and `paden`),
//     the same row rules, no altijdVragen, no decision agent, no glob of gates.json and not in the template itself
//     (key `docs:gates-app:<…>`); the mirrors and check 5 run on the merged object (`combined`).
//  5. `schrijfrecht` of a role does not overlap with the derived gates (WS-02), except the exceptions in WRITE_RIGHT_FREE.
//  6. A ratchet against the merge-base with origin/main (ADR 0104, gebouwd-zonder-nummer/AC-18): an AC that was built
//     there in a `goedgekeurde` spec (a test file from its `Test:` field, or any test file without such a field, names
//     `<namespace>/AC-n` or `<specnaam>/AC-n` as a whole word; rails/hooks/lib/ac-coverage.mjs, AC-31) still is in the
//     worktree (key `docs:ac:<spec>:<AC-n>`), unless the AC has the withdrawn form (`Vervallen door
//     ADR <nummer>`, ADR accepted) or the spec disappears or becomes `vervallen`.
//     Besides, no new status line `status: gebouwd` (`docs:<spec>:status-gebouwd`, AC-19) and no new marker
//     `(nog niet gebouwd)` on an AC (`docs:<spec>:merkteken:<AC-n>`, AC-21), and no spec that this PR builds while it is
//     still `voorstel` (`docs:<spec>:proposed-built`, AC-33), except a template spec in an app (AC-35). When the tree at the
//     merge-base is unreadable, only `docs:ac:basis-onleesbaar` (AC-29). In `docsShrink`: strict, never in the baseline.
//  7. Spec discipline: no list item with `⚠ open` in "Open vragen" when approved (`:open-vraag`); every path in
//     "Kopieer de vorm van" exists when proposed, and when approved as long as some live AC is named by no test file
//     (`:vorm`, AC-23: `named` of the AC coverage, because a new baseline key would turn an app red).
//  8. `framework §N` outside §1–§12, §11a and the `## <n>.` headings of the rulebook (not in the ADR directories);
//     9. backtick paths in the rulebook; 10. R-ids in .claude/rules/* and the rulebook; 11. hard limits only on
//     `AGENTS.md` (9 KB, 100 lines) and `CLAUDE.md` (50 lines), keys `docs:AGENTS.md:budget:<bytes>` and
//     `docs:<bestand>:regels:<n>`, so the ratchet sees growth and shrink (ADR 0065, scripts/kit/reading-budget.mjs). Chapter,
//     rulebook, spec and ADR are a metric in `pnpm reading-path`, never a violation. `docsMessages` gives "let op" from 85 %
//     of a limit; `docsShrink` the shrink check (AC-6), which the ratchet keeps outside the baseline.
//  12. No norm word under "Hoe (geen norm)" in .claude/rules/*.md (lesson #393, key `docs:<bestand>:hoe-norm:<woord>`).
//  13. `docs/app.md` (spec app-agentregels, key `docs:app-md:<…>`): in the template equal to `APP_MD_TEXT` (every
//     session loads the file, so a change of its text passes the owner), and tracked everywhere when `CLAUDE.md` has the
//     line `@docs/app.md`. In an app its text is free.
//  14. An approved spec with at least one AC that any test file names (`named`, ADR 0104) names between
//     backticks no repo path (src/, scripts/, rails/, test/, e2e/, db/, deploy/, .claude/, .github/, with extension) that does
//     not exist, unless followed by `(vervallen)`, `(nieuw)` or `(example)` after whitespace with at most one line break
//     (ADR 0095), or in the list item of an AC that no test file names (gebouwd-zonder-nummer/AC-22, lesson #738, key
//     `docs:<spec>:dood-pad:<pad>`); except the optional app file `.claude/gates.app.json` (spec app-padtabel).
//     "Kopieer de vorm van" checks rule 7 while it applies.
//  15. Every changelog fragment in docs/template-changelog.d/ (spec template-release AC-1, key
//     `docs:changelog-fragment:<bestand>`): name, front matter with one `kind`, at least one list item and as the only
//     heading `### Bij een update` with a list item below it (`fragmentError` in scripts/kit/template-release.mjs). In
//     template and app; `README.md` in the directory is no fragment.
//  16. No document with status `vervallen` or `vervangen door NNNN` in docs/template/specs/ or docs/template/adr/
//     (R-CI-06, spec vervallen-documenten-weg AC-6, key `docs:<pad>:vervallen-in-template`); not in docs/specs/ or docs/adr/.
//  17. No changed changelog fragment that is already on the merge-base with origin/main (lesson #877, key
//     `docs:fragment-behoud:<bestand>`); in `docsShrink`, so strict and never in the baseline.
//  19. No released section `## [x.y.z]` of docs/template-changelog.md that vanished, got another heading line or changed
//     beyond a translation out of Dutch against the merge-base with origin/main (lesson #837, spec english-conversion-docs
//     D1, key `docs:changelog-behoud:<version>`); in `docsShrink`, so strict and never in the baseline. Adding a new
//     section (`template:release`) is allowed.
//  20. A new line `GEWIJZIGD (… <ns>/AC-n …)` in a test file against the merge-base with origin/main, while the AC was
//      already built there and its list item in the spec equals the one on the base: the AC text does not follow the
//      test (lesson #940, R-WORK-15, key `docs:ac-tekst:<spec>:<AC-n>`, scripts/kit/ac-text.mjs). When the text still
//      holds, `AC-tekst klopt` is in the comment. In `docsShrink`, so strict and never in the baseline.
//  21. When `leerpunt` exists in .claude/gates.json, `lesson.accounts` is a non-empty list of exactly
//      `{ id: <positief geheel getal>, login: <tekst> }` (spec leerlus-bewijs AC-22, key `docs:gates:leerpunt-accounts`).
//  22. In a spec (not `vervallen`) a table with the columns `Code` and `HTTP` gives per error code the status of
//      `statusFor` (src/core/api/errors.ts; app code 409), except a new core code in a template spec (lesson #1037, key
//      `docs:<spec>:foutcode-status:<CODE>`, scripts/kit/error-code-status.mjs).
//  23. A spec that is new against the merge-base with origin/main, or has a new or changed own AC item or another set of
//      `## ` lines, has every heading of its template (`HEADINGS_FULL`, or `HEADINGS_MINI` with `sjabloon: mini`) with
//      content; not applicable: "n.v.t. — reden" (owner decision B2, spec spec-koppen, keys
//      `docs:<spec>:kop-ontbreekt:<kop>` and `docs:<spec>:kop-leeg:<kop>`, scripts/kit/spec-headings.mjs). In `docsShrink`,
//      so strict and never in the baseline.
//  24. In the template R-ARCH-10 names per layer under `src/` exactly the directories (and for api and shared the `.ts`
//      modules) at the first level (finding arch10-map-outdated, key `docs:mapindeling:<laag>:<naam>`,
//      scripts/kit/folder-layout.mjs).
//  25. The credit of a skill (spec skill-size-credit, keys `docs:credit:<…>`, `creditViolations`): `## Sources` in
//      .claude/skills/*/SKILL.md and starter/.claude/skills/*/SKILL.md is one line with ids of plugins/sources.json and
//      the path of plugins/THIRD-PARTY-NOTICES.md; entry, section and notice name each other, with a pinned commit and
//      an accepted licence. Template only; in `docsShrink`, so strict and never in the baseline.
//  26. `AGENTS.md` is not larger in bytes than on the merge-base with origin/main (R-DOC-06, key
//      `docs:AGENTS.md:growth:<bytes>`, `growthViolations` in scripts/kit/reading-budget.mjs). Template only; in `docsShrink`,
//      so strict and never in the baseline.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  derived,
  APP_FILE,
  dutchGates,
  OLD_FORM_WITHOUT_PATHS,
  pathsOf,
  rowErrors,
  WRITING,
  combined,
  FLOOR,
} from '../../rails/hooks/lib/path-table.mjs';
import { maintenanceOf, templateOf } from '../../rails/hooks/lib/role-gate.mjs';
import { acIds } from '../../rails/hooks/lib/document-state.mjs';
import { alternation, canonical } from '../../rails/hooks/lib/bilingual.mjs';
import { bothNames, eitherName, selectDutch } from '../../rails/hooks/lib/document-words.mjs';
import {
  AC_ITEM,
  acCoverage,
  ADR_STATUS,
  adrStatus,
  ownerStatus,
  builtLine,
  SPEC_FILE,
  specNames,
  stateOf,
} from '../../rails/hooks/lib/ac-coverage.mjs';
import { worktreeTree, coverageAgainstBase } from './ac-coverage.mjs';
import { acTextViolations } from './ac-text.mjs';
import { ADR_DIRS, adrHeadingViolations, adrNumber, duplicateAdrNumbers, invalidAdrNames } from './adr-numbers.mjs';
import { CODEOWNERS, codeownersText, firstApprover, REPAIR } from './codeowners.mjs';
import {
  baseOf,
  fileAtBase,
  limitMessages,
  limitViolations,
  readGit,
  normMessagesFromGit,
  normsFromGit,
  withoutBase,
  growthViolations,
} from './reading-budget.mjs';
import { CHANGELOG, FRAGMENT_MAP, fragmentError, releaseTexts } from './template-release.mjs';
import { CODESPAN, FENCE, closingFence } from './markdown.mjs';
import { ownerIds } from './lesson.mjs';
import { withoutPromptViolations } from './without-prompt.mjs';
import { recipeRoleGateViolations } from './recipe-role-gate.mjs';
import { errorCodeStatusViolations } from './error-code-status.mjs';
import { dirLayoutViolations } from './folder-layout.mjs';
import { activeRidPrefixes, dutchRid, otherRid } from './rename-map.mjs';
import { markdownUnits } from './markdown-units.mjs';
import { bucketCompare, structureCompare } from './invariance-markdown.mjs';
import { isDutch, isEnglish, readParserKeywords } from './language-detector.mjs';
import { specHeadingsViolations } from './spec-headings.mjs';
import { fieldOf } from './field.mjs';

export { normViolations } from './norms.mjs';
export { HEADINGS_MINI, HEADINGS_FULL, specHeadingsViolations } from './spec-headings.mjs';
// Moved to the pure AC coverage (ADR 0104); re-exported here for ac-toets and other importers.
export {
  AC_ID,
  ADR_STATUS,
  covers,
  wholeWord,
  SPEC_FILE,
  SPEC_STATUS,
  TEST_FILE,
  lapsedAcs,
} from '../../rails/hooks/lib/ac-coverage.mjs';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {import('../../rails/hooks/lib/ac-coverage.mjs').Coverage} Coverage */
/** @typedef {import('./rename-map.mjs').Entry} RenameEntry */

// Package-manager commands of pnpm itself, no scripts from package.json.
// Binding docs in which only `pnpm <script>` is checked, next to every .md file in docs/operations/ (spec vereiste-checks).
const SCRIPT_DOCS = ['docs/framework.md', 'docs/dod.md', 'docs/golden-path.md'];
const PNPM_COMMANDS = new Set([
  'add',
  'install',
  'i',
  'update',
  'up',
  'remove',
  'rm',
  'exec',
  'dlx',
  'run',
  'why',
  'view',
]);

/** All paths in the index, also non-ASCII (`-z`: no quotePath). @param {string} root */
function indexPaths(root) {
  return execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
}

/** The tracked files that are on disk; a path that is only in the index is reported by `indexWithoutFile`. @param {string} root */
function trackedFiles(root) {
  return indexPaths(root).filter((file) => existsSync(path.join(root, file)));
}

/**
 * A path in the index that is not on disk (removed with `rm`, not `git rm`): strict and readable instead of an exception
 * when reading (gate-basis/AC-9).
 * @param {string} root @returns {Violation[]}
 */
function indexWithoutFile(root) {
  return indexPaths(root)
    .filter((file) => !existsSync(path.join(root, file)))
    .map((file) => ({
      key: `docs:index-zonder-bestand:${file}`,
      message: `${file} is in the index but not on disk; git rm ${file} (delete) or git restore ${file} (restore)`,
    }));
}

/**
 * @param {string} root
 * @returns {Promise<Violation[]>}
 */
export async function docsViolations(root = '.') {
  const files = trackedFiles(root);
  /** @param {string} file */
  const read = (file) => readFileSync(path.join(root, file), 'utf8');
  // Spec app-padtabel: only a tracked app file counts.
  const app = files.includes(APP_FILE) ? read(APP_FILE) : null;
  // Rules 7 and 14 read the state from the tree alone (ADR 0104), so equal in a shallow clone too (AC-26).
  const coverage = acCoverage(worktreeTree(root));
  return Promise.resolve([
    ...identifierViolations(files, read),
    ...linkViolations(root, files, read),
    ...statusViolations(files, read, coverage),
    ...lapsedInTemplateViolations(files, read),
    ...statusFormViolations(files, read),
    ...mirrorViolations(files, read, app),
    ...(files.includes('.claude/gates.json') ? pathsViolations(read('.claude/gates.json')) : []),
    ...(files.includes('.claude/gates.json') ? appViolations(read('.claude/gates.json'), app) : []),
    ...(files.includes('.claude/gates.json') ? writeRightViolations(read('.claude/gates.json'), app) : []),
    ...(files.includes('.claude/gates.json') ? worktreeIgnoreViolations(files, read('.claude/gates.json')) : []),
    ...(files.includes('.claude/gates.json') ? mergeModeViolations(read('.claude/gates.json')) : []),
    ...(files.includes('.claude/gates.json') ? lessonAccountsViolations(read('.claude/gates.json')) : []),
    ...paragraphViolations(files, read),
    ...(files.includes(RULEBOOK) ? rulebookPathViolations(root, read(RULEBOOK), files) : []),
    ...rIdViolations(files, read, activeRidPrefixes(root) ?? []),
    ...howNormViolations(files, read),
    ...appMdViolations(files, read),
    ...fragmentViolations(files, read),
    ...limitViolations((file) => (files.includes(file) ? read(file) : null)),
    ...withoutPromptViolations(files, read),
    ...recipeRoleGateViolations(files, read),
    ...errorCodeStatusViolations(files, read),
    ...dirLayoutViolations(files, read, inTemplate(files, read)),
  ]);
}

/**
 * Notices from 85 % of a hard limit (leesbudget/AC-2); never a violation.
 * @param {string} root
 * @returns {Promise<string[]>}
 */
export async function docsMessages(root = '.') {
  const files = trackedFiles(root);
  const limit = limitMessages((file) => (files.includes(file) ? readFileSync(path.join(root, file), 'utf8') : null));
  return Promise.resolve([...limit, ...normMessagesFromGit(root)]);
}

/**
 * The shrink check on norms against `git merge-base origin/main HEAD` (spec krimp-op-normen) and the keeping of
 * changelog fragments that are already on that base (rule 17, lesson #877) and of the released changelog sections
 * (rule 19, lesson #837), the AC coverage (rule 6, ADR 0104) and the AC text after a test change (rule 20, lesson
 * #940); never in the baseline.
 * Without a base it is red, locally and in CI (krimp-op-normen/AC-5, spec gate-basis).
 * @param {string} root
 * @returns {Promise<Violation[]>}
 */
export async function docsShrink(root = '.') {
  return Promise.resolve([
    ...indexWithoutFile(root),
    ...withoutBase(root),
    ...normsFromGit(root),
    ...fragmentPreservation(root),
    ...changelogPreservation(root),
    ...coverageShrink(root),
    ...creditShrink(root),
    ...growthShrink(root),
  ]);
}

/** Rule 25 on the tracked files, in the template only. @param {string} root @returns {Violation[]} */
function creditShrink(root) {
  const files = trackedFiles(root);
  /** @param {string} file */
  const read = (file) => readFileSync(path.join(root, file), 'utf8');
  return inTemplate(files, read) ? creditViolations(files, read) : [];
}

/** Rule 26, in the template only. @param {string} root @returns {Violation[]} */
function growthShrink(root) {
  /** @param {string} file */
  const read = (file) => readFileSync(path.join(root, file), 'utf8');
  return inTemplate(trackedFiles(root), read) ? growthViolations(root) : [];
}

const CREDIT_SOURCES = 'plugins/sources.json';
const CREDIT_NOTICES = 'plugins/THIRD-PARTY-NOTICES.md';
const CREDIT_SKILL = /^(?:starter\/)?\.claude\/skills\/([^/]+)\/SKILL\.md$/;
/** The accepted licences, each with the phrase that its block must hold; the owner adds others. */
const LICENCES = new Map([
  ['MIT', 'Permission is hereby granted, free of charge'],
  ['Apache-2.0', 'Apache License'],
]);
const CREDIT_LINE = /^`[^`]+`(?:, `[^`]+`)*\. Licences: `plugins\/THIRD-PARTY-NOTICES\.md`\.$/;

/** @param {string} what @param {string} message @returns {Violation} */
const credit = (what, message) => ({ key: `docs:credit:${what}`, message });
/** @param {unknown} value */
const filled = (value) => typeof value === 'string' && value.trim() !== '';
/** @param {unknown} value */
const filledList = (value) => Array.isArray(value) && value.every(filled);
/** The value when it is a string, else '': `String()` accepts an array and can throw. @param {unknown} value */
const textOf = (value) => (typeof value === 'string' ? value : '');

/** The text below each `## Sources` heading up to the next heading; inside a code fence there is none. @param {string} text */
function sourcesSections(text) {
  /** @type {string[][]} */
  const sections = [];
  /** @type {string[] | undefined} */
  let current;
  let open = '';
  for (const line of text.split('\n')) {
    if (open !== '') {
      if (closingFence(line, open)) open = '';
    } else if (line.startsWith('## ')) {
      current = /^## Sources[ \t\r]*$/.test(line) ? [] : undefined;
      if (current !== undefined) sections.push(current);
      continue;
    } else open = FENCE.exec(line)?.[1] ?? '';
    current?.push(line);
  }
  return sections.map((lines) => lines.join('\n').trim());
}

/**
 * The ids under `## Sources`: null without the heading, undefined when the section is not the one line.
 * @param {string} text @returns {string[] | null | undefined}
 */
function creditIds(text) {
  const sections = sourcesSections(text);
  if (sections.length === 0) return null;
  const line = sections[0] ?? '';
  if (sections.length > 1 || !CREDIT_LINE.test(line)) return undefined;
  // The last span is the path of the notices.
  return [...line.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? '').slice(0, -1);
}

/** The names of the fields of an entry that are missing, empty or not accepted. @param {unknown} entry */
function entryFaults(entry) {
  const field = (/** @type {string} */ name) => fieldOf(entry, name);
  const licence = textOf(field('licence'));
  const copyright = field('copyright');
  const skills = field('skills');
  const uses = isObject(skills) ? Object.values(Object(skills)) : [];
  const faults = {
    id: !filled(field('id')),
    repository: !textOf(field('repository')).startsWith('https://'),
    commit: !/^[0-9a-f]{40}$/i.test(textOf(field('commit'))),
    licence: !LICENCES.has(licence),
    copyright: !filledList(copyright) || (licence !== 'Apache-2.0' && Object(copyright).length === 0),
    skills: uses.length === 0,
    use: uses.some((use) => !['pattern', 'text'].includes(textOf(fieldOf(use, 'use')))),
    paths: uses.some((use) => !filledList(fieldOf(use, 'paths')) || Object(fieldOf(use, 'paths')).length === 0),
  };
  return Object.entries(faults).flatMap(([name, bad]) => (bad ? [name] : []));
}

/**
 * Whether the notices have `## <id>` with a `text` block that holds the licence phrase and every copyright line.
 * @param {string} notices @param {unknown} entry
 */
function hasNotice(notices, entry) {
  const id = textOf(fieldOf(entry, 'id')).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = `^## ${id}[ \\t\\r]*\n(?:(?!## |\`\`\`).*\n)*?\`\`\`text[ \\t\\r]*\n([\\s\\S]*?)^\`\`\``;
  const block = new RegExp(pattern, 'm').exec(notices)?.[1];
  const phrase = LICENCES.get(textOf(fieldOf(entry, 'licence')));
  const holders = fieldOf(entry, 'copyright');
  if (block === undefined || phrase === undefined || !block.includes(phrase)) return false;
  // A holder is a whole line: a shortened name is another holder.
  const held = new Set(block.split('\n').map((line) => line.trim()));
  return (Array.isArray(holders) ? holders : []).every((holder) => held.has(textOf(holder).trim()));
}

/** The entries of plugins/sources.json, or the violation that says why there are none. @param {string} text */
function creditEntries(text) {
  try {
    const sources = fieldOf(JSON.parse(text), 'sources');
    if (Array.isArray(sources)) return { entries: /** @type {unknown[]} */ (sources), broken: [] };
    return { entries: [], broken: [credit('sources:shape', `${CREDIT_SOURCES}: no list under \`sources\``)] };
  } catch {
    return { entries: [], broken: [credit('sources:json', `${CREDIT_SOURCES} is not JSON`)] };
  }
}

/** @typedef {{ file: string, skill: string, ids: string[] | undefined }} Section */

/**
 * The violations of one entry: its fields, its id, its notice and its skills.
 * @param {unknown} entry @param {{ notices: string, sections: Section[], twice: boolean }} context
 */
function entryViolations(entry, { notices, sections, twice }) {
  const id = textOf(fieldOf(entry, 'id'));
  const faults = entryFaults(entry);
  const skills = fieldOf(entry, 'skills');
  const unused = Object.keys(isObject(skills) ? Object(skills) : {}).filter(
    (skill) => !sections.some((section) => section.skill === skill && section.ids?.includes(id)),
  );
  return [
    ...faults.map((name) => credit(`${id}:${name}`, `${CREDIT_SOURCES}: ${id}: missing or bad \`${name}\``)),
    ...(twice ? [credit(`${id}:twice`, `${CREDIT_SOURCES}: the id ${id} is there twice`)] : []),
    ...(hasNotice(notices, entry)
      ? []
      : [credit(`${id}:notice`, `${CREDIT_NOTICES}: no \`## ${id}\` with its licence text and copyright lines`)]),
    ...unused.map((skill) =>
      credit(`${id}:unused:${skill}`, `${CREDIT_SOURCES}: ${id} names ${skill}, which has no such id in ## Sources`),
    ),
  ];
}

/** The violations of one `## Sources`. @param {Section} section @param {unknown[]} entries @returns {Violation[]} */
function sectionViolations({ file, skill, ids }, entries) {
  if (ids === undefined) {
    const form = `\`<id>\`. Licences: \`${CREDIT_NOTICES}\`.`;
    return [credit(`${file}:section`, `${file}: ## Sources is not the one line ${form}`)];
  }
  const named = (/** @type {string} */ id) =>
    entries.some((entry) => fieldOf(entry, 'id') === id && fieldOf(fieldOf(entry, 'skills'), skill) !== undefined);
  return ids.flatMap((id, at) => {
    if (ids.indexOf(id) !== at) return [credit(`${file}:twice:${id}`, `${file}: ${id} is there twice`)];
    if (named(id)) return [];
    return [credit(`${file}:entry:${id}`, `${file}: no entry ${id} in ${CREDIT_SOURCES} that names ${skill}`)];
  });
}

/**
 * Rule 25: the `## Sources` of the skills, plugins/sources.json and the notices name each other (skill-size-credit).
 * @param {readonly string[]} files @param {(file: string) => string} read @returns {Violation[]}
 */
export function creditViolations(files, read) {
  const sections = files.flatMap((file) => {
    const skill = CREDIT_SKILL.exec(file)?.[1];
    if (skill === undefined) return [];
    const ids = creditIds(read(file));
    return ids === null ? [] : [{ file, skill, ids }];
  });
  if (!files.includes(CREDIT_SOURCES)) {
    const missing = `${CREDIT_SOURCES} is missing while a skill has ## Sources`;
    return sections.length === 0 ? [] : [credit('sources:missing', missing)];
  }
  const { entries, broken } = creditEntries(read(CREDIT_SOURCES));
  if (broken.length > 0) return broken;
  const notices = files.includes(CREDIT_NOTICES) ? read(CREDIT_NOTICES) : '';
  const ids = entries.map((entry) => fieldOf(entry, 'id'));
  return [
    ...sections.flatMap((section) => sectionViolations(section, entries)),
    ...entries.flatMap((entry, at) =>
      entryViolations(entry, { notices, sections, twice: ids.indexOf(ids[at]) !== at }),
    ),
  ];
}

/**
 * Rule 6 against the merge-base with origin/main (ADR 0104): AC loss (AC-18), a new `status: gebouwd` (AC-19), a new
 * marker (AC-21) and a proposed spec that this PR builds (AC-33). Without a base this checks nothing; `withoutBase`
 * gives the strict violation for that (AC-26, spec gate-basis). An unreadable tree at the merge-base gives only
 * `docs:ac:basis-onleesbaar` (AC-29); so does a failed rename read.
 * @param {string} root
 * @returns {Violation[]}
 */
function coverageShrink(root) {
  const stand = coverageAgainstBase(root);
  const { sha, base, trees } = stand;
  if (sha === null || base === null || trees.base === null) return [];
  if (trees.base.unreadable) return [baseUnreadable(sha)];
  if (stand.renameError !== null)
    return [{ key: 'docs:ac:basis-onleesbaar', message: `ac-dekking: the renames are unknown; ${stand.renameError}` }];
  const oldTree = trees.base;
  const specs = [...stand.now.keys()].map((file) => {
    const oldPath = stand.renamed[file] ?? file;
    return { file, text: trees.now.read(file) ?? '', old: oldTree.read(oldPath), oldFile: oldPath };
  });
  const { files, read } = trees.now;
  // AC-35: an app may not change docs/template/, so a template update may bring a proposed spec with its tests.
  const template = inTemplate(files, (file) => read(file) ?? '{}');
  const ownSpecs = specs.filter(({ file }) => template || !file.startsWith('docs/template/'));
  return [
    ...acLoss({ base, now: stand.now, renamed: stand.renamed }, trees.now),
    ...specs.flatMap((spec) => [
      ...statusBuiltViolations(spec),
      ...markerViolations(spec),
      ...specHeadingsViolations(spec),
    ]),
    ...ownSpecs.flatMap(({ file, oldFile }) => proposalBuilt(file, stand.now.get(file), base.get(oldFile))),
    ...acTextViolations({ base: oldTree, now: trees.now, renamed: stand.renamed }),
  ];
}

/**
 * AC-29: a merge-base whose tree cannot be read is red; an empty base would give a silent green.
 * @param {string} sha @returns {Violation}
 */
function baseUnreadable(sha) {
  return {
    key: 'docs:ac:basis-onleesbaar',
    message: `ac-dekking: the tree at the merge-base ${sha} cannot be read (git ls-tree or git cat-file fails); the AC coverage against main checks nothing, fetch origin/main again (ADR 0104)`,
  };
}

/**
 * AC-19: a status line that starts with `status: gebouwd` and was not literally so on the merge-base.
 * @param {{ file: string, text: string, old: string | null }} spec
 * @returns {Violation[]}
 */
function statusBuiltViolations({ file, text, old }) {
  const line = builtLine(text);
  if (line === null || (old !== null && builtLine(old) === line)) return [];
  return [
    {
      key: `docs:${file}:status-gebouwd`,
      message: `${file}: nobody writes status: built any more; built follows from the AC coverage, the status line carries only proposed, approved or withdrawn (ADR 0104)`,
    },
  ];
}

/**
 * AC-21: an AC line with `(nog niet gebouwd)` that was not so on the merge-base.
 * @param {{ file: string, text: string, old: string | null }} spec
 * @returns {Violation[]}
 */
function markerViolations({ file, text, old }) {
  const earlier = old === null ? new Set() : acIds(old).marked;
  return [...acIds(text).marked]
    .filter((id) => !earlier.has(id))
    .map((id) => id.replace(/^.*\//, ''))
    .map((ac) => ({
      key: `docs:${file}:merkteken:${ac}`,
      message: `${file}: ${ac} gets "(not yet built)"; that marker is withdrawn, an AC without a test is not built anyway (ADR 0104)`,
    }));
}

/**
 * AC-33, AC-34: a spec that is `voorstel` in the worktree, was not `goedgekeurd` on the merge-base and gets a built AC
 * that was not built there; one violation per spec with those ACs in natural order.
 * @param {string} file @param {Coverage | undefined} now @param {Coverage | undefined} old
 * @returns {Violation[]}
 */
function proposalBuilt(file, now, old) {
  if (now?.owner !== 'voorstel' || old?.owner === 'goedgekeurd') return [];
  const acs = now.built.filter((ac) => !old?.built.includes(ac));
  if (acs.length === 0) return [];
  return [
    {
      key: `docs:${file}:proposed-built`,
      message: `${file}: this PR builds ${acs.join(', ')}, but the spec is still proposed; set status: approved, the owner's merge is the decision (R-WORK-08, ADR 0104)`,
    },
  ];
}

/**
 * AC-18: an AC that was built on the merge-base in a `goedgekeurde` spec still is in the worktree, or has the withdrawn
 * form there. A spec that disappears or becomes `vervallen` lets go of its tests (OV-8). A renamed spec (`renamed`:
 * new path to old path) compares with its old name; the key carries the new name.
 * @param {{ base: ReadonlyMap<string, Coverage>, now: ReadonlyMap<string, Coverage>, renamed: Readonly<Record<string, string>> }} stand
 * @param {import('../../rails/hooks/lib/ac-coverage.mjs').Boom} currentTree
 * @returns {Violation[]}
 */
function acLoss({ base, now, renamed }, currentTree) {
  const newPath = new Map(Object.entries(renamed).map(([fresh, old]) => [old, fresh]));
  return [...base].flatMap(([oldPath, old]) => {
    const file = newPath.get(oldPath) ?? oldPath;
    const fresh = now.get(file);
    if (old.owner !== 'goedgekeurd' || fresh === undefined || fresh.owner === 'vervallen') return [];
    const { name, namespace } = specNames(file, currentTree.read(file) ?? '');
    return old.built
      .filter((ac) => !fresh.built.includes(ac) && !fresh.lapsed.includes(ac))
      .map((ac) => ({
        key: `docs:ac:${name}:${ac}`,
        message: `${file}: ${ac} was built on main, but no test file that counts for it names ${namespace ?? name}/${ac} any more; restore the test, put the test file that names the id directly after its own Test: label (one path per label), or withdraw the AC (Withdrawn by ADR <number>; ADR 0104)`,
      }));
  });
}

/** The word-table concepts whose headings a released section may carry in either language. */
const CHANGELOG_HEADING_CONCEPTS = ['updateHeading', 'fragmentKind'];

/**
 * A heading unit whose text is a word of a changelog heading concept, written in its Dutch form (`### When updating` is
 * `### Bij een update`, `### Added` is `### Toegevoegd`); any other unit unchanged. The detector masks these parsed
 * headings, so without this a translated heading would read as a non-Dutch unit that went.
 * @param {string} text
 */
function canonicalChangelogUnit(text) {
  const match = /^(#{1,6} )(.+?)[ \t]*$/.exec(text);
  if (match === null) return text;
  const [, marker = '', word = ''] = match;
  const lower = word.charAt(0).toLowerCase() + word.slice(1);
  for (const name of CHANGELOG_HEADING_CONCEPTS) {
    const exact = canonical(name, word);
    if (exact !== undefined) return `${marker}${exact}`;
    const capital = word === lower ? undefined : canonical(name, lower);
    if (capital !== undefined) return `${marker}${capital.charAt(0).toUpperCase()}${capital.slice(1)}`;
  }
  return text;
}

/** The text units of one changelog section, headings canonical. @param {string} section */
const changelogUnits = (section) => markdownUnits(section).map((unit) => canonicalChangelogUnit(unit.text));

/**
 * Why a changed released section is no translation out of Dutch, or null when it is one (spec
 * english-conversion-docs, D1): B1 and B2 equal to the base, the same number of text units, and each unit paired by
 * position either equal or Dutch on the base and English on the head (`isEnglish`; "not Dutch" would let a short
 * Dutch edit such as `- aangepast` pass). Pairing by position also refuses an added or dropped paragraph, which B2
 * does not count, and a reordering.
 * @param {string} before
 * @param {string} after
 * @param {{ prefixes: readonly import('./rename-map.mjs').Entry[], keywords: readonly string[] }} context
 * @returns {string | null}
 */
function notATranslation(before, after, { prefixes, keywords }) {
  const shape = bucketCompare(before, after, prefixes)[0] ?? structureCompare(before, after)[0];
  if (shape !== undefined) return shape;
  const [old, next] = [changelogUnits(before), changelogUnits(after)];
  if (old.length !== next.length) return `structure: text units: ${old.length} -> ${next.length}`;
  for (const [index, unit] of old.entries()) {
    const head = next[index] ?? '';
    if (unit === head) continue;
    const offending = !isDutch(unit, keywords) ? unit : !isEnglish(head, keywords) ? head : undefined;
    if (offending !== undefined) return `not a translation from Dutch: "${offending.slice(0, 60)}"`;
  }
  return null;
}

/** A retention check that could not read the base (lesson #1171). @param {string} line @param {string} appFault @returns {Violation} */
function notRead(line, appFault) {
  return { key: `docs:${line}:unreadable-base`, message: `${line}: the merge-base cannot be read; ${appFault}` };
}

/**
 * Rule 19 (lesson #837, spec english-conversion-docs D1): a released section of docs/template-changelog.md on the
 * merge-base with origin/main stays, keeps its heading line byte for byte, and changes only by a translation out of
 * Dutch (also uncommitted in the working tree). `template:release` takes only fragments, so any other edit of a released
 * section falls outside every release. A new section is allowed; without a merge-base or without the file on the base
 * nothing is checked.
 * @param {string} root
 * @returns {Violation[]}
 */
function changelogPreservation(root) {
  const base = baseOf(root);
  if (base === null) return [];
  const old = fileAtBase(root, base, CHANGELOG);
  if (old.error !== null) return [notRead('changelog-behoud', old.error)];
  if (old.text === null) return [];
  const filePath = path.join(root, CHANGELOG);
  const now = releaseTexts(existsSync(filePath) ? readFileSync(filePath, 'utf8') : '');
  const context = { prefixes: activeRidPrefixes(root) ?? [], keywords: readParserKeywords(root) };
  const fix = `restore it and put the change in a fragment in ${FRAGMENT_MAP}/`;
  return [...releaseTexts(old.text)].flatMap(([version, section]) => {
    const head = now.get(version);
    const key = `docs:changelog-behoud:${version}`;
    if (head === section) return [];
    if (head === undefined)
      return [{ key, message: `${CHANGELOG}: the released section [${version}] is gone; ${fix}` }];
    if (head.split('\n')[0] !== section.split('\n')[0])
      return [{ key, message: `${CHANGELOG}: the heading of the released section [${version}] changed; ${fix}` }];
    const reason = notATranslation(section, head, context);
    if (reason === null) return [];
    return [
      {
        key,
        message: `${CHANGELOG}: the released section [${version}] changed beyond a translation (${reason}); ${fix}`,
      },
    ];
  });
}

/**
 * Rule 17 (lesson #877): a changelog fragment that is already on the merge-base with origin/main is not yet released
 * and may not change (status M, also uncommitted in the worktree). A PR on a reused branch name silently overwrote the
 * item of an earlier PR this way. Deleting is allowed (`template:release`), adding too; without a merge-base this checks
 * nothing.
 * @param {string} root
 * @returns {Violation[]}
 */
function fragmentPreservation(root) {
  const base = baseOf(root);
  if (base === null) return [];
  const diff = readGit(root, ['diff', '--name-status', '--no-renames', '-z', base, '--', `${FRAGMENT_MAP}/`]);
  if (diff.error !== null) return [notRead('fragment-behoud', diff.error)];
  const fields = diff.out.split('\0').filter(Boolean);
  /** @type {Violation[]} */
  const violations = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const [status, filePath] = [fields[i], fields[i + 1] ?? ''];
    const name = path.posix.basename(filePath);
    if (status !== 'M' || name === 'README.md') continue;
    violations.push({
      key: `docs:fragment-behoud:${name}`,
      message: `${filePath} is already on main and not released yet; restore it and add a new fragment (e.g. with suffix -2)`,
    });
  }
  return violations;
}

/**
 * Rule 15: the form of every changelog fragment; the reason comes from `fragmentError`, the same check as `template:release`.
 * @param {readonly string[]} files
 * @param {(file: string) => string} read
 * @returns {Violation[]}
 */
function fragmentViolations(files, read) {
  const map = `${FRAGMENT_MAP}/`;
  return files
    .filter((file) => file.startsWith(map) && file !== `${map}README.md`)
    .flatMap((file) => {
      const name = file.slice(map.length);
      const appFault = fragmentError(name, read(file));
      return appFault === null ? [] : [{ key: `docs:changelog-fragment:${name}`, message: `${file}: ${appFault}` }];
    });
}

const RULEBOOK = 'docs/framework.md';
const ADR_MAP = 'docs/adr/';
const ARCHIVE = 'docs/adr/archief/';
const SPEC_ARCHIVE = 'docs/specs/archief/';

/** Line number (1-based) of a position in a text. @param {string} text @param {number} index */
function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

/**
 * Rule 8: `framework §N` or `framework.md §N` points to an existing section: the anchors §1–§12 and §11a, or a
 * `## <n>.` heading of the rulebook (§13, §8a; ADR 0065 point 3). ADRs (also the archive) fall outside it: they do not
 * change, their anchors stay.
 * @param {readonly string[]} files @param {(file: string) => string} read @returns {Violation[]}
 */
function paragraphViolations(files, read) {
  const headings = new Set(
    files.includes(RULEBOOK) ? [...read(RULEBOOK).matchAll(/^## (\d+[a-z]?)\./gm)].map(([, n = '']) => n) : [],
  );
  const anchor = (/** @type {string} */ n) => n === '11a' || (/^\d+$/.test(n) && Number(n) >= 1 && Number(n) <= 12);
  const valid = (/** @type {string} */ n) => anchor(n) || headings.has(n);
  return files
    .filter((file) => file.endsWith('.md') && !ADR_DIRS.some((map) => file.startsWith(map)))
    .flatMap((file) => {
      const text = read(file);
      const appFault = [...text.matchAll(/\bframework(?:\.md)?`?\s?§(\d+[a-z]?)/g)].filter(([, n = '']) => !valid(n));
      return appFault.map((match) => ({
        key: `docs:${file}:paragraaf:§${match[1] ?? ''}`,
        message: `${file}:${String(lineOf(text, match.index))}: framework §${match[1] ?? ''} does not exist; the rulebook has §1–§12, §11a and its own \`## <n>.\` headings (framework §9)`,
      }));
    });
}

/**
 * A path in the rulebook has an extension or ends with `/`. So `origin/main`, `application/json` and a lint rule such as
 * `rails/classes` do not count as a path.
 * @param {string} id
 */
function rulebookPath(id) {
  return looksLikePath(id) && /(?:\.\w+|\/)$/.test(id);
}

/**
 * When a path starts with a tracked top directory or a tracked top file, with `./` or with an alias (`#core/…`), only a
 * match from the root counts. A bare name or relative path (`queries.ts`, `features/`) counts when a tracked file ends
 * with it, like rule 1.
 * @param {string} id @param {readonly string[]} files
 */
function rulebookPathTracked(id, files) {
  const filePath = id.replace(/^\.\//, '');
  const top = filePath.split('/')[0] ?? '';
  const fromRoot =
    id.startsWith('./') || id.startsWith('#') || files.some((file) => file === top || file.startsWith(`${top}/`));
  if (!fromRoot) return pathExists(filePath, files);
  const target = targetPath(filePath);
  return files.some((file) => file === target || file.startsWith(`${target}/`));
}

/**
 * Tracked (or a directory with tracked files), or a runtime artefact that git does not track: a path that `.gitignore`
 * ignores, also when it does not exist (`.claude/hooks/.cache/`), or a path behind a symlink (`node_modules/.bin` in a
 * copy with `node_modules` as a link). The closing `/` stays: that way a directory rule matches without the directory too.
 * Only a tracked `.gitignore` counts: `.git/info/exclude` and the global `core.excludesFile` differ per machine
 * (lesson #390). `-v -z` gives source, line, pattern and path; a negation (`!…`) does not ignore.
 * @param {string} root @param {string} id @param {readonly string[]} files
 */
function rulebookPathExists(root, id, files) {
  const filePath = id.replace(/^\.\//, '');
  if (rulebookPathTracked(id, files)) return true;
  const { status, stdout, stderr } = spawnSync('git', ['check-ignore', '-v', '-z', '--stdin', '--no-index'], {
    cwd: root,
    input: `${filePath}\0`,
    encoding: 'utf8',
    // Git translates its messages; the C locale keeps "beyond a symbolic link" language-independent.
    env: { ...process.env, LC_ALL: 'C' },
  });
  if (status === 128) return stderr.includes('beyond a symbolic link');
  const [source = '', , pattern = ''] = stdout.split('\0');
  return status === 0 && path.basename(source) === '.gitignore' && files.includes(source) && !pattern.startsWith('!');
}

// A backtick path with `(nog niet gebouwd)` or `(not yet built)` directly after it (spec english-conversion-expand/AC-33).
const RULEBOOK_PATH = new RegExp(`\`([^\`\\n]+)\`( ${eitherName('pathMarker', '(nog niet gebouwd)')})?`, 'g');

/**
 * Rule 9: every backtick path in the rulebook exists, or is directly followed by `(nog niet gebouwd)`; that marker on an
 * existing path is an error too.
 * @param {string} root @param {string} text @param {readonly string[]} files @returns {Violation[]}
 */
function rulebookPathViolations(root, text, files) {
  return [...text.matchAll(RULEBOOK_PATH)].flatMap((match) => {
    const [, id = '', marking] = match;
    if (!rulebookPath(id)) return [];
    const exists = rulebookPathExists(root, id, files);
    if (exists === (marking === undefined)) return [];
    const spot = `${RULEBOOK}:${String(lineOf(text, match.index))}`;
    return exists
      ? [
          {
            key: `docs:${RULEBOOK}:markering:${id}`,
            message: `${spot}: \`${id}\` exists, remove "(not yet built)" (framework §9)`,
          },
        ]
      : [
          {
            key: `docs:${RULEBOOK}:pad:${id}`,
            message: `${spot}: \`${id}\` does not exist; put "(not yet built)" directly after it (framework §9)`,
          },
        ];
  });
}

const R_ID = /\bR-[A-Z]+-\d+(?![\d-])/g;

/**
 * Rule 10: an R-id in `.claude/rules/*` is literally in the rulebook, and the rulebook defines every R-id once (a
 * definition starts the line, possibly after a bullet). When a prefix in `.kit/rename-map.json` is on `both` or
 * `new-only`, an id under the other name of its prefix counts too, and an id defined under both names is a duplicate
 * under its Dutch id (spec english-conversion-expand/AC-28). The shrink check (`norms.mjs`, krimp-op-normen/AC-1) also
 * checks duplicate definitions in the fixed pattern, outside the baseline.
 * @param {readonly string[]} files @param {(file: string) => string} read @param {readonly RenameEntry[]} prefixes
 * @returns {Violation[]}
 */
function rIdViolations(files, read, prefixes) {
  const book = files.includes(RULEBOOK) ? read(RULEBOOK) : '';
  const known = new Set([...book.matchAll(R_ID)].map(([id]) => id));
  const found = (/** @type {string} */ id) => known.has(id) || known.has(otherRid(id, prefixes) ?? '');
  const pathRules = files
    .filter((file) => file.startsWith('.claude/rules/'))
    .flatMap((file) =>
      [...new Set([...read(file).matchAll(R_ID)].map(([id]) => id))]
        .filter((id) => !found(id))
        .map((id) => ({ key: `docs:${file}:r-id:${id}`, message: `${file}: ${id} is not in ${RULEBOOK}` })),
    );
  /** @type {Map<string, string[]>} */
  const definitions = new Map();
  for (const [, id = ''] of book.matchAll(/^\s*(?:[-*]\s+)?(?:\*\*)?(R-[A-Z]+-\d+[a-z]?)(?![\w-])/gm)) {
    const nl = dutchRid(id, prefixes);
    definitions.set(nl, [...(definitions.get(nl) ?? []), id]);
  }
  return [
    ...pathRules,
    ...[...definitions]
      .filter(([, forms]) => forms.length > 1)
      .map(([id, forms]) => {
        const names = [...new Set(forms)];
        return {
          key: `docs:${RULEBOOK}:r-id-dubbel:${id}`,
          message: `${RULEBOOK}: ${id} is in it more than once${names.length > 1 ? ` (as ${names.join(' and ')})` : ''}`,
        };
      }),
  ];
}

// Rule 12: words that make a norm, as a whole word; Dutch and English, each with its conjugations (#402: a too narrow
// regex stays silently green, so test/rails/check-docs-how-norm.test.ts pins every form). Left out on purpose: words
// that also describe ("dient als", "vereist", "eist", "dwingt af"): text under the "Hoe" heading may say what a check
// does. A word group may run over one line break, not over a blank line.
const WHITE = '(?:[ \\t]+|[ \\t]*\\n[ \\t]*)';
const NORM_WORD = new RegExp(
  `\\b(?:nooit|never|alleen|uitsluitend|exclusively|only|altijd|always|moet(?:en)?|must|should|shall|verboden|forbidden|mag${WHITE}niet|mogen${WHITE}niet|may${WHITE}not|verplicht(?:e|en)?|mandatory)\\b`,
  'gi',
);
// The heading bare, as a Markdown heading or bold, with or without a colon; text after it belongs to the section. Dutch
// or English from rails/hooks/lib/bilingual.mjs (spec english-conversion-expand/AC-13).
const HOW_HEADING = new RegExp(`^(?:#{1,6}\\s+)?(?:\\*\\*)?${alternation('normHeading')}(?:\\*\\*)?:?(?:\\*\\*)?(.*)$`);

/**
 * The sections under "Hoe (geen norm)" up to the next Markdown heading. Lines in a code block become empty (a
 * `# commentaar` in it is no heading), so line numbers stay right. @param {string} text
 */
function howSections(text) {
  /** @type {{ lines: string[], start: number }[]} */
  const sections = [];
  /** @type {{ lines: string[], start: number } | undefined} */
  let section;
  let fence = '';
  text.split('\n').forEach((line, index) => {
    const inCode = fence !== '' || FENCE.test(line);
    if (fence !== '') fence = closingFence(line, fence) ? '' : fence;
    else fence = FENCE.exec(line)?.[1] ?? '';
    const heading = inCode ? null : HOW_HEADING.exec(line);
    if (heading !== null) sections.push((section = { lines: [heading[1] ?? ''], start: index }));
    else if (!inCode && /^#{1,6}\s/.test(line)) section = undefined;
    else section?.lines.push(inCode ? '' : line);
  });
  return sections;
}

/**
 * Rule 12 (lesson #393): under "Hoe (geen norm)" in `.claude/rules/*.md` there is no norm word. Such a section calls
 * itself non-binding, so a norm there falls outside the rulebook (R-DOC-03) and outside the R-id checks (rule 10,
 * krimp-op-normen). Code spans do not count (`--only` is an option).
 * @param {readonly string[]} files @param {(file: string) => string} read @returns {Violation[]}
 */
function howNormViolations(files, read) {
  return files
    .filter((file) => file.startsWith('.claude/rules/') && file.endsWith('.md'))
    .flatMap((file) =>
      howSections(read(file)).flatMap(({ lines, start }) => {
        const text = lines.join('\n').replace(CODESPAN, (span) => span.replace(/[^\n]/g, ' '));
        return [...text.matchAll(NORM_WORD)].map(({ 0: word, index }) => ({
          key: `docs:${file}:hoe-norm:${word.toLowerCase().replace(/\s+/g, '-')}`,
          message: `${file}:${String(start + 1 + text.slice(0, index).split('\n').length - 1)}: "${word.replace(/\s+/g, ' ')}" under "How (not a norm)" is a norm without an R-id; put it as a rule with an R-id in ${RULEBOOK} and above "How" (R-DOC-03), or describe it without a normative word`,
        }));
      }),
    );
}

/**
 * The template itself: `maintenance.repository` is in `.claude/gates.json` (an app does not have that field).
 * @param {readonly string[]} files @param {(file: string) => string} read
 */
function inTemplate(files, read) {
  return (
    files.includes('.claude/gates.json') &&
    fieldOf(fieldOf(gatesOf(read('.claude/gates.json')), 'onderhoud'), 'repository') !== undefined
  );
}

const APP_MD = 'docs/app.md';
const APP_MD_TEXT =
  '# Template repository\n\nThis repository contains the template. An app from the starter has its own `docs/app.md`.\n';
const APP_MD_DIFFERS =
  'differs from the fixed text; every session loads this file, so a change goes along in scripts/kit/check-docs.mjs';
const APP_MD_MISSING = 'is missing; CLAUDE.md imports it';

/** Does the text outside a code block have a line that is only `@docs/app.md` (an import of Claude Code)? @param {string} text */
function importsAppMd(text) {
  let fence = '';
  return text.split('\n').some((line) => {
    const inCode = fence !== '' || FENCE.test(line);
    if (fence !== '') fence = closingFence(line, fence) ? '' : fence;
    else fence = FENCE.exec(line)?.[1] ?? '';
    return !inCode && line.trim() === `@${APP_MD}`;
  });
}

/**
 * Rule 13 (spec app-agentregels): `docs/app.md` is in the template (`maintenance.repository` in gates.json) equal to
 * `APP_MD_TEXT`: the file is in every session and `docs/**` lands without the owner, this script does not. Everywhere:
 * when `CLAUDE.md` imports the file, it is tracked. Key `docs:app-md:<…>`.
 * @param {readonly string[]} files @param {(file: string) => string} read @returns {Violation[]}
 */
function appMdViolations(files, read) {
  /** @param {string} message @returns {Violation} */
  const appFault = (message) => ({ key: `docs:app-md:${message}`, message: `${APP_MD}: ${message}` });
  if (!files.includes(APP_MD))
    return files.includes('CLAUDE.md') && importsAppMd(read('CLAUDE.md')) ? [appFault(APP_MD_MISSING)] : [];
  return inTemplate(files, read) && read(APP_MD) !== APP_MD_TEXT ? [appFault(APP_MD_DIFFERS)] : [];
}

/**
 * @param {readonly string[]} files
 * @param {(file: string) => string} read
 * @returns {Violation[]}
 */
function identifierViolations(files, read) {
  const scripts = Object.keys(packageScripts(read('package.json')));
  const instructions = [
    'AGENTS.md',
    'CLAUDE.md',
    ...files.filter((file) => file.startsWith('.claude/') && file.endsWith('.md')),
  ];
  // Only the script name, not the path rule, also in the binding docs (spec vereiste-checks/AC-4).
  const onlyScripts = files.filter(
    (file) => SCRIPT_DOCS.includes(file) || (file.startsWith('docs/operations/') && file.endsWith('.md')),
  );
  return [
    ...instructions.map((file) => ({ file, paden: true })),
    ...onlyScripts.map((file) => ({ file, paden: false })),
  ]
    .filter(({ file }) => files.includes(file))
    .flatMap(({ file, paden }) =>
      [...read(file).matchAll(/`([^`\n]+)`/g)].flatMap(([, id = '']) => {
        const script = /^pnpm ([\w:-]+)/.exec(id)?.[1];
        if (script !== undefined && !PNPM_COMMANDS.has(script) && !scripts.includes(script))
          return [
            {
              key: `docs:${file}:script:${script}`,
              message: `${file}: \`pnpm ${script}\` does not exist in package.json`,
            },
          ];
        if (!paden || !looksLikePath(id) || pathExists(id, files)) return [];
        return [{ key: `docs:${file}:pad:${id}`, message: `${file}: \`${id}\` does not exist in the repo` }];
      }),
    );
}

/** @param {string} text */
export function packageScripts(text) {
  /** @type {unknown} */
  const pkg = JSON.parse(text);
  if (
    typeof pkg !== 'object' ||
    pkg === null ||
    !('scripts' in pkg) ||
    typeof pkg.scripts !== 'object' ||
    pkg.scripts === null
  )
    return {};
  return { ...pkg.scripts };
}

/** @param {string} id */
export function looksLikePath(id) {
  if (id.startsWith('/') || /[*<>{}…\s]/.test(id)) return false;
  return /^[\w.#-]*\/[\w.\-/]*$/.test(id) || /^[\w.-]+\.(md|ts|tsx|mjs|js|json|yaml|yml|sql|sh|css|toml)$/.test(id);
}

/**
 * The path a reference points to: alias step (`#core/…` to `src/core/…`) and the closing `/` removed.
 * @param {string} id
 */
export function targetPath(id) {
  return id
    .replace(/^#(core|web|shared|api)\//, 'src/$1/')
    .replace(/^#core\//, 'src/core/')
    .replace(/\/$/, '');
}

/**
 * @param {string} id
 * @param {readonly string[]} files
 */
export function pathExists(id, files) {
  const target = targetPath(id);
  return files.some(
    (file) =>
      file === target || file.endsWith(`/${target}`) || file.startsWith(`${target}/`) || file.includes(`/${target}/`),
  );
}

/**
 * @param {string} root
 * @param {readonly string[]} files
 * @param {(file: string) => string} read
 * @returns {Violation[]}
 */
function linkViolations(root, files, read) {
  return files
    .filter((file) => (file.startsWith('docs/') || file === 'README.md') && file.endsWith('.md'))
    .flatMap((file) =>
      [...read(file).matchAll(/\]\(([^)\s]+)\)/g)].flatMap(([, link = '']) => {
        if (/^(https?:|mailto:|#)/.test(link)) return [];
        const target = decodeURIComponent(link.split('#')[0] ?? '');
        if (linkTargets(file, target).some((target) => existsSync(path.join(root, target)))) return [];
        return [{ key: `docs:${file}:link:${link}`, message: `${file}: link to ${link} points to nothing` }];
      }),
    );
}

/**
 * Where a relative link may land. Within `docs/adr/` and `archief/` (framework §10) a link from the archive reads as if
 * the file were still in `docs/adr/`, and an ADR target in `docs/adr/` also resolves to `archief/`. A spec with an owner
 * status may not change in content, so from a spec too an ADR target resolves to `archief/`. Likewise the spec archive
 * (ADR 0080): a link from `docs/specs/archief/` reads as if in `docs/specs/`, and a target `docs/specs/<naam>.md`
 * resolves from `docs/adr/**` and `docs/specs/**` also to `docs/specs/archief/`. Elsewhere only the literal path
 * applies: those links move along to the new path (ADR 0053 point 4). `docs/template/adr/` and `docs/template/specs/`
 * have no archive (ADR 0089 point 1): the literal path applies there.
 * @param {string} file @param {string} target
 */
function linkTargets(file, target) {
  const asSpec = file.startsWith(SPEC_ARCHIVE) ? `docs/specs/${path.posix.basename(file)}` : file;
  const targets = [
    ...(asSpec === file ? [] : [path.posix.join(path.posix.dirname(file), target)]),
    ...adrLinkTargets(asSpec, target),
  ];
  if (!/^docs\/(?:adr|specs)\//.test(file)) return targets;
  return targets.flatMap((filePath) =>
    /^docs\/specs\/[^/]+\.md$/.test(filePath) ? [filePath, filePath.replace('docs/specs/', SPEC_ARCHIVE)] : [filePath],
  );
}

/** The targets for the ADR archive (ADR 0053 point 4). @param {string} file @param {string} target */
function adrLinkTargets(file, target) {
  const literal = path.posix.join(path.posix.dirname(file), target);
  if (SPEC_FILE.test(file) && /^docs\/adr\/\d{4}-[^/]+\.md$/.test(literal))
    return [literal, literal.replace(ADR_MAP, ARCHIVE)];
  if (path.posix.dirname(file) !== 'docs/adr' && path.posix.dirname(file) !== 'docs/adr/archief') return [literal];
  const asActive = path.posix.join(ADR_MAP, target);
  return [
    literal,
    asActive,
    ...[literal, asActive].flatMap((filePath) =>
      /^docs\/adr\/\d{4}-[^/]+\.md$/.test(filePath) ? [filePath.replace(ADR_MAP, ARCHIVE)] : [],
    ),
  ];
}

/**
 * ADR 0080 and 0095: a status line in `docs/specs/` or `docs/template/specs/` no longer has `; gevalideerd: <sha>`; the
 * form is `status: gebouwd`, and an existing `# #<PR>` is a comment.
 * @param {readonly string[]} files @param {(file: string) => string} read
 * @returns {Violation[]}
 */
function statusFormViolations(files, read) {
  const specs = files.filter((file) => /^docs\/(?:template\/)?specs\/[^/]+\.md$/.test(file));
  return specs.flatMap((file) => {
    const sha = /^status: gebouwd # #(\d+); gevalideerd: (\S+)/m.exec(read(file));
    return sha === null
      ? []
      : [
          {
            key: `docs:${file}:gevalideerd`,
            message: `${file}: status line with gevalideerd: ${sha[2] ?? ''}; write status: built # #${sha[1] ?? ''} (ADR 0080)`,
          },
        ];
  });
}

const TEMPLATE_ADR_MAP = 'docs/template/adr/';
const TEMPLATE_SPEC_MAP = 'docs/template/specs/';

/**
 * Rule 16 (R-CI-06, vervallen-documenten-weg/AC-6): in `docs/template/specs/` and `docs/template/adr/` there is no
 * document with status `vervallen` or `vervangen door NNNN`; git is the history. `docs/specs/` and `docs/adr/` (an app)
 * fall outside it.
 * @param {readonly string[]} files
 * @param {(file: string) => string} read
 * @returns {Violation[]}
 */
function lapsedInTemplateViolations(files, read) {
  const adrs = files.filter((file) => file.startsWith(TEMPLATE_ADR_MAP) && adrNumber(file) !== undefined);
  const specs = files.filter((file) => file.startsWith(TEMPLATE_SPEC_MAP) && SPEC_FILE.test(file));
  const lapsedAdr = adrs.filter((file) => {
    const status = adrStatus(read(file));
    return status === 'vervallen' || status?.startsWith('vervangen door ') === true;
  });
  const lapsedSpec = specs.filter((file) => ownerStatus(read(file)) === 'vervallen');
  return [...lapsedAdr, ...lapsedSpec].map((file) => ({
    key: `docs:${file}:vervallen-in-template`,
    message: `${file}: a withdrawn or superseded document does not belong in docs/template/ (R-CI-06); move living ACs to a living spec and delete it, git is the history`,
  }));
}

/**
 * @param {readonly string[]} files
 * @param {(file: string) => string} read
 * @param {ReadonlyMap<string, Coverage>} coverage the AC coverage of the worktree
 * @returns {Violation[]}
 */
function statusViolations(files, read, coverage) {
  const adrs = files.filter((file) => adrNumber(file) !== undefined);
  const specs = files.filter((file) => SPEC_FILE.test(file));
  return [
    ...duplicateAdrNumbers(adrs),
    ...invalidAdrNames(files),
    ...adrHeadingViolations(adrs, read),
    ...adrs
      .filter((file) => !ADR_STATUS.test(read(file)))
      .map((file) => ({
        key: `docs:${file}:status`,
        message: `${file}: status not one of proposed | accepted | superseded by NNNN | withdrawn`,
      })),
    ...specs.flatMap((file) => specViolations({ file, text: read(file) }, files, coverage.get(file))),
  ];
}

/**
 * Rules 3, 7 and 14 for one spec. The owner status reads an old `status: gebouwd` as `goedgekeurd`; the state of rules 7
 * and 14 comes from `named` of the AC coverage (ADR 0104): both write to the baseline, where `gebouwd` would give an app
 * new keys (AC-22, AC-23).
 * @param {{ file: string, text: string }} spec @param {readonly string[]} files @param {Coverage | undefined} coverage
 * @returns {Violation[]}
 */
function specViolations({ file, text }, files, coverage) {
  // A key or heading in both languages at once is always an error (spec english-conversion-expand/AC-34).
  const double = bothNames(file, text.replaceAll('\r\n', '\n'));
  const status = ownerStatus(text);
  if (status === undefined)
    return [
      ...double,
      {
        key: `docs:${file}:status`,
        message: `${file}: status not one of proposed | approved | built | withdrawn`,
      },
    ];
  const named = coverage?.named ?? [];
  const stand = stateOf(status, named, coverage?.living ?? []);
  // Rule 7 (`:vorm`) when proposed and when approved as long as not every live AC is named (AC-23).
  const formApplies = status === 'voorstel' || (status === 'goedgekeurd' && stand !== 'gebouwd');
  return [
    ...double,
    ...specFormViolations(file, text, status),
    ...(stand === 'niet' ? [] : deadPathViolations({ file, text, formApplies }, files, named)),
    ...disciplineViolations({ file, text, status, formApplies }, files),
  ];
}

/**
 * "Hergebruik en UX" when approved (also an old `status: gebouwd`); without that section the template is not checked.
 * @param {string} file @param {string} text @param {string} status
 * @returns {Violation[]}
 */
function specFormViolations(file, text, status) {
  const reuse = new RegExp(`^## ${eitherName('specHeading', 'Hergebruik en UX')}\\n+(?!##)\\S`, 'm').test(text);
  if (status === 'goedgekeurd' && !reuse)
    return [
      {
        key: `docs:${file}:hergebruik`,
        message: `${file}: ${status}, but the section "Reuse and UX" is missing or empty`,
      },
    ];
  return skeletonViolations(file, text);
}

// Fenced code blocks are not handled separately: a `## ` in a code block closes the section too.
/**
 * The text under `## <kop>…` (the Dutch or English spec heading) up to the next `## ` heading, or undefined.
 * @param {string} text @param {string} heading
 */
function section(text, heading) {
  const start = new RegExp(`^## ${eitherName('specHeading', heading)}\\b[^\\n]*$`, 'm').exec(text);
  if (start === null) return undefined;
  const rest = text.slice(start.index + start[0].length);
  const end = /^## /m.exec(rest);
  return end === null ? rest : rest.slice(0, end.index);
}

/**
 * Spec discipline: `⚠ open` (a question without a recommendation) blocks approved; every path in "Kopieer de vorm van"
 * exists as long as building is still to come (`formApplies`: proposed, or approved with state not or partly; AC-23).
 * @param {{ file: string, text: string, status: string, formApplies: boolean }} spec @param {readonly string[]} files
 * @returns {Violation[]}
 */
function disciplineViolations({ file, text, status, formApplies }, files) {
  const open = section(text, 'Open vragen') ?? '';
  const form = section(text, 'Kopieer de vorm van') ?? '';
  const missing = [...form.matchAll(/`([^`\n]+)`/g)]
    .map((match) => (match[1] ?? '').replace(/:\d+(-\d+)?$/, ''))
    .filter(
      (id) =>
        looksLikePath(id) && !files.some((file) => file === targetPath(id) || file.startsWith(`${targetPath(id)}/`)),
    );
  return [
    // Also `⚠️` (with U+FE0F), capitals and a line without a bullet count as an open question.
    ...(status === 'goedgekeurd' && /⚠️?\s*open\b/i.test(open)
      ? [{ key: `docs:${file}:open-vraag`, message: `${file}: ${status}, but "Open questions" still holds "⚠ open"` }]
      : []),
    ...(formApplies && missing.length > 0
      ? [
          {
            key: `docs:${file}:vorm`,
            message: `${file}: "Copy the shape of" names paths that do not exist: ${missing.join(', ')}`,
          },
        ]
      : []),
  ];
}

// Rule 14: a full repo path under a code directory, with extension and without glob or placeholder; a line number does not count.
const REPO_PATH = /^(?:src|scripts|rails|test|e2e|db|deploy|\.claude|\.github)\/[\w.\-/]*\.[a-z]+$/;

// A path between backticks with the marker after it: spaces or tabs, or one line break with indentation (`WHITE`), no empty line.
// The markers in Dutch or English, without `(nog niet gebouwd)` (spec english-conversion-expand/AC-10).
const PATH_WITH_MARKER = new RegExp(
  `\`([^\`\\n]+)\`(${WHITE}(?:${['(vervallen)', '(nieuw)', '(voorbeeld)'].map((mark) => eitherName('pathMarker', mark)).join('|')}))?`,
  'g',
);

/**
 * The text that rule 14 checks: without the list item (`AC_ITEM`, gebouwd-zonder-nummer/AC-30) of an own AC that
 * no test file names (AC-22), and without "Kopieer de vorm van" as long as rule 7 checks that section (no double report).
 * @param {{ file: string, text: string, formApplies: boolean }} spec @param {readonly string[]} named
 */
function deadPathText({ file, text, formApplies }, named) {
  const { own } = specNames(file, text);
  const withoutItems = text
    .replaceAll('\r\n', '\n')
    .replace(AC_ITEM, (item, before, ac) => (own.has(before) && !named.includes(ac) ? '' : item));
  const form = formApplies ? section(withoutItems, 'Kopieer de vorm van') : undefined;
  return form === undefined ? withoutItems : withoutItems.replace(form, '\n');
}

/**
 * Rule 14 (lesson #738, ADR 0104): an approved spec with at least one AC that a test file names, names no repo path that
 * does not exist, unless `(vervallen)`, `(nieuw)` or `(example)` follows it, after whitespace with at most one line break
 * (ADR 0095), or it is in the list item of an AC that no test file names (gebouwd-zonder-nummer/AC-22, R-DOC-10).
 * One key per path, so the ratchet keeps existing hits in the baseline.
 * @param {{ file: string, text: string, formApplies: boolean }} spec @param {readonly string[]} files
 * @param {readonly string[]} named the own ACs that any test file names (`AC-n`)
 * @returns {Violation[]}
 */
function deadPathViolations({ file, text, formApplies }, files, named) {
  const existing = new Set(files);
  const dead = [...deadPathText({ file, text, formApplies }, named).matchAll(PATH_WITH_MARKER)]
    .filter((match) => match[2] === undefined)
    .map((match) => (match[1] ?? '').replace(/:\d+(-\d+)?$/, ''))
    // The app file is optional and exists only in an app with own path rows (spec app-padtabel).
    .filter((filePath) => REPO_PATH.test(filePath) && filePath !== APP_FILE && !existing.has(filePath));
  return [...new Set(dead)].map((filePath) => ({
    key: `docs:${file}:dood-pad:${filePath}`,
    message: `${file}: built spec names \`${filePath}\`, which does not exist; put "(withdrawn)", "(new)" or "(example)" directly after it (lesson #738)`,
  }));
}

const MINI_HEADINGS = selectDutch('specHeading', [
  'Doel',
  'Rollen en wie wat ziet',
  'Routes en foutcodes',
  'Acceptatiecriteria',
  'Hergebruik en UX',
]);
const TEMPLATE = new RegExp(`^${eitherName('specFrontKey', 'sjabloon')}:[ \\t]*(.*?)\\s*$`, 'm');

/**
 * ADR 0046 point 13: `sjabloon: mini` (or `template: mini`) is the marker of the mini spec (`docs/specs/_mini.md`); it
 * has fixed headings, each in Dutch or English (spec english-conversion-expand/AC-10).
 * @param {string} file @param {string} text
 * @returns {Violation[]}
 */
function skeletonViolations(file, text) {
  const value = TEMPLATE.exec(text.split(/^---\s*$/m)[1] ?? '')?.[1];
  if (value === undefined) return [];
  const key = `docs:${file}:sjabloon`;
  if (value !== 'mini') return [{ key, message: `${file}: template is "${value}"; only "mini" exists` }];
  const missing = MINI_HEADINGS.filter(
    (heading) => !new RegExp(`^## ${eitherName('specHeading', heading)}\\s*$`, 'm').test(text),
  );
  return missing.length === 0
    ? []
    : [
        {
          key,
          message: `${file}: mini spec lacks the headings ${missing.map((heading) => `"${heading}"`).join(', ')}`,
        },
      ];
}

/**
 * @param {readonly string[]} files
 * @param {(file: string) => string} read
 * @param {string | null} app the text of the tracked app file, or null
 * @returns {Violation[]}
 */
function mirrorViolations(files, read, app) {
  if (!files.includes('.claude/gates.json')) return [];
  const { raw, appGlobs } = together(gatesOf(read('.claude/gates.json')), app);
  const owners = codeownersViolations(raw, files.includes(CODEOWNERS) ? read(CODEOWNERS) : null, appGlobs);
  if (!files.includes(CODEOWNERS) || !files.includes('.claude/settings.json')) return owners;
  const lists = listsOf(raw);
  const name = lists?.altijdVragen === undefined ? 'voorReview' : 'altijdVragen';
  const ask = new Set(askEditPaths(read('.claude/settings.json')));
  return [
    ...owners,
    ...(lists === null ? [] : askViolations(new Set(lists.altijdVragen ?? lists.voorReview ?? []), name, ask)),
    ...maintenanceViolations(fieldOf(raw, 'onderhoud')),
    ...templateViolations(fieldOf(raw, 'template'), fieldOf(raw, 'onderhoud')),
  ];
}

const PATHS = '.claude/gates.json: paden.';

/**
 * The parsed gates.json in the Dutch form (spec english-conversion-expand, deel F): English keys and values count as the
 * Dutch ones. When both names of one key are in it, the raw form; `pathsViolations` reports that error (D8).
 * @param {string} text @returns {unknown}
 */
function gatesOf(text) {
  /** @type {unknown} */
  const raw = JSON.parse(text);
  try {
    return dutchGates(raw);
  } catch {
    return raw;
  }
}

/**
 * The parsed gates.json merged with the app file (spec app-padtabel) and the globs from the app file. When the app file
 * is invalid, only gates.json: `appViolations` reports that error.
 * @param {unknown} gates @param {string | null} appText @returns {{ raw: unknown, appGlobs: string[] }}
 */
function together(gates, appText) {
  if (appText === null) return { raw: gates, appGlobs: [] };
  try {
    /** @type {unknown} */
    const app = dutchGates(JSON.parse(appText), APP_FILE);
    const raw = combined(gates, app);
    return { raw, appGlobs: Object.keys(object(fieldOf(app, 'paden'))) };
  } catch {
    return { raw: gates, appGlobs: [] };
  }
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/** @param {unknown} value @returns {Record<string, unknown>} */
const object = (value) => (isObject(value) ? value : {});

const APP_MESSAGE = `${APP_FILE}: `;
const APP_TEMPLATE =
  'exists in the template itself (maintenance.repository is in .claude/gates.json); app rows belong in an app';

/**
 * The app file (spec app-padtabel, Design "check-docs, new rules"): only `$comment` and `paden`, `paden` an object, the
 * same row rules as gates.json, no altijdVragen, no decision agent, no glob that gates.json already has, and not in the
 * template itself. Key `docs:gates-app:<…>`.
 * @param {string} gatesText @param {string | null} appText @returns {Violation[]}
 */
function appViolations(gatesText, appText) {
  if (appText === null) return [];
  /** @param {string} message @returns {Violation} */
  const appFault = (message) => ({ key: `docs:gates-app:${message}`, message: `${APP_MESSAGE}${message}` });
  /** @type {unknown} */
  const gates = gatesOf(gatesText);
  const inTemplate = fieldOf(fieldOf(gates, 'onderhoud'), 'repository') !== undefined ? [appFault(APP_TEMPLATE)] : [];
  /** @type {unknown} */
  let app;
  try {
    app = JSON.parse(appText);
  } catch (error) {
    return [...inTemplate, appFault(`no valid JSON (${error instanceof Error ? error.message : String(error)})`)];
  }
  try {
    app = dutchGates(app, APP_FILE);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return [...inTemplate, { key: `docs:gates-app:${message}`, message }];
  }
  const form = isObject(app) ? Object.keys(app).filter((key) => key !== '$comment' && key !== 'paden') : [];
  const paden = fieldOf(app, 'paden');
  const heading = [...inTemplate, ...form.map((key) => appFault(`unexpected key name ${key}`))];
  if (!isObject(paden)) return [...heading, appFault('paden is no object')];
  const template = Object.keys(templatePaths(gates));
  const keys = pathsKeys(appText);
  const double = [...new Set(keys.filter((key, index) => keys.indexOf(key) !== index))];
  return [
    ...heading,
    ...double.map((glob) => appFault(`paden.${glob}: duplicate key`)),
    ...Object.entries(paden).flatMap(([glob, row]) =>
      appRowMessages(glob, row, template.includes(glob)).map((message) => appFault(`paden.${glob}: ${message}`)),
    ),
  ];
}

/** `paden` of gates.json, or empty when it is unreadable (`pathsViolations` reports that). @param {unknown} gates */
function templatePaths(gates) {
  try {
    return pathsOf(gates) ?? {};
  } catch {
    return {};
  }
}

/**
 * Messages for one app row: the row rules of gates.json without the coherence rule, plus what only the template may do.
 * @param {string} glob @param {unknown} row @param {boolean} inTemplate @returns {string[]}
 */
function appRowMessages(glob, row, inTemplate) {
  const readable = rowErrors(row).length === 0;
  return [
    ...(glob.startsWith('!') ? ['a glob does not start with !'] : []),
    ...rowErrors(row),
    ...(readable && fieldOf(row, 'schrijven') === 'altijdVragen'
      ? ['altijdVragen is possible only in the template (floor and ask mirror); use voorReview with besluit-pr']
      : []),
    ...(readable && fieldOf(row, 'besluit') === 'agent' ? ['besluit agent is possible only in the template'] : []),
    ...(inTemplate ? ['is already in .claude/gates.json; narrow it with an own glob'] : []),
  ];
}

/**
 * The path table (spec padtabel, Werking 6, AC-3, AC-4, AC-9 to AC-11): the old form is red (migration message), both
 * forms at once or `paden` not an object too; further per row an unknown column or value, `{}`, `!` key, a duplicate key
 * in the raw text (`JSON.parse` silently keeps the last), the coherence rules and the floor (every VLOER path its own row
 * altijdVragen/besluit-pr).
 * @param {string} text
 * @returns {Violation[]}
 */
function pathsViolations(text) {
  /** @type {unknown} */
  const raw = JSON.parse(text);
  /** @type {Record<string, unknown> | null} */
  let paden;
  try {
    paden = pathsOf(raw);
  } catch (error) {
    return [{ key: 'docs:paden:vorm', message: error instanceof Error ? error.message : String(error) }];
  }
  if (paden === null) return [{ key: 'docs:paden:oude-vorm', message: OLD_FORM_WITHOUT_PATHS }];
  const keys = pathsKeys(text);
  const double = [...new Set(keys.filter((key, index) => keys.indexOf(key) !== index))];
  const messages = [
    ...double.map((glob) => ({ glob, message: 'duplicate key' })),
    ...Object.entries(paden).flatMap(([glob, row]) => rowMessages(glob, row).map((message) => ({ glob, message }))),
    ...FLOOR.filter((glob) => !onFloor(paden[glob])).map((glob) => ({
      glob,
      message: 'floor: needs altijdVragen and besluit-pr',
    })),
  ];
  return messages.map(({ glob, message }) => ({
    key: `docs:paden:${glob}:${message}`,
    message: `${PATHS}${glob}: ${message}`,
  }));
}

/** @param {unknown} row */
function onFloor(row) {
  return fieldOf(row, 'schrijven') === 'altijdVragen' && fieldOf(row, 'besluit') === 'besluit-pr';
}

/**
 * Messages for one row: `!` key, unreadable (`rowErrors`) or against the coherence.
 * @param {string} glob @param {unknown} row @returns {string[]}
 */
function rowMessages(glob, row) {
  const errors = [...(glob.startsWith('!') ? ['a glob does not start with !'] : []), ...rowErrors(row)];
  if (rowErrors(row).length > 0) return errors;
  const write = String(fieldOf(row, 'schrijven') ?? 'vrij');
  const decision = String(fieldOf(row, 'besluit') ?? 'eigenaar');
  return [
    ...errors,
    ...(write === 'altijdVragen' && decision !== 'besluit-pr' ? ['altijdVragen requires besluit besluit-pr'] : []),
    ...(WRITING.findIndex((level) => level === write) >= 1 && decision === 'agent'
      ? [`schrijven ${write} with besluit agent`]
      : []),
  ];
}

/**
 * The keys of the object `paden` (directly under the root) as they stand in the raw text, duplicates included.
 * @param {string} text @returns {string[]}
 */
export function pathsKeys(text) {
  /** @type {string[]} */
  const keys = [];
  /** @type {{ key: string | null }[]} */
  const stack = [];
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '{' || char === '[') stack.push({ key: null });
    else if (char === '}' || char === ']') stack.pop();
    else if (char === '"') {
      const { end, key } = readString(text, index);
      const above = stack.at(-1);
      if (above !== undefined && key !== null) above.key = key;
      const table = stack[0]?.key;
      if (key !== null && stack.length === 2 && (table === 'paden' || table === 'paths')) keys.push(key);
      index = end;
    }
  }
  return keys;
}

/**
 * The string that opens at `begin`: the index of the closing `"`, and the content when a `:` follows (a key), else null.
 * @param {string} text @param {number} begin
 */
function readString(text, begin) {
  const end = stringEnd(text, begin);
  const colon = /\s*:/y;
  colon.lastIndex = end + 1;
  return { end, key: colon.test(text) ? String(JSON.parse(text.slice(begin, end + 1))) : null };
}

/** The index of the closing `"` of the string that opens at `begin`. @param {string} text @param {number} begin */
function stringEnd(text, begin) {
  let index = begin + 1;
  while (index < text.length && text[index] !== '"') index += text[index] === '\\' ? 2 : 1;
  return index;
}

/** The derived lists (ADR 0079), or null when the reader throws; `pathsViolations` reports that error. @param {unknown} raw */
function listsOf(raw) {
  try {
    return derived(raw);
  } catch {
    return null;
  }
}

/**
 * The Edit rules in `ask` are exactly the derived `altijdVragen` (old form without that list: `voorReview`; ADR 0045 point 9).
 * @param {ReadonlySet<string>} source @param {string} name @param {ReadonlySet<string>} ask
 * @returns {Violation[]}
 */
function askViolations(source, name, ask) {
  return [
    ...[...source]
      .filter((path) => !ask.has(path))
      .map((path) => ({
        key: `docs:spiegel:ask:${path}`,
        message: `${name} names ${path}, \`ask\` in .claude/settings.json does not`,
      })),
    ...[...ask]
      .filter((path) => !source.has(path))
      .map((path) => ({
        key: `docs:spiegel:voorreview:${path}`,
        message: `\`ask\` names ${path}, ${name} in .claude/gates.json does not`,
      })),
  ];
}

/** `onderhoud` is missing or exactly `{ "repository": "<owner>/<repo>" }` (ADR 0045 point 8); the same form check as the role gate. @param {unknown} value @returns {Violation[]} */
function maintenanceViolations(value) {
  try {
    maintenanceOf(value);
    return [];
  } catch (error) {
    return [{ key: 'docs:gates:onderhoud', message: error instanceof Error ? error.message : String(error) }];
  }
}

/**
 * Spec template-repo AC-2: `template` is mandatory and exactly `{ "repository": "<owner>/<repo>" }` (the same form check
 * as the role gate), and `maintenance.repository`, when it is validly there, equals `template.repository`.
 * @param {unknown} value @param {unknown} maintenance @returns {Violation[]}
 */
function templateViolations(value, maintenance) {
  if (value === undefined) return [{ key: 'docs:gates:template', message: '.claude/gates.json: template is missing' }];
  let template;
  try {
    template = templateOf(value);
  } catch (error) {
    return [{ key: 'docs:gates:template', message: error instanceof Error ? error.message : String(error) }];
  }
  let maintenanceRepo;
  try {
    maintenanceRepo = maintenanceOf(maintenance)?.repository;
  } catch {
    // maintenanceViolations already reports the form of onderhoud.
    return [];
  }
  if (template === undefined || maintenanceRepo === undefined || maintenanceRepo === template.repository) return [];
  return [
    {
      key: 'docs:gates:template-onderhoud',
      message: `.claude/gates.json: maintenance.repository (${maintenanceRepo}) differs from template.repository (${template.repository})`,
    },
  ];
}

/**
 * Spec leerlus-bewijs AC-22: when `leerpunt` exists in .claude/gates.json, `lesson.accounts` is a non-empty list of
 * exactly `{ "id": <positief geheel getal>, "login": "<naam>" }`; the same rule as the issue check (`ownerIds`).
 * @param {string} text @returns {Violation[]}
 */
function lessonAccountsViolations(text) {
  const raw = gatesOf(text);
  if (fieldOf(raw, 'leerpunt') === undefined) return [];
  if (ownerIds(fieldOf(fieldOf(raw, 'leerpunt'), 'accounts')) !== null) return [];
  return [
    {
      key: 'docs:gates:leerpunt-accounts',
      message:
        '.claude/gates.json: lesson.accounts is no non-empty list of { "id": <positive integer>, "login": "<name>" } (spec leerlus-bewijs AC-22)',
    },
  ];
}

/** The lines of a CODEOWNERS text without empty lines and without alignment. @param {string} text */
function codeownersLines(text) {
  return text
    .split('\n')
    .map((line) => line.trim().replace(/\s+/g, ' '))
    .filter((line) => line !== '');
}

/**
 * CODEOWNERS equals the derivation from the path table for the first handle of `goedkeurders` (ADR 0089, spec
 * templateregime AC-3): line by line, in the same order (the last matching pattern wins), alignment does not count.
 * In the old form or with an unreadable `paden` there is no derivation; `pathsViolations` reports that error. A missing
 * file and a glob that GitHub reads differently (`codeownersText` throws) are a message too.
 * @param {unknown} raw the parsed gates.json, merged with the app file
 * @param {string | null} text the content of CODEOWNERS, or null when the file is missing
 * @param {readonly string[]} appGlobs the globs from the app file (an error in it names `.claude/gates.app.json`)
 * @returns {Violation[]}
 */
function codeownersViolations(raw, text, appGlobs) {
  const key = 'docs:spiegel:codeowners';
  try {
    if (pathsOf(raw) === null) return [];
  } catch {
    return [];
  }
  const owner = firstApprover(raw);
  if (owner === null)
    return [
      { key, message: `.claude/gates.json: approvers is empty; ${CODEOWNERS} cannot be derived from the path table` },
    ];
  if (text === null)
    return [{ key, message: `${CODEOWNERS} is missing; generate it from the path table with \`${REPAIR}\`` }];
  /** @type {string[]} */
  let expected;
  try {
    expected = codeownersLines(codeownersText(raw, owner, appGlobs));
  } catch (error) {
    return [
      { key, message: `${CODEOWNERS} cannot be derived: ${error instanceof Error ? error.message : String(error)}` },
    ];
  }
  const state = codeownersLines(text);
  const index = expected.findIndex((line, number) => line !== state[number]);
  const first = index === -1 && state.length > expected.length ? expected.length : index;
  if (first === -1) return [];
  const difference = `expected "${expected[first] ?? '(no line)'}", found "${state[first] ?? '(no line)'}"`;
  return [
    {
      key,
      message: `${CODEOWNERS} does not equal the derivation from the path table for @${owner} (first difference: ${difference}); fix it with \`${REPAIR}\``,
    },
  ];
}

/**
 * `merge` (ADR 0069; stays until ADR 0089 point 9): the mode is `eigenaar` or `niet-kritiek`; `pnpm pr:merge`,
 * `pnpm pr:reply` (ADR 0120) and the role gate read it; `pnpm pr:log` (ADR 0102) and `pnpm pr:snapshot` (ADR 0119) use the anchor check without the mode.
 * @param {string} text
 * @returns {Violation[]}
 */
export function mergeModeViolations(text) {
  const raw = gatesOf(text);
  const mode = typeof raw === 'object' && raw !== null && 'merge' in raw ? raw.merge : undefined;
  return mode === undefined || mode === 'eigenaar' || mode === 'niet-kritiek'
    ? []
    : [
        {
          key: 'docs:merge',
          message: `.claude/gates.json: merge is ${JSON.stringify(mode)}, not "eigenaar" or "niet-kritiek"`,
        },
      ];
}

/**
 * `werkmapNegeer` (ADR 0045 point 23): a list of paths under `.claude/`, without `..`, of which nothing is tracked.
 * @param {readonly string[]} files
 * @param {string} text
 * @returns {Violation[]}
 */
function worktreeIgnoreViolations(files, text) {
  const config = gatesOf(text);
  const list =
    typeof config === 'object' && config !== null
      ? Object.entries(config).find(([n]) => n === 'werkmapNegeer')?.[1]
      : undefined;
  if (list === undefined) return [];
  const key = 'docs:werkmapNegeer';
  if (!Array.isArray(list) || !list.every((filePath) => typeof filePath === 'string'))
    return [{ key, message: '.claude/gates.json: werkmapNegeer must be a list of strings' }];
  return list.flatMap((filePath) => {
    const outside = !filePath.startsWith('.claude/') || filePath === '.claude/' || filePath.split('/').includes('..');
    if (outside) return [{ key: `${key}:${filePath}`, message: `werkmapNegeer: ${filePath} is not under .claude/` }];
    const tracked = files.some((file) => (filePath.endsWith('/') ? file.startsWith(filePath) : file === filePath));
    return tracked ? [{ key: `${key}:${filePath}`, message: `werkmapNegeer: ${filePath} is tracked` }] : [];
  });
}

/**
 * The paths from `Edit(…)` in `permissions.ask`.
 * @param {string} text
 * @returns {string[]}
 */
function askEditPaths(text) {
  /** @type {unknown} */
  const settings = JSON.parse(text);
  const permissions =
    typeof settings === 'object' && settings !== null && 'permissions' in settings ? settings.permissions : undefined;
  const ask = typeof permissions === 'object' && permissions !== null && 'ask' in permissions ? permissions.ask : [];
  return (Array.isArray(ask) ? ask : [])
    .map((entry) => (typeof entry === 'string' ? /^Edit\((.+)\)$/.exec(entry)?.[1] : undefined))
    .filter((entry) => entry !== undefined);
}

// Exceptions to check 5 (owner decision, 2026-10-12). Architect and tester write in a gate on purpose: specs and ADRs
// (check-spec-approval guards status `goedgekeurd`), also those of the template under `docs/template/` (spec
// templateregime AC-10; the rest of `docs/template/**` stays closed), and test paths (the role gate guards existing
// tests). Developer and main session are exempt: for them the role gate handles gates with ask/deny
// (rails/hooks/lib/role-gate.mjs, decideByRole).
/** @type {Record<string, (config: { testpaden: string[] }) => string[]>} */
const WRITE_RIGHT_FREE = {
  architect: () => ['docs/adr/**', 'docs/specs/**', 'docs/template/adr/**', 'docs/template/specs/**'],
  tester: (config) => config.testpaden,
};
const WRITE_RIGHT_ALL = new Set(['developer', 'hoofdsessie']);

/**
 * Check 5: a role may not write in a gate without ask/deny. Only the file-name gates from `testpaden` (starting with
 * `**\/`, like `**\/*.test.*`) do not count: they overlap with every directory, also `docs/adr/**`, and the role gate
 * guards an existing test file (existingTest). Directory gates (`test/**`, `e2e/**`, `db/tests/**`) do count: only the
 * tester writes there (WRITE_RIGHT_FREE).
 * On the merged object (spec app-padtabel): an app row counts too.
 * @param {string} text
 * @param {string | null} app the text of the tracked app file, or null
 * @returns {Violation[]}
 */
function writeRightViolations(text, app) {
  const raw = together(gatesOf(text), app).raw;
  const entry = (/** @type {string} */ key) =>
    typeof raw === 'object' && raw !== null ? Object.entries(raw).find(([name]) => name === key)?.[1] : undefined;
  const strings = (/** @type {unknown} */ value) => (Array.isArray(value) ? value.map(String) : []);
  const testpaden = strings(entry('testpaden'));
  const nameGates = testpaden.filter((glob) => glob.startsWith('**/'));
  const gates = (listsOf(raw)?.gates ?? []).filter((gate) => !nameGates.includes(gate));
  const roles = entry('schrijfrecht');
  if (typeof roles !== 'object' || roles === null) return [];
  return Object.entries(roles)
    .filter(([role]) => !WRITE_RIGHT_ALL.has(role))
    .flatMap(([role, globs]) => {
      const free = WRITE_RIGHT_FREE[role]?.({ testpaden }) ?? [];
      return strings(globs)
        .filter((glob) => !free.includes(glob))
        .flatMap((glob) => gates.filter((gate) => globsOverlap(glob, gate)).map((gate) => ({ role, glob, gate })));
    })
    .map(({ role, glob, gate }) => ({
      key: `docs:schrijfrecht:${role}:${glob}:${gate}`,
      message: `.claude/gates.json: schrijfrecht of ${role} (${glob}) overlaps with gate ${gate}`,
    }));
}

/**
 * Glob as NFA steps (the same language as globMatch in rails/hooks/lib/role-gate.mjs): `*`, `**`, `**\/` and `?`.
 * A step reads one character: a literal character, 'segment' (no `/`) or 'alles'.
 * @typedef {{ from: number, to: number, read: string | null }} Step
 * @param {string} glob
 * @returns {{ steps: Step[], end: number }}
 */
function globNfa(glob) {
  /** @type {Step[]} */
  const steps = [];
  let state = 0;
  let extra = glob.length + 1;
  for (let index = 0; index < glob.length; index += 1) {
    const next = state + 1;
    if (glob.startsWith('**/', index)) {
      const middle = extra++;
      steps.push({ from: state, to: next, read: null }, { from: state, to: middle, read: 'alles' });
      steps.push({ from: middle, to: middle, read: 'alles' }, { from: middle, to: next, read: '/' });
      index += 2;
    } else if (glob.startsWith('**', index)) {
      steps.push({ from: state, to: next, read: null }, { from: state, to: state, read: 'alles' });
      index += 1;
    } else if (glob[index] === '*') {
      steps.push({ from: state, to: next, read: null }, { from: state, to: state, read: 'segment' });
    } else steps.push({ from: state, to: next, read: glob[index] === '?' ? 'segment' : (glob[index] ?? '') });
    state = next;
  }
  return { steps, end: state };
}

/**
 * Whether two read steps can read the same character.
 * @param {string} a
 * @param {string} b
 */
function readsMeet(a, b) {
  if (a === 'alles' || b === 'alles') return true;
  if (a === 'segment') return b !== '/';
  if (b === 'segment') return a !== '/';
  return a === b;
}

/**
 * Real overlap: is there a path that matches both globs (`docs/**` and `docs/framework.md`: yes)? Searches the product
 * of the two NFAs for a way from start to end.
 * @param {string} left
 * @param {string} right
 */
export function globsOverlap(left, right) {
  const a = globNfa(left);
  const b = globNfa(right);
  const seen = new Set(['0,0']);
  const queue = [[0, 0]];
  for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
    const [x = 0, y = 0] = item;
    if (x === a.end && y === b.end) return true;
    const moves = [
      ...a.steps.filter((s) => s.from === x && s.read === null).map((s) => [s.to, y]),
      ...b.steps.filter((s) => s.from === y && s.read === null).map((s) => [x, s.to]),
      ...a.steps
        .filter((s) => s.from === x && s.read !== null)
        .flatMap((s) =>
          b.steps
            .filter((t) => t.from === y && t.read !== null && readsMeet(s.read ?? '', t.read))
            .map((t) => [s.to, t.to]),
        ),
    ];
    for (const move of moves) {
      if (!seen.has(move.join(','))) {
        seen.add(move.join(','));
        queue.push(move);
      }
    }
  }
  return false;
}

// Run on its own this file would report nothing and exit with 0, while only the ratchet compares with .kit/baseline.json
// (lesson #693). So no silent green: point to the gate.
if (import.meta.main) {
  console.error(
    '✗ check-docs runs only through the ratchet (the comparison with .kit/baseline.json): use `pnpm ratchet` instead.',
  );
  process.exitCode = 1;
}
