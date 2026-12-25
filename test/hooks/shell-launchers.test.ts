import { describe, expect, test } from 'vitest';
import { splitCommand } from '../../rails/hooks/lib/shell.mjs';

// Spec rolhek-starters (docs/template/specs/rolhek-starters.md): what `splitCommand` returns for every cell of the
// launcher table. The word lists and expected values stand here literally, never derived from the table of the reader.

type Read = ReturnType<typeof splitCommand>;

const read = (command: string): Read => splitCommand(command.split(' '));

/** The full result for `ls x` behind launchers; a row states what differs. */
const result = (over: Partial<Read>): Read => ({
  assignments: [],
  argv: ['ls', 'x'],
  pathWrappers: [],
  closed: [],
  chdir: null,
  locks: [],
  unknown: null,
  ...over,
});

/** Per launcher: its flags and the word it needs before the command. */
const FLAGS: readonly { launcher: string; flags: string; before?: string }[] = [
  {
    launcher: 'sudo',
    flags:
      '-A -B -E -H -k -n -P -S --askpass --bell --preserve-env --preserve-env=HOME --set-home --reset-timestamp --non-interactive --preserve-groups --stdin',
  },
  { launcher: 'doas', flags: '-n' },
  { launcher: 'env', flags: '-i - -0 -v --ignore-environment --null --debug' },
  { launcher: 'command', flags: '-p' },
  { launcher: 'exec', flags: '-c -l' },
  { launcher: 'time', flags: '-p -v --portability --verbose' },
  { launcher: 'nice', flags: '-5 --5' },
  { launcher: 'ionice', flags: '-t --ignore' },
  { launcher: 'timeout', flags: '-f -p -v --foreground --preserve-status --verbose', before: '5' },
  { launcher: 'setsid', flags: '-c -w --ctty --wait' },
  {
    launcher: 'flock',
    flags: '-e -F -n -o -s -u -x --exclusive --no-fork --nonblock --close --shared --unlock --verbose',
    before: '/tmp/l',
  },
];

const FLAG_ROWS = FLAGS.flatMap(({ launcher, flags, before }) =>
  flags.split(' ').map((flag) => ({
    command: [launcher, flag, ...(before === undefined ? [] : [before]), 'ls', 'x'].join(' '),
    expected: result({ closed: [launcher], locks: launcher === 'flock' ? ['/tmp/l'] : [] }),
  })),
);

/** Per launcher: value options as short letters and long names. Every form of each must read the value. */
const VALUES: readonly { launcher: string; short: string; long: string; before?: string }[] = [
  {
    launcher: 'sudo',
    short: '-C -g -p -r -t -T -u -U',
    long: '--close-from --group --prompt --role --type --command-timeout --user --other-user',
  },
  { launcher: 'doas', short: '-u', long: '' },
  { launcher: 'env', short: '-u -a', long: '--unset --argv0' },
  { launcher: 'exec', short: '-a', long: '' },
  { launcher: 'time', short: '-f', long: '--format' },
  { launcher: 'nice', short: '-n', long: '--adjustment' },
  { launcher: 'ionice', short: '-c -n', long: '--class --classdata' },
  { launcher: 'timeout', short: '-k -s', long: '--kill-after --signal', before: '5' },
  { launcher: 'stdbuf', short: '-i -o -e', long: '--input --output --error' },
  { launcher: 'flock', short: '-w', long: '--timeout --wait', before: '/tmp/l' },
];

const forms = (short: string, long: string): string[] => [
  ...short
    .split(' ')
    .filter(Boolean)
    .flatMap((option) => [`${option} v`, `${option}v`]),
  ...long
    .split(' ')
    .filter(Boolean)
    .flatMap((option) => [`${option} v`, `${option}=v`]),
];

const VALUE_ROWS = VALUES.flatMap(({ launcher, short, long, before }) =>
  forms(short, long).map((form) => ({
    command: [launcher, form, ...(before === undefined ? [] : [before]), 'ls', 'x'].join(' '),
    expected: result({ closed: [launcher], locks: launcher === 'flock' ? ['/tmp/l'] : [] }),
  })),
);

