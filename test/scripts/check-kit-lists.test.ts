import { afterAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { rulesetProblems } from '../../starter/scripts/github-ruleset.mjs';
import * as fx from './check-kit-fixture.ts';

// Spec check-kit-shared, "The three lists" and "Release and update": the shared files that are lists. Each red case stands
// next to a green twin that differs only in the thing that makes it red.

vi.setConfig({ testTimeout: 60_000 });
afterAll(fx.removeApps);

const WORKSPACE = 'pnpm-workspace.yaml';
const OSV = 'osv-scanner.toml';
const RULESET = '.github/ruleset.json';
const SHARED = ['package.json', WORKSPACE, OSV, RULESET] as const;

/** The lines for an app of 0.6.0 with this text in a shared file; none is green. */
const judge = (file: string, text: string) => fx.mergedOn({ [file]: text });

const missing = (file: string, line: string) => `${file}: the line of the kit is missing or in another place: ${line}`;
const notInWorkspace = (line: string) =>
  `${WORKSPACE}: not allowed: ${line}. An app adds only entries to allowBuilds, trustPolicyExclude and minimumReleaseAgeExclude, each with an exact version (allowBuilds also without).`;
const notInOsv = (line: string) =>
  `${OSV}: not allowed: ${line}. An app adds only [[IgnoredVulns]] after those of the kit, with id, ignoreUntil (2027-01-31T00:00:00Z) and reason, one line each.`;
const character = (file: string, hex: string) =>
  `${file}: holds the character U+${hex}, which can start a new line or hide. Use plain spaces and newlines.`;
const checkGone = (name: string) => `${RULESET}: the required check ${name} of the kit is missing`;
const OTHER_PART = `${RULESET}: only required checks may be added; the rest is as the kit has it`;
const checkForm = (name: string) =>
  `${RULESET}: an own required check has a context and integration_id 15368, nothing else: ${name}`;

const twice = (file: string, entry: string) => `${file}: ${entry} stands there twice`;

/** `text` with `by` in the place of `part`, which it must hold exactly once: a case may not change nothing. */
function swapped(text: string, part: string, by: string): string {
  if (text.split(part).length !== 2) throw new Error(`not exactly once: ${part}`);
  return text.replace(part, () => by);
}

/** The workspace of the kit with these lines below `anchor`, or at the end. */
const added = (lines: readonly string[], anchor?: string): string => {
  const block = lines.map((line) => `${line}\n`).join('');
  if (anchor === undefined) return `${fx.KIT_WORKSPACE}${block}`;
  return swapped(fx.KIT_WORKSPACE, `\n${anchor}\n`, `\n${anchor}\n${block}`);
};

const OWN = 'GHSA-dddd-eeee-ffff';
const SECOND = 'GHSA-gggg-hhhh-iiii';
const HEAD = '[[IgnoredVulns]]';
const idLine = (id: string) => `id = "${id}"`;
const UNTIL = 'ignoreUntil = 2027-01-31T00:00:00Z';
const REASON = 'reason = "Own reason."';
const rows = (...lines: string[]) => lines.map((line) => `${line}\n`).join('');
const block = (id: string) => rows(HEAD, idLine(id), UNTIL, REASON);
const osvWith = (...blocks: string[]) => [fx.KIT_OSV, ...blocks].join('\n');

const own = fx.requiredCheck('own-check');
const rulesetWith = (...checks: unknown[]) => fx.plain(fx.rulesetOf([...fx.KIT_CHECKS, ...checks]));

describe('a file that is no JSON object', () => {
  test.each(
    (['package.json', RULESET] as const).flatMap((file) => [
      ['no JSON', file, '{\n'] as const,
      ['a list', file, '[]\n'] as const,
    ]),
  )('check-kit-shared/AC-8: %s in %s is red as no JSON object', (_name, file, text) => {
    expect(fx.mergedOn({})).toEqual([]);

    expect(judge(file, text)).toEqual([`${file}: is no JSON object`]);
  });
});

describe('a shared file that is not a plain file', () => {
  const forms = [
    ['missing', 'missing'],
    ['a symlink', 'is a symlink'],
    ['a submodule', 'is a submodule'],
    ['executable', 'the executable bit changed'],
  ] as const;
  const entry = (form: string, text: string): fx.Entry => {
    if (form === 'a symlink') return { link: 'elsewhere' };
    if (form === 'a submodule') return { gitlink: fx.fakeCommit('sub') };
    return { text, exec: true };
  };

  test.each(SHARED.flatMap((file) => forms.map(([form, word]) => [file, form, word] as const)))(
    'check-kit-shared/AC-17: %s %s is red with the word of a kit file',
    (file, form, word) => {
      expect(fx.judged(fx.birth())).toEqual(fx.green());
      const pr =
        form === 'missing'
          ? fx.without(fx.birth(), file)
          : { ...fx.birth(), [file]: entry(form, fx.textOf(fx.birth()[file])) };

      expect(fx.judged(pr)).toEqual(fx.red([`${file}: ${word}`]));
    },
  );
});

describe('entries of the app in pnpm-workspace.yaml', () => {
  const newList = ['minimumReleaseAgeExclude:', '  - own@1.0.0'];
  test.each([
    [
      'an entry in each list',
      swapped(added(['  - own@1.0.0'], '  - semver@6.3.1'), 'allowBuilds:\n', 'allowBuilds:\n  esbuild: true\n') +
        `${newList.join('\n')}\n`,
    ],
    [
      'an entry before the kit’s',
      swapped(added(['  - aaa@1.0.0'], 'trustPolicyExclude:'), 'allowBuilds:\n', 'allowBuilds:\n  aaa: true\n'),
    ],
    ["'@own/x': true", added(["  '@own/x': true"], 'allowBuilds:')],
    ['"@own/x@1.2.3": false', added(['  "@own/x@1.2.3": false'], 'allowBuilds:')],
    ["- '@own/x@1.2.3 || 1.2.4'", added(["  - '@own/x@1.2.3 || 1.2.4'"], 'trustPolicyExclude:')],
    ['a comment behind and above an entry', added(['  # why', '  - own@1.0.0 # why'], 'trustPolicyExclude:')],
    ['a list the kit does not have', added(newList)],
    ['- semver@5.7.2 next to semver@6.3.1', added(['  - semver@5.7.2'], '  - semver@6.3.1')],
    [
      'changed comments of the kit',
      swapped(swapped(fx.KIT_WORKSPACE, '# Settings of pnpm.', '# Ours.'), '# Exceptions per exact version.\n', ''),
    ],
  ])('check-kit-shared/AC-18: %s is green', (_name, text) => {
    expect(judge(WORKSPACE, text)).toEqual([]);
  });
});

describe('a line of the kit in pnpm-workspace.yaml', () => {
  const change = (part: string, by: string) => swapped(fx.KIT_WORKSPACE, part, by);
  const toEnd = (lines: string) => `${change(lines, '')}${lines}`;
  const age = 'minimumReleaseAge: 10080';
  const lefthook = '  lefthook: false';

  test.each([
    [
      'a changed setting',
      change(age, 'minimumReleaseAge: 1'),
      [missing(WORKSPACE, age), notInWorkspace('minimumReleaseAge: 1')],
    ],
    [
      'a changed entry of the kit',
      change(lefthook, '  lefthook: true'),
      [missing(WORKSPACE, lefthook), notInWorkspace('  lefthook: true')],
    ],
    ['a removed setting', change('strictDepBuilds: true\n', ''), [missing(WORKSPACE, 'strictDepBuilds: true')]],
    ['a removed entry of the kit', change('  - semver@6.3.1\n', ''), [missing(WORKSPACE, '  - semver@6.3.1')]],
    ['a setting moved to the end', toEnd(`${age}\n`), [missing(WORKSPACE, age)]],
    [
      'a whole key moved to the end',
      toEnd('trustPolicyExclude:\n  - semver@6.3.1\n'),
      [missing(WORKSPACE, 'trustPolicyExclude:')],
    ],
    [
      'an entry moved to a list where it does not fit',
      swapped(change(`${lefthook}\n`, ''), 'trustPolicyExclude:\n', `trustPolicyExclude:\n${lefthook}\n`),
      [missing(WORKSPACE, lefthook), notInWorkspace(lefthook)],
    ],
  ])('check-kit-shared/AC-19: %s is red with that line', (_name, text, lines) => {
    expect(judge(WORKSPACE, change('# Settings of pnpm.\n', ''))).toEqual([]);

    expect(judge(WORKSPACE, text)).toEqual(lines);
  });

  test('check-kit-shared/AC-19: an entry of the kit changed into a valid own one is red with only that line', () => {
    const own = '  - semver@6.3.2';
    expect(judge(WORKSPACE, added([own], '  - semver@6.3.1'))).toEqual([]);

    expect(judge(WORKSPACE, change('  - semver@6.3.1', own))).toEqual([missing(WORKSPACE, '  - semver@6.3.1')]);
  });
});

describe('a header that takes the entry of the kit', () => {
  const header = 'minimumReleaseAgeExclude:';

  test.each([
    ['packages:', '  - "."', [missing(WORKSPACE, '  - "."'), notInWorkspace('  - "."')]],
    ['trustPolicyExclude:', '  - semver@6.3.1', [missing(WORKSPACE, '  - semver@6.3.1')]],
    [
      'allowBuilds:',
      '  lefthook: false',
      [missing(WORKSPACE, '  lefthook: false'), notInWorkspace('  lefthook: false')],
    ],
  ])('check-kit-shared/AC-20: the header below %s is red', (key, entry, lines) => {
    // Below the entry of the kit instead of above it, the next key follows and nothing moves.
    expect(judge(WORKSPACE, added([header], entry))).toEqual([]);

    expect(judge(WORKSPACE, added([header], key))).toEqual(lines);
  });

  test('check-kit-shared/AC-20: the header between two keys, with an own entry, is green', () => {
    expect(judge(WORKSPACE, added([header, '  - own@1.0.0'], 'strictDepBuilds: true'))).toEqual([]);
  });
});

describe('an extra line in pnpm-workspace.yaml', () => {
  const TRUST = '  - semver@6.3.1';
  const ALLOW = 'allowBuilds:';
  const atEnd = (name: string) => [name, { bad: name, good: `# ${name}` }] as const;
  const inTrust = (bad: string, good = '  - own@1.2.3') => [bad.trim(), { bad, good, below: TRUST }] as const;
  const inAllow = (bad: string, good: string) => [bad.trim(), { bad, good, below: ALLOW }] as const;
  const cases: (readonly [string, { bad: string; good: string; below?: string; goodBelow?: string }])[] = [
    atEnd('overrides:'),
    atEnd('patchedDependencies:'),
    atEnd('dangerouslyAllowAllBuilds: true'),
    atEnd('---'),
    atEnd('...'),
    atEnd('<<: {a: true}'),
    inTrust('  - |'),
    inTrust('  - &a own@1.2.3'),
    [
      'minimumReleaseAgeExclude: [own@1.2.3]',
      { bad: 'minimumReleaseAgeExclude: [own@1.2.3]', good: 'minimumReleaseAgeExclude:\n  - own@1.2.3' },
    ],
    ['an entry in packages', { bad: '  - own@1.2.3', good: '  - own@1.2.3', below: '  - "."', goodBelow: TRUST }],
    inTrust('    - own@1.2.3'),
    inAllow('  "*": true', '  "x": true'),
    inTrust('  - "@own/*"', '  - "@own/x@1.2.3"'),
    inTrust('  - own'),
    inTrust('  - own@^1.2.3'),
    inAllow('  "@own/x"@1.2.3: true', '  "@own/x@1.2.3": true'),
    inAllow('  own: true#x', '  own: true #x'),
    inTrust('  - \'own@1.2.3"', "  - 'own@1.2.3'"),
    // Only the form is wrong here: a `*` and a `^` next to a version that fits.
    inAllow('  "@own/*": true', '  "@own/x": true'),
    inTrust('  - "@own/*@1.2.3"', '  - "@own/x@1.2.3"'),
    inTrust('  - own@1.2.3 || ^1.2.4', '  - own@1.2.3 || 1.2.4'),
  ];

  test.each(cases)('check-kit-shared/AC-21: %s is red with that line', (_name, { bad, good, below, goodBelow }) => {
    expect(judge(WORKSPACE, added([good], goodBelow ?? below))).toEqual([]);

    expect(judge(WORKSPACE, added([bad], below))).toEqual([notInWorkspace(bad)]);
  });
});

describe('the same entry twice in pnpm-workspace.yaml', () => {
  const inAllow = (...lines: string[]) => added(lines, 'allowBuilds:');
  const inTrust = (...lines: string[]) => added(lines, 'trustPolicyExclude:');
  const list = 'minimumReleaseAgeExclude:';

  test.each([
    ['a second lefthook', inAllow('  lefthook: true'), { good: inAllow('  other: true'), word: 'lefthook' }],
    [
      'a second lefthook in quotes',
      inAllow("  'lefthook': false"),
      { good: inAllow("  'x': false"), word: 'lefthook' },
    ],
    [
      'a second lefthook with a version',
      inAllow('  lefthook@2.3.3: true'),
      { good: inAllow('  other@2.3.3: true'), word: 'lefthook@2.3.3' },
    ],
    [
      'the kit’s semver in quotes',
      inTrust("  - 'semver@6.3.1'"),
      { good: inTrust("  - 'semver@5.7.2'"), word: 'semver@6.3.1' },
    ],
    [
      'an own entry twice, once quoted',
      inTrust('  - own@1.0.0', '  - "own@1.0.0"'),
      { good: inTrust('  - own@1.0.0', '  - "own@1.0.1"'), word: 'own@1.0.0' },
    ],
    [
      'a list twice',
      added([list, '  - a@1.0.0', list, '  - b@1.0.0']),
      { good: added([list, '  - a@1.0.0', '  - b@1.0.0']), word: 'minimumReleaseAgeExclude' },
    ],
  ])('check-kit-shared/AC-22: %s is red as standing there twice', (_name, bad, { good, word }) => {
    expect(judge(WORKSPACE, good)).toEqual([]);

    expect(judge(WORKSPACE, bad)).toEqual([twice(WORKSPACE, word)]);
  });
});

describe('a character that can start a line or hide', () => {
  const comment = (text: string, mark: string) => swapped(text, ' for ', ` for${mark}`);
  const inComment = (file: string, mark: string) =>
    file === OSV ? comment(fx.KIT_OSV, mark) : swapped(fx.KIT_WORKSPACE, 'Settings of', `Settings${mark}of`);
  const kitText = (file: string) => (file === OSV ? fx.KIT_OSV : fx.KIT_WORKSPACE);
  const forms = [
    ['a CRLF', '000D', (file: string) => kitText(file).replaceAll('\n', '\r\n')],
    ['a BOM', 'FEFF', (file: string) => `\u{feff}${kitText(file)}`],
    ['a comment with CR', '000D', (file: string) => inComment(file, '\r')],
    ['a tab', '0009', (file: string) => inComment(file, '\t')],
    ['U+0085', '0085', (file: string) => inComment(file, '\u{85}')],
    ['U+2028', '2028', (file: string) => inComment(file, '\u{2028}')],
    ['U+2029', '2029', (file: string) => inComment(file, '\u{2029}')],
    ['U+202E', '202E', (file: string) => inComment(file, '\u{202e}')],
  ] as const;

  test.each([WORKSPACE, OSV].flatMap((file) => forms.map(([name, hex, text]) => [file, name, { hex, text }] as const)))(
    'check-kit-shared/AC-23: in %s %s is red with the number of the character, and nothing else',
    (file, _name, { hex, text }) => {
      expect(judge(file, inComment(file, ' '))).toEqual([]);

      expect(judge(file, text(file))).toEqual([character(file, hex)]);
    },
  );
});

describe('a line with U+00A0, which is text', () => {
  const below = (line: string) => added([line], 'trustPolicy: no-downgrade');
  const atEnd = (line: string) => `${fx.KIT_OSV}${line}\n`;
  const marks = [
    ['only U+00A0', { bad: '\u{a0}', good: '  ', named: '\\u{a0}' }],
    ['U+00A0 before #', { bad: '\u{a0}# note', good: '  # note', named: '\\u{a0}# note' }],
  ] as const;

  test.each(marks)('check-kit-shared/AC-24: %s below trustPolicy is red as not allowed', (_name, mark) => {
    expect(judge(WORKSPACE, below(mark.good))).toEqual([]);

    expect(judge(WORKSPACE, below(mark.bad))).toEqual([notInWorkspace(mark.named)]);
  });

  test.each(marks)('check-kit-shared/AC-24: %s at the end of osv-scanner.toml is red', (_name, mark) => {
    expect(judge(OSV, atEnd(mark.good))).toEqual([]);

    expect(judge(OSV, atEnd(mark.bad))).toEqual([notInOsv(mark.named)]);
  });
});

describe('own blocks in osv-scanner.toml', () => {
  test.each([
    ['one', osvWith(`# why\n\n${block(OWN)}`)],
    ['two', osvWith(`# why\n${block(OWN)}`, `\n  # and why\n${block(SECOND)}\n`)],
  ])('check-kit-shared/AC-25: %s after those of the kit is green', (_name, text) => {
    expect(judge(OSV, text)).toEqual([]);
  });
});

describe('a line of the kit in osv-scanner.toml', () => {
  const change = (part: string, by: string) => swapped(fx.KIT_OSV, part, by);
  const reason = 'reason = "A reason of the kit."';
  const kitUntil = 'ignoreUntil = 2027-01-31T00:00:00Z';
  const kitId = idLine(fx.KIT_ADVISORY);

  test.each([
    ['a changed reason', change(reason, 'reason = "Ours."'), reason],
    ['a changed date', change(kitUntil, 'ignoreUntil = 2099-01-31T00:00:00Z'), kitUntil],
    ['a changed id', change(kitId, idLine(OWN)), kitId],
    ['a removed line', change(`${reason}\n`, ''), reason],
    ['a removed block', change(`\n${rows(HEAD, kitId, kitUntil, reason)}`, ''), HEAD],
    ['an own block before the kit’s', change(`\n\n${HEAD}\n`, `\n\n${block(OWN)}\n${HEAD}\n`), kitId],
  ])('check-kit-shared/AC-26: %s is red with the first kit line that is not in its place', (_name, text, line) => {
    expect(judge(OSV, osvWith(block(OWN)))).toEqual([]);

    expect(judge(OSV, text)).toEqual([missing(OSV, line)]);
  });
});

describe('a block of the app that does not fit', () => {
  const fourth = (line: string) => rows(HEAD, idLine(OWN), UNTIL, line);
  const noReason = rows(HEAD, idLine(OWN), UNTIL);

  test.each([
    ['without ignoreUntil', rows(HEAD, idLine(OWN), REASON), REASON],
    ['without reason, with a block after it', `${noReason}${block(SECOND)}`, HEAD],
    ['without reason at the end of the file', noReason, HEAD],
    ['with a comment behind a line', rows(HEAD, `${idLine(OWN)} # mine`, UNTIL, REASON), `${idLine(OWN)} # mine`],
    ['with a fifth line', `${block(OWN)}expires = "x"\n`, 'expires = "x"'],
    ['with an empty reason', fourth('reason = ""'), 'reason = ""'],
    ['with a reason of only spaces', fourth('reason = "  "'), 'reason = "  "'],
    ['with a """ text', fourth('reason = """Own reason."""'), 'reason = """Own reason."""'],
    ['with id = "*"', rows(HEAD, 'id = "*"', UNTIL, REASON), 'id = "*"'],
    [
      'with a date without time',
      rows(HEAD, idLine(OWN), 'ignoreUntil = 2027-01-31', REASON),
      'ignoreUntil = 2027-01-31',
    ],
    ['as [[PackageOverrides]]', rows('[[PackageOverrides]]', 'ignore = true'), '[[PackageOverrides]]'],
    ['and a second one that does not fit', rows(HEAD, 'id = "*"', UNTIL, REASON, 'more'), 'id = "*"'],
  ])('check-kit-shared/AC-27: a block %s is red with the first line that does not fit', (_name, bad, line) => {
    expect(judge(OSV, osvWith(block(OWN)))).toEqual([]);

    expect(judge(OSV, osvWith(bad))).toEqual([notInOsv(line)]);
  });
});

describe('the same advisory twice', () => {
  test.each([
    ['the id of the kit’s', osvWith(block(fx.KIT_ADVISORY)), fx.KIT_ADVISORY],
    ['the id of another own block', osvWith(block(OWN), block(OWN)), OWN],
  ])('check-kit-shared/AC-28: a block with %s is red as standing there twice', (_name, bad, id) => {
    expect(judge(OSV, osvWith(block(OWN), block(SECOND)))).toEqual([]);

    expect(judge(OSV, bad)).toEqual([twice(OSV, id)]);
  });
});

describe('an own required check', () => {
  const [first, ...rest] = fx.KIT_CHECKS;
  const reordered = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(reordered);
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(
      Object.entries(value)
        .reverse()
        .map(([key, one]) => [key, reordered(one)]),
    );
  };

  test.each([
    ['first', [own, ...fx.KIT_CHECKS]],
    ['in the middle', [first, own, ...rest]],
    ['last', [...fx.KIT_CHECKS, own]],
  ])(
    'check-kit-shared/AC-29: %s, with other spaces and order of keys, is green and fit for GitHub',
    (_name, checks) => {
      const text = JSON.stringify(reordered(fx.rulesetOf(checks)), null, 4);
      expect(rulesetProblems(JSON.parse(text))).toEqual([]);

      expect(judge(RULESET, text)).toEqual([]);
    },
  );
});

