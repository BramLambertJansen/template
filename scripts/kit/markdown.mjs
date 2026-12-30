// Markdown recognition that check-docs and without-prompt share (CommonMark).

/** A code span closes with a run of backticks of the same length (CommonMark), also across lines. */
export const CODESPAN = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g;
export const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * A fence closes only with the same character, at least as long and without text after it (CommonMark).
 * @param {string} line @param {string} open
 */
export function closingFence(line, open) {
  const fence = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line)?.[1] ?? '';
  return fence[0] === open[0] && fence.length >= open.length;
}
