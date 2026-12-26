# 0131 — In an app from the starter an agent fetches the generated schema from CI outside the sandbox, without a question

Status: accepted

Threshold: A3 (a new command outside the sandbox that writes files, in every app from the starter) and A4 (limits points 3 and 4 of 0119). Point 2 is OV-1 of spec [kit-schema-from-ci](../specs/kit-schema-from-ci.md), which works this out;
the owner decided it on 26 December 2026. For the starter it takes the place of points 3 and 4 of [0119](0119-pr-snapshot-outside-the-sandbox.md); points 1 and 2 there are the example, and for the template 0119 stays as it is.

## Context

Without docker an agent cannot make the generated schema files, so a cloud session cannot finish a kit update with a migration. The template solved this with `pnpm pr:snapshot <nr>` (0119): outside the sandbox, because `gh` does not reach GitHub inside it,
and without a question, because an unattended run stood still on that question for hours. What makes that safe there is the anchor check of its role gate: the scripts must equal those of `main`. The starter has a small guard and no anchor check.

## Decision

1. **One own script.** `pnpm schema:from-ci` reads the log of the red `check:snapshot` on the local commit, only with reading calls of `gh api`, and writes only `db/schema.snapshot.sql` and `src/api/db/schema.ts`, never through a link.
2. **Outside the sandbox, without a question.** Exactly that command, without an argument, stands in `sandbox.excludedCommands` and in `permissions.allow`, and the guard lets it through only as the whole line, in the root of the app. Every other form asks, as before.
3. **Without the anchor check.** The starter does not get one for this.
4. **The main session and the developer.** Other than in the template also the `developer`, because the guard of the starter knows no difference between those two. The tester and the reviewer are refused.

## Alternatives

- **Outside the sandbox, with a question each time.** An unattended session stops on it, which is what this has to solve.
- **An anchor check in the starter.** Brings the role gate of the template into every app; the starter leaves that out on purpose.
- **Only the main session.** Needs a new rule in the guard, for a command that gives a developer nothing that `git commit` does not give already.
- **GitHub's log host in the allowed domains of the sandbox.** Opens that host for every command, and `gh` still has no valid sign-in there in a cloud session.

## Consequences

- Accepted risk: the script, and a `pre` or `post` script around it in `package.json`, run with the rights of the user as they stand in the branch, and an agent can change them first. That is no wider than `git commit`, which already runs outside the sandbox without a question
  and starts code of the branch through the git hooks. `check:kit` refuses such a change in the PR, but only afterwards.
- Accepted risk: content from a CI log of this commit lands in two generated files, one of them code. The sha256 proves that it arrived whole, not where it comes from: everyone who may push to the repository can make such a log, also with a PR of their own from the same commit. A fork cannot. The command asks to read the diff first; the git hooks can load that code. The next `check:snapshot` builds the schema again and compares it, and the owner lands the PR with the migration.
- Accepted risk: the script filters `node_modules/.bin` out of the `PATH` for `gh` and `git`, but `pnpm` starts `node` before that, so a package with a program named `node` runs first. No wider than the git hooks, which start `node` the same way.
- The residual risks of 0119 about a process that swaps a folder at the same moment, and about a hard link, hold here too.
- Withdrawing it is two lines in the settings and one in the guard; the command itself can stay.
