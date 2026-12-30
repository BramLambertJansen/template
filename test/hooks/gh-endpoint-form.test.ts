import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { roleGateContext } from '../../rails/hooks/lib/role-gate-context.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { projectRoot } from '../../rails/hooks/lib/root.mjs';
import { removeFixtures, repository } from '../support/github-route-fixture.ts';

// Spec gh-endpoint-form: the role gate reads one form of a `gh api` endpoint. Black box through `decide` (stub context as
// in role-gate-verdict-hook.test.ts), except AC-12 (anchor context) and AC-14 (reads the source).
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const SUBAGENTS = ['developer', 'tester', 'architect', 'reviewer'];
const ROLES = ['', ...SUBAGENTS];

function run(command: string, agent = '') {
  return decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: agent },
    {
      root: '/repo',
      cwd: '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
      mergeTrusted: true,
      kitTrusted: true,
      networkForms: [],
      cloud: false,
    },
  );
}
const deny = (command: string, agent = '') => run(command, agent).deny;

const MERGES = 'only the owner merges (also auto-merge), for every role (WS-04)';
const SELF = 'gh api: only the owner sets labels, reviews and statuses';
const COMMENT = 'gh api: only the owner changes or deletes a review comment, for every role (ADR 0098)';
const MAIN = 'gh api: deleting or moving main is forbidden, for every role';
const UNREADABLE = 'gh api: a writing call to an unreadable endpoint is forbidden, for every role';
const QUERY =
  'gh api graphql with a non-literal query ($(…), shell variable, \\, @file or --input) is forbidden, for every role';
const READS_ONLY = 'subagent: only reading gh commands';

/** A writing call per check; `words` are the fixed words of the endpoint that the check reads. */
type Target = { name: string; method: string; endpoint: string; words: string[]; reason: string };
const target = (row: Omit<Target, 'words'>, words: string): Target => ({ ...row, words: words.split(' ') });
const TARGETS: Target[] = [
  target({ name: 'merge', method: 'PUT', endpoint: 'repos/o/r/pulls/5/merge', reason: MERGES }, 'merge'),
  target({ name: 'labels', method: 'POST', endpoint: 'repos/o/r/issues/5/labels', reason: SELF }, 'labels'),
  target({ name: 'reviews', method: 'POST', endpoint: 'repos/o/r/pulls/5/reviews', reason: SELF }, 'reviews'),
  target(
    { name: 'requested reviewers', method: 'POST', endpoint: 'repos/o/r/pulls/5/requested_reviewers', reason: SELF },
    'requested_reviewers',
  ),
  target({ name: 'statuses', method: 'POST', endpoint: 'repos/o/r/statuses/abc1234', reason: SELF }, 'statuses'),
  target({ name: 'check runs', method: 'POST', endpoint: 'repos/o/r/check-runs', reason: SELF }, 'check-runs'),
  target(
    { name: 'review comment', method: 'PATCH', endpoint: 'repos/o/r/pulls/comments/12', reason: COMMENT },
    'pulls comments',
  ),
  target(
    { name: 'ref main', method: 'DELETE', endpoint: 'repos/o/r/git/refs/heads/main', reason: MAIN },
    'git refs heads main',
  ),
  target(
    { name: 'rename main', method: 'POST', endpoint: 'repos/o/r/branches/main/rename', reason: MAIN },
    'branches main rename',
  ),
];

const hex = (char: string) => char.charCodeAt(0).toString(16);
/** The letter of a word to escape: one whose hex code has a letter, so that both cases differ; else the first. */
const letter = (word: string) => /[j-oz]/.exec(word)?.[0] ?? word.charAt(0);
const inWord = (endpoint: string, word: string, to: string) =>
  endpoint.replace(new RegExp(`(^|/)${word}(?=/|$)`), (_, start) => `${String(start)}${to}`);
const escaped = (word: string, prefix: string, upper: boolean) => {
  const code = hex(letter(word));
  return word.replace(letter(word), `${prefix}${upper ? code.toUpperCase() : code}`);
};

