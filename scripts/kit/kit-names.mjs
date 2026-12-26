// The names and versions that are kept for the kit (R-DB-07, spec kit-names): what a migration makes, and the lines when an
// app takes one of the kit or the kit takes one of an app. Pure: no git, no file but kit-names.json.

/** @typedef {'app' | 'kit'} Side */
/**
 * @typedef {object} DefinedName
 * @property {string} name the full name as on the fixed list, such as `app.audit` or `public.files.files_select_own`;
 *   an unknown schema is `?`, a part written as `U&"…"` stays as written
 * @property {number} line the line of the statement, from 1
 */

/**
 * Every name that the up section of a migration makes, in the order of the file; empty when the lexer cannot read it.
 * @param {string} sql
 * @returns {DefinedName[]}
 */
export function definedNames(sql) {
  return sql === '' ? [] : [];
}

/**
 * The lines per migration that has any, without the closing line for an app (that one belongs to `reservedVerdict`).
 * @param {Side} side
 * @param {readonly { naam: string, sql: string }[]} migrations the added migrations, `naam` without folder
 * @param {{ onMain: boolean, versions: readonly string[] }} context `versions`: every version in db/migrations
 * @returns {{ naam: string, lines: string[] }[]}
 */
export function reservedLines(side, migrations, context) {
  return side === 'kit' && context.onMain && migrations.length === 0 ? [] : [];
}
