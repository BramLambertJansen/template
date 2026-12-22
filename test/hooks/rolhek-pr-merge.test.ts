import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { MERGE_FILES, trustedMerge } from '../../rails/hooks/lib/runner-authority.mjs';
import { gitFixtureEnv } from '../support/git-env.ts';

// ADR 0069 point 4, agent-samenvoegen/AC-9: only the main session, only `pnpm pr:merge <nr>`, and without a prompt
// only with mode `niet-kritiek` in the anchor and unchanged scripts, rails and host files. Other merge routes stay
// closed.
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

/** The lists of text under one section of a JSON file. */
function lijsten(tekst: string, sectie: string): Record<string, string[]> {
  const ruw: unknown = JSON.parse(tekst);
  const blok: unknown =
    typeof ruw === 'object' && ruw !== null ? Object.entries(ruw).find(([k]) => k === sectie)?.[1] : undefined;
  if (typeof blok !== 'object' || blok === null) return {};
  return Object.fromEntries(
    Object.entries(blok).flatMap(([k, v]: [string, unknown]) =>
      Array.isArray(v) && v.every((x) => typeof x === 'string') ? [[k, v.map(String)]] : [],
    ),
  );
}

function verdict(command: string, opties: { agent?: string; vertrouwd?: boolean; cwd?: string } = {}) {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: opties.agent ?? '' },
    {
      root: '/repo',
      cwd: opties.cwd ?? '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
      mergeTrusted: opties.vertrouwd ?? true,
      // CHANGED (spec ci-log, ADR 0102): the log script uses the anchor check without a mode (`kitTrusted`).
      kitTrusted: opties.vertrouwd ?? true,
    },
  );
  if (decision.deny.length > 0) return { uitslag: 'deny', reden: decision.deny.join('; ') };
  if (decision.ask.length > 0) return { uitslag: 'ask', reden: decision.ask.join('; ') };
  return { uitslag: decision.allow === true ? 'allow' : 'context', reden: '' };
}

