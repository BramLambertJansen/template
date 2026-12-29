import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

// ADR 0046 point 13: a mini spec (`sjabloon: mini`) has fixed headings and `check-docs` checks the front-matter field.
// Key: `docs:<spec>:sjabloon`. The full template (`_template.md`) does not have the field and stays unchanged.
const HEADINGS = ['Doel', 'Rollen en wie wat ziet', 'Routes en foutcodes', 'Acceptatiecriteria', 'Hergebruik en UX'];

function mini(options: { template?: string; without?: string; status?: string } = {}): string {
  const headings = HEADINGS.filter((heading) => heading !== options.without).map(
    (heading) => `## ${heading}\n\nText.\n`,
  );
  const template = options.template === undefined ? [] : [`sjabloon: ${options.template}`];
  return [
    '---',
    `status: ${options.status ?? 'voorstel'}`,
    'namespace: demo',
    ...template,
    '---',
    '',
    '# Demo',
    '',
    ...headings,
  ].join('\n');
}

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-mini-'));
  const all = { 'package.json': JSON.stringify({ scripts: {} }), ...files };
  for (const [file, content] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function templateKeys(files: Record<string, string>): Promise<string[]> {
  const violations = await docsViolations(repo(files));
  return violations.map((violation) => violation.key).filter((key) => key.includes(':sjabloon'));
}

const SPEC = 'docs/specs/demo.md';

test('a mini spec with all headings: no violation', async () => {
  expect(await templateKeys({ [SPEC]: mini({ template: 'mini' }) })).toStrictEqual([]);
});

test.each(HEADINGS)('a mini spec without the heading "%s": violation', async (heading) => {
  expect(await templateKeys({ [SPEC]: mini({ template: 'mini', without: heading }) })).toStrictEqual([
    `docs:${SPEC}:sjabloon`,
  ]);
});

test('an unknown value of sjabloon: violation', async () => {
  expect(await templateKeys({ [SPEC]: mini({ template: 'short' }) })).toStrictEqual([`docs:${SPEC}:sjabloon`]);
});

test('a spec without a sjabloon field is not checked as a mini spec', async () => {
  expect(await templateKeys({ [SPEC]: mini({ without: 'Doel' }) })).toStrictEqual([]);
});

test('the template _mini.md itself is no spec and is not checked', async () => {
  expect(await templateKeys({ 'docs/specs/_mini.md': mini({ template: 'mini', without: 'Doel' }) })).toStrictEqual([]);
});
