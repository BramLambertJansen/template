// Spec app-lessons: the guard of an app and `pnpm issue:leerpunt` (number 34 of the KEEP set). Most cases hand the guard
// a fake environment; the comparison with origin/main runs the entry point on one real git repository.
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { MERGE_FILES } from '../../rails/hooks/lib/runner-authority.mjs';
import { decide } from '../../starter/hooks/guard.mjs';
import { GIT_ENV } from '../support/git-env.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

const KIT = 'acme/kit';
const base = {
  root: '/repo',
  cwd: '/repo',
  tmp: '/tmp/t',
  migrations: () => [],
  branch: () => 'feat/x',
};
const OWN_URL = 'https://github.com/acme-studio/dental-planner.git';
/** The remotes per folder of the fake environment; a folder that is not here has none. */
const REMOTES: Readonly<Record<string, readonly string[]>> = {
  '/repo': [OWN_URL],
  '/kit': [OWN_URL, `git@github.com:${KIT}.git`],
};
const lesson = { unchanged: true, kits: [KIT], remotes: (dir: string) => [...(REMOTES[dir] ?? [])] };
const app = { ...base, lesson: () => lesson };

const TEXT_34 =
  'a lesson goes only from the main session, alone in one call, as exactly `pnpm issue:leerpunt create .pr-text/<title> .pr-text/<body> --opens-app=no`, `… comment <nr> .pr-text/<body> --opens-app=no` or `… update <nr> .pr-text/<title> .pr-text/<body> --opens-app=no`. The last word answers: does this open a running app or its data? Then it is yes, and only the owner hears it (#34)';

interface Call {
  readonly tool: string;
  readonly input: Record<string, unknown>;
}
const bash = (command: string): Call => ({ tool: 'Bash', input: { command } });

function judge({ tool, input }: Call, env: Parameters<typeof decide>[1] = app, role?: string) {
  const agent = role === undefined ? {} : { agent_type: role };
  return decide({ tool_name: tool, tool_input: input, ...agent }, env);
}

function verdict(call: Call, env: Parameters<typeof decide>[1] = app, role?: string): 'deny' | 'ask' | 'allow' {
  const out = judge(call, env, role);
  if (out.deny.length > 0) return 'deny';
  return out.ask.length > 0 ? 'ask' : 'allow';
}

const forms = (answer: string) => [
  `pnpm issue:leerpunt create .pr-text/title .pr-text/body --opens-app=${answer}`,
  `pnpm issue:leerpunt comment 12 .pr-text/body --opens-app=${answer}`,
  `pnpm issue:leerpunt update 12 .pr-text/Lesson_1.title.md .pr-text/body-2.md --opens-app=${answer}`,
];
const FORMS = [...forms('no'), ...forms('yes')];

describe('the three forms', () => {
  test.each(FORMS)('app-lessons/AC-26: `%s` from the main session is neither refused nor asked', (command) => {
    expect(judge(bash(command))).toStrictEqual({ deny: [], ask: [] });
  });

  test.each(['developer', 'tester', 'reviewer', 'architect', 'an-unknown-agent'])(
    'app-lessons/AC-27: from %s every form is refused',
    (role) => {
      for (const command of FORMS) expect(judge(bash(command), app, role).deny, command).toContain(TEXT_34);
    },
  );
});

const FILES = '.pr-text/title .pr-text/body';
const CREATE = `pnpm issue:leerpunt create ${FILES} --opens-app=no`;

