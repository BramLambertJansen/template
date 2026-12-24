// Spec starter-release (ADR 0130), "Commit and PR": the commit and the PR text hold only the texts of the spec.
import { afterAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { prText } from '../../scripts/kit/starter-release.mjs';
import { git } from '../support/github-route-fixture.ts';
import {
  BRANCH,
  ghWrites,
  newKit,
  PR_LINE,
  printed,
  release,
  removeKits,
  revision,
  TAG,
} from './starter-release-kit.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
afterAll(removeKits);

test('starter-release/AC-17: the commit and the PR text hold only the texts of the spec', () => {
  const kit = newKit();
  const sha = revision(kit.kit, TAG);
  const main = revision(kit.starter, 'refs/heads/main');
  expect(release(kit, [TAG])).toStrictEqual(printed(PR_LINE));

  const date = git(kit.kit, ['show', '-s', '--format=%cI', sha]);
  const who = `kit release <kit-release@example.invalid> ${date}`;
  const pushed = `refs/heads/${BRANCH}`;
  expect(git(kit.starter, ['log', '-1', '--format=%an <%ae> %aI|%cn <%ce> %cI|%B', pushed])).toBe(
    `${who}|${who}|chore: release ${TAG}`,
  );

  const status = git(kit.starter, ['diff', '--no-renames', '--name-status', main, pushed]).split('\n');
  const paths = (letter: string) => status.filter((line) => line.startsWith(letter)).map((line) => line.slice(2));
  const [added, changed, deleted] = [paths('A'), paths('M'), paths('D')];
  const sent = z.looseObject({ body: z.string() }).parse(JSON.parse(ghWrites(kit)[0]?.input ?? 'null'));
  expect(sent.body)
    .toBe(`Assembled from BramLambertJansen/template ${TAG} (commit ${sha}). It replaces the whole content. Nobody edits this repository by hand: a repair goes into the kit.

## After landing

1. The owner squashes and merges when the checks are green.
2. The main session runs \`pnpm starter:release ${TAG}\` again in the kit. It compares the landed commit with the assembly and only when they are equal gives the link that puts the tag \`${TAG}\` on it.

## Files

${String(added.length)} added, ${String(changed.length)} changed, ${String(deleted.length)} deleted.

Added:
\`\`\`
${added.join('\n')}
\`\`\`

Deleted:
\`\`\`
${deleted.join('\n')}
\`\`\`

## Release notes

\`\`\`
## [0.5.0] - 2026-12-10

### Added

- Change of 0.5.0.
\`\`\`
`);
});

/** The lines of a markdown text that stand outside every fence, and whether every fence is closed. */
function outside(text: string): { lines: string[]; closed: boolean } {
  let fence = '';
  const lines = text.split('\n').filter((line) => {
    const ticks = /^`{3,}/.exec(line)?.[0] ?? '';
    if (fence === '') {
      fence = ticks;
      return ticks === '';
    }
    if (ticks.length >= fence.length && line === ticks) fence = '';
    return false;
  });
  return { lines, closed: fence === '' };
}

describe('a long release', () => {
  const note = 'A change for #12, Closes #12, by @name, with ```` in it.';
  const notes = `## [0.5.0] - 2026-12-10\n\n${`- ${note}\n`.repeat(1700)}`;
  const added = Array.from({ length: 1000 }, (_, number) => `src/added-${String(number)}.ts`);
  const empty = { tag: TAG, sha: 'a'.repeat(40), added: [], changed: [], deleted: [], notes: 'none yet' };

  test('starter-release/AC-18: stays under the limit with every note and path inside a closed fence', () => {
    expect(notes.length).toBeGreaterThan(100_000);
    const text = prText({ ...empty, added, deleted: added, notes });

    expect(text.length).toBeLessThanOrEqual(60_000);
    // Only as much is cut as the limit asks.
    expect(text.length).toBeGreaterThan(59_000);
    const { lines, closed } = outside(text);
    expect(closed).toBe(true);
    expect(lines.filter((line) => /#12|@name|src\/added/.test(line))).toStrictEqual([]);
    expect(text.match(/^and 900 more$/gm)).toHaveLength(2);
    expect(text).toContain(`\n- ${note}\n\`\`\`\`\`\nCut here; the whole text is in .kit/release-notes.md.\n`);
  });

  test('starter-release/AC-18: an empty list reads none, and short notes are not cut', () => {
    const text = prText(empty);
    expect(text).toContain('Added:\nnone\n\nDeleted:\nnone\n');
    expect(text).not.toContain('Cut here');
  });
});
