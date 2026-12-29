import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

// Spec gh-endpoint-form, "Labels and branch names in a write" (AC-19 to AC-27). Black box through `decide`, with the stub
// context of role-gate-verdict-hook.test.ts. Every refusal is compared by its exact reason and has a passing form beside it.
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const JUDGED = ['', 'developer', 'reviewer'];

function deny(command: string, agent = '') {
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
  ).deny;
}

const LABEL =
  'gh api: a write to one issue or pull request with a labels field, --input, a query or a field name that is not a plain word can set labels, and only the owner does that (R-ROLE-08); give each field with -f or -F';
const SELF = 'gh api: only the owner sets labels, reviews and statuses';
const UNREADABLE = 'gh api: a writing call to an unreadable endpoint is forbidden, for every role';
const QUERY =
  'gh api graphql with a non-literal query ($(…), shell variable, \\, @file or --input) is forbidden, for every role';

/** Refused with this exact reason for every judged role, while the passing form beside it gets no refusal at all. */
function refused(command: string, reason: string, passing: string) {
  expect(deny(passing)).toStrictEqual([]);
  for (const agent of JUDGED) expect(deny(command, agent), `${command} [${agent}]`).toContain(reason);
}
const passes = (command: string) => {
  expect(deny(command), command).toStrictEqual([]);
};

const ONE = ['repos/o/r/issues/1', 'repos/o/r/pulls/1'];
const METHODS = ['-X PATCH ', '-X=PATCH ', ''];
/** A field word as the shell gets it: a name with `$` between double quotes, else between single quotes. */
const quoted = (field: string) => (field.includes('$') ? `"${field}"` : `'${field}'`);
const FIELD_FORMS: [string, (word: string) => string][] = [
  ['-f', (word) => `-f ${word}`],
  ['-F', (word) => `-F ${word}`],
  ['--field', (word) => `--field ${word}`],
  ['--raw-field', (word) => `--raw-field ${word}`],
  ['-f attached', (word) => `-f${word}`],
  ['-F attached', (word) => `-F${word}`],
  ['--field=', (word) => `--field=${word}`],
  ['--raw-field=', (word) => `--raw-field=${word}`],
  ['-f=', (word) => `-f=${word}`],
  ['-F=', (word) => `-F=${word}`],
];
const LABEL_FIELDS = [
  'labels=x',
  'labels[]=x',
  'labels[][name]=x',
  'Labels[]=x',
  '[labels][]=x',
  'a[$K]=x',
  '$K=x',
  'labels[]',
];

describe('gh-endpoint-form/AC-19: a label field, --input or a query on one issue or pull request', () => {
  test.each(LABEL_FIELDS.flatMap((field) => FIELD_FORMS.map(([name, form]) => ({ field, name, form }))))(
    'gh-endpoint-form/AC-19: the field $field through $name',
    ({ field, form }) => {
      for (const endpoint of ONE) {
        for (const method of METHODS) {
          const call = (word: string) => `gh api ${method}${endpoint} ${form(word)}`;
          refused(call(quoted(field)), LABEL, call(field.includes('=') ? "'title=x'" : "'assignees[]'"));
        }
      }
    },
  );

  test.each(['--input body.json', '--input=body.json', '--input -', '--input=-'])(
    'gh-endpoint-form/AC-19: %s',
    (input) => {
      for (const endpoint of ONE) {
        for (const method of METHODS)
          refused(`gh api ${method}${endpoint} ${input}`, LABEL, `gh api ${method}${endpoint} -f title=x`);
      }
    },
  );

  test.each(['?labels[]=x', '?%6Cabels=x'])('gh-endpoint-form/AC-19: the query %s on a write', (query) => {
    for (const endpoint of ONE) {
      for (const write of ['-X PATCH', '-X=PATCH', '-f title=x']) {
        refused(`gh api '${endpoint}${query}' ${write}`, LABEL, `gh api '${endpoint}' ${write}`);
      }
    }
  });
});

