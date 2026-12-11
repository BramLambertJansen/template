// Part test of part J of the English conversion of strings and test names (spec english-conversion-strings, part J,
// AC-16, D5, D10, K5). The area is `scripts/kit`: the top-level files that sort at or after
// `scripts/kit/new-resource.mjs` in byte order (`LC_ALL=C`), plus the templates `scripts/kit/templates/*.tmpl` except
// `scripts/kit/templates/spec.md.tmpl` (part Y). The fixture `strings/j.json` fixes the files of that area with a Dutch
// `string` or `testName` unit or a recall hit at the part's base; the standard checks a to g of rule 7 are in
// `test/scripts/helpers/english-part.ts`.
// No template gate: `scripts/kit` is template tooling that stays in an app, and neither `pnpm app:init` nor
// `pnpm new:resource` writes a listed file (the same reasoning as `test/scripts/english-comments-j.test.ts`).
// AC-16 also asks that the generators write English (K5): the build of `pnpm new:resource` outside its UI keys in
// `src/web/copy/ui.ts` (spec ui-language deel B) and outside the spec skeleton (part Y), the release section of
// `template-release` read back by its own readers, the kind list of `fragmentFout`, and the update lines of
// `template-status`. Each runs in a temporary copy.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, test } from 'vitest';
import { extractUnits } from '../../scripts/kit/check-language.mjs';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { pasToe, plan } from '../../scripts/kit/new-resource.mjs';
import {
  fragmentFout,
  isUpdateKop,
  leesFragment,
  releaseSectie,
  releasesUit,
} from '../../scripts/kit/template-release.mjs';
import { templateStand } from '../../scripts/kit/template-status.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { ROOT, registerStringsPart } from './helpers/english-part.ts';
import { TEMPLATE_RELEASES, bouwApp, bouwTemplate, ruimOp, tijdelijkeMap } from './template-release-kit';

const AREA = 'scripts/kit/';
const FIRST = 'scripts/kit/new-resource.mjs';
const TEMPLATES = 'scripts/kit/templates/';
const PART_Y_TEMPLATE = 'scripts/kit/templates/spec.md.tmpl';
const byteOrder = (a: string, b: string): number => Buffer.compare(Buffer.from(a), Buffer.from(b));

/** The area of part J: a top-level file from new-resource.mjs on, or a template other than spec.md.tmpl. */
function inArea(file: string): boolean {
  if (!file.startsWith(AREA)) return false;
  const rest = file.slice(AREA.length);
  if (!rest.includes('/')) return byteOrder(file, FIRST) >= 0;
  const template = file.startsWith(TEMPLATES) && !file.slice(TEMPLATES.length).includes('/');
  return template && file.endsWith('.tmpl') && file !== PART_Y_TEMPLATE;
}

registerStringsPart({
  letter: 'j',
  ac: 'english-conversion-strings/AC-16',
  kinds: ['string', 'testName'],
  inArea,
  templateGate: false,
});

const FIXTURE = path.join(ROOT, 'test/scripts/fixtures/english-conversion/strings/j.json');
const listed = unsafeCast<{ files: string[] }>(
  JSON.parse(readFileSync(FIXTURE, 'utf8')),
  'fixture strings/j.json has a files list (checked by the standard suite)',
);

test('english-conversion-strings/AC-16: every listed file is in the area of part J', () => {
  expect(listed.files.length).toBeGreaterThan(0);
  for (const file of listed.files) expect(inArea(file), `${file} is in the area of part J`).toBe(true);
});

// --- generators write English (K5) ---------------------------------------------------------------------------------

interface Unit {
  kind: string;
  text: string;
  line: number;
}
const unitsOf = unsafeCast<(file: string, text: string) => Unit[]>(extractUnits, 'JS module without types');
const dutch = unsafeCast<(text: string, keywords: readonly string[]) => boolean>(isDutch, 'JS module without types');
const KEYWORDS = unsafeCast<(root: string) => string[]>(readParserKeywords, 'JS module without types')(ROOT);
const stringUnits = (file: string, text: string): Unit[] =>
  unitsOf(file, text).filter((unit) => unit.kind === 'string' || unit.kind === 'testName');