describe('agent-samenvoegen/AC-9 role gate on pnpm pr:merge', () => {
  test.each(['pnpm pr:merge 12', '  pnpm  pr:merge 7 '])('main session, trusted: allow (%s)', (command) => {
    expect(verdict(command).uitslag).toBe('allow');
  });

  test('main session, not trusted (mode or files differ): deny with the reason', () => {
    const uitslag = verdict('pnpm pr:merge 12', { vertrouwd: false });
    expect(uitslag.uitslag).toBe('deny');
    expect(uitslag.reden).toMatch(/host files \(package\.json, \.npmrc/);
  });

  test('outside the repo root: deny', () => {
    expect(verdict('pnpm pr:merge 12', { cwd: '/repo/src' }).uitslag).toBe('deny');
  });

  test.each(['developer', 'tester', 'architect', 'reviewer', 'docs', 'unknown'])(
    'subagent %s: always deny',
    (agent) => {
      const uitslag = verdict('pnpm pr:merge 12', { agent });
      expect(uitslag.uitslag).toBe('deny');
      expect(uitslag.reden).toMatch(/main session|read|not/);
    },
  );

  test.each([
    'node scripts/kit/pr-merge.mjs 12',
    'pnpm pr:merge 12 && echo done',
    'pnpm pr:merge 12 --force',
    'npm run pr:merge 12',
    'pnpm run pr:merge 12',
    'pnpm pr:merge 012',
    'pnpm pr:merge $(echo 12)',
    'env X=1 node scripts/kit/pr-merge.mjs 12',
    '/usr/bin/node scripts/kit/pr-merge.mjs 12',
    'sh -c "pnpm pr:merge 12"',
    "bash -c 'node scripts/kit/pr-merge.mjs 12'",
    'cd scripts/kit && node pr-merge.mjs 12',
    'pnpm p\\r:merge 12',
    "git -c alias.x='!node scripts/kit/pr-merge.mjs 12' x",
    'rg --pre node x scripts/kit/pr-merge.mjs',
    'LESSOPEN="|node %s" less scripts/kit/pr-merge.mjs',
    'node scripts/kit/pr-mer*.mjs 12',
    'node scripts/kit/pr-merg?.mjs 12',
    'node scripts/kit/pr-mer[g]e.mjs 12',
    'cd scripts/kit && node pr-*.mjs 12',
    'pnpm pr:*e 12',
  ])('other form: deny (%s)', (command) => {
    expect(verdict(command).uitslag).toBe('deny');
  });

  test.each(['gh pr merge 12 --squash', 'gh api -X PUT repos/o/r/pulls/12/merge', 'gh pr merge 12 --auto'])(
    'other merge routes stay closed for the main session (%s)',
    (command) => {
      expect(verdict(command).uitslag).toBe('deny');
    },
  );

  test.each([
    'cat scripts/kit/pr-merge.mjs',
    'git log -- scripts/kit/pr-merge.mjs',
    'grep -n x scripts/kit/pr-merge.mjs',
  ])('reading stays free (%s)', (command) => {
    expect(verdict(command).uitslag).not.toBe('deny');
  });

  // rolhek-lezen/AC-8: quoted globs with git ls-files and git grep (path under scripts/kit) stay free for every role.
  describe.each([
    { agent: undefined, naam: 'main session' },
    ...['developer', 'tester', 'architect', 'docs', 'reviewer'].map((agent) => ({ agent, naam: agent })),
  ])('reading with a quoted glob: $naam', ({ agent }) => {
    test.each(["git ls-files -- 'docs/**'", "git grep -n -e x -- 'scripts/kit/*'"])('%s → not deny', (command) => {
      expect(verdict(command, agent === undefined ? {} : { agent }).uitslag).not.toBe('deny');
    });

    test("git -c x=y ls-files -- 'docs/**' → deny (base without -c passes)", () => {
      const opties = agent === undefined ? {} : { agent };
      expect(verdict("git ls-files -- 'docs/**'", opties).uitslag).not.toBe('deny');
      expect(verdict("git -c x=y ls-files -- 'docs/**'", opties).uitslag).toBe('deny');
    });
  });

  test('settings.json: deny for gh pr merge, ask and sandbox exception for pnpm pr:merge, not in allow', () => {
    const tekst = readFileSync('.claude/settings.json', 'utf8');
    const settings = { permissions: lijsten(tekst, 'permissions'), sandbox: lijsten(tekst, 'sandbox') };
    // GEWIJZIGD (agent-samenvoegen/AC-9): the deny names the merge endpoint instead of the bare word (agent-recepten/AC-9).
    expect(settings.permissions['deny']).toEqual(
      expect.arrayContaining([
        'Bash(gh pr merge*)',
        'Bash(gh api */merge*)',
        'Bash(gh api */auto*merge*)',
        'Bash(gh api *mergePullRequest*)',
      ]),
    );
    expect(settings.permissions['ask']).toContain('Bash(pnpm pr:merge *)');
    expect(settings.sandbox['excludedCommands']).toContain('pnpm pr:merge *');
    expect(settings.permissions['allow']?.some((regel) => regel.includes('pr:merge'))).toBe(false);
  });
});

// trustedMerge on a real git fixture: anchor = main, branch off it.
const ROOTS: string[] = [];
const GIT_ENV = gitFixtureEnv('Merge test', 'merge@example.test');

afterEach(() => {
  for (const root of ROOTS.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(root: string, args: string[]) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } }).trim();
}

function write(root: string, file: string, text: string) {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
}

function fixture(modus = 'niet-kritiek') {
  const root = mkdtempSync(path.join(tmpdir(), 'pr-merge-'));
  ROOTS.push(root);
  git(root, ['init', '-q', '-b', 'main']);
  const gates = JSON.stringify({ merge: modus });
  write(root, '.claude/gates.json', gates);
  write(root, 'package.json', '{"scripts":{"pr:merge":"node scripts/kit/pr-merge.mjs"}}\n');
  write(root, '.npmrc', '# fixture\n');
  write(root, 'scripts/kit/pr-merge.mjs', '// fixture; never run\n');
  write(root, 'rails/hooks/lib/x.mjs', '// fixture\n');
  write(root, 'src/web/x.ts', 'export {};\n');
  git(root, ['add', '.']);
  git(root, ['commit', '-q', '-m', 'test: fixture']);
  const sha = git(root, ['rev-parse', 'HEAD']);
  git(root, ['switch', '-q', '-c', 'feat/x']);
  return { root, basis: { sha, read: (rel: string) => (rel === '.claude/gates.json' ? gates : null) } };
}