const SPELLINGS = [
  'repos/o/r/issues/1%20',
  'repos/o/r/issues/1abc',
  'repos/o/r/issues/1.json',
  'repos/o/r/issues/01',
  'repos/o/r/issues/%201',
  'repos/o/r/issues/1/',
  'repos/o/r/issues/%31',
  'repos/o/r/issues/1#a/b',
  'repos/o/r/issues/1?x=a/b',
  'https://api.github.com/repos/o/r/issues/1',
  'repos/{owner}/{repo}/issues/1',
  'repositories/9/issues/1',
];

describe('gh-endpoint-form/AC-20: every spelling of one issue or pull request', () => {
  test.each(SPELLINGS.flatMap((issue) => [issue, issue.replace('/issues/', '/pulls/')]))(
    'gh-endpoint-form/AC-20: %s',
    (endpoint) => {
      // A query is refused by itself, so there the plain address is the passing form.
      const beside = endpoint.includes('?') ? 'repos/o/r/issues/1' : endpoint;
      refused(`gh api '${endpoint}' -f 'labels[]=x'`, LABEL, `gh api '${beside}' -f title=x`);
    },
  );
});

describe('gh-endpoint-form/AC-21: what passes as today', () => {
  test.each(
    ONE.flatMap((endpoint) =>
      [
        '-F body=@b.md',
        "-f title='labels[]=x'",
        '-f=title=x',
        '-f state=closed',
        "-f 'assignees[]=x'",
        "-f 'assignees[]'",
      ].flatMap((field) => [`-X PATCH ${endpoint} ${field}`, `${endpoint} ${field}`]),
    ),
  )('gh-endpoint-form/AC-21: gh api %s', (args) => {
    passes(`gh api ${args}`);
  });

  test.each([
    "-X GET repos/o/r/issues/1 -f 'labels[]=x'",
    "-X GET repos/o/r/pulls/1 -f 'labels[]=x'",
    "-X POST repos/o/r/issues -f 'labels[]=x'",
    "repos/o/r/issues -f title=t -f 'labels[]=leerpunt'",
    '-X POST repos/o/r/issues --input i.json',
    '-X POST repos/o/r/pulls --input p.json',
    '-X POST repos/o/r/issues/1/comments --input c.json',
    '-X POST repos/o/r/contents/issues/a.md --input c.json',
    '-X DELETE repos/o/r/git/refs/heads/issues/5',
  ])('gh-endpoint-form/AC-21: gh api %s', (args) => {
    passes(`gh api ${args}`);
  });
});

describe('gh-endpoint-form/AC-23: a write with a branch name that gh fills in', () => {
  test.each([
    ["-X DELETE 'repos/o/r/git/refs/heads/{branch}'", "-X DELETE 'repos/o/r/git/refs/heads/feat/x'"],
    [
      "-X PATCH 'repos/o/r/git/refs/heads/{branch}' -f sha=abc",
      "-X PATCH 'repos/o/r/git/refs/heads/feat/x' -f sha=abc",
    ],
    ['-X DELETE repos/o/r/git/refs/heads/:branch', '-X DELETE repos/o/r/git/refs/heads/feat/x'],
    ["'repos/o/r/branches/{branch}/rename' -f new_name=y", "'repos/o/r/branches/feat/rename' -f new_name=y"],
    ["-X DELETE 'repos/o/r/git/refs/heads/x?ref=:branch'", "-X DELETE 'repos/o/r/git/refs/heads/x?ref=feat'"],
    ["-X POST 'repos/o/r/dispatches?ref={branch}'", "-X POST 'repos/o/r/dispatches?ref=feat'"],
  ])('gh-endpoint-form/AC-23: gh api %s', (args, beside) => {
    refused(`gh api ${args}`, UNREADABLE, `gh api ${beside}`);
  });
});