const DIRECTORY_ROWS = [
  ...['env -C d', 'env -Cd', 'env --chdir d', 'env --chdir=d'].map((words) => ({
    command: `${words} ls x`,
    expected: result({ closed: ['env'], chdir: 'd' }),
  })),
  ...['sudo -D d', 'sudo -Dd', 'sudo --chdir d', 'sudo --chdir=d', 'sudo -ED d'].map((words) => ({
    command: `${words} ls x`,
    expected: result({ closed: ['sudo'], chdir: 'd' }),
  })),
  // `-C` of sudo is close-from, not a directory.
  { command: 'sudo -C 3 ls x', expected: result({ closed: ['sudo'] }) },
  { command: 'env -C a -C b ls x', expected: result({ closed: ['env'], chdir: 'b' }) },
  { command: 'env -C a env -C b ls x', expected: result({ closed: ['env', 'env'], chdir: 'a/b' }) },
  { command: 'env -C a env -C /b ls x', expected: result({ closed: ['env', 'env'], chdir: '/b' }) },
  { command: 'sudo -D a env -C b ls x', expected: result({ closed: ['sudo', 'env'], chdir: 'a/b' }) },
];

const SHAPE_ROWS = [
  // Without an option only the launchers beyond the seven known ones are closed.
  ...['sudo', 'env', 'command', 'time', 'nohup', 'exec', 'nice'].map((launcher) => ({
    command: `${launcher} ls x`,
    expected: result({}),
  })),
  ...['doas', 'ionice', 'stdbuf', 'setsid'].map((launcher) => ({
    command: `${launcher} ls x`,
    expected: result({ closed: [launcher] }),
  })),
  // The word before the command.
  { command: 'timeout 5 ls x', expected: result({ closed: ['timeout'] }) },
  { command: 'flock /tmp/l ls x', expected: result({ closed: ['flock'], locks: ['/tmp/l'] }) },
  // A cluster that ends in a value option.
  { command: 'sudo -Eu root ls x', expected: result({ closed: ['sudo'] }) },
  { command: 'sudo -nuroot ls x', expected: result({ closed: ['sudo'] }) },
  { command: 'env -iu X ls x', expected: result({ closed: ['env'] }) },
  { command: 'flock -nw 5 /tmp/l ls x', expected: result({ closed: ['flock'], locks: ['/tmp/l'] }) },
  // A value that starts with a dash is the value.
  { command: 'nice -n -5 ls x', expected: result({ closed: ['nice'] }) },
  // `--` ends the options; the word before the command still drops out.
  { command: 'sudo -E -- ls x', expected: result({ closed: ['sudo'] }) },
  { command: 'env -i -- ls x', expected: result({ closed: ['env'] }) },
  { command: 'timeout -- 5 ls x', expected: result({ closed: ['timeout'] }) },
  // Assignments after the options.
  { command: 'env -u X A=1 ls x', expected: result({ closed: ['env'], assignments: ['A=1'] }) },
  { command: 'sudo -E A=1 ls x', expected: result({ closed: ['sudo'], assignments: ['A=1'] }) },
  // Nested launchers.
  { command: 'sudo -E nice -n 5 timeout 5 ls x', expected: result({ closed: ['sudo', 'nice', 'timeout'] }) },
];

const LOCK_ROWS = [
  { command: 'flock 9 ls', expected: result({ argv: ['ls'], closed: ['flock'], locks: ['9'] }) },
  { command: 'flock -n 9', expected: result({ argv: [], closed: ['flock'] }) },
  {
    command: 'env -C /tmp flock l ls x',
    expected: result({ closed: ['env', 'flock'], chdir: '/tmp', locks: ['/tmp/l'] }),
  },
  {
    command: 'env -C a flock x.lock ls x',
    expected: result({ closed: ['env', 'flock'], chdir: 'a', locks: ['a/x.lock'] }),
  },
  // The directory set after `flock` does not move its lock file.
  { command: 'flock l env -C /tmp ls x', expected: result({ closed: ['flock', 'env'], chdir: '/tmp', locks: ['l'] }) },
  { command: 'flock a flock b ls x', expected: result({ closed: ['flock', 'flock'], locks: ['a', 'b'] }) },
];