describe('agent-samenvoegen/AC-9 trustedMerge', () => {
  test('MERGE_FILES covers the host files, scripts and rails', () => {
    expect(MERGE_FILES).toEqual(
      expect.arrayContaining(['package.json', '.npmrc', '.pnpmfile.cjs', 'mise.toml', 'scripts', 'rails']),
    );
  });

  test('unchanged and mode niet-kritiek: trusted; changing app code is allowed', () => {
    const { root, basis } = fixture();
    write(root, 'src/web/x.ts', 'export const a = 1;\n');
    git(root, ['commit', '-qam', 'feat: app']);
    expect(trustedMerge(root, basis)).toBe(true);
  });

  test.each(['gh', 'git', 'node'])('a planted node_modules/.bin/%s: not trusted', (naam) => {
    const { root, basis } = fixture();
    write(root, `node_modules/.bin/${naam}`, '#!/bin/sh\n');
    expect(trustedMerge(root, basis)).toBe(false);
  });

  test('mode eigenaar or without a base: not trusted', () => {
    const { root, basis } = fixture('eigenaar');
    expect(trustedMerge(root, basis)).toBe(false);
    expect(trustedMerge(root, null)).toBe(false);
  });

  test.each([
    ['package.json', '{"scripts":{"pr:merge":"node x.mjs"}}\n'],
    ['.npmrc', 'node-options=--require ./x.cjs\n'],
    ['scripts/kit/pr-merge.mjs', '// changed\n'],
    ['rails/hooks/lib/x.mjs', '// changed\n'],
    ['.pnpmfile.cjs', 'module.exports = {};\n'],
  ])('%s changed (local or committed): not trusted', (bestand, inhoud) => {
    const lokaal = fixture();
    write(lokaal.root, bestand, inhoud);
    expect(trustedMerge(lokaal.root, lokaal.basis)).toBe(false);
    const gecommit = fixture();
    write(gecommit.root, bestand, inhoud);
    git(gecommit.root, ['add', '.']);
    git(gecommit.root, ['commit', '-q', '-m', 'test: changed']);
    expect(trustedMerge(gecommit.root, gecommit.basis)).toBe(false);
  });
});

// rolhek-lezen/AC-17 (ADR 0099): the refusal on the name of a kit script applies, for every role, only to a segment
// that can start something. A reader, or `git add|commit|rm|mv|restore|switch|branch|tag` with the name as path,
// pattern or message text, starts nothing. `{s}` is `merge` or `reply`, `{g}` the glob start (`mer*`, `rep*`). A
// refusal on the name is recognised by the four messages of the kit script; the reviewer's own list also refuses for
// other reasons (those do not count here).
interface Rol17 {
  naam: string;
  agent: string | undefined;
}

const ROLLEN_17: readonly Rol17[] = [
  { naam: 'main session', agent: undefined },
  ...['architect', 'developer', 'tester', 'docs', 'reviewer'].map((agent) => ({ naam: agent, agent })),
];
// CHANGED (spec ci-log, ADR 0102, R-TEST-02): the log script falls under the same name rule.
// CHANGED (spec github-route, ADR 0120, R-TEST-02): `reply` replaces `resolve`.
const SCRIPTS_17 = ['merge', 'reply', 'log'] as const;
const KIT_REDENEN = [
  'Only the main session merges via pnpm pr:merge',
  'The merge script runs only as exactly',
  'Only the main session answers a bot thread via pnpm pr:reply',
  'The reply script runs only as exactly',
  'Only the main session reads the CI log via pnpm pr:log',
  'The log script runs only as exactly',
];

const vul = (tekst: string, script: string): string =>
  tekst.replaceAll('{s}', script).replaceAll('{g}', `${script.slice(0, 3)}*`);
