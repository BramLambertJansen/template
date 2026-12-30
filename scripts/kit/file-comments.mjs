// The comment units of `check:language` for the file types that are not JS or TS: one entry per comment block (a run of
// line comments on consecutive lines, or one block comment). The ranges come from scripts/kit/comment-ranges.mjs.
import { commentFileType, commentRanges } from './comment-ranges.mjs';

/** The line (1-based) of offset `i`. @param {string} text @param {number} i */
const lineAt = (text, i) => text.slice(0, i).split('\n').length;

/** The text of a comment without its markers. @param {string} raw */
function commentBody(raw) {
  if (raw.startsWith('<!--')) return raw.slice(4, raw.endsWith('-->') ? -3 : undefined);
  if (raw.startsWith('/*')) return raw.slice(2, raw.endsWith('*/') ? -2 : undefined);
  if (raw.startsWith('--') || raw.startsWith('//')) return raw.slice(2);
  return raw.slice(1);
}

/**
 * The comment blocks of a file of a scanned type: line comments on consecutive lines join into one block, a block
 * comment is one block; directives are left out. Null for a type without a scanner.
 * @param {string} file
 * @param {string} text
 * @returns {{ text: string, line: number }[] | null}
 */
export function fileComments(file, text) {
  const type = commentFileType(file);
  if (type === null) return null;
  /** @type {{ text: string, line: number, last: number, own: boolean }[]} */
  const blocks = [];
  for (const range of commentRanges(type, text, file)) {
    if (range.directive) continue;
    const line = lineAt(text, range.start);
    const body = commentBody(text.slice(range.start, range.end));
    const previous = blocks.at(-1);
    // Only whole-line comments join: a comment after code on its line starts a block of its own.
    const own = !range.block && text.slice(text.lastIndexOf('\n', range.start - 1) + 1, range.start).trim() === '';
    if (previous !== undefined && previous.own && own && previous.last === line - 1) {
      previous.text += `\n${body}`;
      previous.last = line;
    } else blocks.push({ text: body, line, last: lineAt(text, range.end), own });
  }
  return blocks.map(({ text: body, line }) => ({ text: body, line }));
}
