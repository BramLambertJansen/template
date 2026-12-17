// House reader for the two keys of `.claude/gates.json` that check-migrations needs: the template mark
// (the maintenance key, named by the caller) and the template identity (`template.repository`). Imports nothing, so the
// script ships to the starter (split inventory S4). For valid files the forms equal `onderhoudVan` and `templateUitGates`
// in rails/hooks/lib/padtabel.mjs; test/scripts/gates-lezen.test.ts keeps them equal. One intended difference: padtabel
// refuses a file with both names of ANY key (D8); this reader only treats both names of the maintenance key as
// unreadable. Safe, because the older-migration exception still needs content byte-identical to the template fetched
// from the trusted origin/main gates.json; the test asserts the difference.

/** @param {unknown} waarde @returns {waarde is Record<string, unknown>} */
const isObject = (waarde) => typeof waarde === 'object' && waarde !== null && !Array.isArray(waarde);

/**
 * True when the text of a `.claude/gates.json` carries `<dutch>.repository` (or `<english>.repository`): this is the
 * template. Unreadable, invalid or both names of the key also count as the template (the exception then does not apply).
 * The caller passes the key names, so the word table of the parser stays with the caller.
 * @param {string} tekst
 * @param {readonly [dutch: string, english: string]} sleutel
 */
export function isTemplateGates(tekst, sleutel) {
  try {
    /** @type {unknown} */
    const ruw = JSON.parse(tekst);
    if (!isObject(ruw)) return false;
    const [nl, en] = sleutel;
    if (nl in ruw && en in ruw) return true;
    const merk = nl in ruw ? ruw[nl] : ruw[en];
    return isObject(merk) && typeof merk.repository === 'string';
  } catch {
    return true;
  }
}

/**
 * The fetch URL of the template from `template.repository`; throws on invalid JSON, a wrong form or a missing key.
 * @param {string} tekst
 */
export function templateUrl(tekst) {
  /** @type {unknown} */
  const ruw = JSON.parse(tekst);
  const found = isObject(ruw) ? ruw.template : undefined;
  if (found === undefined) throw new Error('.claude/gates.json: template is missing');
  const entries = isObject(found) ? Object.entries(found) : [];
  const repository = entries.length === 1 && entries[0]?.[0] === 'repository' ? entries[0][1] : undefined;
  if (typeof repository !== 'string' || !/^[\w-]+\/[\w.-]+$/.test(repository))
    throw new Error('.claude/gates.json: template is not { "repository": "<owner>/<repo>" }');
  return `https://github.com/${repository}.git`;
}
