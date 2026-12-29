// `pnpm issue:leerpunt` in an app (spec app-lessons): creates, comments on or updates a lesson in the kit repository of the
// birth card, after lesson-lint.mjs has read the text. The template has its own script under the same name.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import path from 'node:path';
import { TextDecoder } from 'node:util';
import { CARD, CLASSES_FILE, entriesOf, gitBytes, objectIn } from './kit-card.mjs';
import { formProblems, isName, leakLine, leaks, readsAsClosing, signalName, signalNames } from './lesson-lint.mjs';

const SCRIPT = 'issue:leerpunt';
// Both names of the lesson label (spec english-conversion-names, rule 5 point 7): read both, write the first.
const LABELS = ['leerpunt', 'lesson'];
const [LABEL] = LABELS;
const TIMEOUT_MS = 30_000;
const LINE_BYTES = 512;
const MAX_BYTES = 65_536;
const MAX_TITLE = 256;
const MAX_PAGES = 10;
const PER_PAGE = 100;
const NUMBER = /^[1-9]\d{0,9}$/;
const TEXT_FILE = /^\.pr-text\/[A-Za-z0-9][A-Za-z0-9._-]*$/;
const REPOSITORY = /^[A-Za-z0-9][A-Za-z0-9-]*\/(?!\.\.?$)[A-Za-z0-9._-]+$/;
const APP_NAME = /^export const APP_NAME(?:\s*:\s*string)?\s*=\s*(['"`])((?:(?!\1|\$\{)[^\\\n])*)\1/m;
const APP_FILE = 'src/shared/app.ts';

const OWNER_LINE =
  'not sent. A weakness that opens a running app or its data goes only to the owner: tell the owner now, and put it in no issue, PR or comment.';
const QUESTION_LINE =
  'answer first, as the last word --opens-app=no or --opens-app=yes: does this open a running app or its data, this app or another one made from the kit? In doubt yes.';
const USAGE =
  'usage: pnpm issue:leerpunt create <title-file> <body-file> | comment <nr> <body-file> | ' +
  'update <nr> <title-file> <body-file>, each with --opens-app=no or --opens-app=yes as the last word';
const CARD_LINE = 'no readable birth card of the kit on origin/main; run git fetch origin main';
const CLOSING_LINE = 'not sent; an app never closes a lesson, and this comment starts with a closing word';
const TO_FILE = 'Put the lesson in the PR of this app under "## Lesson (to file)".';

/** The end of the command: its one line and the exit code (1 a refusal, 2 GitHub). */
class Stop extends Error {
  /** @param {string} line @param {number} [code] */
  constructor(line, code = 1) {
    super(line);
    this.code = code;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The programs, the birth card and the names of the app.

/**
 * Only absolute folders outside `node_modules`: neither `gh` nor `git` of a package starts. With none left `PATH` is left
 * out, because an empty one searches the working directory. `gh` speaks to github.com whatever the session says.
 */
function cleanEnvironment() {
  const kept = (process.env['PATH'] ?? '')
    .split(path.delimiter)
    .filter((entry) => path.isAbsolute(entry) && !entry.split(/[/\\]/).includes('node_modules'));
  if (kept.length === 0) delete process.env['PATH'];
  else process.env['PATH'] = kept.join(path.delimiter);
  process.env['GH_HOST'] = 'github.com';
}

/** @param {readonly string[]} args @returns {string} */
const git = (args) => gitBytes(['-c', 'core.quotePath=false', ...args]).toString('utf8');

/** A JSON object of origin/main. @param {string} file */
function onMain(file) {
  const object = objectIn(git(['cat-file', 'blob', `refs/remotes/origin/main:${file}`]));
  if (object === null) throw new Stop(CARD_LINE);
  return object;
}

/** Every file and every folder above one. @param {Iterable<string>} files */
function withFolders(files) {
  const all = new Set();
  for (const file of files) {
    const parts = file.split('/');
    for (let at = 1; at <= parts.length; at += 1) all.add(parts.slice(0, at).join('/'));
  }
  return all;
}

/** The birth card and the paths of the kit, from origin/main. */
function birthCard() {
  try {
    const card = onMain(CARD);
    const classes = entriesOf(onMain(CLASSES_FILE).get('classes'));
    const kit = card.get('kit');
    if (typeof kit !== 'string' || !REPOSITORY.test(kit)) throw new Stop(CARD_LINE);
    const [starter, commit] = ['starter', 'commit'].map((key) => String(card.get(key) ?? ''));
    const lists = [entriesOf(card.get('kitFiles')), entriesOf(card.get('seedFiles')), classes];
    const kitPaths = withFolders(lists.flatMap((list) => [...(list?.keys() ?? [])]));
    return { kit, starter: starter ?? '', commit: commit ?? null, kitPaths };
  } catch {
    throw new Stop(CARD_LINE);
  }
}

/** @typedef {ReturnType<typeof birthCard>} Card */

/** @param {string} source */
const noName = (source) =>
  new Stop(`the name of this app cannot be read from ${source}, so the text cannot be checked`);

/** The owner and repository of `origin`, when they name the app. @param {Card} card @returns {string[]} */
function remoteNames({ kit, starter }) {
  let url;
  try {
    url = git(['config', '--get', 'remote.origin.url']).trim();
  } catch {
    throw noName('remote.origin.url');
  }
  const parts = url.split(/[/:\\]/).filter((part) => part !== '');
  const [owner, last] = [parts.at(-2), parts.at(-1)?.replace(/\.git$/i, '')];
  if (owner === undefined || last === undefined || last === '') throw noName('remote.origin.url');
  const lower = (/** @type {string} */ text) => text.toLowerCase();
  const known = ['app', ...[kit, starter].map((repo) => lower(repo.split('/')[1] ?? ''))];
  const repository = known.includes(lower(last)) ? [] : [last];
  return lower(owner) === lower(kit.split('/')[0] ?? '') ? repository : [...repository, owner];
}

/**
 * Whether there is something at `full`. Only ENOENT is "not there": a folder that cannot be read and a link that leads
 * nowhere refuse.
 * @param {string} full @param {string} source
 */
function entryAt(full, source) {
  let entry;
  try {
    entry = lstatSync(full);
  } catch (error) {
    if (entriesOfError(error).code === 'ENOENT') return false;
    throw noName(source);
  }
  try {
    if (entry.isSymbolicLink()) statSync(full);
  } catch {
    throw noName(source);
  }
  return true;
}

/** The text of a file of the worktree, or null when it is not there. @param {string} root @param {string} file */
function sourceText(root, file) {
  const parts = file.split('/');
  if (!parts.every((_, at) => entryAt(path.join(root, ...parts.slice(0, at + 1)), file))) return null;
  try {
    return readFileSync(path.join(root, file), 'utf8');
  } catch {
    throw noName(file);
  }
}

/** @param {string} root @returns {string[]} the `name` of package.json, also without its scope */
function packageNames(root) {
  const text = sourceText(root, 'package.json');
  if (text === null) return [];
  const manifest = objectIn(text);
  const name = manifest?.get('name') ?? 'app';
  if (manifest === null || typeof name !== 'string') throw noName('package.json');
  if (name === 'app') return [];
  const unscoped = name.startsWith('@') ? name.slice(name.indexOf('/') + 1) : name;
  return unscoped === name || unscoped === 'app' ? [name] : [name, unscoped];
}

/** @param {string} root @returns {string[]} `APP_NAME`, unless it is the default */
function sourceNames(root) {
  const text = sourceText(root, APP_FILE);
  if (text === null) return [];
  const name = APP_NAME.exec(text)?.[2];
  if (name === undefined) throw noName(APP_FILE);
  return name === 'App-template' ? [] : [name];
}

/** What the linter compares with. @param {string} root @param {Card} card */
function factsOf(root, card) {
  /** @type {[string, string[]][]} */
  const sources = [
    ['remote.origin.url', remoteNames(card)],
    ['package.json', packageNames(root)],
    [APP_FILE, sourceNames(root)],
  ];
  const unsearchable = sources.find(([, found]) => !found.every(isName));
  if (unsearchable !== undefined) throw noName(unsearchable[0]);
  const names = sources.flatMap(([, found]) => found);
  const tracked = git(['-C', root, 'ls-files', '-z']).split('\0');
  const folders = new Set(tracked.filter((file) => file.includes('/')).map((file) => file.split('/')[0] ?? ''));
  return { ...card, names, folders };
}

// ---------------------------------------------------------------------------------------------------------------
// The files: a regular file with one name directly in .pr-text/, read once from one descriptor.

/** Whether `.pr-text` of the root is a directory and no link. @param {string} root */
const textFolder = (root) => lstatSync(path.join(root, '.pr-text')).isDirectory();

/** The bytes, or the rule the file breaks. @param {number} fd @returns {Buffer | string} */
function readOpen(fd) {
  const state = fstatSync(fd);
  if (!state.isFile()) return 'not a regular file';
  if (state.nlink !== 1) return 'a second hard link';
  const data = Buffer.alloc(MAX_BYTES + 1);
  let size = 0;
  for (let read = -1; read !== 0 && size < data.length; size += read)
    read = readSync(fd, data, size, data.length - size, null);
  return size > MAX_BYTES ? `over ${String(MAX_BYTES)} bytes` : data.subarray(0, size);
}

/** @param {string} root @param {string} file @returns {Buffer | string} */
function readBytes(root, file) {
  if (!TEXT_FILE.test(file)) return 'not a plain name directly in .pr-text/';
  try {
    if (!textFolder(root)) return '.pr-text/ is not a directory';
    const full = path.join(root, file);
    const fd = openSync(full, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      return readOpen(fd);
    } finally {
      closeSync(fd);
    }
  } catch {
    return 'cannot be read, or a link';
  }
}

/** @param {string} root @param {string} file @returns {string} */
function textOf(root, file) {
  const refused = (/** @type {string} */ rule) => new Stop(`${file} is not allowed (${rule})`);
  const bytes = readBytes(root, file);
  if (typeof bytes === 'string') throw refused(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw refused('not UTF-8');
  }
}

/** @param {string} root @param {string} file */
function titleOf(root, file) {
  const title = textOf(root, file).replace(/\r?\n$/, '');
  const rules = [
    [title.trim() === '', 'an empty title'],
    [/\p{Cc}/u.test(title), 'a title of more than one line or with control characters'],
    [[...title].length > MAX_TITLE, `a title over ${String(MAX_TITLE)} characters`],
  ];
  const broken = rules.find(([is]) => is === true);
  if (broken !== undefined) throw new Stop(`${file} is not allowed (${String(broken[1])})`);
  return title;
}

// ---------------------------------------------------------------------------------------------------------------
// GitHub, through `gh api`. A text of an answer is only compared, never printed.

/** @typedef {{ method: 'GET' | 'POST' | 'PATCH', template: string, path: string, query?: Record<string, string | number>,
 *   body?: Record<string, unknown> }} Call `template` is what a line names */

/** @param {Call} call @param {number | string} status */
const nothingSent = ({ method, template }, status) =>
  new Stop(`GitHub ${String(status)} on ${method} ${template}; nothing was sent. ${TO_FILE}`, 2);

/** After a write without a usable answer; after a read nothing was sent. @param {Call} call @param {number | string} status */
function uncertain(call, status) {
  if (call.method === 'GET') return nothingSent(call, status);
  const end = 'it may have arrived. Look at the open lessons before you send it again.';
  return new Stop(`GitHub ${String(status)} on ${call.method} ${call.template}; ${end}`, 2);
}

/** A 4xx, or no `gh`, sends nothing; anything else after a write may have arrived. @param {Call} call @param {unknown} error */
function failure(call, error) {
  const info = entriesOfError(error);
  if (info.code === 'ENOENT') return nothingSent(call, 'no answer');
  const status = /\(HTTP (\d{3})\)/.exec(info.stderr)?.[1];
  if (status === undefined) return uncertain(call, 'no answer');
  return status.startsWith('4') ? nothingSent(call, status) : uncertain(call, status);
}

/** @param {unknown} error */
function entriesOfError(error) {
  const found = typeof error === 'object' && error !== null ? error : {};
  return {
    code: 'code' in found ? String(found.code) : '',
    stderr: 'stderr' in found ? String(found.stderr) : '',
  };
}

/** One call without retry; the parsed answer. @param {Call} call @returns {unknown} */
function api(call) {
  const fields = Object.entries(call.query ?? {}).flatMap(([key, value]) => ['-f', `${key}=${String(value)}`]);
  const input = call.body === undefined ? [] : ['--input', '-'];
  let out;
  try {
    out = execFileSync('gh', ['api', call.path, '-X', call.method, ...fields, ...input], {
      input: call.body === undefined ? '' : JSON.stringify(call.body),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: TIMEOUT_MS,
      killSignal: 'SIGKILL',
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    throw failure(call, error);
  }
  try {
    return JSON.parse(out);
  } catch {
    throw uncertain(call, 'no answer');
  }
}

/** @param {unknown} answer @param {string} key @returns {unknown} */
const field = (answer, key) => entriesOf(answer)?.get(key);

/** Whether an issue carries the label of a lesson. @param {unknown} issue */
function labelled(issue) {
  const labels = field(issue, 'labels');
  return Array.isArray(labels) && labels.some((label) => LABELS.some((name) => field(label, 'name') === name));
}

/** The address of an answer, only when it is one of the kit. @param {unknown} answer @param {Call} call @param {string} kit */
function addressOf(answer, call, kit) {
  const url = field(answer, 'html_url');
  const start = `https://github.com/${kit}/issues/`.toLowerCase();
  const fits = typeof url === 'string' && url.toLowerCase().startsWith(start);
  if (!fits || !/^\d+(#issuecomment-\d+)?$/.test(url.slice(start.length))) throw uncertain(call, 'no answer');
  return url;
}

/** @param {{ kit: string, label: string }} of @param {number} page @returns {unknown[]} */
function openPage({ kit, label }, page) {
  const query = { labels: label, state: 'open', per_page: PER_PAGE, page };
  /** @type {Call} */
  const call = { method: 'GET', template: 'repos/{kit}/issues', path: `repos/${kit}/issues`, query };
  const answer = api(call);
  if (!Array.isArray(answer)) throw nothingSent(call, 'no answer');
  return answer;
}

/** Every open lesson of the kit with this label. @param {{ kit: string, label: string }} of */
function labelledLessons(of) {
  const all = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const found = openPage(of, page);
    all.push(...found.filter((item) => (field(item, 'pull_request') ?? null) === null));
    if (found.length < PER_PAGE) return all;
  }
  throw new Stop(`too many open lessons to compare; nothing was sent. ${TO_FILE}`, 2);
}

/**
 * Every open lesson of the kit, one list per label: GitHub reads `labels=a,b` as both. An issue with both comes twice.
 * @param {string} kit
 */
const openLessons = (kit) => LABELS.flatMap((label) => labelledLessons({ kit, label }));

/** The signal names of a lesson of the kit, lower case. @param {unknown} issue */
const signalsOf = (issue) => signalNames(String(field(issue, 'body') ?? '')).map((name) => name.toLowerCase());

/** The open lesson `n` of the kit, or the end of the command. @param {string} kit @param {string} n */
function openLesson(kit, n) {
  const none = new Stop(`#${n} is not an open lesson of the kit, or this session cannot reach the kit`);
  let issue;
  try {
    issue = api({ method: 'GET', template: 'repos/{kit}/issues/{n}', path: `repos/${kit}/issues/${n}` });
  } catch (error) {
    if (error instanceof Stop && error.message.startsWith('GitHub 404 ')) throw none;
    throw error;
  }
  const here = String(field(issue, 'repository_url')).toLowerCase().endsWith(`/repos/${kit.toLowerCase()}`);
  const open = field(issue, 'state') === 'open' && (field(issue, 'pull_request') ?? null) === null;
  if (!here || !open || !labelled(issue)) throw none;
  return issue;
}

// ---------------------------------------------------------------------------------------------------------------
// The three forms.

/** @typedef {{ title: string, body: string }} Text */

/** @param {string} kit @param {Text} text */
function create(kit, text) {
  const name = signalName(text.body)?.toLowerCase() ?? '';
  const same = openLessons(kit)
    .filter((issue) => signalsOf(issue).includes(name))
    .map((issue) => Number(field(issue, 'number')));
  if (same.length > 0) {
    const n = String(Math.min(...same));
    throw new Stop(`#${n} is open for this signal; add this occurrence with comment ${n}`);
  }
  /** @type {Call} */
  const call = { method: 'POST', template: 'repos/{kit}/issues', path: `repos/${kit}/issues` };
  const answer = api({ ...call, body: { ...text, labels: [LABEL] } });
  const number = field(answer, 'number');
  if (typeof number !== 'number') throw uncertain(call, 'no answer');
  if (!labelled(answer))
    throw new Stop(
      `lesson #${String(number)} has no label, so the kit does not see it: tell the owner to add leerpunt`,
      2,
    );
  return `lesson #${String(number)} ${addressOf(answer, call, kit)}`;
}

/** @param {{ kit: string, n: string }} to @param {Text} text */
function comment({ kit, n }, { body }) {
  openLesson(kit, n);
  /** @type {Call} */
  const call = {
    method: 'POST',
    template: 'repos/{kit}/issues/{n}/comments',
    path: `repos/${kit}/issues/${n}/comments`,
  };
  const answer = api({ ...call, body: { body } });
  return `comment on #${n} ${addressOf(answer, call, kit)}`;
}

/** @param {{ kit: string, n: string }} to @param {Text} text */
function update({ kit, n }, text) {
  if (!signalsOf(openLesson(kit, n)).includes(signalName(text.body)?.toLowerCase() ?? ''))
    throw new Stop(`#${n} is about another signal; use comment`);
  /** @type {Call} */
  const call = { method: 'PATCH', template: 'repos/{kit}/issues/{n}', path: `repos/${kit}/issues/${n}` };
  const answer = api({ ...call, body: { ...text } });
  if (String(field(answer, 'title')).trim() !== text.title.trim()) throw uncertain(call, 'no answer');
  return `lesson #${n} updated`;
}

/** @typedef {{ name: string, n: string, titleFile: string | null, bodyFile: string }} Form */

/** The answer on a weakness first, then the form of the command. @param {readonly string[]} argv @returns {Form} */
function formOf(argv) {
  if (argv.includes('--opens-app=yes')) throw new Stop(OWNER_LINE);
  if (argv.at(-1) !== '--opens-app=no') throw new Stop(QUESTION_LINE);
  const [name = '', ...args] = argv.slice(0, -1);
  const size = { create: 2, comment: 2, update: 3 }[name];
  const n = name === 'create' ? '' : (args[0] ?? '');
  if (size === undefined || args.length !== size || (name !== 'create' && !NUMBER.test(n))) throw new Stop(USAGE);
  return { name, n, titleFile: name === 'comment' ? null : (args.at(-2) ?? ''), bodyFile: args.at(-1) ?? '' };
}

/** The leak rules, then the form of the lesson. @param {Form} form @param {Text & { facts: ReturnType<typeof factsOf> }} read */
function check({ name }, { title, body, facts }) {
  const found = leaks(name === 'comment' ? { body } : { title, body }, facts);
  if (found.length > 0) throw new Stop(leakLine(found));
  if (name === 'comment') {
    if (body.trim() === '') throw new Stop('not the lesson form: empty: comment');
    if (readsAsClosing(body)) throw new Stop(CLOSING_LINE);
    return;
  }
  const problems = formProblems({ title, body });
  if (problems.length > 0) throw new Stop(`not the lesson form: ${problems.join('; ')}`);
}

/** @param {readonly string[]} argv @returns {string} the success line */
function lesson(argv) {
  const form = formOf(argv);
  cleanEnvironment();
  const card = birthCard();
  const root = git(['rev-parse', '--show-toplevel']).replace(/\n$/, '');
  const title = form.titleFile === null ? '' : titleOf(root, form.titleFile);
  const body = textOf(root, form.bodyFile);
  check(form, { title, body, facts: factsOf(root, card) });
  const to = { kit: card.kit, n: form.n };
  if (form.name === 'create') return create(card.kit, { title, body });
  return (form.name === 'comment' ? comment : update)(to, { title, body });
}

/** One line of at most 512 bytes with its newline. @param {string} text */
function oneLine(text) {
  let line = text.replace(/\p{Cc}/gu, '?');
  while (Buffer.byteLength(line) >= LINE_BYTES) line = line.slice(0, -1);
  return `${line}\n`;
}

function main() {
  try {
    process.stdout.write(oneLine(lesson(process.argv.slice(2))));
  } catch (error) {
    const known = error instanceof Stop;
    const why = known ? error.message : `failed (${error instanceof Error ? error.name : 'unknown'})`;
    process.stderr.write(oneLine(`${SCRIPT}: ${why}`));
    process.exitCode = known ? error.code : 2;
  }
}

if (import.meta.main) main();
