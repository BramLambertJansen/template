import { afterAll, describe, expect, test, vi } from 'vitest';
import * as fx from './check-kit-fixture.ts';

// Spec check-kit, "Output": paths come from the PR and are never printed raw; the annotation is cut at 20 files.

vi.setConfig({ testTimeout: 60_000 });
afterAll(fx.removeApps);

const extra = (name: string) => `${name}: is not from the kit, and src/core/ holds only kit files`;
const ANNOTATION = '::error title=check%3Akit::';

describe('paths from the PR', () => {
  test('check-kit/AC-31: each odd path is one escaped line and only the annotation starts with ::', () => {
    const long = `src/core/${'h'.repeat(150)}/${'i'.repeat(150)}`;
    const names = ['src/core/a\n::error::b', 'src/core/##[error]c', 'src/core/d\u001be', 'src/core/f%0Ag', long];
    const app = fx.newApp({ ...fx.birth(), ...Object.fromEntries(names.map((name) => [name, 'own\n'])) });

    const result = fx.run(app);

    // In the order of `.sort()` of the raw paths.
    const shown = [
      'src/core/#\\u{23}[error]c',
      'src/core/a\\u{a}::error::b',
      'src/core/d\\u{1b}e',
      'src/core/f%0Ag',
      `${long.slice(0, 200)}…`,
    ];
    expect(fx.outcome(result.status, result.output)).toEqual(fx.red(shown.map(extra)));
    const commands = result.output.split(/[\r\n]+/).filter((line) => line.startsWith('::'));
    expect(commands).toHaveLength(1);
    expect(commands[0]?.startsWith(ANNOTATION)).toBe(true);
    // The percent sign of a path is escaped in the annotation, so the runner does not read a newline there.
    expect(commands[0]).toContain('src/core/f%250Ag');
    expect(result.output).not.toContain('##[');
    expect(result.output).not.toContain('\u001b');
  });

  test('check-kit/AC-41: of 25 edited files the log names 25 and the annotation 20 and the rest as a number', () => {
    const files = Array.from({ length: 25 }, (_, at) => fx.manyFile(at + 1));
    const app = fx.newApp({ ...fx.birth(), ...Object.fromEntries(files.map((name) => [name, 'edited\n'])) });
    const all = files.map((name) => `- ${name}: edited`);

    const result = fx.checked(app);

    expect(result.status).toBe(1);
    expect(result.log.filter((line) => line.startsWith('- '))).toEqual(all);
    expect(result.log[0]).toBe('check:kit: 25 differences from kit release template-v0.6.0');
    const [annotation, ...more] = result.annotations;
    expect(more).toEqual([]);
    expect(annotation?.command).toBe(ANNOTATION);
    expect(annotation?.lines.filter((line) => line.includes('docs/many/'))).toEqual(all.slice(0, 20));
    expect(annotation?.lines.filter((line) => line.endsWith('and 5 more, see the log'))).toHaveLength(1);
  });
});

/** A text of the PR that the log may not print raw, and how check-kit, "Output" writes it. */
const ODD = [
  ['a newline with ::error::', 'a\n::error::b', 'a\\u{a}::error::b'],
  ['##[error]', '##[error]c', '#\\u{23}[error]c'],
  ['an escape character', 'd\u001be', 'd\\u{1b}e'],
  ['%0A', 'f%0Ag', 'f%0Ag'],
  ['300 characters', 'h'.repeat(300), `${'h'.repeat(200)}…`],
] as const;

/** One run on an app with this shared file: the outcome, and that nothing raw reaches the runner. */
function judgeShared(file: string, text: string) {
  const result = fx.run(fx.newApp({ ...fx.birth(), [file]: text }));
  const commands = result.output.split(/[\r\n]+/).filter((line) => line.startsWith('::'));
  expect(commands).toHaveLength(1);
  expect(result.output).not.toContain('##[');
  expect(result.output).not.toContain('\u001b');
  return fx.outcome(result.status, result.output);
}

