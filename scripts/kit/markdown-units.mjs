// The Markdown text units of `check:language` (spec english-conversion-tools, deel B): one `prose` unit per paragraph
// outside fenced code and HTML comments. Kept apart from scripts/kit/check-language.mjs, which loads the TypeScript
// compiler for code units, so a reader of Markdown alone (check-docs rule 19, and through it feiten.mjs) runs without it.
import { HEK, sluitHek } from './markdown.mjs';
import { zichtbareRegels } from './normen.mjs';

/** @typedef {{ kind: 'prose', text: string, line: number }} ProseUnit */

/**
 * The text with every fenced code line (fence lines included) blanked, so line numbers stay. Fences follow CommonMark
 * through `HEK` and `sluitHek`: at most 3 spaces of indent, closed only by the same character at least as long. A fence
 * line indented 4 or more spaces is indented code and is blanked too, so `zichtbareRegels` never takes it for a fence.
 * @param {string} text
 */
function withoutFences(text) {
  let open = '';
  let comment = false;
  return text
    .split('\n')
    .map((line) => {
      if (open !== '') {
        if (sluitHek(line, open)) open = '';
        return '';
      }
      // Inside an HTML comment a fence line is no fence; zichtbareRegels hides the comment itself.
      if (comment || line.includes('<!--')) {
        const close = line.lastIndexOf('-->');
        comment = line.lastIndexOf('<!--') > close || (comment && close === -1);
        return line;
      }
      const fence = HEK.exec(line)?.[1];
      if (fence !== undefined) {
        open = fence;
        return '';
      }
      return /^\s*(?:`{3,}|~{3,})/.test(line) ? '' : line;
    })
    .join('\n');
}

/** One `prose` unit per paragraph outside fenced code and HTML comments. @param {string} text @returns {ProseUnit[]} */
export function markdownUnits(text) {
  /** @type {ProseUnit[]} */
  const units = [];
  /** @type {{ line: number, last: number, lines: string[] } | null} */
  let paragraph = null;
  for (const { regel, nr } of zichtbareRegels(withoutFences(text)).regels) {
    const blank = regel.trim() === '';
    if (paragraph !== null && (blank || nr !== paragraph.last + 1)) {
      units.push({ kind: 'prose', text: paragraph.lines.join(' '), line: paragraph.line });
      paragraph = null;
    }
    if (blank) continue;
    if (paragraph === null) paragraph = { line: nr, last: nr, lines: [regel] };
    else {
      paragraph.lines.push(regel);
      paragraph.last = nr;
    }
  }
  if (paragraph !== null) units.push({ kind: 'prose', text: paragraph.lines.join(' '), line: paragraph.line });
  return units;
}