type Spell = (endpoint: string, word: string) => string[];
const letterEscape: Spell = (e, w) => [inWord(e, w, escaped(w, '%', false)), inWord(e, w, escaped(w, '%', true))];
const repeatedEscape: Spell = (e, w) => [
  inWord(e, w, escaped(w, '%25', false)),
  inWord(e, w, escaped(w, '%2525', true)),
];
const slashEscape: Spell = (e) => {
  const parts = e.split('/');
  const single = parts
    .slice(1)
    .flatMap((_, at) =>
      ['%2F', '%2f'].map((slash) => `${parts.slice(0, at + 1).join('/')}${slash}${parts.slice(at + 1).join('/')}`),
    );
  return [...single, parts.join('%2F'), parts.join('%2f')];
};
const dotSegments: Spell = (e, w) => [
  inWord(e, w, `./${w}`),
  inWord(e, w, `x/../${w}`),
  inWord(e, w, `%2e/${w}`),
  inWord(e, w, `x/%2E%2e/${w}`),
  `${e}/.`,
  `${e}/%2e`,
  `${e}/x/..`,
  `${e}/x/%2e%2E`,
];
const slashes: Spell = (e, w) => [`/${e}`, `//${e}`, inWord(e, w, `/${w}`), `${e}/`, `${e}//`];
const fullUrl: Spell = (e) => [
  `https://api.github.com/${e}`,
  `HTTPS://API.GITHUB.COM/${e}`,
  `https://api.github.com//${e}`,
  `https://ghe.example.com/api/v3/${e}`,
];
const suffixes: Spell = (e) => [`${e}?x=1`, `${e}#x`, `${e}?x=%2F%2E%2E`, `${e}?x=/../y`, `${e}#/..`];
const otherOwners: Spell = (e) =>
  ['repos/O/R', 'repos/{owner}/{repo}', 'repos/:owner/:repo'].map((to) => e.replace('repos/o/r', to));

const write = ({ method }: Target, endpoint: string) => `gh api -X ${method} '${endpoint}'`;
const rows = (spell: Spell) =>
  TARGETS.flatMap((item) =>
    [...new Set(item.words.flatMap((word) => spell(item.endpoint, word)))].map((endpoint) => ({
      name: item.name,
      endpoint,
      item,
    })),
  );

/** The plain spelling is refused by the target's own check, and so is this one, for the main session and the developer. */
function refusedLikePlain(item: Target, command: string, reason = item.reason) {
  for (const agent of ['', 'developer']) {
    expect(deny(write(item, item.endpoint), agent)).toContain(item.reason);
    expect(deny(command, agent)).toContain(reason);
  }
}

describe.each([
  ['gh-endpoint-form/AC-1: a letter as percent escape', letterEscape],
  ['gh-endpoint-form/AC-2: a letter escaped twice or three times', repeatedEscape],
  ['gh-endpoint-form/AC-3: a slash as percent escape', slashEscape],
  ['gh-endpoint-form/AC-4: a dot segment', dotSegments],
  ['gh-endpoint-form/AC-5: a leading, doubled or closing slash', slashes],
  ['gh-endpoint-form/AC-6: a full URL', fullUrl],
  ['gh-endpoint-form/AC-7: a query or fragment', suffixes],
  ['gh-endpoint-form/AC-8: another owner and repo spelling', otherOwners],
] as const)('%s', (title, spell) => {
  test.each(rows(spell))(`${title}: $name: $endpoint`, ({ item, endpoint }) => {
    refusedLikePlain(item, write(item, endpoint));
  });
});

describe('gh-endpoint-form/AC-9: shell quoting', () => {
  const forms = (e: string, word: string) => [
    `'${e}'`,
    `"${e}"`,
    inWord(e, word, `${word.slice(0, 2)}''${word.slice(2)}`),
    inWord(e, word, `${word.slice(0, 1)}"${word.slice(1, 3)}"${word.slice(3)}`),
    inWord(e, word, `\\${word}`),
  ];
  test.each(
    TARGETS.flatMap((item) => item.words.flatMap((word) => forms(item.endpoint, word).map((form) => ({ item, form })))),
  )('gh-endpoint-form/AC-9: $form', ({ item, form }) => {
    refusedLikePlain(item, `gh api -X ${item.method} ${form}`);
  });

  test.each(
    TARGETS.flatMap((item) =>
      [`$'${item.endpoint}'`, ...item.words.map((word) => inWord(item.endpoint, word, `$'${word}'`))].map((form) => ({
        item,
        form,
      })),
    ),
  )('gh-endpoint-form/AC-9: $form is an unreadable endpoint', ({ item, form }) => {
    refusedLikePlain(item, `gh api -X ${item.method} ${form}`, UNREADABLE);
  });
});