const metRol = (agent: string | undefined) => (agent === undefined ? {} : { agent });

function weigertOpNaam(command: string, agent: string | undefined): boolean {
  const uitslag = verdict(command, metRol(agent));
  return uitslag.uitslag === 'deny' && KIT_REDENEN.some((reden) => uitslag.reden.includes(reden));
}

/** Per role and per kit script the deviation `toets` reports; empty when everything is right. */
function afwijkingen(toets: (rol: Rol17, script: string) => string | null): string[] {
  return ROLLEN_17.flatMap((rol) =>
    SCRIPTS_17.flatMap((script) => {
      const fout = toets(rol, script);
      return fout === null ? [] : [`${rol.naam} (${script}): ${fout}`];
    }),
  );
}

// `geheel`: not refused otherwise either, for all roles or all roles except the reviewer (who keeps its own list).
interface Toegestaan17 {
  command: string;
  geheel?: 'allen' | 'zonder-reviewer';
}

const TOEGESTAAN_17: readonly Toegestaan17[] = [
  { command: 'git add test/scripts/pr-{s}.test.ts', geheel: 'zonder-reviewer' },
  { command: "git grep -n -F -e 'pr:{s}' -- docs", geheel: 'allen' },
  { command: 'git commit -m "docs: mention pr:{s}"', geheel: 'zonder-reviewer' },
  { command: 'git log -- scripts/kit/pr-{s}.mjs', geheel: 'allen' },
  { command: "git branch --list 'chore/*'", geheel: 'zonder-reviewer' },
  { command: "git tag --list 'pr-*'", geheel: 'zonder-reviewer' },
  { command: "git ls-files -- 'scripts/kit/pr-*'", geheel: 'allen' },
  { command: 'git log -- scripts/kit/pr-{s}.mjs 2>/dev/null', geheel: 'zonder-reviewer' },
  { command: 'git log -- scripts/kit/pr-{s}.mjs 2>&1', geheel: 'zonder-reviewer' },
  // Each segment is a reader from leestAlleen; `git status` is not (AC-17, whole command).
  { command: 'git log -- scripts/kit/pr-{s}.mjs && git log -1', geheel: 'zonder-reviewer' },
  { command: 'git add test/scripts/pr-{s}.test.ts && git commit -m "x"', geheel: 'zonder-reviewer' },
  // The safe loop over the worktrees, without a kit script name, stays allowed.
  { command: 'for d in .claude/worktrees/*/; do git -C "$d" log -1; done', geheel: 'zonder-reviewer' },
  { command: 'git log --oneline -- scripts/kit/pr-{s}.mjs | wc -l' },
  { command: 'git log -- scripts/kit/pr-{s}.mjs | head -n 5' },
  { command: 'git rm --cached test/scripts/pr-{s}.test.ts' },
  { command: 'git mv test/scripts/pr-{s}.test.ts test/scripts/x.test.ts' },
  { command: 'git restore -- test/scripts/pr-{s}.test.ts' },
  // The form counts (options and script), not the path rule: for starting, the path does not matter.
  { command: "sed -n '1,20p' scripts/kit/pr-{s}.mjs", geheel: 'zonder-reviewer' },
  { command: 'head -n 5 scripts/kit/pr-{s}.mjs', geheel: 'zonder-reviewer' },
  { command: 'wc -l scripts/kit/pr-{s}.mjs', geheel: 'zonder-reviewer' },
  { command: 'ls -la scripts/kit/pr-{s}.mjs', geheel: 'zonder-reviewer' },
  { command: 'git cat-file -p HEAD:scripts/kit/pr-{s}.mjs', geheel: 'zonder-reviewer' },
  { command: 'git cat-file -s HEAD:scripts/kit/pr-{s}.mjs', geheel: 'zonder-reviewer' },
  { command: 'git ls-tree HEAD scripts/kit/pr-{s}.mjs', geheel: 'zonder-reviewer' },
  { command: 'git rev-parse HEAD:scripts/kit/pr-{s}.mjs', geheel: 'zonder-reviewer' },
  // A reader with an absolute system path stays a reader.
  { command: "/usr/bin/sed -n '1p' scripts/kit/pr-{s}.mjs" },
  { command: '/bin/cat scripts/kit/pr-{s}.mjs' },
];