describe('a required check of the kit', () => {
  const without = (name: string) => fx.KIT_CHECKS.filter((check) => check.context !== name);
  const otherId = [...without('lint'), { context: 'lint', integration_id: 1 }];

  test.each([
    ['without lint', without('lint'), [checkGone('lint')]],
    ['without check:kit', without('check:kit'), [checkGone('check:kit')]],
    // Changed: the line of the kit that is missing, and the other one that is not allowed (preamble of the criteria).
    ['with another integration_id for lint', otherId, [checkGone('lint'), checkForm('lint')]],
  ])('check-kit-shared/AC-30: a ruleset %s is red with that check as missing', (_name, checks, lines) => {
    expect(judge(RULESET, rulesetWith(own))).toEqual([]);

    expect(judge(RULESET, fx.plain(fx.rulesetOf(checks)))).toEqual(lines);
  });

  test('check-kit-shared/AC-30: a renamed check of the kit is a valid own one, so only the missing line', () => {
    const renamed = [...without('lint'), fx.requiredCheck('lint-own')];
    expect(judge(RULESET, rulesetWith(fx.requiredCheck('lint-own')))).toEqual([]);

    expect(judge(RULESET, fx.plain(fx.rulesetOf(renamed)))).toEqual([checkGone('lint')]);
  });
});

