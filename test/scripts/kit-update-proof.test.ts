// Spec kit-update-apply, "The proof": apps born from the real assembly of this repository, updated with `--apply`, and
// judged by the checks that a PR of such an app meets. Only in the kit: an app has no assembler.
import { spawnSync } from 'node:child_process';
import { closeSync, constants, fstatSync, openSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { assemble } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import * as fa from './kit-update-apply-fixture.ts';
import * as fx from './check-kit-fixture.ts';
import * as kp from './kit-plan-fixture.ts';
import * as ku from './kit-update-fixture.ts';

afterAll(fx.removeApps);

const SLOW = 120_000;
const THIRD = 'template-v1.2.0';
const CLASSES = z.looseObject({ classes: z.record(z.string(), z.enum(['kit', 'seed', 'merged', 'generated'])) });

/** The bytes and the executable bit of one opened file, so both are of the same one. */
function opened(at: string): { text: Buffer; exec: boolean } {
  const fd = openSync(at, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return { text: readFileSync(fd), exec: (fstatSync(fd).mode & 0o111) !== 0 };
  } finally {
    closeSync(fd);
  }
}

/** The files of the real assembly with their class; neither the card nor the classes among them. */
const assembled = fa.once((): kp.Files => {
  const source = path.join(fx.temporary(), 'assembly');
  assemble(source, { repo: ku.ROOT, tag: 'template-v9.9.9', commit: 'b'.repeat(40) });
  const { classes } = CLASSES.parse(JSON.parse(readFileSync(path.join(source, '.kit/classes.json'), 'utf8')));
  const found = readdirSync(source, { recursive: true, withFileTypes: true })
    .filter((one) => !one.isDirectory())
    .map((one) => path.relative(source, path.join(one.parentPath, one.name)))
    .filter((file) => file !== fx.CARD && file !== '.kit/classes.json');
  return Object.fromEntries(
    found.map((file) => {
      const cls = classes[file];
      if (cls === undefined) throw new Error(`${file} has no class`);
      return [file, { cls, ...opened(path.join(source, file)) }];
    }),
  );
});

/** The text of a file of the assembly, which must be there with this class. */
function textOf(file: string, cls: kp.Cls): string {
  const found = assembled()[file];
  if (found?.cls !== cls) throw new Error(`the assembly has no ${cls} file ${file}`);
  return found.text.toString();
}

const OBJECT = z.looseObject({});
const jsonOf = (file: string): Record<string, unknown> => OBJECT.parse(JSON.parse(textOf(file, 'merged')));

const OWN_BUILD = '  # ours\n  esbuild: false\n';

/** The addition of the app is on the branch. */
function ownBuildStays(at: fx.Harness, ref: string): void {
  expect(fa.blobOn(at, 'pnpm-workspace.yaml', ref).toString()).toContain(OWN_BUILD);
}

/** Additions of an app to the shared files. */
function sharedAdditions(): kp.Entries {
  const manifest = jsonOf('package.json');
  const scripts = { ...OBJECT.parse(manifest['scripts']), 'own:job': 'node own.mjs' };
  const ruleset = textOf('.github/ruleset.json', 'merged');
  const checks = '"required_status_checks": [\n';
  if (!ruleset.includes(checks)) throw new Error('the ruleset has no list of checks');
  const workspace = textOf('pnpm-workspace.yaml', 'merged');
  if (!workspace.includes('allowBuilds:\n')) throw new Error('the workspace file has no list of builds');
  return {
    'package.json': fx.plain({ ...manifest, scripts }),
    'pnpm-workspace.yaml': workspace.replace('allowBuilds:\n', `allowBuilds:\n${OWN_BUILD}`),
    'osv-scanner.toml': `${textOf('osv-scanner.toml', 'merged')}\n# ours\n[[IgnoredVulns]]\nid = "GHSA-dddd-eeee-ffff"\nignoreUntil = 2027-01-31T00:00:00Z\nreason = "Ours."\n`,
    '.github/ruleset.json': ruleset.replace(
      checks,
      `${checks}          { "context": "own:check", "integration_id": 15368 },\n`,
    ),
  };
}

const migration = (statement: string): string => `-- migrate:up\n${statement}\n\n-- migrate:down\n`;
const SEED = 'src/shared/roles.ts';
const KIT_DOC = 'docs/golden-path.md';
const KIT_MIGRATION = 'db/migrations/20270101000000_kit_next.sql';
const OWN_MIGRATION = 'db/migrations/20990101000000_own.sql';

const added = () => {
  const born = ku.published(kp.OLD, {
    ...assembled(),
    'docs/kit-old.md': kp.kit('goes\n'),
    'docs/kit-before.md': kp.kit('moves\n'),
  });
  const next = ku.published(kp.NEW, {
    ...assembled(),
    'docs/kit-after.md': kp.kit('moves\n'),
    [KIT_DOC]: kp.kit(`${textOf(KIT_DOC, 'kit')}\nOne more line.\n`),
    [SEED]: kp.seed(`${textOf(SEED, 'seed')}// changed by the kit\n`),
    [KIT_MIGRATION]: kp.kit(migration('select 1;')),
  });
  const own = {
    'docs/own.md': 'ours\n',
    'src/shared/own.ts': 'export const own = 1;\n',
    [SEED]: `${textOf(SEED, 'seed')}// edited by the app\n`,
    [OWN_MIGRATION]: migration('select 2;'),
    ...sharedAdditions(),
  };
  return fa.built({ born, next: [next], own });
};

/** `check-migrations.mjs` in a checkout of the branch. */
function migrations(at: fx.Harness, checkout: string): number | null {
  return spawnSync(process.execPath, ['scripts/kit/check-migrations.mjs'], { cwd: checkout, env: at.env }).status;
}

describe('an app from the real assembly', () => {
  test(
    'kit-update-apply/AC-22: what is outside the plan stays, and the checks of a PR are green',
    () => {
      if (!inTemplate(ku.ROOT)) return;
      const at = added();

      const ran = fa.apply(at);

      expect({ status: ran.status, stderr: ran.stderr }).toStrictEqual({ status: 0, stderr: '' });
      expect(fa.changedOn(at)).toStrictEqual([
        'M 100644 .kit/classes.json',
        'M 100644 .kit/owned.json',
        `A 100644 ${KIT_MIGRATION}`,
        `M 100644 ${KIT_DOC}`,
        'A 100644 docs/kit-after.md',
        'D 000000 docs/kit-before.md',
        'D 000000 docs/kit-old.md',
      ]);
      ownBuildStays(at, `refs/heads/${fa.BRANCH}`);
      fx.git(at, fa.rootOf(at), ['update-ref', 'refs/check-kit/pr', `refs/heads/${fa.BRANCH}`]);
      const check = fx.run({ ...at, app: fa.rootOf(at) });
      expect(check.status).toBe(0);
      expect(check.output).toContain('check:kit: every kit file is the same');
      const checkout = path.join(at.base, 'pr');
      fx.git(at, fa.rootOf(at), ['worktree', 'add', '-q', '--detach', checkout, fa.BRANCH]);
      expect(migrations(at, checkout)).toBe(0);
      // The check is at work there: an own migration older than those of the app is red.
      const older = 'db/migrations/20200101000000_older.sql';
      fa.write(checkout, older, migration('select 3;'));
      fx.git(at, checkout, ['add', older]);
      fx.git(at, checkout, ['commit', '-q', '-m', 'older']);
      expect(migrations(at, checkout)).toBe(1);
    },
    SLOW,
  );
});

const ADDITION = 'docs/app-skills/developer.md';

/** `N`, `N+1` with a note, an adopted addition and a file of `db/init/`, and `N+2`; no seed file is new in `N+1`. */
const releases = fa.once(() => {
  const init = Object.keys(assembled()).find((file) => file.startsWith('db/init/')) ?? '';
  const notes = '.kit/release-notes.md';
  const second: kp.Files = {
    ...assembled(),
    [notes]: kp.kit(`${textOf(notes, 'kit')}\nA note of this release.\n`),
    '.kit/adopted-extensions.json': kp.kit(kp.adopted('developer')),
    [init]: kp.kit(`${textOf(init, 'kit')}-- changed\n`),
  };
  const third = { ...second, [KIT_DOC]: kp.kit(`${textOf(KIT_DOC, 'kit')}\nOne more line.\n`) };
  const next = [ku.published(kp.NEW, second), ku.published(THIRD, third)];
  const own = { [ADDITION]: 'ours\n', ...sharedAdditions() };
  return fa.built({ born: ku.published(kp.OLD, assembled()), next, own }).base;
});

const to = (at: fx.Harness, tag: string): ku.Ran => fa.apply(at, { args: [tag, '--apply'] });
const treeOf = (at: fx.Harness, tag: string): string => fa.rev(at, `refs/heads/kit-update/${tag}^{tree}`);

/** As the owner lands it: the branch is `main` and `origin/main`. */
function landed(at: fx.Harness, tag: string): void {
  fx.git(at, fa.rootOf(at), ['checkout', '-q', '-f', '-B', 'main', `kit-update/${tag}`]);
  fx.git(at, fa.rootOf(at), ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
}

describe('over more than one release', () => {
  test(
    'kit-update-apply/AC-23: straight to N+2 gives the tree of N+1 and then N+2, and the note on the addition',
    () => {
      if (!inTemplate(ku.ROOT)) return;
      const [straight, steps] = [ku.copied(releases()), ku.copied(releases())];

      const ran = to(straight, THIRD);
      const first = to(steps, kp.NEW);
      expect({ status: first.status, stderr: first.stderr }).toStrictEqual({ status: 0, stderr: '' });
      landed(steps, kp.NEW);
      const second = to(steps, THIRD);

      expect({ status: ran.status, stderr: ran.stderr }).toStrictEqual({ status: 0, stderr: '' });
      expect({ status: second.status, stderr: second.stderr }).toStrictEqual({ status: 0, stderr: '' });
      expect(treeOf(straight, THIRD)).toBe(treeOf(steps, THIRD));
      ownBuildStays(straight, `refs/heads/kit-update/${THIRD}`);
      ownBuildStays(steps, `refs/heads/kit-update/${THIRD}`);
      expect(ran.stdout.split('\n')).toContain(
        `- ${ADDITION}: the kit took over an addition to developer. Look whether yours can go.`,
      );
    },
    SLOW,
  );

  test(
    'kit-update-apply/AC-24: with no repository behind the address of the kit, every fetch goes to the starter',
    () => {
      if (!inTemplate(ku.ROOT)) return;
      const at = ku.copied(releases());
      expect(readdirSync(path.join(at.base, 'remotes'))).toStrictEqual(['BramLambertJansen']);

      const ran = to(at, THIRD);

      expect({ status: ran.status, stderr: ran.stderr }).toStrictEqual({ status: 0, stderr: '' });
      const fetches = fx.fetches(at);
      expect(fetches.length).toBeGreaterThan(0);
      expect(fetches.filter((line) => !line.includes(` https://github.com/${ku.STARTER}.git `))).toStrictEqual([]);
      expect(readFileSync(path.join(at.base, 'git.log'), 'utf8')).not.toContain('acme/kit');
    },
    SLOW,
  );
});
