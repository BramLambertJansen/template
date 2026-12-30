// english-conversion-contract/AC-8: an issue with the label `lesson` is a lesson to the workflow, the check and the search for
// signals and duplicates, and a companion label or marker is never doubled. The check runs as a process against a stub of
// GitHub. CHANGED (english-conversion-contract/AC-8): the label `leerpunt` and its companions are read by nothing.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { isLessonTarget, judgeClosing, maintenanceRepo, toCheck } from '../../scripts/kit/lesson-check.mjs';
import { LIST, prepareApp, routesFor, issue as kitIssue, run, text, type App } from '../support/app-lesson-app.ts';
import { BODY as APP_BODY, bodyOf, SECTIONS, TITLE as APP_TITLE, withValue } from '../support/app-lesson-form.ts';
import { commit, git, removeFixtures, REPOSITORY, write } from '../support/github-route-fixture.ts';
import { ghCalls, scriptEnv, scriptFixture, searchRoute, type Route } from '../support/github-route-stub.ts';
import { GIT_ENV } from '../support/git-env.ts';

vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });

const ROOT = process.cwd();
const GATES_TEXT = readFileSync('.claude/gates.json', 'utf8');
const gates = z.object({
  template: z.object({ repository: z.string() }),
  lesson: z.object({ accounts: z.array(z.object({ id: z.number(), login: z.string() })).min(1) }),
});
const { template, lesson } = gates.parse(JSON.parse(GATES_TEXT));
const TEMPLATE = template.repository;
const OWNER = lesson.accounts[0]?.id ?? 0;
const MAINTENANCE = maintenanceRepo(GATES_TEXT) ?? '';
const LABELS = ['lesson'] as const;
const COMPANIONS = {
  incomplete: ['lesson-incomplete'],
  evidence: ['lesson-without-evidence'],
} as const;
const MARKERS = {
  incomplete: ['<!-- lesson-check:incomplete -->'],
  evidence: ['<!-- lesson-check:without-evidence -->'],
} as const;
const BOT = 'github-actions[bot]';
const VALID_BODY = [
  ['Kind', 'Missed error'],
  ['Source', 'PR #12, third CI round'],
  ['Cost', 'unknown'],
  ['Generic reproduction', '1. Copy the template.'],
  ['Proposed place', 'Check'],
  ['Rationale', '_No response_'],
  ['Template SHA of the app', 'HEAD'],
  ['Earlier', '_No response_'],
]
  .map(([heading, value]) => `### ${heading ?? ''}\n\n${value ?? ''}\n`)
  .join('\n');

