// The words of spec and ADR documents in Dutch and English (spec english-conversion-expand, deel D): headings, the
// front-matter key, `n.v.t.`/`n/a` and the check that a document names one thing in one language only (AC-34). Every
// word comes from the shared table rails/hooks/lib/bilingual.mjs; this module only builds the patterns, so the role
// gate, check-docs, spec-koppen and ac-toets read the same forms. Builtins and bilingual.mjs only.
import { canonical, conceptOf, escape } from './bilingual.mjs';

/**
 * The Dutch words of `names`, each checked to be a Dutch word of the concept, in the order given: a list that is a
 * subset of a concept is selected by name, never written as a second word list ("Rules for every part").
 * @param {string} concept @param {readonly string[]} names @returns {readonly string[]}
 */
export function selectDutch(concept, names) {
  const dutch = new Set(conceptOf(concept).pairs.map(([nl]) => nl));
  for (const name of names) if (!dutch.has(name)) throw new Error(`bilingual: "${name}" is no Dutch word of ${concept}`);
  return Object.freeze([...names]);
}

/** The Dutch and the English word of the pair whose Dutch word is `dutch`. @param {string} concept @param {string} dutch */
export function namesOf(concept, dutch) {
  const found = conceptOf(concept).pairs.find(([nl]) => nl === dutch);
  if (found === undefined) throw new Error(`bilingual: "${dutch}" is no Dutch word of ${concept}`);
  return found;
}

/** A regex source that matches the Dutch or the English word of the pair, escaped, without anchors. @param {string} concept @param {string} dutch */
export function eitherName(concept, dutch) {
  return `(?:${namesOf(concept, dutch).map(escape).join('|')})`;
}

/** The `## ` heading line of the spec heading `dutch` in either language, anchored, trailing whitespace allowed. @param {string} dutch */
export function headingPattern(dutch) {
  return new RegExp(`^## ${eitherName('specHeading', dutch)}[ \\t]*$`, 'm');
}

/** A `## ` line with its spec heading written as the Dutch heading; any other line unchanged (decision D2). @param {string} line */
export function canonicalHeadingLine(line) {
  const match = /^## (.*?)[ \t]*$/.exec(line);
  const dutch = match === null ? undefined : canonical('specHeading', match[1] ?? '');
  return dutch === undefined ? line : `## ${dutch}`;
}

/** The front matter of a document (between the first two `---` lines), or ''. @param {string} text */
export function frontmatter(text) {
  return text.split(/^---[ \t]*$/m)[1] ?? '';
}

/** The value of the template key (`sjabloon:` or `template:`) in the front matter, or undefined. @param {string} text */
export function templateValue(text) {
  return new RegExp(`^${eitherName('specFrontKey', 'sjabloon')}:[ \\t]*(\\S*)[ \\t]*$`, 'm').exec(frontmatter(text))?.[1];
}

/**
 * The bare `n.v.t.` or `n/a` (also without its last dot, any case), followed only by punctuation or dashes: a heading
 * that says only this has no content.
 */
export const BARE_NOT_APPLICABLE = new RegExp(
  `^(?:${conceptOf('notApplicable')
    .pairs.flat()
    .map((word) => `${escape(word.replace(/\.$/, ''))}${word.endsWith('.') ? '\\.?' : ''}`)
    .join('|')})[\\s.,:;!—–-]*$`,
  'i',
);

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
 * example is no heading (the `heading` form of decision D15). A fence opens with three or more backticks or tildes and
 * closes with at least as many of the same character. A `<!--` that nothing closes hides nothing, as in spec-koppen
 * (`zonderCommentaar`): the lines after it still count. @param {string} text @returns {string[]}
 */
function headingLines(text) {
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

/**
 * The AC-34 errors of a spec: the front-matter key or a `## ` spec heading (with or without a suffix) in both languages at once. No first match
 * wins; each such pair is one message, `<file>: key "sjabloon" and "template" both present` or `<file>: heading "## Doel"
 * and "## Goal" both present`, with the key `docs:<file>:sjabloon-dubbel` or `docs:<file>:kop-dubbel:<Dutch heading>`.
 * @param {string} file @param {string} text @returns {{ key: string, message: string }[]}
 */
export function bothNames(file, text) {
  const front = frontmatter(text);
  const [keyNl, keyEn] = namesOf('specFrontKey', 'sjabloon');
  /** @param {string} key */
  const has = (key) => new RegExp(`^${escape(key)}:`, 'm').test(front);
  const keys =
    has(keyNl) && has(keyEn)
      ? [{ key: `docs:${file}:sjabloon-dubbel`, message: `${file}: key "${keyNl}" and "${keyEn}" both present` }]
      : [];
  const lines = headingLines(text);
  // A heading counts with anything after it that does not continue the word, as check-docs `sectie` reads it
  // (`## Open questions <!-- x -->`, `## Doel (concept)`), so a suffix cannot hide the second name.
  /** @param {string} name */
  const heading = (name) => {
    const pattern = new RegExp(`^## ${escape(name)}(?![\\p{L}\\p{N}_])`, 'u');
    return lines.some((line) => pattern.test(line));
  };
  const headings = conceptOf('specHeading')
    .pairs.filter(([nl, en]) => heading(nl) && heading(en))
    .map(([nl, en]) => ({
      key: `docs:${file}:kop-dubbel:${nl}`,
      message: `${file}: heading "## ${nl}" and "## ${en}" both present`,
    }));
  return [...keys, ...headings];
}