describe('another part of the ruleset', () => {
  const kit = fx.plain(fx.rulesetOf());
  const actor = '[{ "actor_type": "RepositoryRole", "actor_id": 5 }]';
  const empty = '"bypass_actors": [],';
  const twice = (first: string, last: string) =>
    swapped(kit, empty, `"bypass_actors": ${first},\n  "bypass_actors": ${last},`);
  const secondRule = {
    type: 'required_status_checks',
    parameters: { strict_required_status_checks_policy: false, required_status_checks: [own] },
  };

  test.each([
    ['a bypass actor', swapped(kit, empty, `"bypass_actors": ${actor},`), kit],
    ['bypass_actors twice of which the last holds one', twice('[]', actor), twice(actor, '[]')],
    [
      'another strict_required_status_checks_policy',
      swapped(kit, '"strict_required_status_checks_policy": false', '"strict_required_status_checks_policy": true'),
      kit,
    ],
    [
      'a second rule of required checks',
      fx.plain({ ...fx.rulesetOf(), rules: [...fx.rulesetOf().rules, secondRule] }),
      rulesetWith(own),
    ],
  ])('check-kit-shared/AC-31: %s is red as another part of the ruleset', (_name, bad, good) => {
    expect(judge(RULESET, good)).toEqual([]);

    expect(judge(RULESET, bad)).toEqual([OTHER_PART]);
  });
});

