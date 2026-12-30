/**
 * What the style book of an app (docs/design/style-book.md) lacks: one row with its reasons per own component (spec
 * style-book).
 * @param {readonly { name: string, file: string }[]} own the own components, under the name that screens import
 * @param {string | null} text the content of the style book, null when there is none
 * @param {(text: string) => string[]} keysOf the words of a text
 * @returns {string[]} the messages, empty when all is well
 */
export function styleBookErrors(own, text, keysOf) {
  throw new Error(`not built yet: ${String(own.length)} ${String(text)} ${String(keysOf)}`);
}
