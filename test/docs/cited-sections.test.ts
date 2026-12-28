// A script, a hook or a skill sends its reader to a section of a doc by name. This test keeps each cited section
// findable (spec english-part-tests-retired, AC-19). The rows are a table and no scan: a scan finds words that name no
// heading. A new reference by name gets a row here.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

const ROOT = path.join(import.meta.dirname, '../..');
const ENVIRONMENT = 'docs/ENVIRONMENT.md';
const RUNBOOK = 'docs/operations/agent-doorloop.md';
const NEW_APP = 'docs/nieuwe-app.md';
const GOLDEN = 'docs/gouden-pad.md';

/** The citing file, the doc and the start of the heading. */
type Row = readonly [citing: string, doc: string, heading: string];
const ROWS: readonly Row[] = [
  ['scripts/cloud-omgeving.sh', ENVIRONMENT, 'Opzetten'],
  ['scripts/cloud-setup.sh', ENVIRONMENT, 'Terugval'],
  ['scripts/cloud-setup.sh', ENVIRONMENT, 'Problemen'],
  ['rails/hooks/lib/rolhek.mjs', ENVIRONMENT, 'Grens van de sandbox'],
  ['rails/hooks/lib/rolhek.mjs', ENVIRONMENT, 'Cloud: commit, push, PR en bewijs'],
  ['scripts/kit/meting.mjs', RUNBOOK, 'Metingen lezen'],
  ['scripts/db-generate.sh', RUNBOOK, 'Migratie in de cloud'],
  ['scripts/kit/nieuwe-app.mjs', NEW_APP, 'Harde regels'],
  ['scripts/kit/nieuwe-app.mjs', NEW_APP, 'Standaardwaarden'],
  ['scripts/kit/nieuwe-app.mjs', NEW_APP, 'Fase 3'],
  ['scripts/kit/nieuwe-app.mjs', NEW_APP, 'Fase 8'],
  ['scripts/doctor.sh', NEW_APP, 'Fout → oorzaak'],
  ['scripts/check-snapshot.sh', NEW_APP, 'Een template-update binnenhalen'],
  ['.claude/skills/new-route/SKILL.md', GOLDEN, 'Start with `pnpm new:resource'],
  ['.claude/skills/spec/SKILL.md', GOLDEN, 'Padparameters en foutvolgorde'],
];

type Read = (file: string) => string;
const read: Read = (file) => readFileSync(path.join(ROOT, file), 'utf8');

/** The heading texts of a Markdown text, without the `#` marks and outside fenced blocks. */
function headings(text: string): string[] {
  const found: string[] = [];
  let fence: string | null = null;
  for (const line of text.split('\n')) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark !== undefined) {
      if (fence === null) fence = mark;
      else if (mark.startsWith(fence)) fence = null;
      continue;
    }
    const heading = fence === null ? /^#{1,6} +(.+)$/.exec(line)?.[1] : undefined;
    if (heading !== undefined) found.push(heading);
  }
  return found;
}

/** The rows whose doc has no heading that starts with the cited text. */
const missingSections = (rows: readonly Row[], source: Read): string[] =>
  rows
    .filter(([, doc, start]) => !headings(source(doc)).some((heading) => heading.startsWith(start)))
    .map(([citing, doc, start]) => `${doc}: no heading "${start}", cited by ${citing}`);

describe('english-part-tests-retired/AC-19: a section that is cited by name exists', () => {
  test.each(ROWS)('english-part-tests-retired/AC-19: %s still cites %s, section %s', (citing, doc, heading) => {
    expect(read(citing)).toContain(path.basename(doc));
    // A skill or script may write the name of a command in full; the start of the heading is enough.
    expect(read(citing)).toContain(heading);
  });

  test('english-part-tests-retired/AC-19: every cited section has its heading', () => {
    expect(missingSections(ROWS, read)).toEqual([]);
  });

  test.each(ROWS)('english-part-tests-retired/AC-19: for %s a renamed heading in a copy of %s is named (%s)', (...row) => {
    const [citing, doc, start] = row;
    const copy = read(doc)
      .split('\n')
      .map((line) => (/^#{1,6} /.test(line) ? line.replace(` ${start}`, ' Renamed') : line))
      .join('\n');

    expect(missingSections([row], () => copy)).toEqual([`${doc}: no heading "${start}", cited by ${citing}`]);
  });
});