const dirs: string[] = [];
function tmp(prefix: string) {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}
// Only at the end: the app repository of the last block lives across its tests.
afterAll(removeFixtures);
afterAll(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('english-conversion-contract/AC-8: the pure decisions of the check', () => {
  const event = (label: string) => ({
    name: 'issues',
    action: 'closed',
    number: 5,
    open: false,
    body: '',
    labels: [label],
    reason: 'completed',
  });

  test('english-conversion-contract/AC-8: the label asks for the closing check', () => {
    expect(toCheck(event('lesson')).close).toBe(true);
  });

  test.each(['bug', 'lessons', 'leerpunt-onvolledig', 'lesson-incomplete'])(
    'english-conversion-contract/AC-8: the label %s asks for nothing',
    (label) => {
      expect(toCheck(event(label))).toStrictEqual({ form: false, close: false, reopened: false });
      expect([isLessonTarget({ labels: [{ name: label }] })]).not.toContain(true);
    },
  );

  test('english-conversion-contract/AC-8: a duplicate of an issue with the label counts', async () => {
    for (const label of LABELS) {
      expect(isLessonTarget({ labels: [{ name: label }] }), label).toBe(true);
      expect(isLessonTarget({ labels: [{ name: label }], pull_request: { url: 'u' } }), label).toBe(false);
      const comments = [{ body: 'duplicate of #3', association: 'OWNER', id: OWNER }];
      const source = { prs: [], comments, reason: 'duplicate', accounts: lesson.accounts };
      const verdict = await judgeClosing(5, source, () => Promise.resolve({ labels: [{ name: label }] }));
      expect(verdict, label).toBe('duplicate');
    }
  });
});

// Replaces fetch in the check process: the state of one issue, and a log of every call.
const STUB = `
import { readFileSync, writeFileSync } from 'node:fs';
const file = process.env.STUB_STATE;
globalThis.fetch = async (url, options = {}) => {
  const state = JSON.parse(readFileSync(file, 'utf8'));
  const method = options.method ?? 'GET';
  const where = decodeURIComponent(new URL(url).pathname.slice(1));
  const body = options.body === undefined ? undefined : JSON.parse(options.body);
  state.calls.push(method + ' ' + where);
  let status = 200;
  let answer = {};
  if (where === 'graphql')
    answer = { data: { repository: { issue: { closedByPullRequestsReferences: { nodes: [] } } } } };
  else if (method === 'POST' && where.endsWith('/labels')) state.labels.push(...body.labels);
  else if (method === 'DELETE') {
    const name = where.split('/').at(-1);
    status = state.labels.includes(name) ? 200 : 404;
    state.labels = state.labels.filter((label) => label !== name);
  } else if (method === 'POST' && where.endsWith('/comments'))
    state.comments.push({ id: 100 + state.comments.length, body: body.body, user: { login: '${BOT}' } });
  else if (method === 'PATCH') state.comments.find((c) => String(c.id) === where.split('/').at(-1)).body = body.body;
  else if (where.endsWith('/comments')) answer = state.comments;
  else answer = { default_branch: 'main' };
  writeFileSync(file, JSON.stringify(state));
  return new Response(JSON.stringify(answer), { status });
};
`;

interface Comment {
  id: number;
  body: string;
  user: { login: string };
}
const stateShape = z.object({
  labels: z.array(z.string()),
  comments: z.array(z.object({ id: z.number(), body: z.string(), user: z.object({ login: z.string() }) })),
  calls: z.array(z.string()),
});

interface Run {
  labels: string[];
  comments?: Comment[];
  body?: string;
  /** Closed without evidence instead of opened. */
  closed?: boolean;
  action?: string;
}

function check({ labels, comments = [], body = VALID_BODY, closed = false, action }: Run) {
  const dir = tmp('lesson-check-');
  const state = path.join(dir, 'state.json');
  const event = path.join(dir, 'event.json');
  writeFileSync(path.join(dir, 'stub.mjs'), STUB);
  writeFileSync(state, JSON.stringify({ labels, comments, calls: [] }));
  const issue = {
    number: 5,
    state: closed ? 'closed' : 'open',
    state_reason: closed ? 'completed' : null,
    body,
    labels: labels.map((name) => ({ name })),
  };
  writeFileSync(event, JSON.stringify({ action: action ?? (closed ? 'closed' : 'opened'), issue }));
  const result = spawnSync(
    process.execPath,
    ['--import', pathToFileURL(path.join(dir, 'stub.mjs')).href, path.join(ROOT, 'scripts/kit/lesson-check.mjs')],
    {
      encoding: 'utf8',
      timeout: 60_000,
      env: {
        ...process.env,
        GITHUB_REPOSITORY: MAINTENANCE,
        GITHUB_EVENT_PATH: event,
        GITHUB_EVENT_NAME: 'issues',
        GITHUB_TOKEN: 'stub',
        STUB_STATE: state,
      },
    },
  );
  expect(result.status, result.stderr).toBe(0);
  return stateShape.parse(JSON.parse(readFileSync(state, 'utf8')));
}

const KINDS = [
  { kind: 'incomplete', on: { body: 'no headings' }, off: {} },
  { kind: 'evidence', on: { closed: true }, off: { action: 'reopened' } },
] as const;

describe.each(KINDS)('english-conversion-contract/AC-8: the $kind label and comment', ({ kind, on, off }) => {
  const names: readonly string[] = COMPANIONS[kind];
  const marks: readonly string[] = MARKERS[kind];
  const present = (labels: string[]) => labels.filter((label) => names.includes(label));
  const marked = (comments: Comment[]) => comments.filter((c) => marks.some((mark) => c.body.startsWith(mark)));

  test('english-conversion-contract/AC-8: a lesson gets the companion label', () => {
    expect(present(check({ labels: ['lesson'], ...on }).labels)).toStrictEqual([...names]);
  });

  test.each(names.flatMap((companion) => LABELS.map((label) => ({ companion, label }))))(
    'english-conversion-contract/AC-8: $label with $companion keeps one companion label',
    ({ companion, label }) => {
      const after = check({ labels: [label, companion], ...on });

      expect(present(after.labels)).toHaveLength(1);
      expect(after.labels).toContain(label);
    },
  );

  test.each(LABELS)('english-conversion-contract/AC-8: %s loses the companion', (label) => {
    const after = check({ labels: [label, ...names], ...off });

    expect(present(after.labels)).toStrictEqual([]);
    expect(after.labels).toContain(label);
  });

  test.each(marks.flatMap((mark) => LABELS.map((label) => ({ mark, label }))))(
    'english-conversion-contract/AC-8: $label edits its comment with $mark instead of adding one',
    ({ mark, label }) => {
      const comment = { id: 9, body: `${mark}\nearlier text`, user: { login: BOT } };
      const after = check({ labels: [label], comments: [comment], ...on });

      expect(marked(after.comments)).toHaveLength(1);
      expect(after.comments).toHaveLength(1);
      expect(after.comments[0]?.body).not.toContain('earlier text');
    },
  );

  test('english-conversion-contract/AC-8: a marker typed by another account is left alone', () => {
    for (const mark of marks) {
      const comment = { id: 9, body: `${mark}\ntyped by a person`, user: { login: 'someone' } };
      const after = check({ labels: ['lesson'], comments: [comment], ...on });

      expect(after.comments, mark).toHaveLength(2);
      expect(after.comments[0], mark).toStrictEqual(comment);
    }
  });
});

/** The `if:` of the jobs that run the check: `contains(…labels…)` terms joined by `||`. */
function jobRunsFor(label: string) {
  const dir = path.join(ROOT, '.github/workflows');
  const flow = readdirSync(dir)
    .map((file) => readFileSync(path.join(dir, file), 'utf8'))
    .find((content) => /node scripts\/kit\/lesson-check\.mjs/.test(content));
  const condition = /^ {4}if: (.*)$/m.exec(flow ?? '')?.[1] ?? '';
  const term = /^contains\(github\.event\.issue\.labels\.\*\.name, '([\w-]+)'\)$/;
  const wanted = condition.split('||').map((part) => {
    const name = term.exec(part.trim())?.[1];
    if (name === undefined) throw new Error(`not a label condition: ${condition}`);
    return name;
  });
  return wanted.includes(label);
}

describe('english-conversion-contract/AC-8: the lesson workflow', () => {
  test('english-conversion-contract/AC-8: runs for the label and for no other', () => {
    expect([...LABELS, 'bug', 'lessons'].map(jobRunsFor)).toStrictEqual([true, false, false]);
  });
});

const NAME = 'R-SEC-09';
const signalItem = (number: number) => ({
  number,
  title: 't',
  body: `- signal: ${NAME}; docs/x.md:3; PR #5`,
  html_url: 'u',
});
const found = (items: unknown[]): Route => ({ body: { total_count: items.length, incomplete_results: false, items } });

describe('english-conversion-contract/AC-8: the search for signals and duplicates', () => {
  test('english-conversion-contract/AC-8: every label search that a skill prints names only this label', () => {
    const files = spawnSync('git', ['ls-files', '.claude/skills', 'starter/.claude/skills'], { encoding: 'utf8' })
      .stdout.split('\n')
      .filter((file) => file !== '');
    const searches = files.flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/label:[\w,-]*(?:leerpunt|lesson)[\w,-]*/g)].map(
        ([search]) => `${file} ${search}`,
      ),
    );

    expect(searches.length).toBeGreaterThanOrEqual(2);
    expect(searches.filter((line) => !/ label:lesson$/.test(line))).toStrictEqual([]);
  });
});