describe('the form of an own required check', () => {
  test.each([
    ['without integration_id', { context: 'own-check' }, 'own-check'],
    ['with another integration_id', { context: 'own-check', integration_id: 1 }, 'own-check'],
    ['with a third key', { ...own, app_id: 1 }, 'own-check'],
    ['with an empty name', fx.requiredCheck(''), ''],
  ])('check-kit-shared/AC-32: a check %s is red with the line for its form', (_name, check, name) => {
    expect(judge(RULESET, rulesetWith(own))).toEqual([]);

    expect(judge(RULESET, rulesetWith(check))).toEqual([checkForm(name)]);
  });
});

describe('the same required check twice', () => {
  test.each([
    ['one of the kit', rulesetWith(fx.requiredCheck('lint')), 'lint'],
    ['another own one', rulesetWith(own, own), 'own-check'],
  ])('check-kit-shared/AC-33: an own check with the name of %s is red', (_name, bad, name) => {
    expect(judge(RULESET, rulesetWith(own))).toEqual([]);

    expect(judge(RULESET, bad)).toEqual([twice(RULESET, name)]);
  });
});

/** One red and one green case per shared list file, to prove that check-kit.mjs asks the rules. */
describe('the lists through check-kit.mjs', () => {
  const check = (file: string, text: string) => fx.judged({ ...fx.birth(), [file]: text });
  const changedReason = fx.KIT_OSV.replace('A reason of the kit.', 'Ours.');

  test.each([
    [
      'AC-19: a changed line of pnpm-workspace.yaml',
      {
        file: WORKSPACE,
        text: fx.KIT_WORKSPACE.replace('strictDepBuilds: true', 'strictDepBuilds: false'),
        lines: [missing(WORKSPACE, 'strictDepBuilds: true'), notInWorkspace('strictDepBuilds: false')],
      },
    ],
    [
      'AC-26: a changed line of osv-scanner.toml',
      { file: OSV, text: changedReason, lines: [missing(OSV, 'reason = "A reason of the kit."')] },
    ],
    [
      'AC-30: a missing check in ruleset.json',
      { file: RULESET, text: fx.plain(fx.rulesetOf(fx.KIT_CHECKS.slice(1))), lines: [checkGone('lint')] },
    ],
  ])('check-kit-shared/%s is red in the whole check', (_name, { file, text, lines }) => {
    expect(check(file, text)).toEqual(fx.red(lines));
  });

  test.each([
    ['AC-18: an own entry in pnpm-workspace.yaml', WORKSPACE, added(['  - own@1.0.0'], 'trustPolicyExclude:')],
    ['AC-25: an own block in osv-scanner.toml', OSV, osvWith(block(OWN))],
    ['AC-29: an own check in ruleset.json', RULESET, rulesetWith(own)],
  ])('check-kit-shared/%s is green in the whole check', (_name, file, text) => {
    expect(check(file, text)).toEqual(fx.green());
  });
});