describe('gh-endpoint-form/AC-24: reads and other placeholders are unchanged', () => {
  test.each([
    "'repos/o/r/commits/{branch}'",
    'repos/o/r/commits/:branch',
    "-X GET 'repos/o/r/commits/{branch}' -f per_page=5",
  ])('gh-endpoint-form/AC-24: the read gh api %s passes, and stays refused for the reviewer', (args) => {
    passes(`gh api ${args}`);
    // The developer reads without fields: a field is not among a subagent's reading options.
    if (!args.includes('-f ')) expect(deny(`gh api ${args}`, 'developer')).toStrictEqual([]);
    const reviewer = deny(`gh api ${args}`, 'reviewer');
    expect(reviewer.join('\n')).toMatch(/reviewer: `gh api` only with|subagent: only reading gh commands/);
    expect(reviewer).not.toContain(UNREADABLE);
  });

  test.each([
    "-X PATCH 'repos/{owner}/{repo}/pulls/5' -f title=x",
    '-X PATCH repos/:owner/:repo/pulls/5 -f title=x',
    '-X DELETE repos/o/r/git/refs/heads/branch',
    '-X DELETE repos/o/r/git/refs/heads/a:branches',
    "-X POST repos/o/r/pulls -F 'head={branch}' -f base=main -f title=x",
  ])('gh-endpoint-form/AC-24: the write gh api %s passes', (args) => {
    passes(`gh api ${args}`);
  });
});

const graphql = (args: string) => `gh api graphql ${args}`;
const PLAIN_QUERY = "-f query='query { viewer { login } }'";
const BRANCH_QUERIES = [
  'query { repository { ref(qualifiedName: "{branch}") { id } } }',
  'query { repository { ref(qualifiedName: ":branch") { id } } }',
  'mutation { {branch}(input: {}) { clientMutationId } }',
];

describe('gh-endpoint-form/AC-25: a branch name that gh fills in inside a GraphQL query', () => {
  test.each(
    BRANCH_QUERIES.flatMap((query) =>
      ['-F ', '--field ', '-F', '--field=', '-F='].map((flag) => `${flag}query='${query}'`),
    ),
  )('gh-endpoint-form/AC-25: %s is a non-literal query', (field) => {
    refused(graphql(field), QUERY, graphql(PLAIN_QUERY));
  });

  test.each([
    ...BRANCH_QUERIES.slice(0, 2).flatMap((query) => [`-f query='${query}'`, `--raw-field query='${query}'`]),
    `${PLAIN_QUERY} -F b='{branch}'`,
  ])('gh-endpoint-form/AC-25: %s passes', (fields) => {
    passes(graphql(fields));
  });
});

describe('gh-endpoint-form/AC-26: another name for the query field', () => {
  test.each([
    "-F '[query]=@q.graphql'",
    "-F '[][query]=@q.graphql'",
    "-F 'query[]=@q.graphql'",
    '-F Query=@q.graphql',
    '-F=query=@q.graphql',
    `${PLAIN_QUERY} -f "i[$K][]=x"`,
  ])('gh-endpoint-form/AC-26: %s is a non-literal query', (fields) => {
    refused(graphql(fields), QUERY, graphql(PLAIN_QUERY));
  });

  test.each([`${PLAIN_QUERY} -F body=@b.md`, `${PLAIN_QUERY} -F 'i[body]=@b.md'`, `${PLAIN_QUERY} -f 'i[body][]=x'`])(
    'gh-endpoint-form/AC-26: %s passes',
    (fields) => {
      passes(graphql(fields));
    },
  );
});

const MUTATION = "-f query='mutation($i: UpdateIssueInput!) { updateIssue(input: $i) { clientMutationId } }'";

