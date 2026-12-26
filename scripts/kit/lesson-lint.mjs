// The leak rules and the form of a lesson that an app sends to the kit (spec app-lessons). Pure functions: no file, git or
// network. The command is app-lesson.mjs.

/** The form of a lesson, equal in meaning to the issue form of the kit (app-lessons/AC-13). */
export const LESSON_FORM = {
  /** @type {readonly { name: string, required: boolean }[]} in order, without `### ` */
  headings: [],
  /** @type {readonly string[]} */
  kinds: [],
  /** @type {readonly string[]} */
  places: [],
  /** @type {readonly string[]} the labels under Rationale, without the colon */
  rationale: [],
};

/** The words by which the kit reads a comment as a closing, both languages (app-lessons/AC-15). @type {readonly string[]} */
export const CLOSING_WORDS = [];

/**
 * What the linter compares with. `names` are the names of the app as they stand in their sources, `kitPaths` every path of
 * the kit, `folders` the top-level folders of the worktree, `commit` that of the birth card or null.
 * @typedef {{ kit: string, starter: string, commit: string | null, names: readonly string[],
 *   kitPaths: ReadonlySet<string>, folders: ReadonlySet<string> }} Facts
 */
/** @typedef {{ title?: string, body: string }} LessonText a comment has no title */
/** @typedef {'app name' | 'foreign link' | 'email address' | 'secret' | 'path not in the kit' | 'stack trace'} LeakRule */
/** A broken rule, in the order of the spec; `lines` are body lines from 1, each once. @typedef {{ rule: LeakRule, title: boolean, lines: number[] }} Leak */

/** The rules that a text breaks. @param {LessonText} text @param {Facts} facts @returns {Leak[]} */
export function leaks(text, facts) {
  throw new Error(`not implemented: ${text.body.length} ${facts.kit}`);
}

/** What the line of the command says about the leaks, never a matched text (app-lessons/AC-23). @param {readonly Leak[]} found @returns {string} */
export function leakLine(found) {
  throw new Error(`not implemented: ${found.length}`);
}

/** What is wrong with the form of a new or updated lesson, each as `missing: Cost`. @param {{ title: string, body: string }} text @returns {string[]} */
export function formProblems(text) {
  throw new Error(`not implemented: ${text.title.length}`);
}

/** The name on the one signal line under Source, or null. @param {string} body @returns {string | null} */
export function signalName(body) {
  throw new Error(`not implemented: ${body.length}`);
}

/** Whether the kit would read this comment as a closing. @param {string} body @returns {boolean} */
export function readsAsClosing(body) {
  throw new Error(`not implemented: ${body.length}`);
}
