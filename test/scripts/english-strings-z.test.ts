// Part Z of spec english-conversion-strings (D16, AC-33, AC-34): the ADR, design and PR templates and the visible text
// of the lesson issue form are English at the head, and the lesson readers give the same result for a PR body or an
// issue submission filled from the head templates as for the same filling of the base templates. The Markdown units are
// of kind `prose`, which the shared helper's `UnitKind` does not hold, so this file runs the rule 7 checks itself with
// the helper's fixture reader and the same judge (`isDutch` plus the recall words of the kit).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { heelWoord } from '../../rails/hooks/lib/ac-dekking.mjs';
import { canonical, conceptOf, readWords } from '../../rails/hooks/lib/bilingual.mjs';
import { extractUnits } from '../../scripts/kit/check-language.mjs';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { leesGesloten } from '../../scripts/kit/leerpunt-bewijs.mjs';
import {
  bewijsPlan,
  bodyKoppen,
  leesLeerpuntSectie,
  leesSjabloon,
  PLEK_SCHRAPPEN,
  plekVan,
  regelFout,
  toetsBody,
} from '../../scripts/kit/leerpunt.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { namedAcIds, parseFixture, ROOT, STRING_CLASSES, STRINGS_FIXTURES } from './helpers/english-part.ts';

interface Unit {
  kind: string;
  text: string;
  line: number;
}

const unitsOf = unsafeCast<(file: string, text: string) => Unit[]>(extractUnits, 'JS module without types');
const dutch = unsafeCast<(text: string, keywords: readonly string[]) => boolean>(isDutch, 'JS module without types');
const keywordsOf = unsafeCast<(root: string) => string[]>(readParserKeywords, 'JS module without types');
const wholeWord = unsafeCast<(name: string) => RegExp>(heelWoord, 'JS module without types');

const RAW: unknown = JSON.parse(readFileSync(path.join(STRINGS_FIXTURES, 'z.json'), 'utf8'));
const FIXTURE = parseFixture(RAW);
const KEYWORDS = keywordsOf(ROOT);
const ISSUE_FORM = '.github/ISSUE_TEMPLATE/leerpunt.yml';
const PR_TEMPLATE = '.github/pull_request_template.md';
const MARKDOWN = ['docs/adr/_template.md', 'docs/ontwerp/_template.md', PR_TEMPLATE];
/** Kept classes whose entry must still be present (D10); `ui-text` and `other-track` entries may be released. */
const MUST_STAY: readonly string[] = ['parsed-dutch', 'dutch-on-purpose', 'quote'];

/** The unit kinds judged per file: Markdown prose; the issue form's YAML values and its comment (not its path). */
const kindsOf = (file: string): readonly string[] => (file.endsWith('.md') ? ['prose'] : ['string', 'comment']);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

/** The Dutch words of the kit, lower case (as the shared helper reads them). */
const RECALL_WORDS: ReadonlySet<string> = new Set(
  strings(
    Reflect.get(Object(JSON.parse(readFileSync(path.join(ROOT, '.kit/parser-dutch-words.json'), 'utf8'))), 'words'),
  ),
);