const GRAPHQL = [
  'graphq%6C',
  '%2567raphql',
  './graphql',
  '%2e/graphql',
  'x/../graphql',
  'graphql/.',
  'graphql//',
  'https://api.github.com/graphql',
  'HTTPS://API.GITHUB.COM//graphql',
  'https://ghe.example.com/api/v3/graphql',
  'https://ghe.example.com/api/graphql',
  'HTTPS://GHE.EXAMPLE.COM/API/V3/graphql',
  'api/v3/graphql',
  '/api/graphql',
];

describe('gh-endpoint-form/AC-10: graphql in another spelling', () => {
  test.each(GRAPHQL)("gh-endpoint-form/AC-10: a subagent's read of %s is refused", (endpoint) => {
    for (const agent of SUBAGENTS.filter((role) => role !== 'reviewer')) {
      expect(deny("gh api 'graphql'", agent).join('\n')).toContain(READS_ONLY);
      expect(deny(`gh api '${endpoint}'`, agent).join('\n')).toContain(READS_ONLY);
    }
  });

  test.each(
    GRAPHQL.flatMap((endpoint) => [
      {
        endpoint,
        what: 'a label mutation',
        options: "-f query='mutation{addLabelsToLabelable(input:{})}'",
        reason: SELF,
      },
      { endpoint, what: 'a query from --input', options: '--input q.json', reason: QUERY },
    ]),
  )('gh-endpoint-form/AC-10: $what to $endpoint is refused for every role', ({ endpoint, options, reason }) => {
    for (const agent of ROLES) {
      expect(deny(`gh api 'graphql' ${options}`, agent)).toContain(reason);
      expect(deny(`gh api '${endpoint}' ${options}`, agent)).toContain(reason);
    }
  });
});

describe('gh-endpoint-form/AC-7: the query is left as typed', () => {
  const read = (query: string) => `gh api 'repos/o/r/contents/a?ref=${query}'`;

  test('gh-endpoint-form/AC-7: an escaped slash in the query is not decoded, and the query is not dropped', () => {
    for (const agent of ['', 'developer']) {
      expect(deny(read('feat/merge'), agent)).toContain(MERGES);
      expect(deny(read('feat%2Fmerge'), agent)).toStrictEqual([]);
      expect(deny(read('feat%252Fmerge'), agent)).toStrictEqual([]);
    }
  });

  const patch = (query: string) => `gh api -X PATCH 'repos/o/r/contents/a?x=${query}'`;

  test.each([
    '/pulls/comments/1/y/..',
    '/pulls/comments/1/y/%2e%2E',
    '/pulls/comments/1/.',
    '/pulls/comments/1/y/%2E./',
    '/pulls%2Fcomments/1',
  ])('gh-endpoint-form/AC-7: the query %s is not resolved', (query) => {
    expect(deny(patch('/pulls/comments/1'))).toContain(COMMENT);
    expect(deny(patch(query))).toStrictEqual([]);
  });
});

describe('gh-endpoint-form/AC-11: an escaped special character stays part of a name', () => {
  test.each([
    ['DELETE', 'repos/o/r/git/refs/heads/main%23x', 'repos/o/r/git/refs/heads/main#x'],
    ['DELETE', 'repos/o/r/git/refs/heads/main%3Fx', 'repos/o/r/git/refs/heads/main?x'],
    ['DELETE', 'repos/o/r/git/refs/heads/main%3fx', 'repos/o/r/git/refs/heads/main?x'],
  ])('gh-endpoint-form/AC-11: %s on %s is not the ref main', (method, endpoint, decoded) => {
    expect(deny(`gh api -X ${method} '${decoded}'`)).toContain(MAIN);
    expect(deny(`gh api -X ${method} '${endpoint}'`)).toStrictEqual([]);
  });

  test.each([
    ['repos/o/r/contents/a.%24id.tsx', 'repos/o/r/contents/a.$id.tsx'],
    ['repos/o/r/contents/a%5Cb', 'repos/o/r/contents/a\\b'],
    ['repos/o/r/contents/a%5cb', 'repos/o/r/contents/a\\b'],
    ['repos/o/r/contents/a%60b', 'repos/o/r/contents/a`b'],
  ])('gh-endpoint-form/AC-11: PUT on %s is readable', (endpoint, literal) => {
    expect(deny(`gh api -X PUT '${literal}'`)).toContain(UNREADABLE);
    expect(deny(`gh api -X PUT '${endpoint}'`)).toStrictEqual([]);
  });

  test('gh-endpoint-form/AC-11: a read of contents/a.%24id.tsx by the developer', () => {
    expect(deny("gh api 'repos/o/r/contents/a.$id.tsx'", 'developer').join('\n')).toContain(READS_ONLY);
    expect(deny("gh api 'repos/o/r/contents/a.%24id.tsx'", 'developer')).toStrictEqual([]);
  });
});

