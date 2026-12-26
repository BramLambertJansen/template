// The fake GitHub of the landing script of the starter; nothing leaves the process.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { judgeMerge, requiredChecks } from '../../starter/scripts/kit/pr-merge.mjs';

export const STARTER = path.join(import.meta.dirname, '../../starter');
export const CODEOWNERS = readFileSync(path.join(STARTER, 'github/CODEOWNERS'), 'utf8');
export const rulesetSchema = z.looseObject({
  bypass_actors: z.array(z.unknown()),
  rules: z.array(z.looseObject({ parameters: z.record(z.string(), z.unknown()).optional() })),
});
export const RULESET = rulesetSchema.parse(JSON.parse(readFileSync(path.join(STARTER, 'github/ruleset.json'), 'utf8')));
export const REPO = 'acme/app';
export const HEAD = 'a'.repeat(40);
export const MAIN = 'b'.repeat(40);
/** A birth card with one file of the kit. */
export const CARD_TEXT = JSON.stringify({ kitFiles: { 'eslint.config.js': 'sha256:0' } });

const b64 = (content: string) => ({ content: Buffer.from(content).toString('base64') });
export const pr = (over: Record<string, unknown> = {}) => ({
  state: 'open',
  draft: false,
  base: { ref: 'main' },
  head: { ref: 'feature', sha: HEAD, repo: { full_name: REPO } },
  mergeable_state: 'clean',
  changed_files: 1,
  ...over,
});

export type FakeOptions = {
  /** A text is a modified file; an object is the item as GitHub gives it. */
  files?: (string | object)[];
  pull?: object;
  runs?: object[];
  rules?: unknown;
  codeowners?: string;
  card?: string;
  override?: Record<string, () => unknown>;
  calls?: string[];
};

/** A page of a list as GitHub serves it: honours `per_page` and `page`. */
function paged(list: unknown[], endpoint: string): unknown[] {
  const size = Number(/per_page=(\d+)/.exec(endpoint)?.[1] ?? '30');
  const page = Number(/&page=(\d+)/.exec(endpoint)?.[1] ?? '1');
  return list.slice((page - 1) * size, page * size);
}

/** A fake GitHub: `files` are the changed files of the PR, `runs` the check runs on the head. */
export function fakeApi(opts: FakeOptions = {}) {
  const files = (opts.files ?? ['src/api/routes/notes.ts']).map((file) =>
    typeof file === 'string' ? { filename: file, status: 'modified' } : file,
  );
  const names = requiredChecks(RULESET.rules);
  const green = names.map((name, id) => ({
    name,
    id: id + 1,
    app: { id: 15368 },
    status: 'completed',
    conclusion: 'success',
  }));
  const runs = opts.runs ?? green;
  return (endpoint: string): unknown => {
    opts.calls?.push(endpoint);
    const hit = Object.entries(opts.override ?? {}).find(([key]) => endpoint.includes(key));
    if (hit) return hit[1]();
    if (endpoint === `repos/${REPO}/branches/main`) return { commit: { sha: MAIN } };
    if (endpoint.includes('/rules/branches/main'))
      return paged(Array.isArray(opts.rules) ? opts.rules : RULESET.rules, endpoint);
    if (endpoint.includes('/contents/.github/CODEOWNERS')) return b64(opts.codeowners ?? CODEOWNERS);
    if (endpoint.includes('/contents/.kit/owned.json')) return b64(opts.card ?? CARD_TEXT);
    if (endpoint.includes('/pulls/7/files')) return paged(files, endpoint);
    if (endpoint.includes('/pulls/7')) return opts.pull ?? pr({ changed_files: files.length });
    if (endpoint.includes('/check-runs')) return { check_runs: paged(runs, endpoint) };
    throw new Error(`unexpected ${endpoint}`);
  };
}

export const judge = (opts?: FakeOptions) => judgeMerge(fakeApi(opts), { repo: REPO, prNumber: 7, head: HEAD });
