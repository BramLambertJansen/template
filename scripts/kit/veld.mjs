/**
 * The own enumerable entry `sleutel` of an object, or undefined for a non-object, null or an inherited key.
 * Shared by the scripts in scripts/kit; rails/hooks keep their own copies (the hooks loader unpacks only rails/hooks/).
 * @param {unknown} value @param {string} key @returns {unknown}
 */
export function fieldOf(value, key) {
  return typeof value === 'object' && value !== null ? Object.entries(value).find(([k]) => k === key)?.[1] : undefined;
}
