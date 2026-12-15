// Tests for scripts/kit/template-status.mjs (spec docs/template/specs/template-release.md, AC-4, AC-6, AC-7, AC-8 and
// AC-9), written before the build. No network, no docker: a fixture template with release commits and annotated tags
// `template-v<versie>`, and a fixture app (a clone of it) with a local remote `template` whose URL points to something
// unreachable. The script runs with a git shim on PATH that refuses and records fetch, pull, push, clone and ls-remote.
//
// The interface the developer builds:
//
//   CLI: `node scripts/kit/template-status.mjs`, with the current directory as the root of the repo; runs only when the
//     script itself is called. Read-only: no fetch, no write in the worktree or `.git`. The output is literally in the
//     spec ("Reuse and UX"); the test reads stdout and stderr together, the choice of stream is up to the developer.
//     Detection: `onderhoudVan` from rails/hooks/lib/padtabel.mjs on `.claude/gates.json` (no `onderhoud`: an app).
//     App: `TEMPLATE_VERSION` from the worktree, releases with `releasesUit` from
//       `refs/remotes/template/main:docs/template-changelog.md`, local tags `refs/tags/template-v*` (a tag may be
//       annotated; the script does not count `v*` tags).
//     Template: `TEMPLATE_VERSION`, the local tag, the fragments in `docs/template-changelog.d/` (without README.md).
//     Exit 0 if it can report something, 1 on an unreadable template ref or gates.json or an invalid `onderhoud` shape.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';
import {
  FRAGMENTEN,
  ONREIKBAAR,
  STATUS_SCRIPT,
  TEMPLATE_RELEASES,
  bouwApp,
  bouwTemplate,
  draai,
  git,
  maakSchim,
  onderhoudMelding,
  ruimOp,
  schrijf,
  tijdelijkeMap,
  toestand,
} from './template-release-kit';
import type { AppOpzet, Uitkomst } from './template-release-kit';

afterEach(ruimOp);

// --- opzet --------------------------------------------------------------------------------------------------------------

interface Wereld {
  app: string;
  shas: Record<string, string>;
}

interface WereldOpzet extends AppOpzet {
  /** The releases up to and including this version exist in the template. */
  totEnMet: string;
  /** After this release comes a template commit without a release (`shas.fix`). */
  fixNa?: string;
  /** The app is built on that template commit instead of on the release of `versie`. */
  opFix?: boolean;
}

/** A template with releases up to and including `totEnMet` and an app of it (see `bouwApp`). */
function wereld({ totEnMet, fixNa, opFix, ...appOpzet }: WereldOpzet): Wereld {
  const basis = tijdelijkeMap('template-status');
  const template = `${basis}/template`;
  mkdirSync(template);
  const shas = bouwTemplate(template, fixNa === undefined ? { totEnMet } : { totEnMet, fixNa });
  const bouwBasis = opFix === true ? shas['fix'] : undefined;
  const app = bouwApp({
    template,
    shas,
    root: `${basis}/app`,
    ...appOpzet,
    ...(bouwBasis === undefined ? {} : { basis: bouwBasis }),
  });
  return { app, shas };
}

/**
 * Runs `template:status` in `root` with the git shim. Checks in every case (AC-8) that the script tried no network
 * command and wrote nothing in the worktree or in `.git`; refs and `git status --porcelain` are the same afterwards as
 * before.
 */
function status(root: string): Uitkomst {
  const schim = maakSchim();
  const voor = toestand(root);
  const uit = draai(STATUS_SCRIPT, [], { cwd: root, env: schim.env });
  expect(toestand(root), 'template:status wrote in the worktree or in .git').toStrictEqual(voor);
  expect(schim.netwerkPogingen(), 'template:status called a network command').toStrictEqual([]);
  return uit;
}