// The repo files plan() reads, frozen in the fixtures of test/scripts/expand-kit.test.ts (`resourceRoot` there).
const EXPAND = path.join(ROOT, 'test/scripts/fixtures/english-conversion/expand/deel-j/new-resource');
const NEEDED = [
  '.prettierrc.json',
  'db/ids.json',
  'src/shared/permissions.ts',
  'src/shared/permissions.test.ts',
  'src/shared/contracts/index.ts',
  'src/shared/limits.ts',
  'src/api/app.ts',
  'src/web/copy/ui.ts',
  'src/web/lib/nav.ts',
  'src/web/routes.test.tsx',
  'docs/operations/privacyregister.md',
];
const LATEST_MIGRATION = '20261202120000_file_deletion_jobs.sql';
/** UI keys (spec ui-language deel B) and the spec skeleton (part Y) are outside this clause. */
const UI_KEYS = 'src/web/copy/ui.ts';
const SKELETON = /^docs\/specs\/[^/]+\.md$/;
const MIGRATION = /^db\/migrations\/[^/]+\.sql$/;
const RETENTION_INSERT = /insert into app\.retention values \(([^;]*)\);/;
/**
 * The reason literal of the `app.retention` row in a generated migration: a database value (other-track, owner
 * `database`, ADR 0117), so outside this clause. It is the last literal of the insert; null when there is none.
 */
function retentionReason(file: string, text: string): string | null {
  if (!MIGRATION.test(file)) return null;
  const values = RETENTION_INSERT.exec(text)?.[1] ?? '';
  const literals = [...values.matchAll(/'((?:[^']|'')*)'/g)].map((match) => (match[1] ?? '').replaceAll("''", "'"));
  return literals.at(-1) ?? null;
}
const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
afterEach(ruimOp);

function resourceRoot(spec: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'english-strings-j-'));
  dirs.push(root);
  for (const file of NEEDED) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), readFileSync(path.join(EXPAND, `${file}.fixture`), 'utf8'));
  }
  mkdirSync(path.join(root, 'db/migrations'), { recursive: true });
  writeFileSync(path.join(root, 'db/migrations', LATEST_MIGRATION), '-- stub: plan() reads only the name\n');
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  writeFileSync(path.join(root, 'docs/specs/golden-items.md'), spec);
  return root;
}

interface Output {
  file: string;
  before: string;
  after: string;
}

/** The files of the build with their content before and after: written files and the printed test edits applied. */
async function buildOutputs(): Promise<Output[]> {
  const root = resourceRoot('---\nstatus: goedgekeurd\nnamespace: golden-items\n---\n\n# golden-items\n');
  const built = await plan(root, 'golden-items', { rollen: ['user'], nu: new Date('2000-01-01T00:00:00Z') });
  const before = (file: string): string =>
    existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), 'utf8') : '';
  const written = built.bestanden.map(({ pad, inhoud }) => ({ file: pad, before: before(pad), after: inhoud }));
  const edited = [...built.gates, ...built.declaratie].map((change) => ({
    file: change.pad,
    before: before(change.pad),
    after: pasToe(before(change.pad), change),
  }));
  return [...written, ...edited];
}

/** The string and test-name units the generator added to a file: those of `after` not already in `before`. */
function addedUnits({ file, before, after }: Output): Unit[] {
  const left = new Map<string, number>();
  for (const unit of stringUnits(file, before)) left.set(unit.text, (left.get(unit.text) ?? 0) + 1);
  return stringUnits(file, after).filter((unit) => {
    const count = left.get(unit.text) ?? 0;
    if (count > 0) left.set(unit.text, count - 1);
    return count === 0;
  });
}

describe('english-conversion-strings/AC-16: pnpm new:resource writes English', () => {
  test('english-conversion-strings/AC-16: the build for an approved spec adds no Dutch string or test name outside the UI keys, the spec skeleton and the retention reason', async () => {
    const outputs = await buildOutputs();
    expect(outputs.length).toBeGreaterThan(0);
    const migrations = outputs.filter(({ file }) => MIGRATION.test(file));
    expect(migrations.map(({ file, after }) => retentionReason(file, after))).not.toContain(null);
    const findings = outputs
      .filter(({ file }) => file !== UI_KEYS && !SKELETON.test(file))
      .flatMap((output) =>
        addedUnits(output)
          .filter((unit) => unit.text !== retentionReason(output.file, output.after))
          .filter((unit) => dutch(unit.text, KEYWORDS))
          .map((unit) => `${output.file}:${String(unit.line)}: ${unit.text}`),
      );
    expect(findings).toEqual([]);
  });

  test('english-conversion-strings/AC-16: the test files the build writes or edits still yield their test names', async () => {
    const tests = (await buildOutputs()).filter(({ file }) => /\.test\.tsx?$/.test(file));
    expect(tests.length).toBeGreaterThan(0);
    for (const { file, before, after } of tests) {
      const names = (text: string): number => stringUnits(file, text).filter((unit) => unit.kind === 'testName').length;
      expect(names(after), `${file}: test names after the build`).toBeGreaterThanOrEqual(names(before));
      expect(names(after), `${file}: test names after the build`).toBeGreaterThan(0);
    }
  });
});