describe('gh-endpoint-form/AC-12: the closed lists do not widen', () => {
  vi.setConfig({ testTimeout: 30_000 });
  let root = '';
  beforeAll(() => {
    root = repository().root;
  });
  afterAll(removeFixtures);

  function anchored(command: string, agent: string) {
    vi.stubEnv('CLAUDE_PROJECT_DIR', root);
    vi.stubEnv('CLAUDE_CODE_REMOTE', undefined);
    vi.stubEnv('RAILS_ANCHOR', undefined);
    vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
    vi.stubEnv('GIT_CONFIG_SYSTEM', '/dev/null');
    try {
      const payload = { tool_name: 'Bash', tool_input: { command }, agent_type: agent };
      const decision = decide(payload, roleGateContext(projectRoot(root), root));
      return { allow: decision.allow === true, deny: decision.deny };
    } finally {
      vi.unstubAllEnvs();
    }
  }

  // Only the main session's half can show `normalEndpoint(word) === word`. The reviewer's list is anchored on fixed words
  // and digits, and the query stays as typed, so every word it accepts is already in the normal form: its half is a
  // regression guard.
  const PLAIN = 'repos/{owner}/{repo}/pulls/5';
  const SPELLINGS = [letterEscape, repeatedEscape, slashEscape, dotSegments, slashes, fullUrl].flatMap((spell) =>
    spell(PLAIN, 'pulls'),
  );

  test.each([...new Set(SPELLINGS)])('gh-endpoint-form/AC-12: %s', (endpoint) => {
    expect(anchored(`gh api "${PLAIN}"`, 'reviewer').deny).toStrictEqual([]);
    expect(anchored(`gh api "${PLAIN}"`, '')).toStrictEqual({ allow: true, deny: [] });

    expect(anchored(`gh api "${endpoint}"`, 'reviewer').deny.join('\n')).toContain(
      'reviewer: `gh api` only with exactly one endpoint',
    );
    expect([anchored(`gh api "${endpoint}"`, '').allow]).not.toContain(true);
  });
});