const regels = (uit: Uitkomst): string[] => uit.uit.trimEnd().split('\n');
const zonderLegeRegels = (tekst: string[]): string[] => tekst.filter((regel) => regel.trim() !== '');
/** Without empty lines: whether there is an empty line between the blocks and the warnings, the spec leaves open. */
const zonderLeeg = (uit: Uitkomst): string[] => zonderLegeRegels(regels(uit));

const datum = (versie: string): string => TEMPLATE_RELEASES.find((release) => release.versie === versie)?.datum ?? '';

const AC4 = [
  'Template version of this app: 0.3.0',
  `Latest release: 0.3.0 (template-v0.3.0, ${datum('0.3.0')})`,
  'Up to date: no pending releases.',
];
const AC6 = [
  'Template version of this app: 0.2.0',
  `Latest release: 0.4.0 (template-v0.4.0, ${datum('0.4.0')})`,
  'Pending releases: 0.3.0, 0.4.0',
  '',
  'When updating to 0.3.0:',
  '- Run NOTE-0.3.0.',
  'When updating to 0.4.0: no notes.',
];
const tagOntbreekt = (versie: string): string =>
  `Note: release ${versie} is in the changelog of template/main, but the tag template-v${versie} is missing locally; fetch the tags (step 1 of "Een template-update binnenhalen") or wait for the owner's tag.`;
const commitsNaTag = (versie: string): string =>
  `Note: this app holds template commits after template-v${versie} that are in no release; their notes are not in a release yet.`;

describe('template-release/AC-8: the fixture app looks like a real app', () => {
  test('template-release/AC-8: refs/remotes/template/main, annotated tags, an unreachable remote and the template commit in HEAD', () => {
    const { app, shas } = wereld({ versie: '0.3.0', totEnMet: '0.3.0', fixNa: '0.3.0', opFix: true });

    expect(git(app, 'rev-parse', 'refs/remotes/template/main')).toBe(shas['fix']);
    expect(git(app, 'cat-file', '-t', 'refs/tags/template-v0.3.0')).toBe('tag');
    expect(git(app, 'rev-parse', 'template-v0.3.0^{commit}')).toBe(shas['0.3.0']);
    expect(git(app, 'remote', 'get-url', 'template')).toBe(ONREIKBAAR);
    expect(git(app, 'merge-base', '--is-ancestor', shas['fix'] ?? '', 'HEAD')).toBe('');
    expect(git(app, 'status', '--porcelain')).toBe('');
    expect(git(app, 'show', 'refs/remotes/template/main:docs/template-changelog.md')).toContain('## [0.3.0] - ');
    expect(git(app, 'show', 'HEAD:.claude/gates.json')).not.toContain('onderhoud');
  });
});

describe('template-release/AC-8: the git shim refuses network commands and passes the rest through', () => {
  test('template-release/AC-8: git fetch and ls-remote give exit 97 and are in the log, git rev-parse just works', () => {
    const { app } = wereld({ versie: '0.3.0', totEnMet: '0.3.0' });
    const schim = maakSchim();
    const draaiGit = (...args: string[]) => spawnSync('git', args, { cwd: app, env: schim.env, encoding: 'utf8' });

    expect(draaiGit('rev-parse', 'HEAD').status).toBe(0);
    expect(draaiGit('fetch', '--no-tags', 'template', 'main').status).toBe(97);
    expect(draaiGit('ls-remote', 'template').status).toBe(97);
    expect(schim.netwerkPogingen()).toStrictEqual(['fetch', 'ls-remote']);
  });
});

// --- AC-4: an up-to-date app -----------------------------------------------------------------------------------------

describe('template-release/AC-4: an up-to-date app reports exactly three lines', () => {
  test('template-release/AC-4: version, latest release and "Up to date", exit 0, no warning', () => {
    const { app } = wereld({ versie: '0.3.0', totEnMet: '0.3.0' });

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(0);
    expect(regels(uit)).toStrictEqual(AC4);
  });

  test('template-release/AC-4: local v* tags on the release change nothing', () => {
    const { app, shas } = wereld({ versie: '0.3.0', totEnMet: '0.3.0' });
    git(app, 'tag', 'v0.1.0', shas['0.1.0'] ?? 'HEAD');
    git(app, 'tag', 'v0.3.0', shas['0.3.0'] ?? 'HEAD');

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(0);
    expect(regels(uit)).toStrictEqual(AC4);
  });
});