/** The app's own entries, on top of any text of the kit. */
const withApp = {
  'package.json': (kit: string): string => {
    const shape = z.looseObject({
      scripts: z.record(z.string(), z.string()),
      dependencies: z.record(z.string(), z.string()),
    });
    const value = shape.parse(JSON.parse(kit));
    const scripts = { ...value.scripts, 'own:job': 'node own.mjs' };
    return fx.plain({ ...value, scripts, dependencies: { ...value.dependencies, '@own/thing': '^1.0.0' } });
  },
  [WORKSPACE]: (kit: string): string => swapped(kit, '  - semver@6.3.1\n', '  - semver@6.3.1\n  - own@1.0.0\n'),
  [OSV]: (kit: string): string => `${kit}\n${block(OWN)}`,
  [RULESET]: (kit: string): string => {
    const rule = z.looseObject({
      type: z.string(),
      parameters: z.looseObject({ required_status_checks: z.array(z.unknown()).optional() }).optional(),
    });
    const value = z.looseObject({ rules: z.array(rule) }).parse(JSON.parse(kit));
    const rules = value.rules.map((one) => {
      const checks = one.parameters?.required_status_checks;
      if (checks === undefined) return one;
      return { ...one, parameters: { ...one.parameters, required_status_checks: [...checks, own] } };
    });
    return fx.plain({ ...value, rules });
  },
};

