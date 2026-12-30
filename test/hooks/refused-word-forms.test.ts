// Lessons #1697 and #1698: a word the role gate refuses must not slip through in another written form. The tables are
// written by hand; every form also runs with a harmless word, so the form itself is proven allowed. Black box: `decide`
// with the real `roleGateContext`. The repository is never written after the setup.
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { roleGateContext } from '../../rails/hooks/lib/role-gate-context.mjs';
import { decide } from '../../rails/hooks/lib/role-gate.mjs';
import { projectRoot } from '../../rails/hooks/lib/root.mjs';
import { removeFixtures, repository } from '../support/github-route-fixture.ts';
import { expectNegativeTable } from '../support/negative-table.ts';
import { ROLES } from './role-gate-attack-corpus.ts';

vi.setConfig({ testTimeout: 30_000 });
let root = '';
beforeAll(() => {
  root = repository().root;
});
afterAll(removeFixtures);

function verdictOf(command: string, agent = '') {
  vi.stubEnv('CLAUDE_PROJECT_DIR', root);
  vi.stubEnv('CLAUDE_CODE_REMOTE', 'true');
  vi.stubEnv('RAILS_ANCHOR', undefined);
  vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
  vi.stubEnv('GIT_CONFIG_SYSTEM', '/dev/null');
  try {
    const payload = { tool_name: 'Bash', tool_input: { command }, agent_type: agent };
    const decision = decide(payload, roleGateContext(projectRoot(root), root));
    return { allow: decision.allow === true, deny: decision.deny, ask: decision.ask };
  } finally {
    vi.unstubAllEnvs();
  }
}

const OWN = 'repos/{owner}/{repo}';
const PASSES = { deny: [], ask: [] };

// `W` is the place of the jq name.
const JQ_FORMS = [
  '. | W',
  '.number, W',
  '[W]',
  '(W)',
  '{a: W}',
  String.raw`"x \(W)"`,
  'if . then W end',
  'try W catch .',
  '. and W',
  'reduce W as $x (0; $x)',
];
const jqNames = (names: readonly string[], harmless: string) => names.map((name) => ({ name, harmless }));
const JQ_NAMES = [
  ...jqNames(['env', 'input', 'inputs', 'input_filename', 'import', 'include'], '.title'),
  ...jqNames(['$ENV', '$__loc__', '$__prog_args'], '$title'),
];

const jq = (filter: string) => `gh api "${OWN}/pulls" --jq '${filter}'`;
const freeRead = (command: string) => verdictOf(command).allow;

describe('jq names that show the environment or other input', () => {
  test('a jq name that shows the environment or other input gets no free read in any form of the table, and a harmless name in the same form does', () => {
    for (const { name, harmless } of JQ_NAMES) {
      for (const form of JQ_FORMS) {
        const command = jq(form.replace('W', () => name));
        expectNegativeTable({
          base: jq(form.replace('W', () => harmless)),
          check: freeRead,
          cases: [{ name: command, change: () => command }],
        });
      }
      // A filter with a real newline is never a free read, whatever it holds: there is no allowed twin with one.
      expectNegativeTable({
        base: jq(`. | ${harmless}`),
        check: freeRead,
        cases: [name, harmless].map((word) => ({ name: word, change: () => jq(`. |\n${word}`) })),
      });
    }
    // About 200 decisions, each with its own git calls: 80 s alone where git runs through a wrapper (a cloud session).
  }, 300_000);
});

const GRAPHQL = 'https://api.github.com/graphql';
const curl = (body: string) => `curl -X POST ${GRAPHQL} -d '{"query":"mutation { ${body} }"}'`;
const MUTATIONS = ['mergePullRequest', 'enablePullRequestAutoMerge', 'mergeBranch', 'enqueuePullRequest'];
const HARMLESS_MUTATION = 'addStar';
const CALL = '(input:{}){clientMutationId}';
// `W` is the place of the mutation name.
const PLAIN_FORMS = [
  `W${CALL}`,
  `alias: W${CALL}`,
  `first: addStar${CALL},W${CALL}`,
  `first: addStar${CALL}W${CALL}`,
  `   W  ${CALL}`,
];
// JSON escapes that stand directly before the word.
const ESCAPES = [String.raw`\n`, String.raw`\t`, String.raw`\u000a`];

const inBody = (form: string, name: string) => curl(form.replace('W', () => name));
const passes = (command: string, agent = '') => {
  const { deny, ask } = verdictOf(command, agent);
  return deny.length === 0 && ask.length === 0;
};