function gateRepo() {
  const dir = tmp('lesson-gate-');
  const g = (...args: string[]) => spawnSync('git', args, { cwd: dir, env: { ...process.env, ...GIT_ENV } });
  g('init', '-q', '-b', 'main');
  mkdirSync(path.join(dir, '.claude'), { recursive: true });
  for (const file of ['gates.json', 'settings.json', 'decisions.json'])
    writeFileSync(path.join(dir, '.claude', file), readFileSync(path.join(ROOT, '.claude', file)));
  g('add', '-A');
  g('commit', '-q', '-m', 'c');
  g('update-ref', 'refs/remotes/origin/main', 'HEAD');
  g('switch', '-q', '-c', 'feat/x');
  return dir;
}

describe('english-conversion-contract/AC-8: the search that the role gate prints', () => {
  test('english-conversion-contract/AC-8: names the label, and the role gate passes the printed command', () => {
    const dir = gateRepo();
    const gate = (command: string) =>
      spawnSync(process.execPath, [path.join(ROOT, 'rails/hooks/role-gate.mjs')], {
        cwd: dir,
        encoding: 'utf8',
        input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: dir }),
        env: { ...process.env, ...GIT_ENV, RAILS_ANCHOR: '' },
        timeout: 60_000,
      });

    const refused = gate('gh issue list --label lesson');
    const printed = /`(gh api "search\/issues\?q=[^`]*)`/.exec(refused.stderr)?.[1] ?? '';

    expect(refused.status, refused.stderr).toBe(2);
    expect(printed, refused.stderr).toMatch(/\+label:lesson\+/);
    const command = printed.replace('<template.repository>', TEMPLATE).replace('<term>', 'gate');
    const allowed = gate(command);
    expect(allowed.status, allowed.stderr).toBe(0);
  });
});

describe('english-conversion-contract/AC-8: the lesson command of the template', () => {
  function comment(label: string) {
    const fixture = scriptFixture();
    write(fixture.root, 'body.txt', VALID_BODY);
    const form = '.github/ISSUE_TEMPLATE/lesson.yml';
    write(fixture.root, form, readFileSync(form, 'utf8'));
    git(fixture.root, ['update-ref', 'refs/remotes/origin/main', commit(fixture.root, [form])]);
    const issue = {
      state: 'open',
      labels: [{ name: label }],
      repository_url: `https://api.github.com/repos/${TEMPLATE}`,
      body: 'x',
    };
    fixture.routes[`GET repos/${TEMPLATE}/issues/5`] = { body: issue };
    fixture.routes[`POST repos/${TEMPLATE}/issues/5/comments`] = {
      body: { html_url: `https://github.com/${TEMPLATE}/issues/5#issuecomment-9` },
    };
    const result = spawnSync(
      process.execPath,
      [path.join(ROOT, 'scripts/kit/issue-lesson.mjs'), 'comment', '5', 'body.txt'],
      { cwd: fixture.root, env: scriptEnv(fixture), encoding: 'utf8', timeout: 60_000 },
    );
    return { status: result.status, stderr: result.stderr, calls: ghCalls(fixture).map((call) => call.method) };
  }

  test.each(LABELS)('english-conversion-contract/AC-8: comments on an issue labelled %s', (label) => {
    expect(comment(label)).toStrictEqual({ status: 0, stderr: '', calls: ['GET', 'POST'] });
  });

  test.each(['bug', 'lessons', 'lesson-incomplete'])(
    'english-conversion-contract/AC-8: writes nothing on an issue labelled %s',
    (label) => {
      const result = comment(label);

      expect(result.status).toBe(1);
      expect(result.calls).toStrictEqual(['GET']);
    },
  );
});