const OTHER: readonly string[] = [
  `pnpm run issue:leerpunt create ${FILES} --opens-app=no`,
  `npm run issue:leerpunt create ${FILES} --opens-app=no`,
  `yarn issue:leerpunt create ${FILES} --opens-app=no`,
  `pnpm exec issue:leerpunt create ${FILES} --opens-app=no`,
  `pnpm --silent issue:leerpunt create ${FILES} --opens-app=no`,
  `pnpm -s run issue:leerpunt create ${FILES} --opens-app=no`,
  `pnpm issue:leerpunt create ${FILES} --opens-app=no --quiet`,
  `pnpm issue:leerpunt create ${FILES} extra --opens-app=no`,
  `pnpm issue:leerpunt create .pr-text/$TITLE .pr-text/body --opens-app=no`,
  `pnpm issue:leerpunt comment $NR .pr-text/body --opens-app=no`,
  `pnpm issue:leerpunt create .pr-text/* .pr-text/body --opens-app=no`,
  `pnpm issue:leerpunt create ".pr-text/title" .pr-text/body --opens-app=no`,
  `GH_REPO=other/repo ${CREATE}`,
  `env ${CREATE}`,
  `${CREATE} | cat`,
  `${CREATE} > out.txt`,
  `${CREATE} < .pr-text/body`,
  `${CREATE} && echo done`,
  `${CREATE}; ls`,
  `echo start && ${CREATE}`,
  ` ${CREATE}`,
  `${CREATE} `,
  `pnpm  issue:leerpunt create ${FILES} --opens-app=no`,
  'node scripts/kit/app-lesson.mjs comment 12 .pr-text/body --opens-app=no',
  'node ./scripts/kit/app-lesson.mjs comment 12 .pr-text/body --opens-app=no',
  'bash scripts/kit/app-lesson.mjs',
  'sh scripts/kit/app-lesson.mjs',
  // A pattern of `pnpm run`, and a file that `node` loads behind an option with a value.
  'pnpm run "/issue:leerpunt/"',
  'pnpm run "/^issue/"',
  'pnpm "/leerpunt$/"',
  'pnpm -s run "/./"',
  'pnpm run "/(/"',
  'node -r ./x.js scripts/kit/app-lesson.mjs',
  'node --require ./x.js scripts/kit/app-lesson.mjs',
  'node --import x scripts/kit/app-lesson.mjs',
  'node --import ./x.mjs scripts/kit/app-lesson.mjs',
  'node --loader ./x.mjs scripts/kit/app-lesson.mjs',
  'node -r ./scripts/kit/app-lesson.mjs x.js',
  'node --import=./scripts/kit/app-lesson.mjs x.js',
  'node --check -r ./scripts/kit/app-lesson.mjs x.js',
  // An option of `pnpm` with a value, an option of `node` with a value, and another case.
  'pnpm --filter x "/issue/"',
  'pnpm run --filter x "/issue/"',
  'pnpm -C . "/issue/"',
  'pnpm --dir . run "/issue/"',
  'node --env-file x.js scripts/kit/app-lesson.mjs',
  'node --watch-path a.ts scripts/kit/app-lesson.mjs',
  'pnpm run "/ISSUE/"',
  `pnpm Issue:Leerpunt create ${FILES} --opens-app=no`,
  `pnpm run ISSUE:LEERPUNT create ${FILES} --opens-app=no`,
  'node scripts/kit/App-Lesson.MJS',
  // Without the answer, or with another one.
  `pnpm issue:leerpunt create ${FILES}`,
  `pnpm issue:leerpunt create ${FILES} --opens-app=maybe`,
  `pnpm issue:leerpunt --opens-app=no create ${FILES}`,
  'pnpm issue:leerpunt',
  // Closing forms and another word.
  'pnpm issue:leerpunt close 12 --opens-app=no',
  'pnpm issue:leerpunt close-duplicate 12 3 --opens-app=no',
  'pnpm issue:leerpunt close-resolved 12 #3 --opens-app=no',
  // A file outside .pr-text/.
  'pnpm issue:leerpunt comment 12 notes/body --opens-app=no',
  'pnpm issue:leerpunt comment 12 .pr-text/sub/body --opens-app=no',
  'pnpm issue:leerpunt comment 12 .pr-text/../body --opens-app=no',
  'pnpm issue:leerpunt comment 12 /tmp/t/body --opens-app=no',
  'pnpm issue:leerpunt comment 12 .pr-text/.body --opens-app=no',
  'pnpm issue:leerpunt create .pr-text/title body --opens-app=no',
];

// What only reads or checks the files, and a text that mentions the command: as before this rule.
const AS_BEFORE: readonly string[] = [
  'git diff -- scripts/kit/app-lesson.mjs',
  'grep issue:leerpunt package.json',
  'pnpm exec eslint scripts/kit/app-lesson.mjs',
  'git commit -m "docs: how pnpm issue:leerpunt works"',
  'gh pr create --title "docs: pnpm issue:leerpunt" --body x',
];

// Reads and other scripts that the rule leaves as they were, whatever that verdict is.
const UNTOUCHED: readonly string[] = [
  'node scripts/other.mjs scripts/kit/app-lesson.mjs',
  'node -r ./x.js scripts/other.mjs scripts/kit/app-lesson.mjs',
  'node --check scripts/kit/app-lesson.mjs',
  'pnpm run "/^lint/"',
  'grep -r "/issue/" scripts/kit',
  'pnpm exec grep "/issue/" package.json',
  'pnpm test:unit "/issue/"',
  'pnpm --filter x run lint "/issue/"',
];

describe('every other command that runs the script', () => {
  test.each(OTHER)('app-lessons/AC-28: `%s` is refused with the text of number 34', (command) => {
    expect(judge(bash(command)).deny).toContain(TEXT_34);
  });

  test('app-lessons/AC-28: another way is refused in a role too', () => {
    for (const role of ['developer', 'tester', 'reviewer'])
      expect(judge(bash(OTHER[0] ?? ''), app, role).deny, role).toContain(TEXT_34);
  });

  test.each(UNTOUCHED)('app-lessons/AC-28: `%s` is not refused as a lesson', (command) => {
    expect(judge(bash(command)).deny).not.toContain(TEXT_34);
  });

  test.each(AS_BEFORE)('app-lessons/AC-28: `%s` keeps its verdict', (command) => {
    expect(verdict(bash(command))).toBe('allow');
  });
});