describe('an update to a release that changes a value in each shared file', () => {
  const ownOn = (texts: Readonly<Record<string, string>>) =>
    Object.fromEntries(SHARED.map((file) => [file, withApp[file](texts[file] ?? '')]));
  const oldKit = () => Object.fromEntries(SHARED.map((file) => [file, fx.textOf(fx.birth()[file])]));
  const main = () => ({ ...fx.birth(), ...ownOn(oldKit()) });
  const updated = (kept: Readonly<Record<string, string>> = {}) =>
    fx.judged(
      { ...fx.update(main(), fx.releases().r060, fx.releases().changedShared), ...ownOn(fx.NEWER_SHARED), ...kept },
      main(),
    );
  const NEW_AGE = 'minimumReleaseAge: 20160';

  test('check-kit-shared/AC-37: with the entries of the app kept it is green', () => {
    expect(updated()).toEqual(fx.green('template-v0.12.0'));
  });

  test.each([
    ['package.json', ['package.json: zod is older than 4.7.0 of the kit']],
    [WORKSPACE, [missing(WORKSPACE, NEW_AGE), notInWorkspace('minimumReleaseAge: 10080')]],
    [OSV, [missing(OSV, 'reason = "A newer reason of the kit."')]],
    [RULESET, [checkGone('check:new')]],
  ] as const)(
    'check-kit-shared/AC-37: with the old value kept in %s it is red with the line for a newer tag',
    (file, lines) => {
      expect(updated()).toEqual(fx.green('template-v0.12.0'));

      expect(updated({ [file]: ownOn(oldKit())[file] ?? '' })).toEqual(fx.red(lines, 'template-v0.12.0'));
    },
  );
});