// --- AC-6: pending releases with notes -------------------------------------------------------------------------------

describe('template-release/AC-6: pending releases and their notes', () => {
  test('template-release/AC-6: 0.3.0 with a note and 0.4.0 without, exit 0, the note of 0.2.0 is missing', () => {
    const { app } = wereld({ versie: '0.2.0', totEnMet: '0.4.0' });

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(0);
    expect(regels(uit)).toStrictEqual(AC6);
    expect(uit.uit).not.toContain('OLD-NOTE');
  });

  test('template-release/AC-6: the output comes from template/main, not from the changelog in the worktree of the app', () => {
    const { app } = wereld({ versie: '0.3.0', totEnMet: '0.4.0' });

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(0);
    expect(zonderLeeg(uit)).toStrictEqual([
      'Template version of this app: 0.3.0',
      `Latest release: 0.4.0 (template-v0.4.0, ${datum('0.4.0')})`,
      'Pending releases: 0.4.0',
      'When updating to 0.4.0: no notes.',
    ]);
  });

  test('template-release/AC-6: an app on 0.1.0 reports 0.2.0, 0.3.0 and 0.4.0 in ascending version with the note of 0.2.0', () => {
    const { app } = wereld({ versie: '0.1.0', totEnMet: '0.4.0' });

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(0);
    expect(zonderLeeg(uit).slice(2)).toStrictEqual([
      'Pending releases: 0.2.0, 0.3.0, 0.4.0',
      'When updating to 0.2.0:',
      '- OLD-NOTE of 0.2.0.',
      'When updating to 0.3.0:',
      '- Run NOTE-0.3.0.',
      'When updating to 0.4.0: no notes.',
    ]);
  });
});

// --- AC-7: waarschuwingen --------------------------------------------------------------------------------------------------

describe('template-release/AC-7: warnings stay exit 0', () => {
  test('template-release/AC-7: the tag of the latest release is missing locally: the output of AC-6 plus the warning', () => {
    const { app } = wereld({ versie: '0.2.0', totEnMet: '0.4.0', tags: ['0.1.0', '0.2.0', '0.3.0'] });

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(0);
    expect(zonderLeeg(uit)).toStrictEqual([...zonderLegeRegels(AC6), tagOntbreekt('0.4.0')]);
  });

  test('template-release/AC-7: a local v* tag on that release does not count as the template-v tag', () => {
    const { app, shas } = wereld({ versie: '0.2.0', totEnMet: '0.4.0', tags: ['0.1.0', '0.2.0', '0.3.0'] });
    git(app, 'tag', 'v0.4.0', shas['0.4.0'] ?? 'HEAD');

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(0);
    expect(zonderLeeg(uit)).toStrictEqual([...zonderLegeRegels(AC6), tagOntbreekt('0.4.0')]);
  });

  test('template-release/AC-7: template commits after template-v0.3.0 that are in no release give the warning', () => {
    const { app } = wereld({ versie: '0.3.0', totEnMet: '0.3.0', fixNa: '0.3.0', opFix: true });

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(0);
    expect(zonderLeeg(uit)).toStrictEqual([...AC4, commitsNaTag('0.3.0')]);
  });

  test('template-release/AC-7: without such a commit in the app (the template does have one) the warning is missing', () => {
    const { app } = wereld({ versie: '0.3.0', totEnMet: '0.3.0', fixNa: '0.3.0' });

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(0);
    expect(zonderLeeg(uit)).toStrictEqual(AC4);
  });

  test('template-release/AC-7: the tag of its own version is missing: only that warning, not the one about template commits', () => {
    const { app } = wereld({
      versie: '0.3.0',
      totEnMet: '0.3.0',
      fixNa: '0.3.0',
      opFix: true,
      tags: ['0.1.0', '0.2.0'],
    });

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(0);
    expect(zonderLeeg(uit)).toStrictEqual([...AC4, tagOntbreekt('0.3.0')]);
  });

  test('template-release/AC-7: local v* tags on template commits do not change the warning about template commits', () => {
    const { app, shas } = wereld({ versie: '0.3.0', totEnMet: '0.3.0', fixNa: '0.3.0', opFix: true });
    git(app, 'tag', 'v0.1.0', shas['fix'] ?? 'HEAD');
    git(app, 'tag', 'v0.3.0', shas['0.3.0'] ?? 'HEAD');

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(0);
    expect(zonderLeeg(uit)).toStrictEqual([...AC4, commitsNaTag('0.3.0')]);
  });
});

