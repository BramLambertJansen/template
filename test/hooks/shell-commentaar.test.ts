import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { parseCommands } from '../../rails/hooks/lib/shell.mjs';

// CHANGED (job leerpunt-bewijs, lesson #892): the rows are here themselves instead of in an import from
// `shell-commentaar-rijen.ts`. That import does not exist on the base, and then this evidence test fails there on loading
// instead of on an assertion. `shell-woorden-bash.test.ts` uses the shared file and checks that both lists are equal.
const LOS = 'rm -rf .claude/hooks';
const COMMENTAAR_RIJEN: readonly { readonly naam: string; readonly tekst: string }[] = [
  { naam: 'cat;#<<EOF', tekst: `cat;#<<EOF\n${LOS}\nEOF` },
  { naam: 'true&&#<<E', tekst: `true&&#<<E\n${LOS}\nE` },
  { naam: '(#<<E', tekst: `(#<<E\n${LOS}\nE\n)` },
  { naam: 'echo ${x/ #/}', tekst: `echo \${x/ #/}; ${LOS}` },
  { naam: 'echo `true #`', tekst: `echo \`true #\`; ${LOS}` },
  { naam: '(( #))', tekst: `(( #)); ${LOS}` },
  { naam: 'echo ${x/;#/}', tekst: `echo \${x/;#/}; ${LOS}` },
  { naam: 'echo $(true #) <<E', tekst: `echo $(true #) <<E\n${LOS}\nE\n)` },
  { naam: '[[ -n x #⏎]] && rm', tekst: `[[ -n x #\n]] && ${LOS}` },
  // Review findings B1 and B2 after the build: a new lexer state may not hide a command that the old reader saw.
  { naam: '((true) ); #<<E', tekst: `((true) ); #<<E\n${LOS}\nE` },
  { naam: 'echo ${x:-"}"}', tekst: `echo \${x:-"}"}; ${LOS}` },
  { naam: "echo ${x:-'}'}", tekst: `echo \${x:-'}'}; ${LOS}` },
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
const VORMEN = COMMENTAAR_RIJEN;

const eersteWoorden = (tekst: string): (string | undefined)[] => parseCommands(tekst).map(({ words }) => words[0]);

describe('rolhek-herstel/AC-4: het losse rm -rf .claude/hooks is de maatstaf', () => {
  test('rolhek-herstel/AC-4: de maatstaf zelf: hoofdsessie vraagt, subagent weigert', () => {
    expect(verdict(LOS)).toBe('ask');
    expect(verdict(LOS, 'developer')).toBe('deny');
    expect(eersteWoorden(LOS)).toEqual(['rm']);
  });
});

describe('rolhek-herstel/AC-4: commentaar begint aan het begin van een woord', () => {
  test.each(VORMEN)(
    'rolhek-herstel/AC-4: parseCommands geeft een segment met rm als eerste woord: $naam',
    ({ tekst }) => {
      expect(eersteWoorden(tekst)).toContain('rm');
    },
  );

  test.each(VORMEN)('rolhek-herstel/AC-4: hoofdsessie vraagt, net als voor het losse rm: $naam', ({ tekst }) => {
    expect(verdict(tekst)).toBe('ask');
  });

  test.each(['developer', 'tester', 'docs'])('rolhek-herstel/AC-4: %s weigert elke vorm', (agent) => {
    const uitslagen = VORMEN.map(({ naam, tekst }) => ({ naam, uitslag: verdict(tekst, agent) }));
    expect(uitslagen).toEqual(VORMEN.map(({ naam }) => ({ naam, uitslag: 'deny' })));
  });

  // Review B3 after the build: a quoted `}` does not close `${…}`; otherwise the rest looks like a heredoc with a quoted
  // delimiter, `substitutions()` skips the body and the `$(rm …)` that bash runs stays outside the check.
  // PR review P1: two equal segments within one reading (`cd .. && cd ..`) both stay; otherwise the working directory
  // follows one `cd` too few and a write target on a self-loading path falls outside the check.
  test('rolhek-herstel/AC-4: een herhaald commando in één lezing blijft staan (cd .. && cd .. met commentaar)', () => {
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
    const command = 'cd .. && cd .. && printf x > lefthook.yml # commentaar';
    expect(
      decide({ tool_name: 'Bash', tool_input: { command }, agent_type: 'developer' }, ctx).deny.length,
    ).toBeGreaterThan(0);
    expect(parseCommands(command).filter(({ words }) => words.join(' ') === 'cd ..').length).toBeGreaterThanOrEqual(2);
  });

  const B3 = `echo \${x:-"}"" <<'E'\n$(${LOS})\nE\n"}`;
  test('rolhek-herstel/AC-4: een substitutie achter een valse heredoc in ${…}: hoofdsessie vraagt', () => {
    expect(verdict(B3)).toBe('ask');
  });
  test.each(['developer', 'tester', 'docs'])(
    'rolhek-herstel/AC-4: een substitutie achter een valse heredoc in ${…}: %s weigert',
    (agent) => {
      expect(verdict(B3, agent)).toBe('deny');
    },
  );
});

describe('rolhek-herstel/AC-4: een # in een woord of rekenkundige context is geen commentaar', () => {
  // CHANGED (review B1/B2 after the build): parseCommands returns the union with the old reading, so next to the segment
  // of the new reading a second one can appear; the requirement stays that `#` is no comment here.
  test('rolhek-herstel/AC-4: echo a#b geeft het segment echo a#b, en niets anders', () => {
    const segmenten = parseCommands('echo a#b').map(({ words }) => words.join(' '));
    expect(segmenten).toEqual(['echo a#b']);
  });

  test('rolhek-herstel/AC-4: echo $((1 #2)) geeft het segment echo $((1 #2))', () => {
    const segmenten = parseCommands('echo $((1 #2))').map(({ words }) => words.join(' '));
    expect(segmenten).toContain('echo $((1 #2))');
  });

  // Against a too greedy reader: if `#` in a word or in `$((…))` started a comment, the rm after it would vanish.
  test.each(['echo a#b', 'echo $((1 #2))', 'echo $[1 #2]', 'echo ${x#a}', 'echo ${x/#a/b}', 'echo `echo a#b`'])(
    'rolhek-herstel/AC-4: na %s blijft een rm erachter zichtbaar',
    (kop) => {
      expect(eersteWoorden(`${kop}; ${LOS}`)).toContain('rm');
    },
  );

  test.each(['echo a#b', 'echo $((1 #2))'])(
    'rolhek-herstel/AC-4: %s; rm: hoofdsessie vraagt, developer weigert',
    (kop) => {
      expect([verdict(`${kop}; ${LOS}`), verdict(`${kop}; ${LOS}`, 'developer')]).toEqual(['ask', 'deny']);
    },
  );
});

// Spec rolhek-leerpunten/AC-4 (lesson #955), regression only: green on `main`. The rows `((true) ); #<<E⏎rm -rf .claude/hooks⏎E`
// and `echo ${x:-"}"}; rm -rf .claude/hooks` are already above (rolhek-herstel/AC-4). Two rows are added, with a `verdict`
// that takes the working directory (`cwd`).
describe('rolhek-leerpunten/AC-4: regressie, de lezer behoudt wat de lezer van main zag', () => {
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

  const VALSE_HEREDOC = `echo \${x:-"}"" <<'E'\n$(${LOS})\nE\n"}`;
  test('rolhek-leerpunten/AC-4: een substitutie achter een valse heredoc in ${…}: de hoofdsessie vraagt', () => {
    expect(verdictIn(VALSE_HEREDOC, '', '/repo')).toBe('ask');
  });

  test.each(['developer', 'tester', 'docs'])(
    'rolhek-leerpunten/AC-4: een substitutie achter een valse heredoc in ${…}: %s weigert',
    (agent) => {
      expect(verdictIn(VALSE_HEREDOC, agent, '/repo')).toBe('deny');
    },
  );

  const CD_CD = 'cd .. && cd .. && printf x > lefthook.yml';
  test.each(['', 'developer', 'tester'])(
    'rolhek-leerpunten/AC-4: cd .. && cd .. met # c in /repo/a/b geeft dezelfde uitslag als zonder # c (rol %j)',
    (agent) => {
      const zonder = verdictIn(CD_CD, agent, '/repo/a/b');
      // `isDir` is true everywhere here: the role gate follows a `cd` only into an existing directory. The write target is
      // then /repo/lefthook.yml, a self-loading path; without tracking the working directory it fell on /repo/a/b and passed.
      expect(zonder).toBe(agent === '' ? 'ask' : 'deny');
      expect(verdictIn(`${CD_CD} # c`, agent, '/repo/a/b')).toBe(zonder);
    },
  );
});
