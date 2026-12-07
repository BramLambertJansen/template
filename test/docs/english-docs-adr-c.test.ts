// Part test of deel C of the English conversion (spec english-conversion-docs, AC-4): ADRs 0039 to 0063 of
// docs/template/adr/. The base titles, status lines and revision lines are fixed in
// test/scripts/fixtures/english-conversion/docs/deel-c/adrs.json (D7); the verbatim files are the ones the generic
// guard of test/docs/rulebook-english.test.ts reads (D16).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURES = path.join(ROOT, 'test/scripts/fixtures/english-conversion');
const VERBATIM = path.join(FIXTURES, 'rulebook/verbatim');
const ADR_DIR = 'docs/template/adr';
const AC = 'english-conversion-docs/AC-4';

const FILES: readonly string[] = [
  '0039-stack-provider-neutraal-en-toolchain.md',
  '0040-template-app-en-grens-core-app.md',
  '0041-auth-in-de-api.md',
  '0042-database-en-datapad.md',
  '0043-accounts-uitnodigen-mfa-en-beheer.md',
  '0044-tests-buiten-de-sandbox.md',
  '0045-railwerk.md',
  '0046-werkstraat-en-beslisroute.md',
  '0047-generator-new-resource.md',
  '0048-ui-catalogus.md',
  '0049-readiness-en-productie-image.md',
  '0050-achtergrondtaken-en-mail-outbox.md',
  '0051-audit-log-en-avg.md',
  '0052-accountstatus-en-laatste-login.md',
  '0053-adr-archief.md',
  '0054-gebouwd-in-de-bouw-pr.md',
  '0056-functionele-ui-in-een-pr.md',
  '0057-risicogestuurde-werkstraat.md',
  '0058-beperkte-fixroute-en-volledige-featurestraat.md',
  '0059-leerlus-van-app-naar-template.md',
  '0060-bestandsopslag-als-poort.md',
  '0061-claude-sandbox-werkstraat.md',
  '0062-spec-en-bouw-in-een-pr.md',
  '0063-compacte-kennisbasis-en-lichtere-werkstraat.md',
];

interface BaseEntry {
  file: string;
  title: string;
  status: string;
  revisions: string[];
}

// The Dutch base text lives in a fixture under the language-check exception of test/scripts/fixtures/english-conversion/.
const ENTRIES = unsafeCast<BaseEntry[]>(
  JSON.parse(readFileSync(path.join(FIXTURES, 'docs/deel-c/adrs.json'), 'utf8')),
  'fixture is a JSON array of this shape',
);

const STATUS = /^Status: (accepted|proposed|withdrawn|superseded by \d{4})$/;
const TRANSLATED = /^Revised: \d{4}-\d{2}-\d{2}: translated to English \(ADR 0116, phase 4\); no change in decision$/;

const verbatimFile = (name: string): string => path.join(VERBATIM, `${`${ADR_DIR}/${name}`.replaceAll('/', '__')}.json`);

/** The problems of one ADR text against its base entry; empty means it satisfies AC-4 (the verbatim file is checked apart). */
function problems(name: string, text: string, entry: BaseEntry): string[] {
  const lines = text.split('\n');
  const found: string[] = [];
  if (!(lines[0] ?? '').startsWith(`# ${name.slice(0, 4)} — `)) found.push('title: first line is not `# NNNN — `');
  const status = lines.filter((line) => line.startsWith('Status: '));
  if (status.length !== 1 || !STATUS.test(status[0] ?? '')) found.push('status: not exactly one English status line');
  if (lines.filter((line) => TRANSLATED.test(line)).length !== 1) found.push('translated: not exactly one translated line');
  for (const revision of entry.revisions) {
    if (!lines.includes(`Revised: ${revision}`)) found.push(`revision: missing line Revised: ${revision.slice(0, 40)}`);
  }
  if (lines.some((line) => line.startsWith('Herzien:'))) found.push('label: a line still starts with the Dutch label');
  return found;
}

const adrText = (name: string): string => readFileSync(path.join(ROOT, ADR_DIR, name), 'utf8');

describe(`${AC}: the fixture`, () => {
  test(`${AC}: the fixture names exactly the 24 files of the list, in order`, () => {
    expect(FILES).toHaveLength(24);
    expect(ENTRIES.map((entry) => entry.file)).toEqual([...FILES]);
  });
});

describe(`${AC}: the listed ADRs at the head`, () => {
  test.each(FILES)(`${AC}: %s exists`, (name) => {
    expect(existsSync(path.join(ROOT, ADR_DIR, name))).toBe(true);
  });

  test.each(FILES)(`${AC}: %s has the English status, the translated line, the kept revisions and a Revised label`, (name) => {
    const entry = ENTRIES.find((candidate) => candidate.file === name);
    expect(entry, name).toBeDefined();
    if (entry === undefined) return;
    expect(problems(name, adrText(name), entry)).toEqual([]);
  });

  test.each(FILES)(`${AC}: %s has its verbatim file`, (name) => {
    expect(existsSync(verbatimFile(name)), verbatimFile(name)).toBe(true);
  });
});

describe(`${AC}: the test is red on the Dutch base of each listed ADR`, () => {
  const base = (entry: BaseEntry): string =>
    `${entry.title}\n\n${entry.status}\n\n${entry.revisions.map((revision) => `Herzien: ${revision}`).join('\n')}\n`;

  test.each(FILES)(`${AC}: %s fails on its base header`, (name) => {
    const entry = ENTRIES.find((candidate) => candidate.file === name);
    expect(entry, name).toBeDefined();
    if (entry === undefined) return;
    const found = problems(name, base(entry), entry);
    expect(found.length).toBeGreaterThan(0);
    expect(found.some((problem) => problem.startsWith('status:'))).toBe(true);
    expect(found.some((problem) => problem.startsWith('translated:'))).toBe(true);
  });

  test(`${AC}: an English header that satisfies every assertion yields no problem`, () => {
    const entry: BaseEntry = { file: '0041-x.md', title: '# 0041 — Title', status: 'Status: accepted', revisions: ['2026-01-01: kept'] };
    const text = [
      entry.title,
      '',
      'Status: accepted',
      '',
      'Revised: 2026-01-01: kept',
      'Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision',
      '',
    ].join('\n');
    expect(problems('0041-x.md', text, entry)).toEqual([]);
  });
});