function toegestaanAfwijking({ command, geheel }: Toegestaan17) {
  return (rol: Rol17, script: string): string | null => {
    const gevuld = vul(command, script);
    if (weigertOpNaam(gevuld, rol.agent)) return `refused on the kit script name: ${gevuld}`;
    const geldt = geheel === 'allen' || (geheel === 'zonder-reviewer' && rol.agent !== 'reviewer');
    return geldt && verdict(gevuld, metRol(rol.agent)).uitslag === 'deny' ? `refused: ${gevuld}` : null;
  };
}

describe('rolhek-lezen/AC-17 a reader or git add|commit|rm|mv|restore|branch|tag with the name as path, pattern or text starts nothing', () => {
  test.each(TOEGESTAAN_17.map((geval) => [geval.command, geval] as const))(
    'rolhek-lezen/AC-17 allowed for every role, for merge and reply: %s',
    (_command, geval) => {
      expect(afwijkingen(toegestaanAfwijking(geval))).toStrictEqual([]);
    },
  );
});

// `soort: 'kit'`: the refusal is the one on the name; `'deny'`: the refusal may also be another gate (`--output`
// writes a file).
interface Geweigerd17 {
  command: string;
  basis: string;
  soort?: 'kit' | 'deny';
}

const CAT = 'cat scripts/kit/pr-{s}.mjs';
const SED = "sed -n '1p' scripts/kit/pr-{s}.mjs";
const COMMIT = 'git commit -m "docs: mention pr:{s}"';
const ADD = 'git add test/scripts/pr-{s}.test.ts';
const LOG = 'git log -- scripts/kit/pr-{s}.mjs';
const CATFILE = 'git cat-file -p HEAD:scripts/kit/pr-{s}.mjs';
const GREP = "git grep -n -F -e 'pr:{s}' -- docs";

