// Spec starter-release, "Roles and who sees what": the landing script of the starter leaves a kit release to the owner.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { z } from 'zod';
import { judgeMerge, requiredChecks } from '../../starter/scripts/kit/pr-merge.mjs';

const STARTER = path.join(import.meta.dirname, '../../starter');
const CODEOWNERS = readFileSync(path.join(STARTER, 'github/CODEOWNERS'), 'utf8');
const RULES = z
  .looseObject({ rules: z.array(z.unknown()) })
  .parse(JSON.parse(readFileSync(path.join(STARTER, 'github/ruleset.json'), 'utf8'))).rules;
const REPO = 'BramLambertJansen/app-starter';
const HEAD = 'a'.repeat(40);
const MAIN = 'b'.repeat(40);

/** A PR with this head branch that meets every condition of the script and touches no owner path. */
function reasons(branch: string | undefined): string[] {
  const runs = requiredChecks(RULES).map((name, id) => ({
    name,
    id: id + 1,
    app: { id: 15368 },
    status: 'completed',
    conclusion: 'success',
  }));
  const pull = {
    state: 'open',
    draft: false,
    base: { ref: 'main' },
    head: { ref: branch, sha: HEAD, repo: { full_name: REPO } },
    mergeable_state: 'clean',
    changed_files: 1,
  };
  const api = (endpoint: string): unknown => {
    if (endpoint === `repos/${REPO}/branches/main`) return { commit: { sha: MAIN } };
    if (endpoint.includes('/rules/branches/main')) return RULES;
    if (endpoint.includes('/contents/.github/CODEOWNERS'))
      return { content: Buffer.from(CODEOWNERS).toString('base64') };
    if (endpoint.includes('/contents/.kit/owned.json'))
      return {
        content: Buffer.from(JSON.stringify({ kitFiles: { 'eslint.config.js': 'sha256:0' } })).toString('base64'),
      };
    if (endpoint.includes('/pulls/7/files')) return [{ filename: 'src/api/routes/notes.ts', status: 'modified' }];
    if (endpoint.includes('/pulls/7')) return pull;
    if (endpoint.includes('/check-runs')) return { check_runs: runs };
    throw new Error(`unexpected ${endpoint}`);
  };
  return judgeMerge(api, { repo: REPO, prNumber: 7, head: HEAD }).reasons;
}

test('starter-release/AC-36: a PR from release/template-v0.5.0 is left to the owner, the same PR from a feature branch is not', () => {
  expect(reasons('feat/release-notes')).toStrictEqual([]);
  expect(reasons('release/template-v0.5.0')).toStrictEqual([
    'a kit release (release/template-v0.5.0): the owner lands it in the GitHub UI',
  ]);
});

test('starter-release/AC-36: a PR without a readable head branch is not landed', () => {
  expect(reasons(undefined)).toStrictEqual(['the head branch of the PR cannot be read']);
});
