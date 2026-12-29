import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { parseCommands } from '../../rails/hooks/lib/shell.mjs';

// CHANGED (job leerpunt-bewijs, lesson #892): the rows are here themselves instead of in an import from
// `shell-commentaar-rijen.ts`. That import does not exist on the base, and then this evidence test fails there on loading
// instead of on an assertion. `shell-woorden-bash.test.ts` uses the shared file and checks that both lists are equal.
const LOOSE = 'rm -rf .claude/hooks';
const COMMENT_ROWS: readonly { readonly name: string; readonly text: string }[] = [
  { name: 'cat;#<<EOF', text: `cat;#<<EOF\n${LOOSE}\nEOF` },
  { name: 'true&&#<<E', text: `true&&#<<E\n${LOOSE}\nE` },
  { name: '(#<<E', text: `(#<<E\n${LOOSE}\nE\n)` },
  { name: 'echo ${x/ #/}', text: `echo \${x/ #/}; ${LOOSE}` },
  { name: 'echo `true #`', text: `echo \`true #\`; ${LOOSE}` },
  { name: '(( #))', text: `(( #)); ${LOOSE}` },
  { name: 'echo ${x/;#/}', text: `echo \${x/;#/}; ${LOOSE}` },
  { name: 'echo $(true #) <<E', text: `echo $(true #) <<E\n${LOOSE}\nE\n)` },
  { name: '[[ -n x #⏎]] && rm', text: `[[ -n x #\n]] && ${LOOSE}` },
  // Review findings B1 and B2 after the build: a new lexer state may not hide a command that the old reader saw.
  { name: '((true) ); #<<E', text: `((true) ); #<<E\n${LOOSE}\nE` },
  { name: 'echo ${x:-"}"}', text: `echo \${x:-"}"}; ${LOOSE}` },
  { name: "echo ${x:-'}'}", text: `echo \${x:-'}'}; ${LOOSE}` },
];

// Spec rolhek-herstel/AC-4 (lessons #603 and #617): `tokenize` starts a comment with `#` at the start of a word, also
// directly after an operator, and not inside a word, `${…}`, backticks, `((…))`, `$((…))` or `$[…]`. What bash runs, the
// reader sees: a segment with `rm` as its first word, as with the bare `rm -rf .claude/hooks`.
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

function verdict(command: string, agent = '') {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: agent },
    {
      root: '/repo',
      cwd: '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
    },
  );
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return decision.allow === true ? 'allow' : 'context';
}

/** The six forms from the Goal of the spec, plus the three variants from AC-4. */
const FORMS = COMMENT_ROWS;

const firstWords = (text: string): (string | undefined)[] => parseCommands(text).map(({ words }) => words[0]);

describe('rolhek-herstel/AC-4: the standalone rm -rf .claude/hooks is the yardstick', () => {
  test('rolhek-herstel/AC-4: the yardstick itself: main session asks, subagent refuses', () => {
    expect(verdict(LOOSE)).toBe('ask');
    expect(verdict(LOOSE, 'developer')).toBe('deny');
    expect(firstWords(LOOSE)).toEqual(['rm']);
  });
});

describe('rolhek-herstel/AC-4: a comment starts at the start of a word', () => {
  test.each(FORMS)(
    'rolhek-herstel/AC-4: parseCommands gives a segment with rm as the first word: $name',
    ({ text }) => {
      expect(firstWords(text)).toContain('rm');
    },
  );

  test.each(FORMS)('rolhek-herstel/AC-4: main session asks, just as for the standalone rm: $name', ({ text }) => {
    expect(verdict(text)).toBe('ask');
  });

  test.each(['developer', 'tester'])('rolhek-herstel/AC-4: %s refuses every form', (agent) => {
    const results = FORMS.map(({ name, text }) => ({ name, result: verdict(text, agent) }));
    expect(results).toEqual(FORMS.map(({ name }) => ({ name, result: 'deny' })));
  });

  // Review B3 after the build: a quoted `}` does not close `${…}`; otherwise the rest looks like a heredoc with a quoted
  // delimiter, `substitutions()` skips the body and the `$(rm …)` that bash runs stays outside the check.
  // PR review P1: two equal segments within one reading (`cd .. && cd ..`) both stay; otherwise the working directory
  // follows one `cd` too few and a write target on a self-loading path falls outside the check.
  test('rolhek-herstel/AC-4: a repeated command in one reading stays (cd .. && cd .. with a comment)', () => {
    const ctx = {
      root: '/repo',
      cwd: '/repo/src/web',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => true,
      branch: 'feat/x',
      mergeTrusted: true,
      kitTrusted: true,
    };
    const command = 'cd .. && cd .. && printf x > lefthook.yml # comment';
    expect(
      decide({ tool_name: 'Bash', tool_input: { command }, agent_type: 'developer' }, ctx).deny.length,
    ).toBeGreaterThan(0);
    expect(parseCommands(command).filter(({ words }) => words.join(' ') === 'cd ..').length).toBeGreaterThanOrEqual(2);
  });

  const B3 = `echo \${x:-"}"" <<'E'\n$(${LOOSE})\nE\n"}`;
  test('rolhek-herstel/AC-4: a substitution behind a false heredoc in ${…}: main session asks', () => {
    expect(verdict(B3)).toBe('ask');
  });
  test.each(['developer', 'tester'])(
    'rolhek-herstel/AC-4: a substitution behind a false heredoc in ${…}: %s refuses',
    (agent) => {
      expect(verdict(B3, agent)).toBe('deny');
    },
  );
});