/** The words of a text, camelCase split, lower case (copied from the shared helper). */
const wordsOf = (value: string): string[] =>
  (
    value
      .replaceAll(/\\[a-zA-Z]/g, ' ')
      .replaceAll(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
      .match(/\p{L}{2,}/gu) ?? []
  ).map((word) => word.toLowerCase());

const isRecall = (value: string): boolean =>
  !dutch(value, KEYWORDS) && wordsOf(value).some((word) => RECALL_WORDS.has(word));
const keptHas = (file: string, value: string): boolean =>
  FIXTURE.kept.some((entry) => entry.file === file && entry.text === value);
const unitsIn = (file: string, value: string): Unit[] =>
  unitsOf(file, value).filter((unit) => kindsOf(file).includes(unit.kind));

function git(args: readonly string[]): { status: number | null; stdout: string } {
  const result = spawnSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { status: result.status, stdout: result.stdout };
}

/** A file at the base; a base missing from the clone throws (Check rule 7g), it never skips. */
function atBase(file: string, base: string = FIXTURE.base): string {
  if (git(['cat-file', '-e', `${base}^{commit}`]).status !== 0)
    throw new Error(
      `part z: base ${base} is not in this clone; run git fetch --unshallow (spec english-conversion-strings, Check rule 7g)`,
    );
  const blob = git(['show', `${base}:${file}`]);
  if (blob.status !== 0) throw new Error(`part z: ${file} is not in base ${base}`);
  return blob.stdout;
}

const atHead = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');

/** The Dutch units and recall hits of a file at the head, outside the kept list. */
function headFindings(file: string): string[] {
  return unitsIn(file, atHead(file)).flatMap((unit) => {
    if (keptHas(file, unit.text)) return [];
    const label = `${file}:${String(unit.line)} ${unit.kind}: ${unit.text}`;
    if (dutch(unit.text, KEYWORDS)) return [`Dutch ${label}`];
    return isRecall(unit.text) ? [`recall ${label}`] : [];
  });
}

const hasDutchAtBase = (file: string): boolean =>
  unitsIn(file, atBase(file)).some((unit) => dutch(unit.text, KEYWORDS) || isRecall(unit.text));

// ---- the issue form, parsed from its raw text so the rendering uses the form's own words ----

interface FormField {
  type: string;
  id: string;
  label: string;
  description: string;
  options: string[];
}

const unquote = (value: string): string => {
  const trimmed = value.trim();
  return trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed.slice(1, -1) : trimmed;
};

function setKey(field: FormField, key: string, value: string): void {
  if (key === 'id') field.id = value;
  else if (key === 'label') field.label = value;
  else if (key === 'description') field.description = value;
}

/** The fields of an issue form in the fixed layout of `leerpunt-sjabloon.test.ts`, with their words as written. */
function formFields(raw: string): FormField[] {
  const fields: FormField[] = [];
  let inOptions = false;
  for (const line of raw.split('\n')) {
    const type = /^ {2}- type: (\S+)/.exec(line);
    if (type !== null) {
      fields.push({ type: type[1] ?? '', id: '', label: '', description: '', options: [] });
      inOptions = false;
      continue;
    }
    const field = fields.at(-1);
    if (field === undefined) continue;
    if (/^ {6}options:\s*$/.test(line)) {
      inOptions = true;
      continue;
    }
    const option = /^ {8}- (.+)$/.exec(line);
    if (inOptions && option !== null) {
      field.options.push(unquote(option[1] ?? ''));
      continue;
    }
    inOptions = false;
    const key = /^ {4,6}(id|label|description): (.+)$/.exec(line);
    if (key !== null) setKey(field, key[1] ?? '', unquote(key[2] ?? ''));
  }
  return fields;
}

const SAMPLE_SHA = 'eb57d9787e7ad886cd867b10eab3332970298c87';

/** The three rationale lines, with the part words the form's own description of the field names. */
function rationaleLines(description: string): string[] {
  const named = readWords('rationalePart')
    .filter((word) => description.includes(word))
    .sort((a, b) => description.indexOf(a) - description.indexOf(b));
  return named.map((word, index) => `- ${word} sample ${String(index + 1)}`);
}

/** A sample answer per field: the first option of a dropdown, rationale lines, a SHA, else a fixed text. */
function answerOf(field: FormField, place: string): string {
  if (field.type === 'dropdown') return field.options[0] ?? '';
  if (field.id === 'onderbouwing')
    return canonical('lessonPlace', place) === PLEK_SCHRAPPEN
      ? rationaleLines(field.description).join('\n')
      : '_No response_';
  if (field.id === 'template_sha') return SAMPLE_SHA;
  return `sample answer for ${field.id}`;
}

/** A submission as GitHub renders it: each label as a `### ` heading, an empty line, the answer. */
function renderSubmission(raw: string): string {
  const fields = formFields(raw);
  const place = fields.find((field) => field.id === 'ladder')?.options[0] ?? '';
  return fields.map((field) => `### ${field.label}\n\n${answerOf(field, place)}\n`).join('\n');
}

/** The canonical kind and place of a submission. */
function kindAndPlace(body: string): { kind: string; place: string } {
  const kindHeading = bodyKoppen(body).find(({ kop }) => canonical('issueFormHeading', kop) === 'Soort');
  const kind = kindHeading?.waarde ?? '';
  return { kind: canonical('lessonKind', kind) ?? kind, place: plekVan(body) };
}

// ---- the PR body, filled from the template's own lesson line forms ----

/** Fixed sample values per placeholder name, Dutch and English; an unknown placeholder fails the test by name. */
const SAMPLES: Readonly<Record<string, string>> = {
  testpad: 'test/x.test.ts',
  'test path': 'test/x.test.ts',
  a: '1',
  model: 'sample-model',
  reden: 'sample reason',
  reason: 'sample reason',
  voor: '10',
  before: '10',
  na: '5',
  after: '5',
  bron: 'ci',
  source: 'ci',
};
const DIFF = new Set(['test/x.test.ts', '.claude/skills/x/SKILL.md']);

/** The lesson heading and the `- #<nr>: …` line forms inside its comment. */
function lessonForms(template: string): { heading: string; forms: string[] } {
  let current = '';
  let heading = '';
  const forms: string[] = [];
  for (const line of template.split('\n')) {
    if (/^## /.test(line)) current = line.trim();
    else if (/^- #<[^>]+>:/.test(line) && (heading === '' || heading === current)) {
      heading = current;
      forms.push(line.replace(/\s*--!?>\s*$/, ''));
    }
  }
  return { heading, forms };
}

/** One line per alternative of a `<A|B|C>` group, every other placeholder filled from SAMPLES. */
function fillForm(form: string): string[] {
  const group = /<([^<>]*\|[^<>]*)>/.exec(form);
  const lines = group === null ? [form] : (group[1] ?? '').split('|').map((alt) => form.replace(group[0], alt));
  return lines.map((line) =>
    line.replaceAll(/<([^<>]+)>/g, (whole, name: string) => {
      if (name === 'nr') return whole;
      const sample = SAMPLES[name];
      if (sample === undefined) throw new Error(`part z: unknown placeholder ${whole} in line form: ${form}`);
      return sample;
    }),
  );
}

/** The template with the lesson comment replaced by filled lines, numbered from #101. */
function fillPrBody(template: string): { body: string; numbers: number[] } {
  const { heading, forms } = lessonForms(template);
  const lines = forms.flatMap(fillForm).map((line, index) => line.replace('<nr>', String(101 + index)));
  const start = template.indexOf(`${heading}\n`);
  const open = template.indexOf('<!--', start);
  const close = template.indexOf('-->', open);
  if (heading === '' || start === -1 || open === -1 || close === -1) return { body: template, numbers: [] };
  const body = `${template.slice(0, open)}${lines.join('\n')}${template.slice(close + 3)}`;
  return { body, numbers: lines.map((_, index) => 101 + index) };
}

/** What the lesson readers make of a PR body filled from a PR template, with closed issues from an issue form. */
function readPrBody(template: string, issueForm: string) {
  const { body, numbers } = fillPrBody(template);
  const issueBody = renderSubmission(issueForm);
  const nodes = numbers.map((number) => ({ number, body: issueBody, labels: { nodes: [{ name: 'leerpunt' }] } }));
  const gesloten = leesGesloten({
    data: { repository: { pullRequest: { closingIssuesReferences: { nodes } } } },
  });
  const records = leesLeerpuntSectie(body);
  return {
    records,
    errors: records.map((record) => regelFout(record, DIFF)),
    plan: bewijsPlan({ gesloten, body, diff: [...DIFF] }),
  };
}

describe('english-conversion-strings/AC-33: the Markdown templates of part Z', () => {
  test('english-conversion-strings/AC-33: the fixture has its part, area, base, sorted files and lists', () => {
    expect(FIXTURE.part).toBe('z');
    expect(FIXTURE.base).toMatch(/^[0-9a-f]{40}$/);
    expect([...FIXTURE.files].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))).toEqual(FIXTURE.files);
    expect([...FIXTURE.area].sort()).toEqual([...FIXTURE.files].sort());
    expect(Object.keys(FIXTURE.acIds).filter((file) => !FIXTURE.files.includes(file))).toEqual([]);
    expect(FIXTURE.deferred).toEqual([]);
    const kept = isRecord(RAW) && Array.isArray(RAW.kept) ? RAW.kept.filter(isRecord) : [];
    for (const entry of kept.filter((item) => item.class === 'other-track'))
      expect(typeof entry.owner, `other-track entry without owner: ${String(entry.text)}`).toBe('string');
  });

  test('english-conversion-strings/AC-33: every file of the area has a Dutch unit or recall hit at the base, and only those are listed', () => {
    const counted = FIXTURE.area.filter(hasDutchAtBase);
    expect(counted).toEqual(FIXTURE.files);
  });

  test('english-conversion-strings/AC-33: a missing base commit throws naming git fetch --unshallow', () => {
    expect(() => atBase(PR_TEMPLATE, '0'.repeat(40))).toThrow(/git fetch --unshallow/);
    expect(() => atBase(PR_TEMPLATE)).not.toThrow();
  });

  test('english-conversion-strings/AC-33: the AC ids of each listed file are the ids it named at the base, still named at the head', () => {
    for (const file of FIXTURE.files) {
      const stored = (FIXTURE.acIds[file] ?? []).map((id) => `${id.ns}/AC-${String(id.ac)}`);
      expect([...stored].sort(), `${file}: acIds against the base`).toEqual([...namedAcIds(atBase(file))].sort());
      const lost = stored.filter((id) => !wholeWord(id).test(atHead(file)));
      expect(lost, `${file}: AC ids lost at the head`).toEqual([]);
    }
  });

  test('english-conversion-strings/AC-33: every kept entry has a class of the set, and parsed-dutch, dutch-on-purpose and quote entries are still present', () => {
    for (const entry of FIXTURE.kept) {
      expect(STRING_CLASSES, `${entry.file}: ${entry.text}`).toContain(entry.class);
      if (!MUST_STAY.includes(entry.class)) continue;
      const units = existsSync(path.join(ROOT, entry.file)) ? unitsIn(entry.file, atHead(entry.file)) : [];
      expect(
        units.some((unit) => unit.text === entry.text),
        `${entry.file}: kept ${entry.class} entry gone: ${entry.text}`,
      ).toBe(true);
    }
  });

  for (const file of MARKDOWN)
    test(`english-conversion-strings/AC-33: ${file} holds no Dutch prose unit and no recall hit outside the kept list`, () => {
      expect(headFindings(file)).toEqual([]);
    });

  test('english-conversion-strings/AC-33: a PR body filled from the head PR template reads as the same body filled from the base template', () => {
    const head = readPrBody(atHead(PR_TEMPLATE), atHead(ISSUE_FORM));
    const base = readPrBody(atBase(PR_TEMPLATE), atBase(ISSUE_FORM));
    expect(base.records.length, 'base: lesson line forms found and read').toBeGreaterThanOrEqual(4);
    expect(base.errors, 'base: every filled line form is valid').toEqual(base.records.map(() => null));
    expect(head.records).toEqual(base.records);
    expect(head.errors).toEqual(base.errors);
    expect(head.plan).toEqual(base.plan);
  });
});

