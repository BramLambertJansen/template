import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

// adr-archief (ADR 0053 point 4): a spec directly in docs/specs/ (or docs/template/specs/) with an owner status may not
// change, so a link to docs/adr/NNNN-*.md also resolves to docs/adr/archief/NNNN-*.md. Everywhere else the literal
// link stays strict (those links move to the new path).
const mappen: string[] = [];

afterEach(() => {
  for (const map of mappen.splice(0)) rmSync(map, { recursive: true, force: true });
});

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'archief-spec-links-'));
  mappen.push(root);
  const all = { 'package.json': JSON.stringify({ scripts: {} }), ...files };
  for (const [file, content] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

/** The link reports ("wijst naar niets") about `file`. */
async function linkMeldingen(files: Record<string, string>, file: string): Promise<string[]> {
  return (await docsViolations(repo(files)))
    .filter(({ message }) => message.includes(file) && message.includes('points to nothing'))
    .map(({ message }) => message);
}

const OUD = '# 0015 — Demo\n\nStatus: vervallen\n';
const ARCHIEF_ADR = { 'docs/adr/archief/0015-demo.md': OUD };
const spec = (link: string): string => `---\nstatus: goedgekeurd\n---\n\n# Demo\n\nSee [x](${link}).\n`;

describe('adr-archief: links from specs to archived ADRs', () => {
  test('adr-archief a spec in docs/specs/ with a link to docs/adr/NNNN-*.md that is in archief/: green', async () => {
    const file = 'docs/specs/demo.md';
    expect(await linkMeldingen({ ...ARCHIEF_ADR, [file]: spec('../adr/0015-demo.md') }, file)).toStrictEqual([]);
  });

  test('adr-archief the same with an anchor: green', async () => {
    const file = 'docs/specs/demo.md';
    expect(await linkMeldingen({ ...ARCHIEF_ADR, [file]: spec('../adr/0015-demo.md#besluit') }, file)).toStrictEqual(
      [],
    );
  });

  test('adr-archief a spec under docs/template/specs/ with a link to an archived ADR: green', async () => {
    const file = 'docs/template/specs/demo.md';
    expect(await linkMeldingen({ ...ARCHIEF_ADR, [file]: spec('../../adr/0015-demo.md') }, file)).toStrictEqual([]);
  });

  test('adr-archief a spec with a link to an ADR that exists nowhere: red', async () => {
    const file = 'docs/specs/demo.md';
    const meldingen = await linkMeldingen({ ...ARCHIEF_ADR, [file]: spec('../adr/0099-weg.md') }, file);
    expect(meldingen).toHaveLength(1);
  });

  test('adr-archief a spec with a link to a non-ADR that does not exist (../reviews/x.md): no archive fallback, red', async () => {
    const file = 'docs/specs/demo.md';
    const meldingen = await linkMeldingen({ ...ARCHIEF_ADR, [file]: spec('../reviews/x.md') }, file);
    expect(meldingen).toHaveLength(1);
  });

  test('adr-archief docs/framework.md with a link to the old path of an archived ADR: still red', async () => {
    const file = 'docs/framework.md';
    const meldingen = await linkMeldingen(
      { ...ARCHIEF_ADR, [file]: '# Framework\n\nSee [0015](adr/0015-demo.md).\n' },
      file,
    );
    expect(meldingen).toHaveLength(1);
  });

  test('adr-archief docs/operations/*.md with a link to the old path of an archived ADR: still red', async () => {
    const file = 'docs/operations/demo.md';
    const meldingen = await linkMeldingen(
      { ...ARCHIEF_ADR, [file]: '# Demo\n\nSee [0015](../adr/0015-demo.md).\n' },
      file,
    );
    expect(meldingen).toHaveLength(1);
  });

  test('adr-archief an ADR in docs/adr/ with a link to an archived ADR: still green', async () => {
    const file = 'docs/adr/0061-actief.md';
    const tekst = '# 0061 — Active\n\nStatus: geaccepteerd\n\nSee [0015](0015-demo.md).\n';
    expect(await linkMeldingen({ ...ARCHIEF_ADR, [file]: tekst }, file)).toStrictEqual([]);
  });
});