// --- template-release: the release section and the kind list ---------------------------------------------------------

const ENGLISH_HEADINGS = [
  '### Added',
  '### Changed',
  '### Fixed',
  '### Removed',
  '### Documentation',
  '### When updating',
];
const RELEASE = { versie: '1.2.0', datum: '2026-01-02' };
const NOTES = ['Run the migrations again.', 'Restart the api.'];
// Kinds in Dutch (`soort:`, `### Bij een update`) and in English (`kind:`, `### When updating`), mixed on purpose.
const FRAGMENTS = [
  { naam: 'a-added.md', tekst: '---\nsoort: toegevoegd\n---\n\n- A new list route.\n' },
  { naam: 'b-changed.md', tekst: '---\nkind: changed\n---\n\n- The limit is now 50.\n' },
  {
    naam: 'c-fixed.md',
    tekst: `---\nsoort: opgelost\n---\n\n- The cursor skipped a row.\n\n### Bij een update\n\n- ${NOTES[0] ?? ''}\n`,
  },
  { naam: 'd-removed.md', tekst: '---\nkind: removed\n---\n\n- The old flag is gone.\n' },
  {
    naam: 'e-docs.md',
    tekst: `---\nkind: documentation\n---\n\n- The golden path is updated.\n\n### When updating\n\n- ${NOTES[1] ?? ''}\n`,
  },
  { naam: 'f-added.md', tekst: '---\nkind: added\n---\n\n- A second new thing.\n' },
];

function section(): string {
  const fragments = FRAGMENTS.map(({ naam, tekst }) => {
    expect(fragmentFout(naam, tekst), naam).toBeNull();
    return { naam, fragment: leesFragment(tekst) };
  });
  return releaseSectie(RELEASE, fragments);
}

describe('english-conversion-strings/AC-16: template-release writes English', () => {
  test('english-conversion-strings/AC-16: the release section has the English subheadings in the fixed order', () => {
    const headings = section()
      .split('\n')
      .filter((line) => line.startsWith('### '));
    expect(headings).toEqual(ENGLISH_HEADINGS);
  });

  test('english-conversion-strings/AC-16: the readers of template-release read the written section back with the same notes', () => {
    const written = section();
    const updateLines = written.split('\n').filter((line) => isUpdateKop(line));
    expect(updateLines).toEqual(['### When updating']);
    const releases = releasesUit(`# Changelog\n\n## [Unreleased]\n\n${written}`);
    expect(releases).toEqual([{ versie: RELEASE.versie, datum: RELEASE.datum, notities: NOTES }]);
  });

  test.each([
    ['a missing kind', '---\nkind: \n---\n\n- A change.\n'],
    ['no front matter', '- A change.\n'],
    ['an unknown kind', '---\nkind: bugfix\n---\n\n- A change.\n'],
  ])('english-conversion-strings/AC-16: the fragment error for %s lists the English kinds', (_case, text) => {
    expect(fragmentFout('demo.md', text)).toContain('added, changed, fixed, removed, documentation');
  });
});

// --- template-status: the update lines --------------------------------------------------------------------------------

describe('english-conversion-strings/AC-16: template-status writes English', () => {
  test('english-conversion-strings/AC-16: the update lines name the release in English, with and without notes', () => {
    const basis = tijdelijkeMap('english-strings-j-status');
    const template = `${basis}/template`;
    mkdirSync(template);
    const shas = bouwTemplate(template, { totEnMet: '0.4.0' });
    const app = bouwApp({ template, shas, root: `${basis}/app`, versie: '0.2.0' });
    const lines = templateStand(app);
    const note = TEMPLATE_RELEASES.find((release) => release.versie === '0.3.0')?.notities[0] ?? '';
    expect(note).not.toBe('');
    const withNotes = lines.indexOf('When updating to 0.3.0:');
    expect(withNotes, lines.join('\n')).toBeGreaterThanOrEqual(0);
    expect(lines[withNotes + 1]).toBe(`- ${note}`);
    expect(lines, lines.join('\n')).toContain('When updating to 0.4.0: no notes.');
  });
});
