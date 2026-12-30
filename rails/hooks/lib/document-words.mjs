// The shape of spec and ADR documents: headings, front matter and the bare `n/a`. The words come from ./parsed-words.mjs,
// so the role gate, check-docs, spec-headings and ac-check read the same forms.
import { alternation, wordPattern } from './parsed-words.mjs';

/** The `## ` line of the spec heading `name`, anchored, trailing whitespace allowed. @param {string} name */
export function headingPattern(name) {
  return new RegExp(`^## ${wordPattern('specHeading', name)}[ \\t]*$`, 'm');
}

/** The front matter of a document (between the first two `---` lines), or ''. @param {string} text */
export function frontmatter(text) {
  return text.split(/^---[ \t]*$/m)[1] ?? '';
}

/** The value of `template:` in the front matter, or undefined. @param {string} text */
export function templateValue(text) {
  return /^template:[ \t]*(\S*)[ \t]*$/m.exec(frontmatter(text))?.[1];
}

/** The bare `n/a` (any case), followed only by punctuation or dashes: a heading that says only this has no content. */
export const BARE_NOT_APPLICABLE = new RegExp(`^${alternation('notApplicable')}[\\s.,:;!—–-]*$`, 'i');

/** A `<!--` on the line that no later `-->` on the same line closes. @param {string} line */
function opensComment(line) {
  const start = line.lastIndexOf('<!--');
  return start !== -1 && !line.slice(start + 4).includes('-->');
}

/** The index of the first line from `from` on that holds `-->`, or -1. @param {string[]} lines @param {number} from */
function commentEnd(lines, from) {
  for (let index = from; index < lines.length; index += 1) if ((lines[index] ?? '').includes('-->')) return index;
  return -1;
}

/**
 * The lines of the text outside fenced code and closed HTML comments, trailing whitespace dropped: a `## ` line in an
 * example is no heading. A fence opens with three or more backticks or tildes and
 * closes with at least as many of the same character. A `<!--` that nothing closes hides nothing, as in spec-koppen
 * (`withoutComment`): the lines after it still count. @param {string} text @returns {string[]}
 */
export function proseLines(text) {
  const all = text.split('\n').map((line) => line.trimEnd());
  /** @type {string[]} */
  const lines = [];
  let fence = '';
  for (let index = 0; index < all.length; index += 1) {
    const line = all[index] ?? '';
    const opener = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence !== '') {
      if (opener !== undefined && opener[0] === fence[0] && opener.length >= fence.length && line.trim() === opener) fence = '';
    } else if (opener !== undefined) {
      fence = opener;
    } else {
      lines.push(line);
      const end = opensComment(line) ? commentEnd(all, index + 1) : -1;
      // The closing line ends the comment; a new `<!--` after its `-->` opens the next one (checked on the next pass).
      if (end !== -1) index = opensComment(all[end] ?? '') ? end - 1 : end;
    }
  }
  return lines;
}