describe('english-conversion-contract/AC-8: the lesson command of an app', () => {
  let app: App;
  beforeAll(() => {
    app = prepareApp();
  });

  const NO = '--opens-app=no';
  const labelled = (label: string) => ({
    ...routesFor(APP_TITLE),
    'GET repos/acme/kit/issues/7': kitIssue({ labels: [{ name: label }] }),
  });

  test.each(LABELS)('english-conversion-contract/AC-8: comments on a kit lesson labelled %s', async (label) => {
    const ran = await run(app, ['comment', '7', text(app, APP_BODY), NO], { routes: labelled(label) });

    expect([ran.status, ran.stderr]).toStrictEqual([0, '']);
  });

  test('english-conversion-contract/AC-8: comments on no issue with another label', async () => {
    const ran = await run(app, ['comment', '7', text(app, APP_BODY), NO], { routes: labelled('lessons') });

    expect(ran.status).toBe(1);
    expect(ran.calls.map((call) => call.method)).toStrictEqual(['GET']);
  });

  test('english-conversion-contract/AC-8: looks for a duplicate under the label before it creates', async () => {
    const title = text(app, `${APP_TITLE}\n`);
    const ran = await run(app, ['create', title, text(app, APP_BODY), NO], { routes: routesFor(APP_TITLE) });
    const lists = ran.calls.filter((call) => call.method === 'GET' && call.endpoint.endsWith('/issues'));

    expect(ran.status, ran.stderr).toBe(0);
    for (const label of LABELS)
      expect(
        lists.some((call) => call.query['labels'] === undefined || call.query['labels'] === label),
        `${label}: ${JSON.stringify(lists.map((call) => call.query))}`,
      ).toBe(true);
  });

  test.each(LABELS)(
    'english-conversion-contract/AC-8: finds a duplicate that only the %s list holds',
    async (label) => {
      const match = { number: 42, body: bodyOf(withValue('Source', '- signal: Check+Kit; the check; once', SECTIONS)) };
      const routes = { ...routesFor(APP_TITLE), [`${LIST}&labels=${label}`]: { body: [match] } };
      const ran = await run(app, ['create', text(app, `${APP_TITLE}\n`), text(app, APP_BODY), NO], { routes });

      expect(ran.status).not.toBe(0);
      expect(ran.stderr).toContain('#42 is open for this signal');
      expect(ran.calls.filter((call) => call.method === 'POST')).toStrictEqual([]);
    },
  );
});