describe('gh-endpoint-form/AC-27: a label through a GraphQL variable', () => {
  test.each(
    ['i[labelIds][]=x', 'i[labelIds]=x', '[i][labelIds][]=x', 'i[LabelIds][]=x', 'i[labelIds][]'].flatMap((field) =>
      ['-f ', '-F ', '-f=', '-F=', '--raw-field='].map((flag) => `${flag}'${field}'`),
    ),
  )('gh-endpoint-form/AC-27: a mutation with %s before or after the query', (field) => {
    for (const call of [`${MUTATION} ${field}`, `${field} ${MUTATION}`]) {
      refused(graphql(call), SELF, graphql(`${MUTATION} -f 'i[state]=CLOSED'`));
    }
  });

  test.each([
    `${MUTATION} -f 'i[state]=CLOSED'`,
    `${MUTATION} -f 'i[title]=label'`,
    `${PLAIN_QUERY} -f 'labels[]=bug'`,
    `${PLAIN_QUERY} -F 'i[labelIds][]=x'`,
  ])('gh-endpoint-form/AC-27: %s passes', (fields) => {
    passes(graphql(fields));
  });
});

const READS_ONLY = 'subagent: only reading gh commands';
const MERGES = 'only the owner merges (also auto-merge), for every role (WS-04)';

// `-R` can be the value of an earlier option (`-t -R`); the words behind it still belong to the call.
describe('gh-endpoint-form/AC-19: a -R that is the value of an earlier option', () => {
  test.each(['-t -R', '-t -Rx', '-q -R'])('gh-endpoint-form/AC-19: %s before a label field', (option) => {
    refused(
      `gh api -X PATCH repos/o/r/issues/1 ${option} -f 'labels[]=x'`,
      LABEL,
      "gh api -X PATCH repos/o/r/issues/1 -t x -f 'title=x'",
    );
  });

  test.each(['-t -R', '-t -Rx'])('gh-endpoint-form/AC-23: %s before -X DELETE with a branch name', (option) => {
    refused(
      `gh api 'repos/o/r/git/refs/heads/{branch}' ${option} -X DELETE`,
      UNREADABLE,
      'gh api repos/o/r/git/refs/heads/feat/x -t x -X DELETE',
    );
  });

  test("gh-endpoint-form/AC-23: a -R as option value does not turn a subagent's write into a read", () => {
    expect(deny('gh api repos/o/r/git/refs/heads/feat/x -q -R', 'developer').join()).not.toContain(READS_ONLY);
    expect(deny('gh api repos/o/r/git/refs/heads/feat/x -q -R -X DELETE', 'developer').join()).toContain(READS_ONLY);
  });

  test('gh-endpoint-form/AC-19: a real -R before the endpoint does not hide a merge', () => {
    refused('gh api -R o/r -X PUT repos/o/r/pulls/5/merge', MERGES, 'gh api -R o/r repos/o/r/pulls/5');
  });

  test('gh-endpoint-form/AC-19: -R before api does not hide a label field', () => {
    refused(
      "gh -R o/r api -X PATCH repos/o/r/issues/1 -f 'labels[]=x'",
      LABEL,
      'gh -R o/r api -X PATCH repos/o/r/issues/1 -f title=x',
    );
  });
});

// `gh` reads the text behind `=` as the value of a short option without a value (`-i=t`), not as another option.
describe('gh-endpoint-form/AC-19: a value on an option that takes none', () => {
  test.each(['-i=t', '-i=f', '-i=F', '-ii=t', '-i=X'])(
    'gh-endpoint-form/AC-19: %s takes no word behind it',
    (option) => {
      const beside = `gh api ${option} -X PATCH repos/o/r/issues/1 -f title=x`;
      refused(`gh api ${option} -X PATCH repos/o/r/issues/1 -f 'labels[]=x'`, LABEL, beside);
      refused(`gh api ${option} repos/o/r/issues/1 -f 'labels[]=x'`, LABEL, beside);
      refused(`gh api ${option} -X DELETE 'repos/o/r/git/refs/heads/{branch}'`, UNREADABLE, beside);
      refused(
        `gh api ${option} graphql -F 'query=@q.graphql'`,
        QUERY,
        `gh api ${option} graphql -f 'query={viewer{login}}'`,
      );
    },
  );
});