/** Every `gh api` command of the recipe card: code spans and the lines of its code blocks, placeholders filled in. */
function recipes() {
  const card = readFileSync('docs/operations/recipes.md', 'utf8');
  const spans = [...card.matchAll(/`(gh api [^`\n]+)`/g)].map(([, span]) => (span ?? '').replaceAll('\\|', '|'));
  const blocks = [...card.matchAll(/^```sh\n([\s\S]*?)^```/gm)].flatMap(([, block]) =>
    (block ?? '')
      .replaceAll('\\\n', ' ')
      .split('\n')
      .filter((line) => line.startsWith('gh api ')),
  );
  const values: Record<string, string> = {
    'volledige-sha': 'a'.repeat(40),
    sha: 'abc1234',
    nr: '12',
    n: '5',
    'run-id': '123',
    'job-id': '456',
    'check-id': '789',
    branch: 'feat/x',
    // CHANGED (gh-endpoint-form/AC-13, R-TEST-02): AC-tekst klopt; the card has a row with text files (github-route/AC-15, #1785).
    'title-file': '.pr-text/title.txt',
    'body-file': '.pr-text/body.md',
    zoekwoord: 'ratchet',
    term: 'rolhek',
    'template.repository': 'BramLambertJansen/template',
  };
  const filled = [...spans, ...blocks].map((command) =>
    command.replace(/<([\w.-]+)>/g, (whole, name) => values[String(name)] ?? whole),
  );
  const extra = filled
    .filter((command) => command.includes('refs/heads/feat/x'))
    .map((command) => command.replace('feat/x', 'feat%2Fx'));
  return [...new Set([...filled, ...extra])];
}

describe('gh-endpoint-form/AC-13: no recipe is lost', () => {
  const found = recipes();

  test('gh-endpoint-form/AC-13: at least 20 recipes are read, among them every named kind', () => {
    expect(found.length).toBeGreaterThanOrEqual(20);
    const kinds = [
      /actions\/runs\?head_sha=/,
      /actions\/runs\/123\/jobs" .*"failure"/,
      /actions\/jobs\/456\/logs/,
      /pulls\/12" --jq '\{state/,
      /issues\/12\/events/,
      /commits\/abc1234\/check-runs/,
      /pulls\/12\/comments/,
      /issues\/12\/comments/,
      /search\/issues\?q=repo:\{owner\}/,
      /search\/issues\?q=repo:BramLambertJansen\/template/,
      /repos\/BramLambertJansen\/template\/issues\/5/,
      /-X DELETE .*refs\/heads\/feat\/x/,
      /-X DELETE .*refs\/heads\/feat%2Fx/,
      /-X POST .*actions\/jobs\/456\/rerun/,
    ];
    expect(kinds.filter((kind) => !found.some((command) => kind.test(command)))).toStrictEqual([]);
    expect(found.filter((command) => /<[\w.-]+>/.test(command.split(' --jq ')[0] ?? ''))).toStrictEqual([]);
  });

  test.each(found)('gh-endpoint-form/AC-13: no refusal for the main session: %s', (command) => {
    expect(deny(command)).toStrictEqual([]);
  });
});

/**
 * The casts to `NormalEndpoint` in a JavaScript source: a parenthesis with a JSDoc `@type` naming it right before it,
 * whatever the spacing. A `@type` on a declaration stands before the statement, not before a parenthesis.
 */
function casts(text: string, within?: string) {
  const source = ts.createSourceFile('sample.mjs', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const tag = /\/\*\*[\s*]*@type\s*\{[^}]*\bNormalEndpoint\b[^}]*\}/;
  let count = 0;
  const visit = (node: ts.Node, inside: boolean): void => {
    const here = inside || (ts.isFunctionDeclaration(node) && node.name?.text === within);
    const trivia = () => source.text.slice(node.pos, node.getStart(source));
    if (here && ts.isParenthesizedExpression(node) && tag.test(trivia())) count += 1;
    ts.forEachChild(node, (child) => {
      visit(child, here);
    });
  };
  visit(source, within === undefined);
  return count;
}

describe('gh-endpoint-form/AC-14: one way to make a NormalEndpoint', () => {
  test.each([
    'const f = (x) => /** @type {NormalEndpoint} */ (x);',
    'function f(x) {\n  return /**@type{NormalEndpoint}*/(x);\n}',
    'const a = /** @type { NormalEndpoint } */\n  (b);',
    'g(\n  /**\n   * @type {NormalEndpoint}\n   */\n  (x),\n);',
    "const a = /** @type {import('./x.mjs').NormalEndpoint} */ (b);",
  ])('gh-endpoint-form/AC-14: counts the cast in %j', (sample) => {
    expect(casts(sample)).toBe(1);
  });

  test.each([
    '/** @type {NormalEndpoint} */\nconst a = b;',
    '/** @type {NormalEndpoint} */\nconst a = (b);',
    'const a = /* @type {NormalEndpoint} */ (b);',
    'const a = /** @type {string} */ (b);',
    'const a = /** @type {NormalEndpoints} */ (b);',
    '/** @param {NormalEndpoint} a */\nfunction f(a) {\n  return (a);\n}',
    "const a = '/** @type {NormalEndpoint} */ (b)';",
  ])('gh-endpoint-form/AC-14: counts no cast in %j', (sample) => {
    expect(casts(sample)).toBe(0);
  });

  test('gh-endpoint-form/AC-14: role-gate.mjs holds one cast, inside normalEndpoint', () => {
    const source = readFileSync('rails/hooks/lib/role-gate.mjs', 'utf8');

    expect({ all: casts(source), inside: casts(source, 'normalEndpoint') }).toStrictEqual({ all: 1, inside: 1 });
  });
});

describe('gh-endpoint-form/AC-16: unreadable as typed', () => {
  const PATHS = ['$', '\\', '`'].flatMap((char) => [
    `repos/o/r/a${char}b`,
    `repos/o/r/issues?x=a${char}b`,
    `repos/o/r/a${char}b/../issues/1`,
    `repos/o/r/a${char}b/%2e%2e/issues/1`,
    // Only the character makes this one unreadable: the normal form drops the host with it.
    `https://a${char}b.example.com/repos/o/r/issues`,
  ]);

  test.each(PATHS)('gh-endpoint-form/AC-16: a write to %s is refused for every role', (endpoint) => {
    for (const agent of ROLES) expect(deny(`gh api -X POST '${endpoint}'`, agent)).toContain(UNREADABLE);
  });

  test.each(PATHS)("gh-endpoint-form/AC-16: a subagent's read of %s is refused", (endpoint) => {
    for (const agent of SUBAGENTS.filter((role) => role !== 'reviewer')) {
      expect(deny(`gh api '${endpoint}'`, agent).join('\n')).toContain(READS_ONLY);
    }
  });
});