const UNFINISHED =
  'the check could not finish, so nothing is proven. Run it again. Still red: see docs/landing-boundary.md, "When check:kit is broken on main".';

/** The verdict on an app that is on this release and changes nothing. */
const unchanged = (name: keyof fx.Releases) => {
  const tree = fx.releaseTree(fx.releases()[name]);
  return fx.judged(tree, tree);
};

describe('a release that the check has no rule for', () => {
  test.each([
    ['a shared file named in appMayAdd', 'unknownShared'],
    ['a shared file that is only of class merged', 'unlistedShared'],
    ['a list of package.json in appMayAdd', 'unknownList'],
    ['a list of pnpm-workspace.yaml in appMayAdd', 'unknownWorkspaceList'],
  ] as const)('check-kit-shared/AC-38: %s without a rule is exit 1 as could not finish', (_name, release) => {
    expect(fx.judged(fx.birth())).toEqual(fx.green());

    expect(unchanged(release)).toEqual(fx.refusal(UNFINISHED));
  });
});

const ownScript = fx.plain({ ...fx.KIT_PACKAGE, scripts: { ...fx.KIT_PACKAGE.scripts, 'own:job': 'node own.mjs' } });
const SCRIPTS_CLOSED =
  'package.json: scripts is not as the kit has it. An app changes only its name, version, description, author, contributors, license, homepage, repository, bugs, keywords, funding, scripts and packages.';

