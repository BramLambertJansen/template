// Content checks of the invariance CLI (spec english-conversion-tools, deel C; ADR 0116, criteria A2, A4, A5, B1, B2).
// Each check compares the text of one file before and after a mechanical commit and returns its differences; an empty
// list means the commit changed nothing the check guards. `scripts/kit/invariance.mjs` picks the checks per kind.
//   A2 testInventory    test cases, skips, describes and expects of a test file (counted in code only); only a loss
//                       is a difference, testInventoryGrowth lists the growth as notes (AC-33)
//   A4 tokenCompare     the token stream without comments, and every directive comment, of a JS/TS file
//   A4 fileCommentCompare  the same for `.sql`, `#`, `.css` and `.html` files (scripts/kit/invariance-files.mjs)
//   A5 renameCompare    the text with only the names replaced that the diff renames (scripts/kit/invariance-rename.mjs)
//   B1 bucketCompare    numbers, R-ids, code spans, URLs, AC and ADR ids and paths of a Markdown file, as multisets
//   B2 structureCompare headings, list items, table rows and checkboxes of a Markdown file
// B1 and B2 live in scripts/kit/invariance-markdown.mjs, which loads no TypeScript compiler.
import { testInventory, testInventoryCounts, testInventoryGrowth } from './invariance-code.mjs';
import { renameCompare } from './invariance-rename.mjs';
import { tokenCompare } from './invariance-tokens.mjs';

export { commentFileType, fileCommentCompare, fileComments } from './invariance-files.mjs';
export { bucketCompare, structureCompare } from './invariance-markdown.mjs';
export { renameCompare, testInventory, testInventoryCounts, testInventoryGrowth, tokenCompare };