describe('gh-endpoint-form/AC-17: a write with .. or a closing . is unreadable', () => {
  test.each([
    'repos/o/r/pulls/comments/..',
    'repos/o/r/pulls/comments/.',
    'repos/o/r/pulls/comments/./',
    'repos/o/r/issues/1/labels/..',
    'repos/o/r/git/refs/heads/{branch}/../../main',
    'repos/o/r/x/../issues',
    'repos/o/r/x/%2e%2E/issues',
    'repos/o/r/x/%252e%252e/issues',
    'repos/o/r/x%2F..%2Fissues',
    'repos/o/r/issues/%2E',
    'repos/o/r/issues/..?x=1',
    'https://api.github.com/repos/o/r/x/../issues',
  ])('gh-endpoint-form/AC-17: %s is refused for every role', (endpoint) => {
    for (const agent of ROLES) expect(deny(`gh api -X POST '${endpoint}'`, agent)).toContain(UNREADABLE);
  });
});

describe('gh-endpoint-form/AC-18: reads and harmless forms', () => {
  test.each(['gh api', 'gh api https://api.github.com', "gh api '/'"])(
    'gh-endpoint-form/AC-18: without an endpoint "%s" is refused for a subagent only',
    (command) => {
      expect(deny(command, 'developer').join('\n')).toContain(READS_ONLY);
      expect(deny(command)).toStrictEqual([]);
    },
  );

  test('gh-endpoint-form/AC-18: a read with .. is refused for a subagent, not for the main session', () => {
    const command = "gh api 'repos/o/r/pulls/x/../1'";

    expect(deny(command)).toStrictEqual([]);
    for (const agent of SUBAGENTS.filter((role) => role !== 'reviewer')) {
      expect(deny("gh api 'repos/o/r/pulls/1'", agent)).toStrictEqual([]);
      expect(deny(command, agent).join('\n')).toContain(READS_ONLY);
    }
  });

  test.each([
    ['developer', "gh api 'repos/o/r/pulls/./1'"],
    ['', "gh api -X POST 'repos/o/r/pulls/7/./comments/1/replies' -f body=x"],
    ['developer', "gh api 'repos/o/r/pulls?x=/../y'"],
    ['', "gh api -X POST 'repos/o/r/issues?x=/..'"],
  ])('gh-endpoint-form/AC-18: nothing is unreadable for "%s": %s', (agent, command) => {
    expect(deny(command, agent)).toStrictEqual([]);
  });

  test('gh-endpoint-form/AC-18: reactions with %2F get the same answer as with a slash', () => {
    const reactions = (endpoint: string) => deny(`gh api -X POST '${endpoint}' -f content=eyes`);

    expect(reactions('repos/o/r/pulls/comments/1/reactions')).toStrictEqual([]);
    expect(reactions('repos/o/r/pulls/comments/1%2Freactions')).toStrictEqual([]);
  });
});
