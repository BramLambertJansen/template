// Spec issue-leerpunt: every read and lesson form of `gh issue` is a replaced form. Older role-gate tests used those
// commands as "passes" or option examples; these helpers keep their proof about the other rules of the gate.
const REPLACED_ISSUE = /^`gh issue [a-z]+` is replaced \(ADR 0120\)\./;

/** The reasons of every rule other than the replacement of `gh issue`. */
export const withoutReplacedIssue = (deny: readonly string[]): string[] =>
  deny.filter((reason) => !REPLACED_ISSUE.test(reason));

/** Whether the replacement is the only reason: no other rule refuses the command. */
export const onlyReplacedIssue = (deny: readonly string[]): boolean =>
  deny.length === 1 && withoutReplacedIssue(deny).length === 0;
