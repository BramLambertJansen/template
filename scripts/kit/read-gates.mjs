// House reader for the two keys of `.claude/gates.json` that check-migrations needs: the template mark
// (`maintenance.repository`) and the template identity (`template.repository`). Imports nothing, so the
// script ships to the starter (split inventory S4). For valid files the forms equal `maintenanceOf` and `templateFromGates`
// in rails/hooks/lib/path-table.mjs; test/scripts/read-gates.test.ts keeps them equal. One intended difference: the
// loader of the path table refuses an unknown key; this reader does not see one, and a missing `maintenance` means "an
// app". Safe, because the older-migration exception still needs content byte-identical to the template fetched
// from the trusted origin/main gates.json; the test asserts the difference.

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * True when the text of a `.claude/gates.json` carries `maintenance.repository`: this is the
 * template. Unreadable or invalid also counts as the template (the exception then does not apply).
 * @param {string} text
 */
export function isTemplateGates(text) {
  try {
    /** @type {unknown} */
    const raw = JSON.parse(text);
    if (!isObject(raw)) return false;
    return isObject(raw.maintenance) && typeof raw.maintenance.repository === 'string';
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