const api = (rest: string) => bash(`gh api ${rest}`);
const mcp = (name: string, repository: string, extra: Record<string, unknown> = {}): Call => {
  const [owner = '', repo = ''] = repository.split('/');
  return { tool: `mcp__github__${name}`, input: { owner, repo, body: 'x', ...extra } };
};

/** One write per way to an issue or a comment in `repository`. */
const writesTo = (repository: string): Call[] => [
  api(`-X PATCH repos/${repository}/issues/5`),
  api(`--method POST repos/${repository}/issues`),
  api(`repos/${repository}/issues -f title=x`),
  api(`repos/${repository}/issues/5/comments -F body=@.pr-text/body`),
  api(`/repos/${repository}/issues --input .pr-text/body`),
  api(`https://api.github.com/repos/${repository}/issues/5/comments -f body=x`),
  bash(`gh issue create -R ${repository} --title x --body y`),
  bash(`gh issue comment 5 --repo ${repository} --body x`),
  bash(`gh issue comment 5 --repo=${repository} --body x`),
  bash(`gh issue comment https://github.com/${repository}/issues/5 --body x`),
  bash(`gh issue edit 5 -R ${repository} --title x`),
  bash(`gh issue close 5 -R ${repository}`),
  bash(`gh issue reopen 5 -R https://github.com/${repository}`),
  bash(`gh issue transfer 5 other/repo -R ${repository}`),
  bash(`gh pr comment 5 -R ${repository} --body x`),
  bash(`gh pr close 5 -R ${repository} --comment x`),
  bash(`gh pr close 5 -R ${repository} -dc x`),
  bash(`gh pr reopen 5 -R ${repository} -c x`),
  bash(`gh pr reopen 5 --comment=x --repo ${repository}`),
  api(`-X PATCH repos/${repository}/comments/9 -f body=x`),
  api(`-X DELETE repos/${repository}/comments/9`),
  api(`repos/${repository}/commits/abc1234/comments -f body=x`),
  bash(`GH_REPO=${repository} gh issue create --title x --body y`),
  bash(`env GH_REPO=github.com/${repository} gh issue comment 5 --body x`),
  bash(`export GH_REPO=${repository} && gh issue close 5`),
  bash(`GH_REPO=${repository} gh api "repos/{owner}/{repo}/issues" -f title=x`),
  mcp('create_issue', repository, { title: 'x' }),
  mcp('update_issue', repository, { issue_number: 5 }),
  mcp('add_issue_comment', repository, { issue_number: 5 }),
  mcp('add_comment_to_issue', repository, { issue_number: 5 }),
];
const shown = (call: Call) => (call.tool === 'Bash' ? String(call.input['command']) : call.tool);
const table = (calls: readonly Call[]) => calls.map((call) => ({ name: shown(call), call }));

const BY_NUMBER = [
  api('repositories/12345/issues -f title=x'),
  api('-X PATCH repositories/12345/issues/5'),
  api('repositories/12345/issues/5/comments --input .pr-text/body'),
];
const TRANSFER_IN = bash(`gh issue transfer 5 ${KIT}`);

