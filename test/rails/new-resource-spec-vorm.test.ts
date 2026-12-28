import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { specViolations } from '../../scripts/kit/ac-toets.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { expectAbsent } from '../support/absence';
import { plan } from '../../scripts/kit/new-resource.mjs';
import { specKoppenViolations } from '../../scripts/kit/spec-koppen.mjs';

// The spec skeleton of `pnpm new:resource` (phase 1) follows the current template docs/specs/_template.md: the same ##
// headings in the same order, a section "Copy the shape of" with an existing golden example, and under "Open questions"
// an explicit `OV-1 ⚠ open` line, so that a deliberately incomplete proposal cannot pass for a decision.
// CHANGED (english-conversion-strings/AC-31, english-conversion-strings/AC-32): the template and the skeleton are English
// since part Y (K2, D4 exception); each pin below is the translated form of the same span: the headings are the English
// names of concept specHeading, the status is `proposed`, the approved status `approved` (check-docs reads both).

// Deliberate deviation: the generator puts "Open questions" first (the owner answers them first); the template puts them
// last. The order of all other headings is the same; "Open questions" is checked separately.
const UITZONDERING = 'Open questions';

function koppen(tekst: string): string[] {
  return [...tekst.matchAll(/^## (.+?)\s*$/gm)].map((match) => match[1] ?? '');
}

function zonderUitzondering(lijst: string[]): string[] {
  return lijst.filter((kop) => kop !== UITZONDERING);
}

// The files that plan() reads (as in new-resource.test.ts), in a temporary directory.
const NODIG = [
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

async function gegenereerd(): Promise<string> {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-spec-vorm-'));
  for (const pad of NODIG) cpSync(pad, path.join(root, pad), { recursive: true });
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  const p = await plan(root, 'invoices');
  return p.bestanden[0]?.inhoud ?? '';
}

function sectie(tekst: string, kop: string): string {
  const start = new RegExp(`^## ${kop}\\s*$`, 'm').exec(tekst);
  if (start === null) return '';
  const rest = tekst.slice(start.index + start[0].length);
  const einde = /^## /m.exec(rest);
  return einde === null ? rest : rest.slice(0, einde.index);
}

const sjabloon = readFileSync('docs/specs/_template.md', 'utf8');

describe('headings (a)', () => {
  test('"Copy the shape of" is in the generated spec', async () => {
    expect(koppen(await gegenereerd())).toContain('Copy the shape of');
  });

  test('the same ## headings in the same order as docs/specs/_template.md (without "Open questions")', async () => {
    expect(zonderUitzondering(koppen(await gegenereerd()))).toStrictEqual(zonderUitzondering(koppen(sjabloon)));
  });

  test('"Open questions" occurs exactly once', async () => {
    expect(koppen(await gegenereerd()).filter((kop) => kop === UITZONDERING)).toHaveLength(1);
  });

  test('"Copy the shape of" names an existing path in the repo', async () => {
    const paden = [...sectie(await gegenereerd(), 'Copy the shape of').matchAll(/`([^`\n]+)`/g)].map((match) =>
      (match[1] ?? '').replace(/:\d+(-\d+)?$/, ''),
    );
    const bestaand = paden.filter((pad) => pad.includes('/') && existsSync(pad));
    expect(bestaand.length).toBeGreaterThan(0);
  });
});

describe('the open questions (b)', () => {
  test('an OV-1 line in the format of _template.md', async () => {
    const open = sectie(await gegenereerd(), 'Open questions');
    expect(open).toMatch(/^- \*\*OV-1 ⚠ open\*\* — \S/m);
  });
});

describe('status (c)', () => {
  test('proposed: not approved or built', async () => {
    const spec = await gegenereerd();
    expect(spec).toMatch(/^status: proposed\b/m);
    expect(spec).not.toMatch(/^status: (goedgekeurd|gebouwd)\b/m);
    expectAbsent(spec, /^status: (approved|built)\b/m, { recognizes: ['status: approved', 'status: built # x'] });
  });

  test('with status approved check-docs would reject the open question', async () => {
    const spec = (await gegenereerd()).replace(/^status: proposed/m, 'status: approved');
    expect(spec).toMatch(/^status: approved\b/m);
    const keys = (await overtredingen(spec)).map((overtreding) => overtreding.key);
    expect(keys).toContain('docs:docs/specs/invoices.md:open-vraag');
  });
});

// A repo with the generated spec and the paths it names (copied from the real repo).
async function overtredingen(spec: string) {
  const root = mkdtempSync(path.join(tmpdir(), 'new-resource-spec-vorm-docs-'));
  const bestanden: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: {} }),
    'docs/specs/invoices.md': spec,
  };
  for (const [pad, inhoud] of Object.entries(bestanden)) {
    mkdirSync(path.dirname(path.join(root, pad)), { recursive: true });
    writeFileSync(path.join(root, pad), inhoud);
  }
  for (const match of sectie(spec, 'Copy the shape of').matchAll(/`([^`\n]+)`/g)) {
    const pad = (match[1] ?? '').replace(/:\d+(-\d+)?$/, '');
    if (pad.includes('/') && existsSync(pad)) {
      mkdirSync(path.dirname(path.join(root, pad)), { recursive: true });
      cpSync(pad, path.join(root, pad));
    }
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return docsViolations(root);
}

describe('english-part-tests-retired/AC-20: the spec checks on the skeleton', () => {
  const file = 'docs/specs/invoices.md';
  const headingCheck = (text: string) => specKoppenViolations({ file, text, oud: null });
  const acCheck = (text: string) => specViolations({ file, nu: text, toen: null }, new Set<string>());

  test('english-part-tests-retired/AC-20: ac-toets and spec-koppen report nothing on it', async () => {
    const spec = await gegenereerd();

    expect(spec).toContain('invoices/AC-1');
    expect(headingCheck(spec)).toStrictEqual([]);
    expect(acCheck(spec)).toStrictEqual([]);
  });

  test('english-part-tests-retired/AC-20: both checks do report on a damaged copy of it', async () => {
    const spec = await gegenereerd();

    expect(headingCheck(spec.replace('## Edge cases', '## Renamed'))).not.toStrictEqual([]);
    expect(acCheck(spec.replaceAll('Test:', 'Proof:'))).not.toStrictEqual([]);
  });
});

describe('check-docs (d)', () => {
  test('no violations on the generated spec (headings, shape paths, open questions)', async () => {
    const eigen = (await overtredingen(await gegenereerd())).filter((overtreding) =>
      overtreding.key.includes('docs/specs/invoices.md'),
    );
    expect(eigen).toStrictEqual([]);
  });
});