describe('rolhek-starters/AC-3 splitCommand returns the exact fields', () => {
  test.each(FLAG_ROWS)('rolhek-starters/AC-3 flag: $command', ({ command, expected }) => {
    expect(read(command)).toStrictEqual(expected);
  });

  test.each(VALUE_ROWS)('rolhek-starters/AC-3 value option: $command', ({ command, expected }) => {
    expect(read(command)).toStrictEqual(expected);
  });

  test.each(DIRECTORY_ROWS)('rolhek-starters/AC-3 directory: $command', ({ command, expected }) => {
    expect(read(command)).toStrictEqual(expected);
  });
});

describe('rolhek-starters/AC-3 clusters, --, the word before the command, nesting and locks', () => {
  test.each(SHAPE_ROWS)('rolhek-starters/AC-3 shape: $command', ({ command, expected }) => {
    expect(read(command)).toStrictEqual(expected);
  });

  test.each(LOCK_ROWS)('rolhek-starters/AC-3 lock: $command', ({ command, expected }) => {
    expect(read(command)).toStrictEqual(expected);
  });

  test('rolhek-starters/AC-3 a launcher with a path is also a path wrapper', () => {
    const { argv, pathWrappers, closed } = read('/usr/bin/env -i ls x');

    expect({ argv, pathWrappers, closed: closed.length }).toStrictEqual({
      argv: ['ls', 'x'],
      pathWrappers: ['/usr/bin/env'],
      closed: 1,
    });
  });
});

// Points 5 and 7 of "Reading the options".
const UNKNOWN_ROWS = [
  { command: 'sudo -s', launcher: 'sudo', option: '-s', argv: ['-s'] },
  { command: 'setsid -f ls', launcher: 'setsid', option: '-f', argv: ['-f', 'ls'] },
  { command: 'sudo A=1 -n ls', launcher: 'sudo', option: '-n', argv: ['-n', 'ls'] },
  { command: 'env -- - ls', launcher: 'env', option: '-', argv: ['-', 'ls'] },
  { command: 'flock /tmp/l -c ls', launcher: 'flock', option: '-c', argv: ['-c', 'ls'] },
  { command: 'sudo nice -q ls', launcher: 'nice', option: '-q', argv: ['-q', 'ls'] },
];

describe('rolhek-starters/AC-3 an option outside the table', () => {
  test.each(UNKNOWN_ROWS)('rolhek-starters/AC-3 unknown: $command', ({ command, launcher, option, argv }) => {
    const found = read(command);

    expect({ argv: found.argv, unknown: found.unknown }).toStrictEqual({ argv, unknown: { launcher, option } });
  });
});

const NO_COMMAND = [
  'command -v x',
  'command -pv x',
  'command -V x',
  'sudo -v',
  'sudo -nl',
  'sudo -K',
  'sudo -l ls',
  'sudo -V',
  'sudo --remove-timestamp',
  'sudo --list ls',
  'sudo --validate',
  'ionice -p 1',
  'ionice -p1',
  'ionice --pid 1',
  'ionice --pid=1',
  'timeout --version',
  'env',
  'env -0',
  'time',
  'nice',
  'flock -n 9',
  'nice -n',
  'sudo',
  ...['sudo', 'doas', 'env', 'nohup', 'nice', 'ionice', 'timeout', 'stdbuf', 'setsid', 'flock'].flatMap((launcher) => [
    `${launcher} --help`,
    `${launcher} --version`,
  ]),
];

describe('rolhek-starters/AC-6 a launcher that runs no command', () => {
  test.each(NO_COMMAND)('rolhek-starters/AC-6 %s gives an empty argv and no unknown', (command) => {
    const { argv, unknown } = read(command);

    expect({ argv, unknown }).toStrictEqual({ argv: [], unknown: null });
  });

  test('rolhek-starters/AC-6 an option that runs no command still closes the launcher', () => {
    expect(read('command -v node').closed).toStrictEqual(['command']);
  });
});