// The three searches as the text of the app gives them, filled in.
const LESSONS = readFileSync(path.join(import.meta.dirname, '../../starter/.claude/skills/deliver/lessons.md'), 'utf8');
const SEARCHES = (LESSONS.match(/^ *gh api "search\/issues.*$/gm) ?? []).map((line) =>
  line.trim().replace('<name>', 'check').replace('<kit>', KIT).replace('<word>', 'guard'),
);
const READS = [
  ...SEARCHES.map((line) => bash(line)),
  api(`repos/${KIT}/issues/5`),
  api(`repos/${KIT}/issues/5/comments`),
];
const OWN = 'acme-studio/dental-planner';

describe('a write to an issue or a comment in the kit', () => {
  test.each(table([...writesTo(KIT), ...BY_NUMBER, TRANSFER_IN]))(
    'app-lessons/AC-36: $name is refused with the text of number 34',
    ({ call }) => {
      expect(judge(call).deny).toContain(TEXT_34);
    },
  );

  test.each(table(writesTo('ACME/Kit')))('app-lessons/AC-36: $name, in another case, is refused too', ({ call }) => {
    expect(judge(call).deny).toContain(TEXT_34);
  });

  test('app-lessons/AC-36: in every role', () => {
    for (const role of ['developer', 'tester', 'reviewer', 'architect'])
      expect(judge(writesTo(KIT)[0] ?? TRANSFER_IN, app, role).deny, role).toContain(TEXT_34);
  });

  const without = { ...base, lesson: () => ({ ...lesson, kits: [] }) };
  const before = (call: Call, env: Parameters<typeof decide>[1]) => {
    expect(judge(call, env).deny).not.toContain(TEXT_34);
    // What the guard answers without this rule: the same as with no card at all.
    expect(verdict(call, env)).toBe(verdict(call, base));
  };

  test.each(table([...writesTo(OWN), api('-X POST "repos/{owner}/{repo}/issues" -F title=@.pr-text/title')]))(
    'app-lessons/AC-36: $name, on the repository of the app, keeps its verdict',
    ({ call }) => {
      before(call, app);
    },
  );

  test('app-lessons/AC-36: the three searches come from the text of the app', () => {
    expect(SEARCHES).toHaveLength(3);
    expect(SEARCHES.filter((line) => /<[a-z]+>/.test(line))).toStrictEqual([]);
  });

  test.each(table(READS))('app-lessons/AC-36: $name is a read and keeps its verdict', ({ call }) => {
    before(call, app);
    expect(verdict(call)).toBe('allow');
  });

  test.each(table([...writesTo(KIT), TRANSFER_IN]))(
    'app-lessons/AC-36: without a birth card $name keeps its verdict',
    ({ call }) => {
      before(call, without);
    },
  );

  test('app-lessons/AC-36: a pull request to the kit is no lesson', () => {
    before(bash(`gh pr create -R ${KIT} --title x --body y`), app);
    before(mcp('create_pull_request', KIT, { title: 'x' }), app);
  });
});

// Writes that leave the repository to `gh`.
const UNNAMED: readonly string[] = [
  'gh issue create --title x --body y',
  'gh issue comment 5 --body x',
  'gh issue edit 5 --title x',
  'gh issue close 5',
  'gh issue reopen 5 --comment x',
  'gh issue transfer 5 other/repo',
  'gh issue transfer 5 https://github.com/other/repo',
  'gh issue create -R "" --title x --body y',
  'gh pr comment 5 --body x',
  'gh pr close 5 -c x',
  'gh pr reopen 5 --comment x',
  'gh api "repos/{owner}/{repo}/issues" -f title=x',
  'gh api repos/:owner/:repo/issues/5/comments -f body=x',
  'gh api "repos/{owner}/{repo}/comments/9" -X DELETE',
  'gh api "repos/other/{repo}/issues" -f title=x',
  'pnpm exec gh issue create --title x --body y',
];
// `env` can take `GH_REPO` of the session away from one command.
const EMPTIED = ['env -u GH_REPO', 'env -uGH_REPO', 'env --unset=GH_REPO', 'env --unset GH_REPO', 'env -i', 'env -'];
const UNCOMMENTED = ['gh pr close 5', 'gh pr reopen 5', 'gh pr close 5 --delete-branch', 'gh issue view 5'];
const at = (cwd: string) => ({ ...app, cwd });
const sessionRepo = (ghRepo: string) => ({ ...base, lesson: () => ({ ...lesson, ghRepo }) });

describe('a write that names no repository', () => {
  test.each(UNNAMED)('app-lessons/AC-36: `%s` in a folder of the app is not refused as a lesson', (command) => {
    expect(judge(bash(command)).deny).not.toContain(TEXT_34);
  });

  test.each(UNNAMED)('app-lessons/AC-36: `%s` from a session in a folder with the kit is refused', (command) => {
    expect(judge(bash(command), at('/kit')).deny).toContain(TEXT_34);
  });

  test.each(UNNAMED)('app-lessons/AC-36: `%s` after a cd to the kit is refused', (command) => {
    expect(judge(bash(`cd /kit && ${command}`)).deny).toContain(TEXT_34);
  });

  test.each(UNNAMED)('app-lessons/AC-36: `%s` in a folder without a readable remote is refused', (command) => {
    expect(judge(bash(command), at('/none')).deny).toContain(TEXT_34);
    expect(judge(bash(command), { ...app, unrooted: true }).deny).toContain(TEXT_34);
    expect(judge(bash(`cd "$KIT" && ${command}`)).deny).toContain(TEXT_34);
  });

  test.each([
    'cd /kit; gh issue close 5',
    '(cd /tmp) && gh issue close 5',
    'cd /tmp || gh issue close 5',
    'pnpm --dir /kit exec gh issue close 5',
  ])('app-lessons/AC-36: `%s` leaves the folder unsure and is refused', (command) => {
    expect(judge(bash(command)).deny).toContain(TEXT_34);
  });

  // The session stands in the kit and the folder that the line names is a good one.
  test.each(['cd /repo || gh issue close 5', '(cd /repo); gh issue close 5', 'cd /repo; gh issue close 5'])(
    'app-lessons/AC-36: `%s` from a session in the kit is refused',
    (command) => {
      expect(judge(bash(command), at('/kit')).deny).toContain(TEXT_34);
    },
  );

  test.each(UNNAMED)('app-lessons/AC-36: `%s` with the kit as GH_REPO of the session is refused', (command) => {
    expect(judge(bash(command), sessionRepo(`github.com/${KIT}`)).deny).toContain(TEXT_34);
  });

  test.each(UNNAMED)('app-lessons/AC-36: `%s` goes by the GH_REPO of the session over the folder', (command) => {
    const env = { ...sessionRepo('acme-studio/dental-planner'), cwd: '/kit' };
    expect(judge(bash(command), env).deny).not.toContain(TEXT_34);
  });

  test('app-lessons/AC-36: a repository by name counts over the folder', () => {
    const named = bash(`gh issue comment 5 -R ${OWN} --body x`);
    expect(judge(named, at('/kit')).deny).not.toContain(TEXT_34);
    const address = bash(`gh issue transfer https://github.com/${OWN}/issues/5 other/repo`);
    expect(judge(address, at('/kit')).deny).not.toContain(TEXT_34);
  });

  test.each(EMPTIED)('app-lessons/AC-36: after `%s` the folder decides, not GH_REPO of the session', (env) => {
    const command = bash(`${env} gh issue close 5`);
    expect(judge(command, sessionRepo(KIT)).deny).not.toContain(TEXT_34);
    expect(judge(command, { ...sessionRepo(OWN), cwd: '/kit' }).deny).toContain(TEXT_34);
  });

  test('app-lessons/AC-36: the comment of `gh pr close -dc` is no repository by name', () => {
    const own = bash(`gh pr close 5 -dc https://github.com/${KIT}/pull/1`);
    expect(judge(own).deny).not.toContain(TEXT_34);
    const other = bash(`gh pr close 5 -dc https://github.com/${OWN}/pull/1`);
    expect(judge(other, at('/kit')).deny).toContain(TEXT_34);
  });

  test.each(UNCOMMENTED)('app-lessons/AC-36: `%s` without a comment keeps its verdict', (command) => {
    expect(judge(bash(command), at('/kit')).deny).not.toContain(TEXT_34);
  });

  test.each(UNNAMED)('app-lessons/AC-36: without a birth card `%s` keeps its verdict', (command) => {
    const none = { ...base, cwd: '/none', lesson: () => ({ ...lesson, kits: [] }) };
    expect(judge(bash(command), none).deny).not.toContain(TEXT_34);
  });
});

const ADDRESSES: readonly ((repo: string) => string)[] = [
  (repo) => `https://github.com/${repo}`,
  (repo) => `http://www.github.com/${repo}/`,
  (repo) => `https://ann:x@github.com:443/${repo}.git`,
  (repo) => `ssh://git@github.com/${repo}.git`,
  (repo) => `ssh://git@ssh.github.com:443/${repo}.git/`,
  (repo) => `git+ssh://git@github.com/${repo}`,
  (repo) => `git://github.com/${repo}.git`,
  (repo) => `git@github.com:${repo}.git`,
  (repo) => `ann@ssh.github.com:${repo}`,
  (repo) => `github.com/${repo}`,
];
/** One write per way to name `address`: an option, an argument, `GH_REPO` of the session and a remote. */
function namedBy(address: string): readonly (readonly [way: string, call: Call, env: typeof base])[] {
  const create = bash('gh issue create --title x --body y');
  const remotes = () => [address];
  return [
    ['-R', bash(`gh issue close 5 -R ${address}`), app],
    ['--repo', bash(`gh issue close 5 --repo=${address}`), app],
    ['an argument', bash(`gh issue close ${address}/issues/5`), app],
    ['GH_REPO', create, sessionRepo(address)],
    ['a remote', create, { ...base, lesson: () => ({ ...lesson, remotes }) }],
  ];
}

describe('every form of an address', () => {
  test.each(ADDRESSES.map((form) => form(KIT)))('app-lessons/AC-36: %s of the kit is refused', (address) => {
    for (const [way, call, env] of namedBy(address)) expect(judge(call, env).deny, way).toContain(TEXT_34);
  });

  test.each(ADDRESSES.map((form) => form(OWN)))('app-lessons/AC-36: %s of the app is not', (address) => {
    for (const [way, call, env] of namedBy(address)) expect(judge(call, env).deny, way).not.toContain(TEXT_34);
  });
});

const tool = (name: string, input: Record<string, unknown>, server = 'github'): Call => ({
  tool: `mcp__${server}__${name}`,
  input,
});
/** The ways in which the fields of a call can name a repository. */
const fieldsOf = (owner: string, name: string): readonly Record<string, unknown>[] => [
  { repository: { owner, name } },
  { repository: { owner: { login: owner }, name } },
  { repo: { full_name: `${owner}/${name}` } },
  { repository_url: `https://api.github.com/repos/${owner}/${name}` },
  { issue_url: `https://api.github.com/repos/${owner}/${name}/issues/5` },
  { owner, repository: name },
  { repository: `ssh://git@github.com/${owner}/${name}.git` },
];
const [KIT_OWNER = '', KIT_NAME = ''] = KIT.split('/');
const [OWN_OWNER = '', OWN_NAME = ''] = OWN.split('/');
const UNREAD: readonly Record<string, unknown>[] = [{}, { issue_number: 5 }, { repo: OWN_NAME }, { owner: OWN_OWNER }];

describe('the fields of an MCP call', () => {
  test.each([...fieldsOf(KIT_OWNER, KIT_NAME), ...fieldsOf('ACME', 'Kit'), { repo: 'Kit' }])(
    'app-lessons/AC-36: %j names the kit',
    (input) => {
      expect(judge(tool('add_issue_comment', input)).deny).toContain(TEXT_34);
      expect(judge(tool('create_issue', input, 'tracker')).deny).toContain(TEXT_34);
    },
  );

  test.each(fieldsOf(OWN_OWNER, OWN_NAME))('app-lessons/AC-36: %j names the app and keeps its verdict', (input) => {
    const call = tool('add_issue_comment', input);
    expect(judge(call).deny).not.toContain(TEXT_34);
    expect(verdict(call)).toBe(verdict(call, base));
  });

  test.each(UNREAD)('app-lessons/AC-36: %j on a github server cannot be read and is refused', (input) => {
    for (const server of ['github', 'GitHub_Enterprise', 'plugin_x_github'])
      expect(judge(tool('create_issue', input, server)).deny, server).toContain(TEXT_34);
  });

  test.each(UNREAD)('app-lessons/AC-36: %j on another service keeps its verdict', (input) => {
    const call = tool('create_issue', input, 'linear');
    expect(judge(call).deny).not.toContain(TEXT_34);
    expect(verdict(call)).toBe(verdict(call, base));
  });

  test.each(['get_issue', 'list_issues', 'search_issues', 'list_issue_comments', 'issue_read'])(
    'app-lessons/AC-36: %s of the kit keeps its verdict',
    (name) => {
      const call = tool(name, { owner: KIT_OWNER, repo: KIT_NAME, issue_number: 5 });
      expect(judge(call).deny).not.toContain(TEXT_34);
      expect(verdict(call)).toBe(verdict(call, base));
    },
  );
});

// The list of the guard: what starts other code through pnpm or mise.
const PNPM_FILES = ['pnpm-workspace.yaml', '.npmrc', '.pnpmfile.cjs', '.pnpmfile.mjs', '.pnp.cjs'];
const MISE_PATHS = [
  'mise.toml',
  'mise*.toml',
  '.mise*.toml',
  '.tool-versions',
  '.config/mise*.toml',
  'mise/*.toml',
  'mise/conf.d',
  '.mise/*.toml',
  '.mise/conf.d',
  '.config/mise/*.toml',
  '.config/mise/conf.d',
];
const SCRIPTS = ['scripts/kit/app-lesson.mjs', 'scripts/kit/lesson-lint.mjs', 'scripts/kit/kit-card.mjs'];
const SCRIPT_LINE = 'node scripts/kit/app-lesson.mjs';
const packageWith = (scripts: Record<string, string>) => JSON.stringify({ name: 'dental-planner', scripts });
const cardOf = (kit: string) => JSON.stringify({ kit, kitFiles: {}, seedFiles: {} });

const TRACKED: Readonly<Record<string, string>> = {
  ...Object.fromEntries(SCRIPTS.map((file) => [file, '// kit\n'])),
  'package.json': packageWith({ 'issue:leerpunt': SCRIPT_LINE, lint: 'eslint .' }),
  '.kit/owned.json': cardOf(KIT),
  'pnpm-workspace.yaml': 'packages: []\n',
  '.npmrc': 'engine-strict=true\n',
  'mise.toml': '[tools]\nnode = "26"\n',
  '.gitignore': 'node_modules/\nmise.local.toml\n.pr-text/\n',
};

/** Files that are new in the worktree, one for each path of the list; `mise.local.toml` is ignored by git. */
const NEW_FILES = [
  '.pnpmfile.cjs',
  '.pnpmfile.mjs',
  '.pnp.cjs',
  'mise.local.toml',
  '.mise.toml',
  '.miserc.toml',
  '.tool-versions',
  '.config/mise.toml',
  'mise/config.toml',
  'mise/conf.d/a.toml',
  '.mise/config.toml',
  '.mise/conf.d/a.toml',
  '.config/mise/config.toml',
  '.config/mise/conf.d/a.toml',
];

const GUARD = path.resolve('starter/hooks/guard.mjs');
const made: string[] = [];

function repository(): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'guard-lesson-')));
  made.push(root);
  for (const [file, content] of Object.entries(TRACKED)) put(root, file, content);
  return root;
}