// --- AC-8: failing closed and read-only ------------------------------------------------------------------------------

describe('template-release/AC-8: an unreadable template or gates.json is exit 1', () => {
  test('template-release/AC-8: without refs/remotes/template/main the error line about the template ref', () => {
    const { app } = wereld({ versie: '0.3.0', totEnMet: '0.3.0' });
    git(app, 'update-ref', '-d', 'refs/remotes/template/main');

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(1);
    expect(regels(uit)).toContain(
      '✗ template:status: refs/remotes/template/main cannot be read; fetch the template with git fetch --no-tags template main',
    );
  });

  test('template-release/AC-8: without remote template the same', () => {
    const { app } = wereld({ versie: '0.3.0', totEnMet: '0.3.0' });
    git(app, 'remote', 'remove', 'template');

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(1);
    expect(uit.uit).toContain('✗ template:status: refs/remotes/template/main cannot be read');
  });

  test('template-release/AC-8: with "onderhoud": "broken" the error line with the message of onderhoudVan', () => {
    const { app } = wereld({ versie: '0.3.0', totEnMet: '0.3.0' });
    schrijf(app, {
      '.claude/gates.json': JSON.stringify({ onderhoud: 'broken', template: { repository: 'acme/blueprint' } }),
    });

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(1);
    expect(regels(uit)).toContain(`✗ template:status: ${onderhoudMelding('broken')}`);
  });

  test('template-release/AC-8: a gates.json that is not JSON gives exit 1 with the error line', () => {
    const { app } = wereld({ versie: '0.3.0', totEnMet: '0.3.0' });
    schrijf(app, { '.claude/gates.json': '{ this is not json' });

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(1);
    expect(uit.uit).toMatch(/^✗ template:status: \S+/m);
  });

  test('template-release/AC-8: also without .claude/gates.json it is exit 1, not silently an app', () => {
    const { app } = wereld({ versie: '0.3.0', totEnMet: '0.3.0' });
    git(app, 'rm', '-q', '.claude/gates.json');

    const uit = status(app);

    expect(uit.status, uit.uit).toBe(1);
    expect(uit.uit).toContain('✗ template:status:');
  });
});

describe('template-release/AC-8: read-only, also when the remote template is unreachable', () => {
  test('template-release/AC-8: after AC-4, AC-6, AC-7 and an error, refs, status, worktree and .git are equal and nothing was fetched', () => {
    const bijgewerkt = wereld({ versie: '0.3.0', totEnMet: '0.3.0' }).app;
    const achter = wereld({ versie: '0.2.0', totEnMet: '0.4.0' }).app;
    const zonderTag = wereld({ versie: '0.2.0', totEnMet: '0.4.0', tags: ['0.1.0', '0.2.0', '0.3.0'] }).app;
    const zonderRef = wereld({ versie: '0.3.0', totEnMet: '0.3.0' }).app;
    git(zonderRef, 'update-ref', '-d', 'refs/remotes/template/main');
    const apps = [bijgewerkt, achter, zonderTag, zonderRef];

    const statussen = apps.map((app) => {
      expect(git(app, 'remote', 'get-url', 'template')).toBe(ONREIKBAAR);
      return status(app).status;
    });

    expect(statussen).toStrictEqual([0, 0, 0, 1]);
  });
});