describe('a release whose appMayAdd misses a list', () => {
  const ownPackage = (where: 'dependencies' | 'devDependencies') =>
    fx.plain({ ...fx.KIT_PACKAGE, [where]: { ...fx.KIT_PACKAGE[where], '@own/thing': '^1.0.0' } });
  const closed = (key: string) => SCRIPTS_CLOSED.replace('scripts is not', `${key} is not`);

  test.each([
    ['scripts', { file: 'package.json', text: ownScript, lines: [SCRIPTS_CLOSED] }],
    ['dependencies', { file: 'package.json', text: ownPackage('dependencies'), lines: [closed('dependencies')] }],
    [
      'devDependencies',
      { file: 'package.json', text: ownPackage('devDependencies'), lines: [closed('devDependencies')] },
    ],
    [
      'allowBuilds',
      {
        file: WORKSPACE,
        text: added(['  esbuild: true'], 'allowBuilds:'),
        lines: [notInWorkspace('  esbuild: true')],
      },
    ],
    [
      'trustPolicyExclude',
      {
        file: WORKSPACE,
        text: added(['  - own@1.0.0'], 'trustPolicyExclude:'),
        lines: [notInWorkspace('  - own@1.0.0')],
      },
    ],
    [
      'minimumReleaseAgeExclude',
      {
        file: WORKSPACE,
        text: added(['minimumReleaseAgeExclude:', '  - own@1.0.0']),
        lines: [notInWorkspace('minimumReleaseAgeExclude:'), notInWorkspace('  - own@1.0.0')],
      },
    ],
    ['IgnoredVulns', { file: OSV, text: osvWith(block(OWN)), lines: [notInOsv(HEAD)] }],
    ['required_status_checks', { file: RULESET, text: rulesetWith(own), lines: [OTHER_PART] }],
  ])('check-kit-shared/AC-48: without %s an own entry in that list is red', (list, { file, text, lines }) => {
    const fewer = fx.releaseMayAdd(fx.mayAddWithout(file, list));
    expect(judge(file, text)).toEqual([]);
    expect(fx.mergedOn({}, fewer)).toEqual([]);

    expect(fx.mergedOn({ [file]: text }, fewer)).toEqual(lines);
  });

  test.each([
    ['package.json', 'noOwnScripts', { text: ownScript, lines: [SCRIPTS_CLOSED] }],
    [
      WORKSPACE,
      'noOwnTrust',
      { text: added(['  - own@1.0.0'], 'trustPolicyExclude:'), lines: [notInWorkspace('  - own@1.0.0')] },
    ],
    [OSV, 'noOwnAdvisory', { text: osvWith(block(OWN)), lines: [notInOsv(HEAD)] }],
    [RULESET, 'noOwnCheck', { text: rulesetWith(own), lines: [OTHER_PART] }],
  ] as const)(
    'check-kit-shared/AC-48: the whole check takes the lists of %s from the release it fetches',
    (file, name, { text, lines }) => {
      const release = fx.releases()[name];
      const tree = fx.releaseTree(release);
      expect(fx.judged({ ...fx.birth(), [file]: text })).toEqual(fx.green());
      expect(unchanged(name)).toEqual(fx.green(release.tag));

      expect(fx.judged({ ...tree, [file]: text }, tree)).toEqual(fx.redOn(release.tag, lines));
    },
  );
});

describe('a release from which the tied scripts cannot be read', () => {
  test.each([
    ['without lefthook.yml', 'noHooks'],
    ['with a ruleset without a required check', 'noChecks'],
    ['with a ruleset without a rule of required checks', 'noRuleOfChecks'],
    ['with a ruleset with two rules of required checks', 'twoRulesOfChecks'],
  ] as const)('check-kit-shared/AC-49: a release %s is exit 1 as could not finish', (_name, release) => {
    // One rule with one check is enough.
    expect(unchanged('oneCheck')).toEqual(fx.green('template-v0.12.9'));

    expect(unchanged(release)).toEqual(fx.refusal(UNFINISHED));
  });
});
