// The reading line in the skills and agents of an app (spec app-extensions): each kit skill and agent reads
// `docs/app-skills/<name>.md`, where the app keeps its additions. `plan()` in starter-assemble.mjs calls both functions.
import path from 'node:path';
import { AssembleError } from './starter-error.mjs';

export const REPO_FILE = '.claude/repo.md';
const READER = /^\.claude\/(?:skills\/([^/]+)\/SKILL|agents\/([^/]+))\.md$/;
/** A skill or agent in a deeper folder: refused, because its line would go unchecked. */
const TOO_DEEP = /^\.claude\/(?:skills\/[^/]+\/.+\/SKILL|agents\/.+\/[^/]+)\.md$/;
const NAME = /^[a-z0-9-]+$/;
const LIMITS = 'Not there: go on without a word. Limits: "App rules" in `CLAUDE.kit.md`.';
const SHARED_LINE = `For each skill you follow, also read \`docs/app-skills/<skill>.md\`: what this app adds. ${LIMITS}`;

/** The line that a skill or agent without the repo file holds. @param {string} name */
export const ownLine = (name) =>
  `Also read \`docs/app-skills/${name}.md\` with your first reads: what this app adds to this text. ${LIMITS}`;

/**
 * The skills and agents among the paths of the app, each with its name. Throws `AssembleError` on a bad or double name.
 * @param {string[]} paths @returns {{ name: string, file: string }[]}
 */
export function extensionReaders(paths) {
  /** @type {Map<string, string>} */
  const files = new Map();
  for (const file of paths) {
    if (TOO_DEEP.test(file)) throw new AssembleError(`${file}: a skill or agent stands in no deeper folder`);
    const [, skill, agent] = READER.exec(file) ?? [];
    const name = skill ?? agent;
    if (name === undefined) continue;
    if (!NAME.test(name)) throw new AssembleError(`${file}: a name holds only a-z, 0-9 and "-"`);
    if (skill?.startsWith('app-')) throw new AssembleError(`${file}: the prefix "app-" is for a skill of the app`);
    const other = files.get(name);
    if (other !== undefined) throw new AssembleError(`${other} and ${file} have the same name`);
    files.set(name, file);
  }
  return [...files].map(([name, file]) => ({ name, file }));
}

/** The lines after the frontmatter. @param {string} text */
const body = (text) => text.replace(/^---\r?\n[\s\S]*?\n---\r?\n/, '').split(/\r?\n/);

/**
 * Whether the opening has `line`: the first three lines with text, up to a heading below the title, a fence or a comment.
 * Further down an agent may take it for something else. @param {string} text @param {string} line
 */
function opensWith(text, line) {
  const first = body(text)
    .filter((l) => l.trim() !== '')
    .slice(0, 3);
  const end = first.findIndex((l) => /^\s*(?:##|```|~~~)|<!--/.test(l));
  return (end === -1 ? first : first.slice(0, end)).includes(line);
}

/** Whether the first non-empty line under the title links to the repo file, outside a comment or fence. @param {string} text @param {string} file */
function pointsToRepoFile(text, file) {
  const lines = body(text);
  const title = lines.findIndex((line) => line.startsWith('# '));
  const at = lines.findIndex((line, i) => i > title && line.trim() !== '');
  if (title === -1 || at === -1 || lines.slice(0, at + 1).some((line) => /^\s*(?:```|~~~)|<!--/.test(line)))
    return false;
  const first = lines[at] ?? '';
  return [...first.matchAll(/\]\(([^)#\s]+)[^)]*\)/g)].some(
    ([, link = '']) => path.posix.join(path.posix.dirname(file), link) === REPO_FILE,
  );
}

/**
 * Throws one `AssembleError` that names every skill or agent without its reading line.
 * @param {Map<string, string>} files path in the app to text
 */
export function checkReadingLines(files) {
  const repoFileReads = opensWith(files.get(REPO_FILE) ?? '', SHARED_LINE);
  const faults = new Set();
  for (const { name, file } of extensionReaders([...files.keys()])) {
    const text = files.get(file) ?? '';
    if (opensWith(text, ownLine(name))) continue;
    if (!pointsToRepoFile(text, file)) faults.add(file);
    else if (!repoFileReads) faults.add(REPO_FILE);
  }
  if (faults.size === 0) return;
  throw new AssembleError(`no reading line for the extension of the app in: ${[...faults].join(', ')}`);
}