// english-conversion-contract/AC-8: from this PR on, an issue with only the label `leerpunt` is no lesson.
describe('english-conversion-contract/AC-8: the label leerpunt alone is no lesson', () => {
  const closedWith = (label: string) => ({
    name: 'issues',
    action: 'closed',
    number: 5,
    open: false,
    body: '',
    labels: [label],
    reason: 'completed',
  });

  test('english-conversion-contract/AC-8: the check asks nothing of an issue labelled leerpunt', () => {
    expect(toCheck(closedWith('leerpunt')), 'label leerpunt').toStrictEqual({
      form: false,
      close: false,
      reopened: false,
    });
    expect(isLessonTarget({ labels: [{ name: 'leerpunt' }] }), 'label leerpunt as duplicate target').toBe(false);
  });

  test('english-conversion-contract/AC-8: with lesson nothing changes (floor)', () => {
    expect(toCheck(closedWith('lesson')).close).toBe(true);
    expect(isLessonTarget({ labels: [{ name: 'lesson' }] })).toBe(true);
    expect(jobRunsFor('lesson')).toBe(true);
    const after = check({ labels: ['lesson'], body: 'no headings' });
    expect(after.labels).toContain('lesson-incomplete');
  });

  test('english-conversion-contract/AC-8: the lesson workflow does not run for leerpunt', () => {
    expect(jobRunsFor('leerpunt'), 'label leerpunt').toBe(false);
  });

  test('english-conversion-contract/AC-8: the check process calls nothing for an issue labelled leerpunt', () => {
    const after = check({ labels: ['leerpunt'], body: 'no headings' });
    expect([after.calls, after.labels], 'label leerpunt').toStrictEqual([[], ['leerpunt']]);
  });

  test('english-conversion-contract/AC-8: signal-search asks for the label lesson only, not leerpunt', () => {
    const fixture = scriptFixture();
    fixture.routes[searchRoute(`repo:${REPOSITORY} is:pr is:merged in:body "signal: ${NAME}"`)] = found([]);
    fixture.routes[searchRoute(`repo:${TEMPLATE} is:issue is:open label:lesson in:body "signal: ${NAME}"`)] = found([
      signalItem(7),
    ]);

    const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit/signal-search.mjs'), NAME], {
      cwd: fixture.root,
      env: scriptEnv(fixture),
      encoding: 'utf8',
      timeout: 80_000,
    });

    expect(result.status, `signal-search still asks for leerpunt: ${result.stderr}`).toBe(0);
    expect(result.stdout).toContain(`lesson #7 https://github.com/${TEMPLATE}/issues/7`);
  });
});
