// The versions in the workflows of the starter (scripts/kit/starter-assemble.mjs; #1609). A workflow under
// starter/github/workflows names its actions with a placeholder; the assembly puts in the SHA with version comment, and
// the version of mise, that the template's own .github/workflows run on. So Renovate keeps one place up to date. The
// reader is line based (no YAML package is a dependency): a `uses` line in another form stops the assembly.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { AssembleError } from './starter-error.mjs';

const WORKFLOWS = '.github/workflows';
const IS_WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const COMMENT = /^\s*#/;
const USES = /\buses["']?\s*:/;
const PIN = /^(\s*(?:- )?uses: ([^@\s"']+)@)([0-9a-f]{40} # \S+)$/;
const LOCAL = /^\s*(?:- )?uses: \.\//;
const VERSION = /^(\s+version: )(.+)$/;

/** @typedef {{ kind: 'pin' | 'version', action: string, head: string, value: string }} Found */

/**
 * Every line of a workflow with what it pins: an action, or the `version` input of the action above it.
 * @param {string} text @param {string} file
 * @returns {{ line: string, found: Found | null }[]}
 */
function readLines(text, file) {
  let action = '';
  return text.split('\n').map((line, index) => {
    // A new step, or a local action, ends the reach of the action above it.
    if (/^\s*- /.test(line) || LOCAL.test(line)) action = '';
    if (COMMENT.test(line) || LOCAL.test(line)) return { line, found: null };
    const [, head = '', name = '', pin = ''] = PIN.exec(line) ?? [];
    if (name !== '') {
      action = name;
      return { line, found: { kind: 'pin', action, head, value: pin } };
    }
    if (USES.test(line)) {
      throw new AssembleError(
        `${file} line ${String(index + 1)} cannot be read; write "uses: <action>@<full SHA> # <version>": ${line.trim()}`,
      );
    }
    const [, versionHead = '', version = ''] = VERSION.exec(line) ?? [];
    if (version === '') return { line, found: null };
    return { line, found: { kind: 'version', action, head: versionHead, value: version } };
  });
}

/** @param {{ kind: string, action: string }} found */
const nameOf = ({ kind, action }) => (kind === 'pin' ? action : `version of ${action === '' ? '(no action)' : action}`);

/** The versions in the template's own workflows, by name; two for one name is an error. @param {string} repo */
export function templateVersions(repo) {
  /** @type {Map<string, string>} */
  const versions = new Map();
  const files = readdirSync(path.join(repo, WORKFLOWS)).filter((name) => IS_WORKFLOW.test(`${WORKFLOWS}/${name}`));
  for (const name of files) {
    const file = `${WORKFLOWS}/${name}`;
    for (const { found } of readLines(readFileSync(path.join(repo, file), 'utf8'), file)) {
      if (found === null) continue;
      const known = versions.get(nameOf(found));
      if (known !== undefined && known !== found.value) {
        throw new AssembleError(`${WORKFLOWS}: ${nameOf(found)} has two versions, ${known} and ${found.value}`);
      }
      versions.set(nameOf(found), found.value);
    }
  }
  return versions;
}

/** Whether a path in the app is a workflow, so its versions come from the template. @param {string} rel */
export const isWorkflow = (rel) => IS_WORKFLOW.test(rel);

/**
 * The text of a starter workflow with the versions of the template.
 * @param {string} text @param {string} file @param {Map<string, string>} versions
 */
export function withTemplateVersions(text, file, versions) {
  const lines = readLines(text, file);
  /** @param {string} kind @param {string} action */
  const count = (kind, action) => lines.filter(({ found }) => found?.kind === kind && found.action === action).length;
  return lines
    .map(({ line, found }) => {
      if (found === null) return line;
      const value = versions.get(nameOf(found));
      if (value === undefined) {
        throw new AssembleError(`${file}: ${nameOf(found)} has no counterpart in the template's ${WORKFLOWS}`);
      }
      // Without its own version the step would take the latest one.
      if (
        versions.has(nameOf({ ...found, kind: 'version' })) &&
        count('pin', found.action) !== count('version', found.action)
      ) {
        throw new AssembleError(`${file}: ${found.action} without a version, while the template pins one`);
      }
      return found.head + value;
    })
    .join('\n');
}