// Behind `--` the next word is the endpoint, whatever it starts with; as the value of an option `--` ends nothing.
describe('gh-endpoint-form/AC-17: the endpoint behind --', () => {
  const beside = 'gh api -X PATCH -f title=x -- repos/o/r/issues/1';
  test.each([
    ["-X DELETE -- '-x/../repos/o/r/git/refs/heads/main'", UNREADABLE],
    ["-X DELETE -- '-x/%2e%2e/repos/o/r/git/refs/heads/main'", UNREADABLE],
    ["-X PATCH -f 'labels[]=x' -- '-x/../repos/o/r/issues/1'", UNREADABLE],
    ["-X PATCH -f 'labels[]=x' -- repos/o/r/issues/1", LABEL],
    ["-f query='mutation{addLabelsToLabelable(input:{})}' -- graphql", SELF],
    ["-t -- -X PATCH repos/o/r/issues/1 -f 'labels[]=x'", LABEL],
  ])('gh-endpoint-form/AC-17: gh api %s is refused', (args, reason) => {
    refused(`gh api ${args}`, reason, beside);
  });

  test('gh-endpoint-form/AC-17: a read with -- passes, also with -- as the value of an option', () => {
    passes('gh api -- repos/o/r/pulls/1');
    passes("gh api -t -- -X GET repos/o/r/issues/1 -f 'labels[]=x'");
  });
});

describe('gh-endpoint-form/AC-19: which method counts', () => {
  test('gh-endpoint-form/AC-19: a later -X PATCH wins over -X GET', () => {
    refused(
      "gh api -X GET -X PATCH repos/o/r/issues/1 -f 'labels[]=x'",
      LABEL,
      "gh api -X PATCH -X GET repos/o/r/issues/1 -f 'labels[]=x'",
    );
  });

  test.each(['-X=GET', '-X get', '-Xget'])('gh-endpoint-form/AC-21: %s with a label field is a read', (method) => {
    passes(`gh api ${method} repos/o/r/issues/1 -f 'labels[]=x'`);
  });
});

describe('gh-endpoint-form/AC-21: harmless fragments and field names', () => {
  test.each([
    "'repos/o/r/issues/1#a?b' -f title=x",
    "-X PATCH repos/o/r/issues/1 -f 'a[b][c]=x'",
    "-X PATCH repos/o/r/issues/1 -f 'a[b-c]=x'",
  ])('gh-endpoint-form/AC-21: gh api %s', (args) => {
    passes(`gh api ${args}`);
  });
});

describe('gh-endpoint-form/AC-26: a file behind -F=', () => {
  test('gh-endpoint-form/AC-26: -F=@file is a non-literal query', () => {
    refused(graphql('-F=@q.graphql'), QUERY, graphql(PLAIN_QUERY));
  });
});

describe('gh-endpoint-form/AC-27: the word mutation', () => {
  const update = (word: string) =>
    `-f query='${word}($i: UpdateIssueInput!) { updateIssue(input: $i) { clientMutationId } }'`;

  test('gh-endpoint-form/AC-27: in capitals it still counts', () => {
    refused(
      graphql(`${update('MUTATION')} -f 'i[labelIds][]=x'`),
      SELF,
      graphql(`${update('MUTATION')} -f 'i[state]=CLOSED'`),
    );
  });

  test.each(['query { permutation }', 'query { mutations }', 'query { clientMutationId }'])(
    'gh-endpoint-form/AC-27: as a part of another word it does not count: %s',
    (query) => {
      passes(graphql(`-f query='${query}' -f 'labels[]=x'`));
    },
  );
});

// Spec gh-endpoint-form, "Deleting a repository" (AC-31, AC-32). No row is ever run: `decide` only reads the text.
const REPO_DELETE =
  'deleting a repository cannot be undone, so no role does it; the owner does it in the settings on GitHub (R-ROLE-08)';