// --- AC-9: in the template -------------------------------------------------------------------------------------------

function fragment(soort: string, metNotitie: boolean): string {
  const update = metNotitie ? '\n### When updating\n\n- Do something.\n' : '';
  return `---\nkind: ${soort}\n---\n\n- Change.\n${update}`;
}

/** A template at 0.3.0 (tag present) with a README and the given fragments in `docs/template-changelog.d/`. */
function templateRepo(fragmenten: Record<string, string>): string {
  const basis = tijdelijkeMap('template-status-template');
  const root = `${basis}/template`;
  mkdirSync(root);
  bouwTemplate(root, { totEnMet: '0.3.0' });
  schrijf(root, {
    [`${FRAGMENTEN}/README.md`]: '# Fragments\n',
    ...Object.fromEntries(Object.entries(fragmenten).map(([naam, tekst]) => [`${FRAGMENTEN}/${naam}`, tekst])),
  });
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'fragments');
  return root;
}

const TWEE = { 'one.md': fragment('added', true), 'two.md': fragment('fixed', false) };
const TOOLCHAIN = 'Toolchain: pnpm check:toolchain (weekly in the workflow toolchain)';

describe('toolchain-bewaking/AC-11: template:status points to the toolchain check', () => {
  test('toolchain-bewaking/AC-11: in the template the pointer line as the last line, exit 0, without fetching anything', () => {
    const root = templateRepo(TWEE);

    const uit = status(root);

    expect(uit.status, uit.uit).toBe(0);
    expect(regels(uit).at(-1)).toBe(TOOLCHAIN);
    expectAbsent(readFileSync(STATUS_SCRIPT, 'utf8'), /\bfetch\(|https?:\/\/|check-toolchain/, {
      recognizes: ['fetch(url)', 'https://nodejs.org', "import './check-toolchain.mjs'"],
      allows: ['pnpm check:toolchain'],
    });
  });
});

describe('template-release/AC-9: template:status in the template', () => {
  test('template-release/AC-9: version, tag present and two fragments of which one with a note, exit 0', () => {
    const root = templateRepo(TWEE);
    expect(git(root, 'for-each-ref', 'refs/remotes')).toBe('');

    const uit = status(root);

    expect(uit.status, uit.uit).toBe(0);
    expect(regels(uit)).toStrictEqual([
      'Template version: 0.3.0',
      'Tag: template-v0.3.0 (present locally)',
      'Waiting for a release: 2 fragments, of which 1 with "When updating".',
      // CHANGED (spec toolchain-bewaking AC-11): the pointer line to the toolchain check follows in the template.
      TOOLCHAIN,
    ]);
  });

  test('template-release/AC-9: a missing tag, also with a v* tag on the release, gives the owner message', () => {
    const root = templateRepo(TWEE);
    git(root, 'tag', '-d', 'template-v0.3.0');
    git(root, 'tag', 'v0.3.0');

    const uit = status(root);

    expect(uit.status, uit.uit).toBe(0);
    expect(regels(uit)).toStrictEqual([
      'Template version: 0.3.0',
      'Tag: template-v0.3.0 is missing locally; the owner tags the squash commit of the release PR on main.',
      'Waiting for a release: 2 fragments, of which 1 with "When updating".',
      // CHANGED (spec toolchain-bewaking AC-11): the pointer line to the toolchain check follows in the template.
      TOOLCHAIN,
    ]);
  });

  test('template-release/AC-9: the counts follow the fragments: three fragments of which two with a note', () => {
    const root = templateRepo({ ...TWEE, 'three.md': fragment('changed', true) });

    const uit = status(root);

    expect(uit.status, uit.uit).toBe(0);
    expect(regels(uit)).toContain('Waiting for a release: 3 fragments, of which 2 with "When updating".');
  });
});