describe('text of the shared files in the PR', () => {
  test.each(ODD)('check-kit-shared/AC-44: a key of package.json with %s is one escaped line', (_name, odd, shown) => {
    const text = fx.plain({ ...fx.KIT_PACKAGE, [odd]: true });

    expect(judgeShared('package.json', text)).toEqual(
      fx.red([
        `package.json: ${shown} is not as the kit has it. An app changes only its name, version, description, author, contributors, license, homepage, repository, bugs, keywords, funding, scripts and packages.`,
      ]),
    );
  });

  // The names of own scripts and packages are free, so they give no line at all: they must not turn into one.
  test.each(ODD)('check-kit-shared/AC-44: an own script and package with %s stay green', (_name, odd) => {
    const scripts = { ...fx.KIT_PACKAGE.scripts, [odd]: 'echo own' };
    const devDependencies = { ...fx.KIT_PACKAGE.devDependencies, [odd]: '1.0.0' };
    const text = fx.plain({ ...fx.KIT_PACKAGE, scripts, devDependencies });

    expect(judgeShared('package.json', text)).toEqual(fx.green());
  });

  const notAllowed = (line: string) =>
    `pnpm-workspace.yaml: not allowed: ${line}. An app adds only entries to allowBuilds, trustPolicyExclude and minimumReleaseAgeExclude, each with an exact version (allowBuilds also without).`;
  const lines: Readonly<Record<string, readonly string[]>> = {
    'a newline with ::error::': [notAllowed('x a'), notAllowed('::error::b')],
    // An escape character is a character that hides: it ends the judgment of the file.
    'an escape character': [
      'pnpm-workspace.yaml: holds the character U+001B, which can start a new line or hide. Use plain spaces and newlines.',
    ],
  };

  test.each(ODD)('check-kit-shared/AC-44: a line of pnpm-workspace.yaml with %s is escaped', (name, odd, shown) => {
    // Behind `x `, or a line that starts with `#` would be a comment.
    const text = `${fx.KIT_WORKSPACE}x ${odd}\n`;
    const cut = name === '300 characters' ? `x ${'h'.repeat(198)}…` : `x ${shown}`;

    expect(judgeShared('pnpm-workspace.yaml', text)).toEqual(fx.red(lines[name] ?? [notAllowed(cut)]));
  });

  test.each(ODD)('check-kit-shared/AC-44: the name of an own check with %s is escaped', (_name, odd, shown) => {
    const check = { ...fx.requiredCheck(odd), app_id: 1 };
    const text = fx.plain(fx.rulesetOf([...fx.KIT_CHECKS, check]));

    expect(judgeShared('.github/ruleset.json', text)).toEqual(
      fx.red([
        `.github/ruleset.json: an own required check has a context and integration_id 15368, nothing else: ${shown}`,
      ]),
    );
  });
});

describe('text of the card in the PR', () => {
  test('check-kit/AC-31: odd keys and paths of the card in the PR are escaped, one line each', () => {
    const card = fx.parseCard(fx.textOf(fx.birth()[fx.CARD]));
    const value = `sha256:${'0'.repeat(64)}`;
    const keys = ['a\n::error::key', '##[error]key', 'd\u001bkey'];
    const paths = ['docs/a\n::error::path', 'docs/##[error]path', 'docs/d\u001bpath'];
    const kitFiles = { ...card.kitFiles, ...Object.fromEntries(paths.map((name) => [name, value])) };
    const odd = { ...card, kitFiles, ...Object.fromEntries(keys.map((key) => [key, value])) };
    const app = fx.newApp({ ...fx.birth(), [fx.CARD]: fx.cardJson(odd) });

    const result = fx.run(app);

    const shownKeys = ['a\\u{a}::error::key', '#\\u{23}[error]key', 'd\\u{1b}key'];
    const shownPaths = ['docs/a\\u{a}::error::path', 'docs/#\\u{23}[error]path', 'docs/d\\u{1b}path'];
    expect(fx.outcome(result.status, result.output)).toEqual(
      fx.red([
        ...shownKeys.map((key) => `${fx.CARD}: ${key} does not belong there`),
        ...shownPaths.map((name) => `${fx.CARD}: kitFiles is wrong for ${name}`),
      ]),
    );
    const commands = result.output.split(/[\r\n]+/).filter((line) => line.startsWith('::'));
    expect(commands).toHaveLength(1);
    expect(commands[0]?.startsWith(ANNOTATION)).toBe(true);
    expect(result.output).not.toContain('##[');
    expect(result.output).not.toContain('\u001b');
  });
});