const REPOSITORY = ['repos/o/r', 'repositories/9'];
/** The method forms of a DELETE, each beside the nearest call that `gh` sends as a GET. */
const DELETE_FORMS: [string, (at: string) => string, (at: string) => string][] = [
  ['-X DELETE', (at) => `-X DELETE ${at}`, (at) => `-X GET ${at}`],
  ['-X=DELETE', (at) => `-X=DELETE ${at}`, (at) => `-X=GET ${at}`],
  ['-XDELETE', (at) => `-XDELETE ${at}`, (at) => `-XGET ${at}`],
  ['-iX DELETE', (at) => `-iX DELETE ${at}`, (at) => `-iX GET ${at}`],
  ['--method delete', (at) => `--method delete ${at}`, (at) => `--method get ${at}`],
  ['--method=DELETE', (at) => `--method=DELETE ${at}`, (at) => `--method=GET ${at}`],
  ['-X GET -X DELETE', (at) => `-X GET -X DELETE ${at}`, (at) => `-X DELETE -X GET ${at}`],
  ['-t -R', (at) => `${at} -t -R -X DELETE`, (at) => `${at} -t -R -X GET`],
];
const REPOSITORY_SPELLINGS = [
  'r%65pos/o/r',
  'repos%2Fo%2Fr',
  'repos/o%2fr',
  '/repos/o/r',
  'repos//o/r',
  'repos/o/r/',
  'repos/./o/r',
  'repos/o/./r',
  'REPOS/O/R',
  'https://api.github.com/repos/o/r',
  'repos/o/r?x=1',
  'repos/o/r#x',
  'repos/{owner}/{repo}',
  'repos/:owner/:repo',
  'r%65positories/9',
  'repositories%2F9',
  '/repositories/9',
  'repositories//9',
  'repositories/9/',
  'repositories/./9',
  'REPOSITORIES/9',
  'https://api.github.com/repositories/9',
  'repositories/9?x=1',
  'repositories/9#x',
];

describe('gh-endpoint-form/AC-31: DELETE on a repository', () => {
  test.each(REPOSITORY.flatMap((at) => DELETE_FORMS.map(([name, call, read]) => ({ at, name, call, read }))))(
    'gh-endpoint-form/AC-31: $at with $name is refused',
    ({ at, call, read }) => {
      refused(`gh api ${call(at)}`, REPO_DELETE, `gh api ${read(at)}`);
    },
  );

  test.each(REPOSITORY_SPELLINGS)('gh-endpoint-form/AC-31: -X DELETE on %s is refused', (at) => {
    refused(`gh api -X DELETE '${at}'`, REPO_DELETE, `gh api -X GET '${at}'`);
  });

  test.each(
    REPOSITORY.flatMap((at) => [
      at,
      `-X GET ${at}`,
      `-X DELETE -X GET ${at}`,
      `${at} -t -XDELETE`,
      `-X PATCH ${at} -f description=x`,
      `-X DELETE ${at}/git/refs/heads/x`,
    ]),
  )('gh-endpoint-form/AC-31: gh api %s passes', (args) => {
    passes(`gh api ${args}`);
  });
});

describe('gh-endpoint-form/AC-32: gh repo delete', () => {
  test.each([
    'gh repo delete',
    'gh repo delete o/r',
    'gh repo delete --yes o/r',
    'gh repo delete o/r --yes',
    'gh -R o/r repo delete',
    'gh repo --yes=true delete o/r',
    'gh repo --yes o/r delete',
    'gh repo -d -R delete o/r',
  ])('gh-endpoint-form/AC-32: %s is refused', (command) => {
    refused(command, REPO_DELETE, 'gh repo clone o/r delete');
  });

  test.each([
    'gh repo clone o/delete',
    'gh repo clone o/r delete',
    'gh repo create o/r --private',
    'gh repo edit o/r --template',
    'gh repo autolink delete 1',
    'gh help repo delete',
  ])('gh-endpoint-form/AC-32: %s passes', (command) => {
    passes(command);
  });
});
