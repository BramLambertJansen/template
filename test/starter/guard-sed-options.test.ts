import { describe, expect, test } from 'vitest';
import { decide } from '../../starter/hooks/guard.mjs';

// docs/template/specs/starter-guard-commands.md, part D: the options of `sed` in every form. The environment is fake,
// as in guard.test.ts.
const env = {
  root: '/repo',
  cwd: '/repo',
  tmp: '/tmp/t',
  migrations: () => ['db/migrations/20260101000000_init.sql'],
  branch: () => 'feat/x',
};

/** The committed migration of the environment above: `<m>` in the spec. */
const M = 'db/migrations/20260101000000_init.sql';

function outcome(command: string) {
  const { deny, ask } = decide({ tool_name: 'Bash', tool_input: { command } }, env);
  return { deny, ask };
}

// [the command of the spec, the same command with the option in full, the verdict of that full form]
const PAIRS: [string, string, 'deny' | 'ask'][] = [
  [`sed --in-p s/a/b/ ${M}`, `sed --in-place s/a/b/ ${M}`, 'deny'],
  [`sed --i=.bak -es/a/b/ ${M}`, `sed --in-place=.bak -es/a/b/ ${M}`, 'deny'],
  [`sed --i s/a/b/ ${M}`, `sed --in-place s/a/b/ ${M}`, 'deny'],
  [`sed -s --in-pl -e s/a/b/ ${M}`, `sed -s --in-place -e s/a/b/ ${M}`, 'deny'],
  [`sed '--exp=w ${M}' a.ts`, `sed '--expression=w ${M}' a.ts`, 'deny'],
  [`sed --e 'w ${M}' a.ts`, `sed --expression 'w ${M}' a.ts`, 'deny'],
  ['sed --fi=x.sed a.ts', 'sed --file=x.sed a.ts', 'ask'],
  ['sed --fi x.sed a.ts', 'sed --file x.sed a.ts', 'ask'],
  // A bundle is read letter by letter, up to the first letter that takes a value.
  [`sed -nfl -i ${M}`, `sed -n --file=l --in-place ${M}`, 'deny'],
  [`sed -fe -i ${M}`, `sed --file=e --in-place ${M}`, 'deny'],
  ['sed -nfx.sed a.ts', 'sed -n --file=x.sed a.ts', 'ask'],
];

// No long form to compare with: a deny with (#16).
const REFUSED: string[] = [`sed -I .bak s/a/b/ ${M}`, `perl -0777pi -e x ${M}`, `perl -0xFFpi -e x ${M}`];

const ALLOWED: string[] = [
  `sed -n 1,5p ${M}`,
  `sed --quiet -n 1p ${M}`,
  'sed --exp=p -n a.ts',
  `sed --line-length=5 -n 1p ${M}`,
  `sed --l 5 -n 1p ${M}`,
  `sed -es/i/x/ ${M}`,
  `sed --follow-symlinks -n 1p ${M}`,
  'sed -n 1p a.ts --sandbox',
];

// The "Refused" rows of sed that have no long form to compare with, with the number of their row.
const SCRIPTS_THAT_REACH: (readonly [command: string, number: '(#12)' | '(#16)'])[] = [
  [`sed -- '1e id' a.ts -e`, '(#12)'],
  [`sed --sandbox '1e id' a.ts`, '(#12)'],
  [`sed '1e id' a.ts --sandbox`, '(#12)'],
  [`sed -- '1e id' a.ts --sandbox`, '(#12)'],
  [`sed --l 5 'w ${M}' a.ts`, '(#16)'],
  [`sed -- 'w ${M}' a.ts -e`, '(#16)'],
  [`sed 'w ${M}' a.ts --sandbox`, '(#16)'],
];

describe('options of sed in every form', () => {
  test.each(PAIRS)('starter-guard-commands/AC-36: %s is judged as %s', (short, full, verdict) => {
    const expected = outcome(full);
    if (verdict === 'deny') expect(expected.deny.join('\n')).toContain('(#16)');
    else {
      expect(expected.deny).toEqual([]);
      expect(expected.ask).not.toEqual([]);
    }
    expect(outcome(short)).toEqual(expected);
  });

  test.each(REFUSED)('starter-guard-commands/AC-36: %s is refused (#16)', (command) => {
    expect(outcome(command).deny.join('\n')).toContain('(#16)');
  });

  test.each(ALLOWED)('starter-guard-commands/AC-37: %s passes', (command) => {
    expect(outcome(command)).toEqual({ deny: [], ask: [] });
  });

  // Allowed until spec guard-fewer-questions: a change in place is refused with the way on.
  test('starter-guard-commands/AC-37: sed --in-p s/a/b/ src/a.ts is refused since guard-fewer-questions (#36)', () => {
    expect(outcome('sed --in-p s/a/b/ src/a.ts').deny).toStrictEqual([
      'sed changes a file from the command line here: use Edit, or Write for the whole file (#36)',
    ]);
  });

  test.each(SCRIPTS_THAT_REACH)('starter-guard-commands/AC-44: %s is refused %s', (command, number) => {
    expect(outcome(command).deny.join('\n')).toContain(number);
  });
});
