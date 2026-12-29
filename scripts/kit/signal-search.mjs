// `node scripts/kit/signal-search.mjs <name>` (spec retro, AC-11 to AC-13): did this signal come back? Two reads of
// `search/issues`, the merged PRs of the current repository and the open lessons of `template.repository`; a hit is a body
// with the line `- signal: <name>; <place>; <evidence>`. Titles and bodies are text from outside and are never printed.
// Runs outside the sandbox and outside the anchor check: it only reads, with both repository names from origin/main.
import { call, git, Refusal, repository, run } from './github-rest.mjs';
import { lessons } from './issue-leerpunt.mjs';
import { fieldOf } from './veld.mjs';

const SCRIPT = 'signal-search';
// 2 to 80 characters and single spaces; no leading `-` or space and no trailing space.
const NAME = /^(?![- ])(?!.* $)(?!.* {2})[A-Za-z0-9._/@#+ -]{2,80}$/;
const USAGE =
  `${SCRIPT}: usage: node scripts/kit/signal-search.mjs <name>; one name of 2 to 80 letters, digits, spaces ` +
  'or . _ / @ # + -, in quotes when it has a space; write + for :, and pr+merge for a pnpm or gh command';

/** @typedef {{ numbers: number[], returned: number, total: number, partial: boolean }} Read */

/** Whether the body has a signal line with exactly this name, a place and evidence. @param {unknown} body @param {string} name */
function hasSignal(body, name) {
  if (typeof body !== 'string') return false;
  const start = `- signal: ${name}; `;
  return body.split('\n').some((raw) => {
    const line = raw.replace(/\r$/, '');
    if (!line.startsWith(start)) return false;
    const [place = '', ...evidence] = line.slice(start.length).split('; ');
    return place.trim() !== '' && evidence.join('; ').trim() !== '';
  });
}

/** One page of at most 100 candidates, newest first; the hits among them. @param {string} q @param {string} name @returns {Read} */
function search(q, name) {
  const answer = call({
    method: 'GET',
    template: 'search/issues',
    params: {},
    query: { q, per_page: '100', sort: 'created', order: 'desc' },
    jq: '{total_count, incomplete_results, items: [.items[] | {number, body}]}',
  });
  const items = fieldOf(answer, 'items');
  const total = fieldOf(answer, 'total_count');
  if (!Array.isArray(items) || typeof total !== 'number') throw new TypeError('no items in the answer');
  const numbers = items
    .filter((item) => hasSignal(fieldOf(item, 'body'), name))
    .map((item) => {
      const number = fieldOf(item, 'number');
      if (typeof number !== 'number') throw new TypeError('no number in the answer');
      return number;
    });
  const partial = fieldOf(answer, 'incomplete_results') !== false || total > items.length;
  return { numbers, returned: items.length, total, partial };
}

/** The hit lines of one read. @param {string} label `PR` or `lesson` @param {string} url @param {Read} read */
const hitLines = (label, url, read) => read.numbers.map((n) => `${label} #${String(n)} ${url}/${String(n)}\n`).join('');

/** @param {readonly string[]} argv @returns {string} the count line */
export function signals(argv) {
  const [name = ''] = argv;
  if (argv.length !== 1 || !NAME.test(name)) throw new Refusal(USAGE);
  const root = git(process.cwd(), ['rev-parse', '--show-toplevel']).trim();
  const { repo: template } = lessons(root, SCRIPT);
  const current = repository(root, SCRIPT);
  const pulls = search(`repo:${current} is:pr is:merged in:body "signal: ${name}"`, name);
  const open = search(`repo:${template} is:issue is:open label:lesson,leerpunt in:body "signal: ${name}"`, name);
  process.stdout.write(
    hitLines('PR', `https://github.com/${current}/pull`, pulls) +
      hitLines('lesson', `https://github.com/${template}/issues`, open),
  );
  const hits = pulls.numbers.length + open.numbers.length;
  if (pulls.partial || open.partial)
    throw new Refusal(
      `${SCRIPT}: at least ${String(hits)} hits for ${name}; GitHub returned ${String(pulls.returned + open.returned)} of ` +
        `${String(pulls.total + open.total)} results, so this is not a full count`,
    );
  return (
    `${String(hits)} hits for ${name}: ${String(pulls.numbers.length)} merged PRs in ${current}, ` +
    `${String(open.numbers.length)} open lessons in ${template}`
  );
}

if (import.meta.main) run(SCRIPT, () => signals(process.argv.slice(2)));