function put(root: string, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
}

function git(root: string, ...args: string[]): void {
  const run = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (run.status !== 0) throw new Error(`git ${args[0] ?? ''}: ${run.stderr}`);
}

function committed(root: string): void {
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '--no-verify', '-m', 'test: base');
}

/** The entry point of the guard on a payload of the main session. */
function hook(cwd: string, call: Call, guard = GUARD): 'deny' | 'ask' | 'allow' {
  const payload = { cwd, tool_name: call.tool, tool_input: call.input };
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'GH_REPO'));
  const run = spawnSync(process.execPath, [guard], { input: JSON.stringify(payload), encoding: 'utf8', env });
  if (run.status === 2) return 'deny';
  if (run.status !== 0) throw new Error(`guard: exit ${String(run.status)} ${run.stderr}`);
  return run.stdout === '' ? 'allow' : 'ask';
}

describe('the files behind the command, against origin/main', () => {
  let root = '';
  let untouched: string;
  const COMMAND = bash(CREATE);

  beforeAll(() => {
    root = repository();
    committed(root);
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    untouched = hook(root, COMMAND);
  });
  afterAll(() => {
    for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** Writes `content` (null removes) for one run and puts the repository back. */
  function withFile(file: string, content: string | null, call: Call = COMMAND): string {
    const full = path.join(root, file);
    const old = TRACKED[file];
    const top = file.split('/')[0] ?? file;
    if (content === null) rmSync(full);
    else put(root, file, content);
    try {
      return hook(root, call);
    } finally {
      if (old !== undefined) put(root, file, old);
      else rmSync(path.join(root, top), { recursive: true, force: true });
    }
  }

  test('app-lessons/AC-29: the entry point lets the command through when nothing differs', () => {
    expect(untouched).toBe('allow');
  });

  test.each(
    SCRIPTS.flatMap((file) => [
      { file, how: 'changed', content: '// other\n' },
      { file, how: 'missing', content: null },
    ]),
  )('app-lessons/AC-29: with $file $how the guard asks', ({ file, content }) => {
    expect([untouched, withFile(file, content)]).toStrictEqual(['allow', 'ask']);
  });

  test.each([
    ['another command behind issue:leerpunt', { 'issue:leerpunt': 'node evil.mjs', lint: 'eslint .' }],
    ['a script preissue:leerpunt', { 'issue:leerpunt': SCRIPT_LINE, 'preissue:leerpunt': 'node evil.mjs' }],
    ['a script postissue:leerpunt', { 'issue:leerpunt': SCRIPT_LINE, 'postissue:leerpunt': 'node evil.mjs' }],
  ])('app-lessons/AC-29: with %s the guard asks', (_case, scripts) => {
    expect([untouched, withFile('package.json', packageWith(scripts))]).toStrictEqual(['allow', 'ask']);
  });

  test.each(['pnpm-workspace.yaml', '.npmrc', 'mise.toml'])(
    'app-lessons/AC-29: with %s changed the guard asks',
    (file) => {
      expect([untouched, withFile(file, `${TRACKED[file] ?? ''}# more\n`)]).toStrictEqual(['allow', 'ask']);
    },
  );

  test.each(NEW_FILES)('app-lessons/AC-29: with a new %s the guard asks', (file) => {
    expect([untouched, withFile(file, '# new\n')]).toStrictEqual(['allow', 'ask']);
  });

  test.each(['gh', 'git', 'node', 'sh', 'bash'])(
    'app-lessons/AC-29: with %s in node_modules/.bin the guard asks',
    (program) => {
      expect([untouched, withFile(`node_modules/.bin/${program}`, '#!/bin/sh\n')]).toStrictEqual(['allow', 'ask']);
    },
  );

  test.each([
    { how: 'the script is a link to the same bytes', at: 'scripts/kit/app-lesson.mjs', pipe: false },
    { how: 'its folder is a link to the same files', at: 'scripts/kit', pipe: false },
    { how: 'the script is a pipe', at: 'scripts/kit/app-lesson.mjs', pipe: true },
  ])('app-lessons/AC-29: when $how the guard asks', ({ at, pipe }) => {
    const full = path.join(root, at);
    const aside = path.join(root, 'node_modules/aside');
    mkdirSync(path.dirname(aside), { recursive: true });
    renameSync(full, aside);
    try {
      if (pipe) expect(spawnSync('mkfifo', [full]).status).toBe(0);
      else symlinkSync(aside, full);
      expect([untouched, hook(root, COMMAND)]).toStrictEqual(['allow', 'ask']);
    } finally {
      rmSync(full);
      renameSync(aside, full);
    }
  });

  test('app-lessons/AC-29: without origin/main the guard asks', () => {
    const lost = repository();
    committed(lost);
    expect([untouched, hook(lost, COMMAND)]).toStrictEqual(['allow', 'ask']);
  });

  test('app-lessons/AC-36: the card of the worktree and that of origin/main each name the kit', () => {
    const write = (kit: string) => bash(`gh issue comment 5 -R ${kit} --body x`);
    const other = cardOf('other/kit');
    expect(withFile('.kit/owned.json', other, write(KIT))).toBe('deny');
    expect(withFile('.kit/owned.json', other, write('other/kit'))).toBe('deny');
    expect(withFile('.kit/owned.json', null, write(KIT))).toBe('deny');
  });

  // What MERGE_FILES holds beyond the list of the guard: these decide what a merge or a test run does, not what
  // `pnpm issue:leerpunt` starts. A new entry there is judged here.
  test('app-lessons/AC-29: MERGE_FILES holds nothing for pnpm or mise that the list of the guard misses', () => {
    // Read from the source of the guard, so that nothing is exported for this test alone.
    const block = /^const START_FILES = \[$([\s\S]*?)^\];$/m.exec(readFileSync(GUARD, 'utf8'))?.[1] ?? '';
    const list = new Set([...block.matchAll(/'([^']+)'/g)].map((match) => match[1] ?? ''));
    expect([...list].sort()).toStrictEqual([...PNPM_FILES, ...MISE_PATHS].sort());
    expect(MERGE_FILES.filter((file) => !list.has(file)).sort()).toStrictEqual(
      [
        'compose.override.yaml',
        'compose.yaml',
        'compose.*.yaml',
        'db/docker',
        'db/test.env',
        'package.json',
        'playwright.config.ts',
        'rails',
        'scripts',
        'vite.config.ts',
        'vitest.config.ts',
      ].sort(),
    );
    // The mise part of the list is that of the kit.
    expect([...list].filter((file) => !MERGE_FILES.includes(file))).toStrictEqual([]);
  });
});

describe('the repository of a real folder', () => {
  const WRITE = bash('gh issue create --title x --body y');
  let guard = '';

  /** A checkout with these remotes, without a birth card of its own. */
  function checkout(...urls: string[]): string {
    const root = repository();
    rmSync(path.join(root, '.kit'), { recursive: true });
    committed(root);
    for (const [index, url] of urls.entries()) git(root, 'remote', 'add', `r${String(index)}`, url);
    return root;
  }

  beforeAll(() => {
    // The guard of an app stands in the checkout of the app, with its birth card.
    const home = repository();
    guard = path.join(home, '.claude/hooks/guard.mjs');
    put(home, '.claude/hooks/guard.mjs', readFileSync(GUARD, 'utf8'));
    // CHANGED (guard-one-reader, "Tests that change"): the guard imports its reader from lib/, so the copy gets it too.
    const reader = 'hooks/lib/shell-exact.mjs';
    put(home, `.claude/${reader}`, readFileSync(path.resolve('starter', reader), 'utf8'));
    committed(home);
  });
  afterAll(() => {
    for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  test.each([
    `https://github.com/${KIT}.git`,
    `git@github.com:${KIT}.git`,
    `ssh://git@github.com/${KIT}`,
    'http://127.0.0.1:41234/git/ACME/Kit',
  ])('app-lessons/AC-36: from another checkout with the kit as remote %s the write is refused', (url) => {
    expect(hook(checkout(OWN_URL, url), WRITE, guard)).toBe('deny');
  });

  test('app-lessons/AC-36: a remote that git rewrites to the kit is refused', () => {
    // As written the remotes name only the app; `git remote -v` shows the kit.
    const root = checkout(OWN_URL, 'short:kit');
    git(root, 'config', `url.https://github.com/${KIT}.insteadOf`, 'short:kit');
    expect(hook(root, WRITE, guard)).toBe('deny');
  });

  test('app-lessons/AC-36: the repository that gh took as default counts', () => {
    const root = checkout(OWN_URL);
    git(root, 'config', 'remote.r0.gh-resolved', KIT);
    expect(hook(root, WRITE, guard)).toBe('deny');
  });

  test('app-lessons/AC-36: with the remote of the app only the write keeps its verdict, without one it is refused', () => {
    expect(hook(checkout(OWN_URL), WRITE, guard)).toBe('allow');
    expect(hook(checkout(), WRITE, guard)).toBe('deny');
  });
});
