// The closed list of refusal rule ids of the role gate (spec refusal-rule-id, framework-refactor D28). One id per rule
// group: a direct refusal site, or a producer function that returns a list of reasons, is one group; sites that refuse for
// the same reason share an id. This is the only place an id is defined. The id sits beside a decision in a side table, so
// `Decision` and `SelfDecision` keep exactly their fields; a deny list changes only through `refuse`, `mergeRefusals` and
// `amendLast`. Tested in test/hooks/refusal-rule-id.test.ts.

export const RULES = Object.freeze({
  'git-dir-write': 'Writing in a .git directory, which holds the remote URL, refs and objects of the trusted base',
  'generated-file': 'Writing a generated file instead of running the script that makes it',
  'committed-migration': 'Changing a migration that is already committed',
  'adr-revision': 'Rewriting or deleting an accepted ADR, or deleting an ADR with an owner status',
  'built-status': 'Writing a status word outside the list; built follows from the AC coverage on main',
  'retired-name': 'Starting a script, command or flag under its name from before the English names',
  'developer-spec': 'A developer creating, changing or deleting a spec',
  'spec-status': 'A status write or transition that only the architect or the main session may make',
  'existing-test': 'Changing, skipping, removing or deleting an existing test, fixture or setup',
  'role-write-right': 'A role writing a path outside its writeAccess in .claude/gates.json',
  'gate-path': 'Changing a gate path or a guarded key of a gate file without the owner approval',
  'mcp-not-read-only': 'An MCP tool that is not in mcpReadOnly, or an MCP tool that writes files',
  'runner-bypass': 'Bypassing the host check of the runner (runner flags, CI set locally)',
  'raw-command': 'Text-level refusals of a Bash command: gh, kit scripts, glob and shell forms before parsing',
  'stale-branch-start': 'Starting a branch from a stale main',
  'reviewer-operators': 'A reviewer using shell operators, redirects or substitutions',
  'reviewer-read-list': 'A reviewer command outside the read list, with a path wrapper or a variable before it',
  'gh-variable-word': 'A variable word next to a gh subcommand',
  'expanded-argument': 'A program with an expanded argument that the role gate cannot see through',
  'gh-glob': 'A command word that a glob, brace expansion or POSIX class can turn into gh',
  'hidden-command': 'A command word that is not literal, env -S that splits text into a new command, an unknown launcher option, or a text that the role gate cannot follow as bash does',
  'archive-immutable': 'Writing in the immutable archive of ADRs and specs',
  'lefthook-skip': 'Skipping git hooks with a LEFTHOOK variable',
  'git-command': 'A forbidden git form (push to main, skipping hooks, hooksPath, self-review and the like)',
  'git-env': 'Git configuration or directory set through the environment',
  'gh-command': 'A forbidden gh form (review, merge, status, check runs and the like)',
  'format-whole-repo': 'Formatting the whole repository, gate paths included',
  'indirect-command': 'A forbidden command started indirectly (wrapper, interpreter, package script)',
  'subagent-eval': 'A subagent running text that the role gate does not see (eval, source, a shell without a script)',
  'subagent-command': 'A subagent using gh write forms, tokens or formatting that only the main session may use',
  'new-resource': 'A subagent running pnpm new:resource',
  'gh-issue': 'A gh issue form that the role gate refuses: hidden, aliased or written by a subagent',
  'network-form': 'A network command that does not match a sandbox.excludedCommands form',
  'kit-script': 'Starting pr:merge, pr:reply or another kit script other than in its exact form or role',
  'self-loading-path': 'Writing a path that Claude Code, git or pnpm loads itself',
  'internal-error': 'The role gate failed internally and refused (fail closed)',
});

/** @typedef {keyof typeof RULES} RuleId */

export const RULE_IDS = Object.freeze(Object.keys(RULES));

/** @type {WeakMap<object, string[]>} The id per deny reason, in the order of `decision.deny`, keyed by the decision object. */
const IDS = new WeakMap();

/** @param {{ deny: string[] }} decision */
function idsFor(decision) {
  const found = IDS.get(decision);
  if (found !== undefined) return found;
  /** @type {string[]} */
  const fresh = [];
  IDS.set(decision, fresh);
  return fresh;
}

/**
 * Adds deny reasons with one rule id each.
 * @param {{ deny: string[] }} decision
 * @param {RuleId} id
 * @param {...string} reasons
 */
export function refuse(decision, id, ...reasons) {
  const ids = idsFor(decision);
  for (const reason of reasons) {
    decision.deny.push(reason);
    ids.push(id);
  }
}

/**
 * Moves unique texts of `from` to the end of `to`. `againstTarget` also skips texts that `to` already has.
 * @param {string[]} from @param {string[]} to @param {boolean} againstTarget
 * @returns {number[]} the indexes of `from` that moved
 */
function movedIndexes(from, to, againstTarget) {
  const seen = new Set();
  /** @type {number[]} */
  const moved = [];
  from.forEach((text, index) => {
    if (seen.has(text) || (againstTarget && to.includes(text))) return;
    seen.add(text);
    to.push(text);
    moved.push(index);
  });
  return moved;
}

/**
 * Moves the reasons of `from` to `to` in their current order, deny with their ids (the first occurrence of a text keeps
 * its id). `againstTarget: false` drops duplicates only within `from`; `true` also skips texts already in `to`. Ask and
 * context move the same way, without ids.
 * @param {{ deny: string[], ask: string[], context: string[] }} from
 * @param {{ deny: string[], ask: string[], context: string[] }} to
 * @param {{ againstTarget: boolean }} options
 */
export function mergeRefusals(from, to, { againstTarget }) {
  const fromIds = idsFor(from);
  const toIds = idsFor(to);
  for (const index of movedIndexes(from.deny, to.deny, againstTarget)) toIds.push(fromIds[index] ?? 'internal-error');
  movedIndexes(from.ask, to.ask, againstTarget);
  movedIndexes(from.context, to.context, againstTarget);
}

/**
 * Appends `; <text>` to the last deny reason; its id stays.
 * @param {{ deny: string[] }} decision
 * @param {string} text
 */
export function amendLast(decision, text) {
  const last = decision.deny.length - 1;
  if (last >= 0) decision.deny[last] = `${decision.deny[last] ?? ''}; ${text}`;
}

/**
 * One rule id per deny reason, in the order of `decision.deny`.
 * @param {{ deny: string[] }} decision
 * @returns {readonly string[]}
 */
export function ruleIdsOf(decision) {
  return [...(IDS.get(decision) ?? [])];
}