describe('english-conversion-strings/AC-34: the lesson issue form of part Z', () => {
  test('english-conversion-strings/AC-34: a submission rendered from the head form is a complete lesson with the kind and place of the base submission', () => {
    const headForm = atHead(ISSUE_FORM);
    const headBody = renderSubmission(headForm);
    const baseBody = renderSubmission(atBase(ISSUE_FORM));
    expect(formFields(headForm).map((field) => field.label)).not.toContain('');
    expect(toetsBody(headBody, leesSjabloon(headForm))).toEqual([]);
    expect(toetsBody(headBody, leesSjabloon(atBase(ISSUE_FORM)))).toEqual([]);
    expect(toetsBody(baseBody, leesSjabloon(atBase(ISSUE_FORM)))).toEqual([]);
    // Every label and option of the real form reads back as the base form (K1), not only the first option.
    expect(leesSjabloon(headForm)).toEqual(leesSjabloon(atBase(ISSUE_FORM)));
    const base = kindAndPlace(baseBody);
    expect(base.place).toBe(PLEK_SCHRAPPEN);
    expect(conceptOf('lessonKind').pairs.map(([word]) => word)).toContain(base.kind);
    expect(kindAndPlace(headBody)).toEqual(base);
  });

  test('english-conversion-strings/AC-34: the form name, title prefix, descriptions, labels and options hold no Dutch unit outside the kept list', () => {
    expect(headFindings(ISSUE_FORM)).toEqual([]);
  });

  test('english-conversion-strings/AC-34: the file name and the applied label leerpunt are unchanged', () => {
    expect(existsSync(path.join(ROOT, ISSUE_FORM))).toBe(true);
    const labels = (form: string): string[] => form.split('\n').filter((line) => /^labels:/.test(line));
    expect(labels(atHead(ISSUE_FORM))).toEqual(['labels: [leerpunt]']);
    expect(labels(atHead(ISSUE_FORM))).toEqual(labels(atBase(ISSUE_FORM)));
  });

  test('english-conversion-strings/AC-34: leesSjabloon reads an English form with the Dutch labels and options of the Dutch form', () => {
    const dutchForm = readFileSync(path.join(STRINGS_FIXTURES, 'z-form-nl.yml'), 'utf8');
    const englishForm = readFileSync(path.join(STRINGS_FIXTURES, 'z-form-en.yml'), 'utf8');
    const english = formFields(englishForm).map((field) => field.label);
    expect(english.map((label) => canonical('issueFormHeading', label) !== label)).toEqual(english.map(() => true));
    expect(leesSjabloon(englishForm)).toEqual(leesSjabloon(dutchForm));
    expect(toetsBody(renderSubmission(englishForm), leesSjabloon(englishForm))).toEqual([]);
  });
});