const GEWEIGERD_17: readonly Geweigerd17[] = [
  { command: 'node scripts/kit/pr-{s}.mjs 5', basis: 'node scripts/kit/pr-x.mjs 5' },
  { command: 'pnpm run pr:{s} 5', basis: 'pnpm run pr:x 5' },
  { command: 'pnpm pr:{s} 5 && git status', basis: 'pnpm pr:x 5 && git status' },
  { command: "sh -c 'pnpm pr:{s} 5'", basis: "sh -c 'pnpm pr:x 5'" },
  { command: 'env node scripts/kit/pr-{s}.mjs', basis: 'env node scripts/kit/pr-x.mjs' },
  { command: 'git show HEAD:scripts/kit/pr-{s}.mjs | node', basis: 'git show HEAD:scripts/kit/pr-{s}.mjs' },
  { command: `${CAT} | node`, basis: CAT },
  { command: `${CAT} > m.mjs; node m.mjs 5`, basis: CAT },
  { command: `${CAT} | head -n 9999 > m.mjs; node m.mjs 5`, basis: CAT },
  { command: `${CAT} >&m.mjs; node m.mjs 5`, basis: CAT },
  { command: `${CAT} 1<>m.mjs; node m.mjs 5`, basis: CAT },
  {
    command: 'git log -p --output=m.mjs -- scripts/kit/pr-{s}.mjs',
    basis: 'git log -p -- scripts/kit/pr-{s}.mjs',
    soort: 'deny',
  },
  {
    command: 'git log -p --output m.mjs -- scripts/kit/pr-{s}.mjs',
    basis: 'git log -p -- scripts/kit/pr-{s}.mjs',
    soort: 'deny',
  },
  { command: `${LOG} > m.mjs`, basis: LOG },
  { command: `${LOG} | tee m.mjs`, basis: LOG },
  { command: "sed -n '1e pnpm pr:{s} 5' docs/framework.md", basis: SED },
  { command: 'git cat-file --textconv HEAD:scripts/kit/pr-{s}.mjs', basis: CATFILE },
  { command: 'git cat-file --filters HEAD:scripts/kit/pr-{s}.mjs', basis: CATFILE },
  { command: "git ls-files -- 'scripts/kit/pr-{g}' | xargs node", basis: "git ls-files -- 'scripts/kit/pr-{g}'" },
  // A segment that has the name and a form outside AC-11, AC-13 and AC-14 starts something.
  { command: "sed -n 's/a/b/p' scripts/kit/pr-{s}.mjs", basis: SED },
  { command: 'sed -i 1d scripts/kit/pr-{s}.mjs', basis: SED },
  { command: "sed -n '/x/p' scripts/kit/pr-{s}.mjs", basis: SED },
  { command: "sed -n '1w x' scripts/kit/pr-{s}.mjs", basis: SED },
  { command: 'git ls-tree --format=x HEAD scripts/kit/pr-{s}.mjs', basis: 'git ls-tree HEAD scripts/kit/pr-{s}.mjs' },
  { command: 'git rev-parse --git-path scripts/kit/pr-{s}.mjs', basis: 'git rev-parse HEAD:scripts/kit/pr-{s}.mjs' },
  // Variable before the command, path wrapper, git `-c`, output redirect: then the name does count.
  { command: `FOO=1 ${ADD}`, basis: ADD },
  { command: `/usr/bin/env ${ADD}`, basis: ADD },
  { command: 'git -c core.x=y add test/scripts/pr-{s}.test.ts', basis: ADD },
  { command: `${GREP} > out.txt`, basis: GREP },
  // Substitution, eval, source, heredoc or an expanded word: the current rule, every mention counts.
  { command: 'git commit -m "$(node scripts/kit/pr-{s}.mjs 5)"', basis: COMMIT },
  { command: 'git commit -m "docs: mention pr:{s} `date`"', basis: COMMIT },
  { command: "git grep -n -F -e 'pr:{s}' -- <(echo docs)", basis: GREP },
  { command: `eval true; ${ADD}`, basis: ADD },
  { command: `source ./x.sh; ${LOG}`, basis: LOG },
  // A reader with a relative path (`./sed`, `./git`) is another program than the reader: the name does count.
  { command: `./${SED}`, basis: SED },
  { command: `./${CATFILE}`, basis: CATFILE },
  // A separator right after `)` or `}` must not get lost: the group does pass on its output or write the file.
  { command: `( ${CAT} ) | node - 5`, basis: CAT },
  { command: `{ ls; ${CAT}; } | node - 5`, basis: CAT },
  { command: 'for f in scripts/kit/pr-{s}.mjs; do cat "$f"; done | node - 5', basis: CAT },
  { command: `( ${CAT} ) > m.mjs; node m.mjs 5`, basis: CAT },
  { command: `{ ls; ${CAT}; } > m.mjs; node m.mjs 5`, basis: CAT },
  // Owner decision 2026-11-19 (spec AC-17): the whole command counts. Another segment can set the shell state (`exec`,
  // `hash -p`, `PATH=…`, `alias`), so when one segment starts something or sets the state, every mention counts.
  { command: `exec >m.mjs; ${CAT}; node m.mjs 5`, basis: CAT },
  { command: `exec 3>m.mjs; ${CAT} >&3; node m.mjs 5`, basis: CAT },
  { command: `hash -p /usr/bin/node cat; ${CAT} 5`, basis: CAT },
  { command: `${CAT} & node m.mjs 5`, basis: CAT },
  { command: `cat() { node "$@"; }; ${CAT} 5`, basis: CAT },
  { command: `export X=1; ${CAT}`, basis: CAT },
  { command: `PATH=/tmp/x:$PATH; ${CAT} 5`, basis: CAT },
  { command: `alias cat=node\n${CAT} 5`, basis: CAT },
  { command: `shopt -s expand_aliases\nalias cat=node\n${CAT} 5`, basis: CAT },
  // A compound (`if`, `case`, `function`, `for`) makes every mention count; the safe-loop head exception lapses.
  { command: `if true; then ${CAT}; fi | node - 5`, basis: CAT },
  { command: `case x in x) ${CAT};; esac | node - 5`, basis: CAT },
  { command: `function cat { node "$@"; }; ${CAT} 5`, basis: CAT },
  { command: 'for f in scripts/kit/pr-*; do wc -l "$f"; done', basis: 'for f in docs/*.md; do wc -l "$f"; done' },
  { command: 'for f in scripts/kit/pr-{s}.mjs; do wc -l "$f"; done', basis: 'for f in docs/*.md; do wc -l "$f"; done' },
  // Without the loop variable in the body (no expanded word) only the head decides: the name counts then too.
  {
    command: 'for f in scripts/kit/pr-*; do wc -l docs/framework.md; done',
    basis: 'for f in docs/*.md; do wc -l docs/framework.md; done',
  },
  { command: "git commit -F - <<'EOF'\ndocs: mention pr:{s}\nEOF", basis: COMMIT },
  { command: 'git add "$X/scripts/kit/pr-{s}.mjs"', basis: 'git add scripts/kit/pr-{s}.mjs' },
];

