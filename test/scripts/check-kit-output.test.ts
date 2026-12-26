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
