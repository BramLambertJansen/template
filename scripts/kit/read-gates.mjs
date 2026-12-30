// House reader for the two keys of `.claude/gates.json` that check-migrations needs: the template mark
// (the maintenance key, named by the caller) and the template identity (`template.repository`). Imports nothing, so the
// script ships to the starter (split inventory S4). For valid files the forms equal `maintenanceOf` and `templateFromGates`
// in rails/hooks/lib/path-table.mjs; test/scripts/read-gates.test.ts keeps them equal. One intended difference: padtabel
// refuses a file with both names of ANY key (D8); this reader only treats both names of the maintenance key as
// unreadable. Safe, because the older-migration exception still needs content byte-identical to the template fetched
// from the trusted origin/main gates.json; the test asserts the difference.

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * True when the text of a `.claude/gates.json` carries `<dutch>.repository` (or `<english>.repository`): this is the
 * template. Unreadable, invalid or both names of the key also count as the template (the exception then does not apply).
 * The caller passes the key names, so the word table of the parser stays with the caller.
 * @param {string} text
 * @param {readonly [dutch: string, english: string]} key
 */
export function isTemplateGates(text, key) {
  try {
    /** @type {unknown} */
    const raw = JSON.parse(text);
    if (!isObject(raw)) return false;
    const [nl, en] = key;
    if (nl in raw && en in raw) return true;
    const mark = nl in raw ? raw[nl] : raw[en];
    return isObject(mark) && typeof mark.repository === 'string';
  } catch {
    return true;
  }
}

/**
 * The fetch URL of the template from `template.repository`; throws on invalid JSON, a wrong form or a missing key.
 * @param {string} text
 */
export function templateUrl(text) {
  /** @type {unknown} */
  const raw = JSON.parse(text);
  const found = isObject(raw) ? raw.template : undefined;
  if (found === undefined) throw new Error('.claude/gates.json: template is missing');
  const entries = isObject(found) ? Object.entries(found) : [];
  const repository = entries.length === 1 && entries[0]?.[0] === 'repository' ? entries[0][1] : undefined;
  if (typeof repository !== 'string' || !/^[\w-]+\/[\w.-]+$/.test(repository))
    throw new Error('.claude/gates.json: template is not { "repository": "<owner>/<repo>" }');
  return `https://github.com/${repository}.git`;
}