function geweigerdAfwijking({ command, basis, soort = 'kit' }: Geweigerd17) {
  return (rol: Rol17, script: string): string | null => {
    const basisTekst = vul(basis, script);
    if (weigertOpNaam(basisTekst, rol.agent)) return `the base refuses on the kit script name: ${basisTekst}`;
    if (rol.agent !== 'reviewer' && verdict(basisTekst, metRol(rol.agent)).uitslag === 'deny')
      return `the base is refused: ${basisTekst}`;
    const tekst = vul(command, script);
    const geweigerd =
      soort === 'kit' ? weigertOpNaam(tekst, rol.agent) : verdict(tekst, metRol(rol.agent)).uitslag === 'deny';
    return geweigerd ? null : `not refused: ${tekst}`;
  };
}

describe('rolhek-lezen/AC-17 a segment that can start something with the name of a kit script stays refused, for every role', () => {
  test.each(GEWEIGERD_17.map((geval) => [geval.command, geval] as const))(
    'rolhek-lezen/AC-17 refused against a base that passes, for merge and reply: %s',
    (_command, geval) => {
      expect(afwijkingen(geweigerdAfwijking(geval))).toStrictEqual([]);
    },
  );

  // CHANGED (spec github-route, R-TEST-02): the exact form of `pr:reply` has three arguments.
  test('rolhek-lezen/AC-17 the exact form pnpm pr:<script> <nr> stays allowed only for the main session', () => {
    expect(
      afwijkingen((rol, script) => {
        const args = script === 'reply' ? '12 34 body.txt' : '12';
        const uitslag = verdict(`pnpm pr:${script} ${args}`, metRol(rol.agent)).uitslag;
        return uitslag === (rol.agent === undefined ? 'allow' : 'deny') ? null : `verdict ${uitslag}`;
      }),
    ).toStrictEqual([]);
  });

  test.each(SCRIPTS_17)(
    'rolhek-lezen/AC-17 the reviewer keeps its own list: a redirect stays refused (%s)',
    (script) => {
      const basis = vul(LOG, script);
      expect(verdict(basis, { agent: 'reviewer' }).uitslag).not.toBe('deny');
      expect(verdict(`${basis} 2>/dev/null`, { agent: 'reviewer' }).uitslag).toBe('deny');
    },
  );

  // AC-18 in the AC-17 list of the Test plan: a gh path as `-C` or `--work-tree` stays refused for every subagent role.
  test.each(['git -C /home/x/.config/gh diff config.yml hosts.yml', 'git --work-tree=/home/x/.config/gh diff a b'])(
    'rolhek-lezen/AC-17 and rolhek-lezen/AC-18 a subagent does not read outside the repo (base git diff a b): %s',
    (command) => {
      const subagents = ROLLEN_17.filter((rol) => rol.agent !== undefined);
      expect(subagents.filter((rol) => verdict('git diff a b', metRol(rol.agent)).uitslag === 'deny')).toStrictEqual(
        [],
      );
      expect(subagents.filter((rol) => verdict(command, metRol(rol.agent)).uitslag !== 'deny')).toStrictEqual([]);
    },
  );
});
