// Spec starter-release, "Integration": the URL of the starter follows the form of `origin`.
import { afterAll, describe, expect, test, vi } from 'vitest';
import { git } from '../support/github-route-fixture.ts';
import { starterUrl } from '../../scripts/kit/starter-release.mjs';
import {
  BRANCH,
  gitCalls,
  KIT,
  newKit,
  PR_LINE,
  printed,
  pushes,
  release,
  removeKits,
  revision,
  STARTER,
  TAG,
} from './starter-release-kit.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
afterAll(removeKits);

const FORMS = [
  [`https://github.com/${KIT}`, `https://github.com/${STARTER}`],
  [`https://github.com/${KIT}.git`, `https://github.com/${STARTER}.git`],
  [`https://x-access-token@github.com/${KIT}`, `https://x-access-token@github.com/${STARTER}`],
  [`https://someone@github.com/${KIT}.git`, `https://someone@github.com/${STARTER}.git`],
  [`https://github.com/${KIT}.git?ref=x#part`, `https://github.com/${STARTER}.git`],
  [`ssh://git@github.com/${KIT}`, `ssh://git@github.com/${STARTER}`],
  [`ssh://git@github.com/${KIT}.git`, `ssh://git@github.com/${STARTER}.git`],
  [`git@github.com:${KIT}`, `git@github.com:${STARTER}`],
  [`git@github.com:${KIT}.git`, `git@github.com:${STARTER}.git`],
] as const;

describe('the URL of the starter', () => {
  test.each(FORMS)('starter-release/AC-35: origin %s gives %s', (origin, expected) => {
    expect(starterUrl(origin)).toBe(expected);
  });

  test('starter-release/AC-35: a release from the form git@github.com:<owner>/<repo>.git pushes to the starter', () => {
    const kit = newKit();
    git(kit.work, ['config', 'remote.origin.url', `git@github.com:${KIT}.git`]);
    expect(release(kit, [TAG])).toStrictEqual(printed(PR_LINE));
    expect(revision(kit.starter, `refs/heads/${BRANCH}`)).toMatch(/^[0-9a-f]{40}$/);
    expect(pushes(kit)).toHaveLength(1);
    const words = gitCalls(kit).flatMap((line) => line.split(' '));
    expect(words).toContain(`git@github.com:${STARTER}.git`);
  });
});
