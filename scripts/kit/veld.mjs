/**
 * The own enumerable entry `sleutel` of an object, or undefined for a non-object, null or an inherited key.
 * Shared by the scripts in scripts/kit; rails/hooks keep their own copies (the hooks loader unpacks only rails/hooks/).
 * @param {unknown} waarde @param {string} sleutel @returns {unknown}
 */
export function veld(waarde, sleutel) {
  return typeof waarde === 'object' && waarde !== null
    ? Object.entries(waarde).find(([k]) => k === sleutel)?.[1]
    : undefined;
}
