// english-conversion-names/AC-27: every required check of the ruleset of an app is a job of its starter that runs
// something that ships, and an app that requires `check:catalogus` gets the owner's steps in the text of its update PR.
// The second half is a real update of an app, as in test/scripts/kit-pr-text-ruleset.test.ts.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import * as fx from '../scripts/check-kit-fixture.ts';
import * as fa from '../scripts/kit-update-apply-fixture.ts';
import * as ku from '../scripts/kit-update-fixture.ts';
import * as kp from '../scripts/kit-plan-fixture.ts';

const ROOT = path.join(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');
const RULESET = '.github/ruleset.json';

afterAll(() => {
  fx.removeApps();
});

const rulesetText = read('starter/github/ruleset.json');
const required = [...rulesetText.matchAll(/"context": "([^"]+)"/g)].map((match) => match[1] ?? '');
const scripts = z
  .object({ scripts: z.record(z.string(), z.string()) })
  .parse(JSON.parse(read('starter/package.json'))).scripts;
const shipped: ReadonlyMap<string, string> = inTemplate(ROOT) ? plan(ROOT).classes : new Map();

/** A job of a starter workflow: the check names it gives, and its text. A matrix job runs `pnpm <check>`. */
interface Job {
  names: string[];
  matrix: boolean;
  text: string;
}

function jobsOf(workflow: string): Job[] {
  const body = workflow.slice(workflow.indexOf('\njobs:\n') + '\njobs:\n'.length);
  return body.split(/^(?= {2}[\w-]+:$)/m).flatMap((text): Job[] => {
    const name = /^ {4}name: (.+)$/m.exec(text)?.[1];
    if (name === undefined) return [];
    if (name !== '${{ matrix.check }}') return [{ names: [name], matrix: false, text }];
    const list = /^ {8}check: \[(.+)\]$/m.exec(text)?.[1] ?? '';
    return [{ names: list.split(',').map((one) => one.trim()), matrix: true, text }];
  });
}

const jobs = readdirSync(path.join(ROOT, 'starter/github/workflows'))
  .filter((name) => name.endsWith('.yml'))
  .flatMap((name) => jobsOf(read(`starter/github/workflows/${name}`)));

const SCRIPT_FILE = /(?<![\w/.-])scripts\/[\w./-]+\.(?:mjs|sh|ts)/g;
const missingIn = (text: string) =>
  [...text.matchAll(SCRIPT_FILE)].map(([file]) => file).filter((f) => !shipped.has(f));

/** What is wrong with one required check; empty when a job gives it and all it runs ships. */
function faults(check: string): string[] {
  const job = jobs.find((one) => one.names.includes(check));
  if (job === undefined) return [`${check}: no job of the starter has this name`];
  if (!job.matrix) return missingIn(job.text).map((file) => `${check}: ${file} does not ship`);
  const command = scripts[check];
  if (command === undefined) return [`${check}: no script in starter/package.json`];
  return missingIn(command).map((file) => `${check}: ${file} does not ship`);
}

describe('english-conversion-names/AC-27: a required check of the starter', () => {
  test('english-conversion-names/AC-27: every one is a job that runs an existing script or workflow', () => {
    expect(required.length).toBeGreaterThanOrEqual(16);
    expect(required.flatMap(faults)).toStrictEqual([]);
  });

  test('english-conversion-names/AC-27: a name without a job is refused', () => {
    expect(faults('check:no-such-check')).toStrictEqual(['check:no-such-check: no job of the starter has this name']);
    expect(faults('check:kit')).toStrictEqual([]);
  });

  test('english-conversion-names/AC-27: the catalog check has its English name, and only that', () => {
    expect(required).toContain('check:catalog');
    expect(required).not.toContain('check:catalogus');
    expect(jobs.flatMap((job) => job.names)).not.toContain('check:catalogus');
  });
});

// --- the update of an app ------------------------------------------------------------------------------------------

/** The required checks of the release before, as they were. */
const CHECKS_BEFORE = [
  'format:check',
  'lint',
  'typecheck',
  'build',
  'test:unit',
  'check:secdef',
  'check:catalogus',
  'check:migrations',
  'check:layers',
  'test:db',
  'ui:check',
  'check:snapshot',
  'image',
  'secrets',
  'osv-scanner',
  'check:kit',
];

const row = (name: string) => `          { "context": ${JSON.stringify(name)}, "integration_id": 15368 }`;

/** The ruleset of today with the required checks of the release before: the two differ in nothing else. */
const rulesetBefore = rulesetText.replace(
  /("required_status_checks": \[\n)[\s\S]*?(\n {8}\]\n)/,
  (_all, open: string, close: string) => `${open}${CHECKS_BEFORE.map(row).join(',\n')}${close}`,
);

/** The `pr.md` of the update of an app that has one check of its own behind those of the release before. */
function updateText(): string {
  const born = ku.published(kp.OLD, ku.files({ [RULESET]: kp.shared(rulesetBefore) }));
  const release = ku.published(
    kp.NEW,
    ku.files({ [RULESET]: kp.shared(rulesetText), 'docs/kit-note.md': kp.kit('note of the kit, second\n') }),
  );
  const own = rulesetBefore.replace('\n        ]\n', `,\n${row('own-e2e')}\n        ]\n`);
  const at = fa.built({ born, next: [release], own: { [RULESET]: own } });
  const ran = fa.apply(at);
  expect({ status: ran.status, stderr: ran.stderr }).toStrictEqual({ status: 0, stderr: '' });
  return fx.git(at, fa.rootOf(at), ['cat-file', 'blob', `refs/kit-update-text/${kp.NEW}:pr.md`]);
}

/** The part under a heading of the PR text, up to the next heading. */
const part = (pr: string, heading: string) => pr.split(`\n${heading}\n`)[1]?.split(/^### /m)[0] ?? '';

describe('english-conversion-names/AC-27: an app that requires check:catalogus', () => {
  test(
    'english-conversion-names/AC-27: the update PR says to take it out before landing and to write the ruleset after',
    { timeout: 60_000 },
    () => {
      const pr = updateText();
      const before = part(pr, '### Before landing (owner)');
      const after = part(pr, '### After landing (owner)');

      expect(before).toMatch(/github-ruleset\.mjs <owner>\/<repo> --without 'check:catalogus'\n/);
      expect(before).toContain('\ncheck:catalog\n');
      expect(before).not.toContain('own-e2e');
      expect(after).toContain('\nnode scripts/github-ruleset.mjs <owner>/<repo>\n');
      expect(after).toContain('\ncheck:catalog\n');
    },
  );
});
