// app-lessons/AC-24: ten lessons about the kit, frozen. Rewritten by hand from closed lessons of the template, with the
// paths they have in an app and without any number of a PR.
import { bodyOf } from './app-lesson-form.ts';

export interface Sample {
  readonly title: string;
  readonly body: string;
}

interface Parts {
  readonly title: string;
  readonly kind: string;
  readonly signal: string;
  readonly cost: string;
  readonly steps: readonly string[];
  readonly place: string;
}

function sample({ title, kind, signal, cost, steps, place }: Parts): Sample {
  return {
    title: `Lesson: ${title}`,
    body: bodyOf([
      ['Kind', kind],
      ['Source', `A PR of an app.\n\n- signal: ${signal}`],
      ['Cost', cost],
      ['Generic reproduction', steps.map((step, at) => `${String(at + 1)}. ${step}`).join('\n')],
      ['Proposed place', place],
      ['Template SHA of the app', 'unknown'],
    ]),
  };
}

export const SAMPLES: readonly Sample[] = [
  sample({
    title: 'a tracked file whose name the sandbox hides blocks bringing in main',
    kind: 'Pitfall without a check',
    signal: 'bijhalen; cloud session; it refuses because a hidden file shows as changed',
    cost: 'Two refused attempts in one session.',
    steps: [
      'Track a file with `secret` in its name under `docs/operations/` and commit it.',
      'In a cloud session `git status` shows it as changed, because the sandbox hides it.',
      'Run `git merge --no-commit origin/main`: it refuses.',
    ],
    place: 'Check',
  }),
  sample({
    title: 'the guard does not see a git command behind env -C',
    kind: 'Missed error',
    signal: 'env -C; .claude/hooks/guard.mjs; found in a code review',
    cost: 'One blocked review.',
    steps: [
      'Give the guard of `.claude/hooks/guard.mjs:12` the command `env -C <copy> git commit -q -m x`.',
      '`env git commit -q -m x` is judged, the form with `-C` is not.',
    ],
    place: 'Check',
  }),
  sample({
    title: 'a mutation that lands a PR is not on the list of the guard',
    kind: 'Missed error',
    signal: 'guard; .claude/hooks/guard.mjs; found by reading',
    cost: 'None known.',
    steps: [
      'Read `permissions.deny` in `.claude/settings.json`: it names the mutation for `gh api`.',
      'Send the same name to the GraphQL endpoint with `curl`: nothing refuses it and every test stays green.',
    ],
    place: 'Check',
  }),
  sample({
    title: 'the fixed git diff form of a security scan is refused',
    kind: 'Friction in the workflow',
    signal: 'R-ROLE-11; reviewer read list; one scan reported as not examined',
    cost: 'One trial scan of 161 seconds. Tokens: unknown.',
    steps: [
      "Run `git diff --no-ext-diff --no-color -M --relative '<sha>..<sha>'` as an unknown subagent.",
      'The guard refuses it, so the report counts the change as not examined.',
    ],
    place: 'Path rule',
  }),
  sample({
    title: 'two parts recognise the same names in their own way',
    kind: 'Missed error',
    signal: 'review; .claude/review/README.md; one finding in the first round',
    cost: 'One part of a fix round. Minutes: unknown.',
    steps: [
      'Give the guard a server name such as `mcp__plugin_engineering_github__issue_read`.',
      'The guard knows it, `scripts/kit/code-map.mjs` does not. Both test files stay green.',
    ],
    place: 'Check',
  }),
  sample({
    title: 'a refused word glued to a keyword passes',
    kind: 'Missed error',
    signal: 'guard; a filter; blocking finding of a security review',
    cost: 'One fix round and one extra review.',
    steps: [
      'Refuse `$ENV` with a pattern that wants no word character before it.',
      'Write `if . then$ENV end`: it passes, the spaced form is refused.',
    ],
    place: 'Type',
  }),
  sample({
    title: 'a new test file without a class passes the local gate and turns CI red',
    kind: 'Pitfall without a check',
    signal: 'gate+fast; CI; red in three of four runs',
    cost: 'One CI round of 7 to 10 minutes.',
    steps: [
      'Add `e2e/<name>.spec.ts` with no class in `.kit/classes.json` and commit it.',
      'The local run with `vitest --changed` is green, because nothing imports the new file.',
      'Push: CI is red.',
    ],
    place: 'Golden path or generator',
  }),
  sample({
    title: 'a metrics file without a session id hides the warning about the hooks',
    kind: 'Pitfall without a check',
    signal: 'code-map; scripts/kit/code-map.mjs; found in a build review',
    cost: 'None on that PR.',
    steps: [
      'Use an empty folder for the metrics and unset `CLAUDE_CODE_SESSION_ID`.',
      'Run `CLAUDECODE=1 node scripts/kit/code-map.mjs guard`: it warns.',
      'Put a `.jsonl` file of one line there and run it again within 10 seconds: the warning is gone.',
    ],
    place: 'Check',
  }),
  sample({
    title: 'without measurement data the landing script refuses every PR of a session',
    kind: 'Friction in the workflow',
    signal: 'pr+merge; scripts/kit/pr-merge.mjs; a docs-only PR was refused',
    cost: 'One extra review and one click of the owner; tokens unknown.',
    steps: [
      'Work in a cloud session where the hooks of `.claude/settings.json` do not run.',
      'Run `pnpm pr:merge` on an approved docs change: it refuses, because unknown counts as more than 0.',
    ],
    place: 'AGENTS.md',
  }),
  sample({
    title: 'a local unit run turns "not measured" refusals into 0',
    kind: 'Coding agent strength',
    signal: 'reviewpakket; build review; the count was 0 while nothing was measured',
    cost: 'Unknown.',
    steps: [
      'Run `pnpm exec vitest run --project unit test/rails/eslint-klassen-kit.test.ts` where no hook wrote data.',
      'Make the review package again: `refused then retried` is 0.',
    ],
    place: 'Skill',
  }),
];

/** Per sample one thing of an app, each of another form: the sample with it added is refused. */
export const LEAKED: readonly string[] = [
  'src/web/routes/_app/invoices.tsx',
  '/api/invoices/1',
  'https://dental.example.test/agenda',
  'invoices.tsx',
  'db/migrations/0009_invoices.sql',
  'jan@dental.example.test',
  '10.0.0.12',
  'intranet.dentist.nl',
  'e2e/invoices.spec.ts',
  '/home/jan/work/agenda',
];