describe('landing mutations in a curl body', () => {
  test('a landing mutation sent with curl is refused for the main session in every plain form of the table, and a harmless mutation in the same form passes', () => {
    for (const form of PLAIN_FORMS) {
      expect(verdictOf(inBody(form, HARMLESS_MUTATION)), form).toMatchObject(PASSES);
      for (const name of MUTATIONS)
        expect(verdictOf(inBody(form, name)).deny, inBody(form, name)).not.toStrictEqual([]);
    }
  });

  // When this turns red because the gap is closed, move these forms to PLAIN_FORMS and take the JSON escape out of the
  // section "Known gaps in the role gate" of docs/operations/gate-limits.md.
  test('known gap: a landing mutation behind a JSON escape still passes with curl for the main session, a subagent is refused', () => {
    for (const name of MUTATIONS) {
      // Behind an escape, and with the first letter of the word itself as an escape.
      const inside = String.raw`\u00` + name.charCodeAt(0).toString(16) + name.slice(1);
      for (const written of [...ESCAPES.map((escape) => escape + name), inside]) {
        const command = inBody(`W${CALL}`, written);
        expect(verdictOf(command), command).toMatchObject(PASSES);
        expect(verdictOf(command, 'developer').deny, command).not.toStrictEqual([]);
      }
    }
  });
});

// Lesson #1754: the mutation that puts a PR in the merge queue.
const QUEUE = 'enqueuePullRequest';

describe('merge queue mutation in any command', () => {
  test.each(ROLES)(
    'rolhek-aanvalscorpus/AC-7: the merge queue mutation in a curl body is refused in every plain form, and addStar passes for the main session, role "%s"',
    (role) => {
      for (const form of PLAIN_FORMS) {
        expect(verdictOf(inBody(form, HARMLESS_MUTATION)), form).toMatchObject(PASSES);
        const command = inBody(form, QUEUE);
        expect(verdictOf(command, role).deny, command).toContainEqual(
          expect.stringContaining('merging or approving via gh or …/pulls/ is forbidden for every role'),
        );
      }
    },
  );

  test.each(ROLES)(
    'rolhek-aanvalscorpus/AC-8: a search for the bare merge queue mutation is refused, the same search for addStar passes, role "%s"',
    (role) => {
      const grep = (name: string) => `git grep -n -F -e ${name} -- docs`;
      expect(verdictOf(grep(HARMLESS_MUTATION), role)).toMatchObject(PASSES);
      expect(verdictOf(grep(QUEUE), role).deny).toContainEqual(
        expect.stringContaining('or a GraphQL merge is forbidden for every role, also without a recognisable gh'),
      );
    },
  );

  // Records the gap, proves no refusal. When it turns red, move these forms to the AC-7 test.
  test('rolhek-aanvalscorpus/AC-9: known gap, the merge queue mutation behind a JSON escape passes the main session, the developer is refused only as a subagent', () => {
    const written = [...ESCAPES.map((escape) => escape + QUEUE), String.raw`\u0065nqueuePullRequest`];
    for (const name of written) {
      const command = inBody(`W${CALL}`, name);
      expect(verdictOf(command), command).toMatchObject(PASSES);
      expect(verdictOf(command, 'developer').deny, command).toStrictEqual([
        expect.stringContaining('spec rolhek-lezen/AC-18'),
      ]);
    }
  });
});

const search = (rest: string) => `gh api "search/issues?q=repo:{owner}/{repo}+${rest}"`;
// `W` is the place of the search word: after `+`, in parentheses, against a word.
const QUALIFIER_FORMS = ['x+W', 'x+(W)', 'x+xW', 'x+-W'];
// An `OR` against a word is that word, unless a parenthesis stands between; `-OR` is no operator.
const OPERATOR_FORMS = ['x+W+y', 'x+(W)', 'x(W)y'];
const SEARCH_WORDS = [
  ...['repo:widget', 'org:other', 'user:other'].map((word) => ({ word, forms: QUALIFIER_FORMS })),
  { word: 'OR', forms: OPERATOR_FORMS },
];
const reviewerReads = (command: string) => passes(command, 'reviewer');

describe('search words that leave the repository', () => {
  test('a search word that leaves the repository is refused for the reviewer in every form of the table, and a harmless word in the same form passes', () => {
    for (const { word, forms } of SEARCH_WORDS) {
      for (const form of forms) {
        const command = search(form.replace('W', () => word));
        expectNegativeTable({
          base: search(form.replace('W', () => 'is:open')),
          check: reviewerReads,
          cases: [{ name: command, change: () => command }],
        });
      }
    }
  });
});
