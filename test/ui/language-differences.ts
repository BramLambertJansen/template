// Compares two language sets (spec ui-language, AC-2): for the sets of core and for those of the template's app files.
const isGroup = (value: unknown): value is object => typeof value === 'object' && value !== null;

/** What differs between the English set and another: keys, kinds, parameter counts, empty texts. */
export function differences(english: unknown, other: unknown, at: string): string[] {
  if (typeof english === 'function') {
    if (typeof other !== 'function') return [`${at}: not a function`];
    if (other.length !== english.length) return [`${at}: ${String(other.length)} parameters`];
    const args: unknown[] = Array.from({ length: english.length }, () => 'sample');
    return [english, other].flatMap((text) => emptyText(Reflect.apply(text, undefined, args), `${at}()`));
  }
  if (typeof english === 'string') return [...emptyText(english, at), ...emptyText(other, at)];
  if (!isGroup(english) || !isGroup(other)) return [`${at}: not a group`];
  const own = new Map<string, unknown>(Object.entries(english));
  const theirs = new Map<string, unknown>(Object.entries(other));
  const missing = [...own.keys()].filter((key) => !theirs.has(key)).map((key) => `${at}.${key}: missing`);
  const extra = [...theirs.keys()].filter((key) => !own.has(key)).map((key) => `${at}.${key}: extra`);
  const shared = [...own.keys()].filter((key) => theirs.has(key));
  return [...missing, ...extra, ...shared.flatMap((key) => differences(own.get(key), theirs.get(key), `${at}.${key}`))];
}

function emptyText(value: unknown, at: string): string[] {
  return typeof value === 'string' && value.trim() !== '' ? [] : [`${at}: empty or no text`];
}