describe('rolhek-herstel/AC-4: a # in a word or arithmetic context is no comment', () => {
  // CHANGED (review B1/B2 after the build): parseCommands returns the union with the old reading, so next to the segment
  // of the new reading a second one can appear; the requirement stays that `#` is no comment here.
  test('rolhek-herstel/AC-4: echo a#b gives the segment echo a#b, and nothing else', () => {
    const segments = parseCommands('echo a#b').map(({ words }) => words.join(' '));
    expect(segments).toEqual(['echo a#b']);
  });

  test('rolhek-herstel/AC-4: echo $((1 #2)) gives the segment echo $((1 #2))', () => {
    const segments = parseCommands('echo $((1 #2))').map(({ words }) => words.join(' '));
    expect(segments).toContain('echo $((1 #2))');
  });

  // Against a too greedy reader: if `#` in a word or in `$((…))` started a comment, the rm after it would vanish.
  test.each(['echo a#b', 'echo $((1 #2))', 'echo $[1 #2]', 'echo ${x#a}', 'echo ${x/#a/b}', 'echo `echo a#b`'])(
    'rolhek-herstel/AC-4: after %s an rm behind it stays visible',
    (heading) => {
      expect(firstWords(`${heading}; ${LOOSE}`)).toContain('rm');
    },
  );

  test.each(['echo a#b', 'echo $((1 #2))'])(
    'rolhek-herstel/AC-4: %s; rm: main session asks, developer refuses',
    (heading) => {
      expect([verdict(`${heading}; ${LOOSE}`), verdict(`${heading}; ${LOOSE}`, 'developer')]).toEqual(['ask', 'deny']);
    },
  );
});

// Spec rolhek-leerpunten/AC-4 (lesson #955), regression only: green on `main`. The rows `((true) ); #<<E⏎rm -rf .claude/hooks⏎E`
// and `echo ${x:-"}"}; rm -rf .claude/hooks` are already above (rolhek-herstel/AC-4). Two rows are added, with a `verdict`
// that takes the working directory (`cwd`).
describe('rolhek-leerpunten/AC-4: regression, the reader keeps what the reader of main saw', () => {
  function verdictIn(command: string, agent: string, cwd: string) {
    const decision = decide(
      { tool_name: 'Bash', tool_input: { command }, agent_type: agent },
      {
        root: '/repo',
        cwd,
        config,
        read: () => null,
        committed: () => false,
        isDir: () => true,
        branch: 'feat/x',
      },
    );
    if (decision.deny.length > 0) return 'deny';
    if (decision.ask.length > 0) return 'ask';
    return decision.allow === true ? 'allow' : 'context';
  }

  const FALSE_HEREDOC = `echo \${x:-"}"" <<'E'\n$(${LOOSE})\nE\n"}`;
  test('rolhek-leerpunten/AC-4: a substitution behind a false heredoc in ${…}: the main session asks', () => {
    expect(verdictIn(FALSE_HEREDOC, '', '/repo')).toBe('ask');
  });

  test.each(['developer', 'tester'])(
    'rolhek-leerpunten/AC-4: a substitution behind a false heredoc in ${…}: %s refuses',
    (agent) => {
      expect(verdictIn(FALSE_HEREDOC, agent, '/repo')).toBe('deny');
    },
  );

  const CD_CD = 'cd .. && cd .. && printf x > lefthook.yml';
  test.each(['', 'developer', 'tester'])(
    'rolhek-leerpunten/AC-4: cd .. && cd .. with # c in /repo/a/b gives the same verdict as without # c (role %j)',
    (agent) => {
      const without = verdictIn(CD_CD, agent, '/repo/a/b');
      // `isDir` is true everywhere here: the role gate follows a `cd` only into an existing directory. The write target is
      // then /repo/lefthook.yml, a self-loading path; without tracking the working directory it fell on /repo/a/b and passed.
      expect(without).toBe(agent === '' ? 'ask' : 'deny');
      expect(verdictIn(`${CD_CD} # c`, agent, '/repo/a/b')).toBe(without);
    },
  );
});
