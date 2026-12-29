import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { specViolations } from '../../scripts/kit/ac-check.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { expectAbsent } from '../support/absence';
import { plan } from '../../scripts/kit/new-resource.mjs';
import { specHeadingsViolations } from '../../scripts/kit/spec-headings.mjs';

// The spec skeleton of `pnpm new:resource` (phase 1) follows the current template docs/specs/_template.md: the same ##
// headings in the same order, a section "Copy the shape of" with an existing golden example, and under "Open questions"
// an explicit `OV-1 ⚠ open` line, so that a deliberately incomplete proposal cannot pass for a decision.
// CHANGED (english-conversion-strings/AC-31, english-conversion-strings/AC-32): the template and the skeleton are English
// since part Y (K2, D4 exception); each pin below is the translated form of the same span: the headings are the English
// names of concept specHeading, the status is `proposed`, the approved status `approved` (check-docs reads both).

// Deliberate deviation: the generator puts "Open questions" first (the owner answers them first); the template puts them
// last. The order of all other headings is the same; "Open questions" is checked separately.
const EXCEPTION = 'Open questions';

function headings(text: string): string[] {
  return [...text.matchAll(/^## (.+?)\s*$/gm)].map((match) => match[1] ?? '');
}

function withoutException(list: string[]): string[] {
  return list.filter((heading) => heading !== EXCEPTION);
}

// The files that plan() reads (as in new-resource.test.ts), in a temporary directory.
const NEEDED = [
  '.prettierrc.json',
  'db/ids.json',
  'db/migrations',
  'src/shared/permissions.ts',
  'src/shared/permissions.test.ts',
  'src/shared/contracts/index.ts',
  'src/shared/limits.ts',
  'src/api/app.ts',
  'src/web/copy/ui.ts',
  'src/web/lib/nav.ts',
  'src/web/routes.test.tsx',
];

async function generated(): Promise<string> {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-spec-vorm-'));
  for (const filePath of NEEDED) cpSync(filePath, path.join(root, filePath), { recursive: true });
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  const p = await plan(root, 'invoices');
  return p.files[0]?.content ?? '';
}

function section(text: string, heading: string): string {
  const start = new RegExp(`^## ${heading}\\s*$`, 'm').exec(text);
  if (start === null) return '';
  const rest = text.slice(start.index + start[0].length);
  const end = /^## /m.exec(rest);
  return end === null ? rest : rest.slice(0, end.index);
}

const template = readFileSync('docs/specs/_template.md', 'utf8');

describe('headings (a)', () => {
  test('"Copy the shape of" is in the generated spec', async () => {
    expect(headings(await generated())).toContain('Copy the shape of');
  });

  test('the same ## headings in the same order as docs/specs/_template.md (without "Open questions")', async () => {
    expect(withoutException(headings(await generated()))).toStrictEqual(withoutException(headings(template)));
  });

  test('"Open questions" occurs exactly once', async () => {
    expect(headings(await generated()).filter((heading) => heading === EXCEPTION)).toHaveLength(1);
  });

  test('"Copy the shape of" names an existing path in the repo', async () => {
    const paths = [...section(await generated(), 'Copy the shape of').matchAll(/`([^`\n]+)`/g)].map((match) =>
      (match[1] ?? '').replace(/:\d+(-\d+)?$/, ''),
    );
    const existing = paths.filter((filePath) => filePath.includes('/') && existsSync(filePath));
    expect(existing.length).toBeGreaterThan(0);
  });
});

describe('the open questions (b)', () => {
  test('an OV-1 line in the format of _template.md', async () => {
    const open = section(await generated(), 'Open questions');
    expect(open).toMatch(/^- \*\*OV-1 ⚠ open\*\* — \S/m);
  });
});

describe('status (c)', () => {
  test('proposed: not approved or built', async () => {
    const spec = await generated();
    expect(spec).toMatch(/^status: proposed\b/m);
    expect(spec).not.toMatch(/^status: (goedgekeurd|gebouwd)\b/m);
    expectAbsent(spec, /^status: (approved|built)\b/m, { recognizes: ['status: approved', 'status: built # x'] });
  });

  test('with status approved check-docs would reject the open question', async () => {
    const spec = (await generated()).replace(/^status: proposed/m, 'status: approved');
    expect(spec).toMatch(/^status: approved\b/m);
    const keys = (await violations(spec)).map((violation) => violation.key);
    expect(keys).toContain('docs:docs/specs/invoices.md:open-vraag');
  });
});

// A repo with the generated spec and the paths it names (copied from the real repo).
async function violations(spec: string) {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-spec-vorm-docs-'));
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: {} }),
    'docs/specs/invoices.md': spec,
  };
  for (const [filePath, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, filePath)), { recursive: true });
    writeFileSync(path.join(root, filePath), content);
  }
  for (const match of section(spec, 'Copy the shape of').matchAll(/`([^`\n]+)`/g)) {
    const filePath = (match[1] ?? '').replace(/:\d+(-\d+)?$/, '');
    if (filePath.includes('/') && existsSync(filePath)) {
      mkdirSync(path.dirname(path.join(root, filePath)), { recursive: true });
      cpSync(filePath, path.join(root, filePath));
    }
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return docsViolations(root);
}

describe('english-part-tests-retired/AC-20: the spec checks on the skeleton', () => {
  const file = 'docs/specs/invoices.md';
  const headingCheck = (text: string) => specHeadingsViolations({ file, text, old: null });
  const acCheck = (text: string) => specViolations({ file, now: text, previous: null }, new Set<string>());

  test('english-part-tests-retired/AC-20: ac-toets and spec-koppen report nothing on it', async () => {
    const spec = await generated();

    expect(spec).toContain('invoices/AC-1');
    expect(headingCheck(spec)).toStrictEqual([]);
    expect(acCheck(spec)).toStrictEqual([]);
  });

  test('english-part-tests-retired/AC-20: both checks do report on a damaged copy of it', async () => {
    const spec = await generated();

    expect(headingCheck(spec.replace('## Edge cases', '## Renamed'))).not.toStrictEqual([]);
    expect(acCheck(spec.replaceAll('Test:', 'Proof:'))).not.toStrictEqual([]);
  });
});

describe('check-docs (d)', () => {
  test('no violations on the generated spec (headings, shape paths, open questions)', async () => {
    const own = (await violations(await generated())).filter((violation) =>
      violation.key.includes('docs/specs/invoices.md'),
    );
    expect(own).toStrictEqual([]);
  });
});
