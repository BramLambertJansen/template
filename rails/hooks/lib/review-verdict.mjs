// The verdict of the agent `reviewer` (spec reviewer-verdict): the line of its report and the record in the git directory.
// Shared by the SubagentStop hook (writes) and pr-merge.mjs (reads). The record stops mistakes, not a forged file.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { conceptOf, escape } from './bilingual.mjs';
import { unfenced } from './signal-answers.mjs';

/** @typedef {'approved' | 'approved subject to runner checks' | 'blocked'} RecordedWord */
/** @typedef {{ verdict: RecordedWord, sha: string } | { verdict: 'spec only', sha: null }} Verdict */
/** @typedef {{ head: string, agent: string, verdict: RecordedWord, package: string | null }} VerdictRecord */
/** @typedef {{ verdict: RecordedWord, package: string | null }} StoredVerdict */

// The English word of the fourth `reviewReport` pair; the verdict line has no Dutch form (R-CODE-10).
const RESERVED = conceptOf('reviewReport').pairs[3]?.[1] ?? '';
/** @type {readonly RecordedWord[]} */
const RECORDED = ['approved', 'approved subject to runner checks', 'blocked'];
const VERDICT_LINE = new RegExp(`^Verdict: (approved|${escape(RESERVED)}|blocked) ([0-9a-f]{7,40})$`);
const SPEC_ONLY = 'Verdict: spec only';
const PACKAGE_HASH = /^[0-9a-f]{64}$/;
const FULL_HEAD = /^[0-9a-f]{40}$/;

/**
 * The one verdict line of a report (spec reviewer-verdict/AC-1); null without exactly one valid line.
 * @param {string} message
 * @returns {Verdict | null}
 */
export function verdictOf(message) {
  const lines = unfenced(message)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('Verdict:'));
  const [line = ''] = lines;
  if (lines.length !== 1) return null;
  if (line === SPEC_ONLY) return { verdict: 'spec only', sha: null };
  const match = VERDICT_LINE.exec(line);
  const verdict = RECORDED.find((word) => word === match?.[1]);
  const sha = match?.[2];
  return verdict === undefined || sha === undefined ? null : { verdict, sha };
}

/** The hash of a review package text, as the record holds it. @param {string} text */
export function packageHash(text) {
  return createHash('sha256').update(text).digest('hex');
}

/** The verdicts folder in the git common directory. @param {string} commonDir */
export function verdictsDir(commonDir) {
  return path.join(commonDir, 'werkstraat', 'verdicts');
}

/**
 * Writes the reviewer's verdict on a head into the verdicts folder, replacing its older one (spec reviewer-verdict/AC-8).
 * An older approval goes first, so a failed write never leaves it; every other older file stays until the rename replaces
 * it, so a failed write never loses a block. Any error throws, and so does a `head` that is no full sha.
 * @param {string} dir @param {VerdictRecord} record
 * @returns {void}
 */
export function writeVerdict(dir, record) {
  if (!FULL_HEAD.test(record.head)) throw new Error('the head is no full commit sha');
  const file = path.join(dir, `${record.head}-${record.agent}.json`);
  const temporary = `${file}.${String(process.pid)}.tmp`;
  mkdirSync(dir, { recursive: true });
  if (holdsApproval(file)) rmSync(file, { force: true });
  try {
    writeFileSync(temporary, JSON.stringify({ verdict: record.verdict, package: record.package }));
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

/** Whether the file is a readable record of an approval. @param {string} file */
function holdsApproval(file) {
  try {
    return storedVerdict(file)?.verdict === 'approved';
  } catch {
    return false;
  }
}

/** One record file, or `undefined` when it has another shape; a read or parse error throws. @param {string} file */
function storedVerdict(file) {
  /** @type {unknown} */
  const content = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof content !== 'object' || content === null || !('verdict' in content) || !('package' in content)) return undefined;
  const verdict = RECORDED.find((word) => word === content.verdict);
  const hash = content.package;
  if (verdict === undefined) return undefined;
  if (hash !== null && (typeof hash !== 'string' || !PACKAGE_HASH.test(hash))) return undefined;
  return { verdict, package: hash };
}

/**
 * The verdicts of a head (spec reviewer-verdict/AC-9): `null` only when the folder does not exist, `undefined` when the
 * folder or a record of the head cannot be read or is invalid.
 * @param {string} dir @param {string} head
 * @returns {StoredVerdict[] | null | undefined}
 */
export function readVerdicts(dir, head) {
  let names;
  try {
    names = readdirSync(dir);
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'ENOENT' ? null : undefined;
  }
  try {
    const found = names
      .filter((name) => name.startsWith(`${head}-`) && name.endsWith('.json'))
      .map((name) => storedVerdict(path.join(dir, name)));
    const valid = found.filter((record) => record !== undefined);
    return valid.length === found.length ? valid : undefined;
  } catch {
    return undefined;
  }
}
