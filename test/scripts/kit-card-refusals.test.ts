import { existsSync, mkdirSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { assemble, AssembleError } from '../../scripts/kit/starter-assemble.mjs';
import * as fx from './kit-card-fixture.ts';

// Spec app-knows-its-kit, "Edge cases": what the assembly refuses, and what a card in the target keeps.

afterEach(fx.cleanup);

const { CARD, CLASSES_FILE, TAG, COMMIT } = fx;
const OLDER = '{ "tag": "template-v0.0.1" }\n';

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

function expectRefusal(error: unknown, message: string): void {
  expect(error).toBeInstanceOf(AssembleError);
  expect(error).toHaveProperty('message', message);
}

interface Assembler {
  readonly assemble: (target: string, options: { repo: string; trial: true }) => unknown;
  readonly AssembleError: new (message: string) => Error;
}

function isAssembler(value: unknown): value is Assembler {
  return typeof value === 'object' && value !== null && 'assemble' in value && 'AssembleError' in value;
}

const EXCLUDE = 'a release and a trial exclude each other: give --tag with --commit, or --trial';
const NONE =
  'no release named: give --tag template-v<x.y.z> with --commit <40-character SHA>, or --trial for a test or a trial';
const badTag = (tag: string): string => `"${tag}" is not a release tag (template-v<x.y.z>)`;
const badCommit = (commit: string): string => `"${commit}" is not a commit SHA of 40 characters`;
const SHORT = 'a'.repeat(39);
const CAPITALS = 'A'.repeat(40);

describe('who names the release', () => {
  test.each([
    ['no tag and no trial', {}, NONE],
    ['only a commit', { commit: COMMIT }, NONE],
    ['only a short commit', { commit: SHORT }, NONE],
    ['a tag of another form without a commit', { tag: '0.6.0' }, badTag('0.6.0')],
    ['a tag without a commit', { tag: TAG }, '--tag needs --commit: the kit commit of that tag'],
    ['a tag with trial', { tag: TAG, trial: true }, EXCLUDE],
    ['the tag 0.6.0', { tag: '0.6.0', commit: COMMIT }, badTag('0.6.0')],
    ['the tag template-v0.6', { tag: 'template-v0.6', commit: COMMIT }, badTag('template-v0.6')],
    ['the tag template-v00.6.0', { tag: 'template-v00.6.0', commit: COMMIT }, badTag('template-v00.6.0')],
    ['the tag template-v0.6.0-rc1', { tag: 'template-v0.6.0-rc1', commit: COMMIT }, badTag('template-v0.6.0-rc1')],
    ['an empty tag', { tag: '', commit: COMMIT }, badTag('')],
    ['a tag with a short commit', { tag: TAG, commit: SHORT }, badCommit(SHORT)],
    ['a tag with a commit in capitals', { tag: TAG, commit: CAPITALS }, badCommit(CAPITALS)],
    ['a tag with the commit HEAD', { tag: TAG, commit: 'HEAD' }, badCommit('HEAD')],
    ['a trial with a short commit', { trial: true, commit: SHORT }, badCommit(SHORT)],
    ['a trial with a commit in capitals', { trial: true, commit: CAPITALS }, badCommit(CAPITALS)],
    ['a trial with the commit HEAD', { trial: true, commit: 'HEAD' }, badCommit('HEAD')],
  ])('app-knows-its-kit/AC-7: %s is refused before a file is written', (_name, named, message) => {
    const repo = fx.goldenRepo();
    const target = path.join(fx.tmp(), 'out');

    const error = thrownBy(() => assemble(target, { repo, ...named }));

    expectRefusal(error, message);
    expect(readdirSync(path.dirname(target))).not.toContain('out');
  });

  test('app-knows-its-kit/AC-8: the command line without --tag and --trial exits 1 with its line and writes nothing', () => {
    const target = path.join(fx.tmp(), 'out');

    const result = fx.commandLine(fx.commandRepo(), [target]);

    expect(result.status).toBe(1);
    expect(result.stderr).toBe(`starter-assemble: ${NONE}\n`);
    expect(existsSync(target)).toBe(false);
  });

  test('app-knows-its-kit/AC-8: the command line with --tag and --commit exits 0 with a card that names both', () => {
    const target = path.join(fx.tmp(), 'out');

    const result = fx.commandLine(fx.commandRepo(), [target, '--tag', TAG, '--commit', COMMIT]);

    expect(result.status, result.stderr).toBe(0);
    expect(fx.field(target, CARD, 'tag')).toBe(TAG);
    expect(fx.field(target, CARD, 'commit')).toBe(COMMIT);
  });
});

// The assembler reads the name beside its own code, so each case runs a copy of it with another gates.json.
describe('an assembler that does not know the name of the kit', () => {
  const NAMELESS =
    '.claude/gates.json: "template.repository" must be a non-empty text, so the card cannot name the kit';
  const CASES: [string, string | undefined][] = [
    ['no gates.json', undefined],
    ['a gates.json that is no JSON', '{'],
    ['a gates.json without template', '{}\n'],
    ['a template without repository', '{ "template": {} }\n'],
    ['an empty repository', '{ "template": { "repository": "" } }\n'],
    ['a repository that is no text', '{ "template": { "repository": 7 } }\n'],
  ];

  function namelessRepo(gates: string | undefined): string {
    const repo = fx.commandRepo();
    if (gates === undefined) rmSync(path.join(repo, '.claude/gates.json'));
    else fx.put(repo, '.claude/gates.json', gates);
    return repo;
  }

  test.each(CASES)('check-kit/AC-35: assemble() refuses %s before it makes the target', async (_name, gates) => {
    const repo = namelessRepo(gates);
    const target = path.join(fx.tmp(), 'out');
    const module = pathToFileURL(path.join(repo, 'scripts/kit/starter-assemble.mjs')).href;
    const copy: unknown = await import(/* @vite-ignore */ module);
    if (!isAssembler(copy)) throw new Error('the copy is no assembler');

    const error = thrownBy(() => copy.assemble(target, { repo, trial: true }));

    expect(error).toBeInstanceOf(copy.AssembleError);
    expect(error).toHaveProperty('message', NAMELESS);
    expect(readdirSync(path.dirname(target))).not.toContain('out');
  });

  test.each(CASES)('check-kit/AC-35: the command line refuses %s with exit 1 and no target', (_name, gates) => {
    const target = path.join(fx.tmp(), 'out');

    const result = fx.commandLine(namelessRepo(gates), [target, '--trial']);

    expect(result.stderr).toBe(`starter-assemble: ${NAMELESS}\n`);
    expect(result.status).toBe(1);
    expect(readdirSync(path.dirname(target))).not.toContain('out');
  });
});

describe('a source on a file that the assembly writes', () => {
  test.each([
    ['a manifest file', CARD],
    ['a manifest file', CLASSES_FILE],
    ['an overlay', CARD],
    ['an overlay', CLASSES_FILE],
  ])('app-knows-its-kit/AC-13: %s on %s stops the assembly and writes nothing', (kind, rel) => {
    const repo = fx.goldenRepo();
    if (kind === 'an overlay') fx.put(repo, `starter/${rel}`, '{}\n');
    else {
      fx.put(repo, rel, '{}\n');
      // Listed only: the card has no class, and classes.json already has one.
      fx.put(repo, '.kit/starter.json', fx.manifest([], [], [rel]));
    }
    const target = path.join(fx.tmp(), 'out');

    const error = thrownBy(() => assemble(target, { repo, trial: true }));

    expectRefusal(error, `${rel} is written by the assembly: take it out of .kit/starter.json or starter/`);
    expect(readdirSync(path.dirname(target))).not.toContain('out');
  });
});

describe('a card in the target', () => {
  test('app-knows-its-kit/AC-21: with --force a symlink as card is refused and nothing is written, also behind it', () => {
    const outside = fx.tmp();
    fx.put(outside, 'card.json', OLDER);
    const target = fx.tmp();
    mkdirSync(path.join(target, '.kit'));
    symlinkSync(path.join(outside, 'card.json'), path.join(target, CARD));
    const repo = fx.goldenRepo();

    const error = thrownBy(() => assemble(target, { repo, trial: true, force: true }));

    expectRefusal(error, '.kit/owned.json is a symlink');
    expect(fx.read(outside, 'card.json')).toBe(OLDER);
    expect(fx.listFiles(target)).toEqual([CARD]);
  });

  test('app-knows-its-kit/AC-21: with --force a directory as card is refused and nothing is written', () => {
    const target = fx.tmp();
    mkdirSync(path.join(target, CARD), { recursive: true });
    const repo = fx.goldenRepo();

    const error = thrownBy(() => assemble(target, { repo, trial: true, force: true }));

    expectRefusal(error, '.kit/owned.json exists in the target as a directory');
    expect(fx.listFiles(target)).toEqual([]);
  });

  test('app-knows-its-kit/AC-27: a refused assembly leaves the older card as it was', () => {
    const target = fx.tmp();
    fx.put(target, CARD, OLDER);
    symlinkSync(fx.tmp(), path.join(target, 'docs'));
    const repo = fx.goldenRepo();
    fx.put(repo, 'docs/a.md', 'a\n');
    fx.put(repo, '.kit/starter.json', fx.manifest(['docs/a.md']));
    const run = (): unknown => assemble(target, { repo, trial: true, force: true });

    const error = thrownBy(run);

    expectRefusal(error, 'docs is a symlink');
    expect(fx.read(target, CARD)).toBe(OLDER);
    // Without the link the same call does replace it, so it was the refusal that kept it.
    rmSync(path.join(target, 'docs'));
    run();
    expect(fx.field(target, CARD, 'tag')).toBeNull();
  });
});

/** Manifest files `a.txt` and `b` with the overlay `starter/b/c.txt`: `b` cannot be both a file and a directory. */
function breakingRepo(): string {
  const repo = fx.tmp();
  fx.put(repo, '.kit/starter.json', JSON.stringify({ files: ['a.txt', 'b'], classes: { kit: ['**'] } }));
  fx.put(repo, 'a.txt', 'a');
  fx.put(repo, 'b', 'b');
  fx.put(repo, 'starter/b/c.txt', 'c');
  return repo;
}

/** Assembles the repository without its overlay into `target`, then with it: the second call breaks off. */
function breakOff(target: string, force: boolean): { card: string | undefined; error: unknown } {
  const repo = breakingRepo();
  const whole = breakingRepo();
  rmSync(path.join(whole, 'starter'), { recursive: true });
  const control = path.join(fx.tmp(), 'out');
  assemble(control, { repo: whole, trial: true });
  const error = thrownBy(() => assemble(target, { repo, trial: true, force }));
  return { card: fx.read(control, CARD), error };
}

describe('an assembly that breaks off', () => {
  test('app-knows-its-kit/AC-23: a fresh target keeps the first file and gets no card', () => {
    const target = path.join(fx.tmp(), 'out');

    const { card, error } = breakOff(target, false);

    // The same source gives a card when the assembly is whole.
    expect(card).toBeDefined();
    expect(error).toHaveProperty('code', 'EEXIST');
    expect(fx.read(target, 'a.txt')).toBe('a');
    expect(existsSync(path.join(target, CARD))).toBe(false);
  });

  test('app-knows-its-kit/AC-24: with --force the older card is gone when the assembly breaks off', () => {
    const target = fx.tmp();
    fx.put(target, CARD, OLDER);

    const { error } = breakOff(target, true);

    expect(error).toHaveProperty('code', 'EEXIST');
    expect(fx.read(target, 'a.txt')).toBe('a');
    expect(existsSync(path.join(target, CARD))).toBe(false);
  });
});
