import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// The app starter ships trimmed spec and ADR templates (docs/plans/backlog/split-inventory.md, manifest gaps).
// They must not point at kit-only rules or tooling the app does not have.

const REAL_REPO = path.join(import.meta.dirname, '../..');
const TEMPLATES = ['starter/docs/specs/_template.md', 'starter/docs/specs/_mini.md', 'starter/docs/adr/_template.md'];

const KIT_ONLY: [string, RegExp, [string, ...string[]]][] = [
  ['an R-id', /\bR-[A-Z]+-\d+/, ['R-WORK-04', 'see R-DB-05']],
  ['the ratchet', /ratchet/i, ['pnpm ratchet', 'Ratchet']],
  ['a template ADR number', /\bADR \d{4}\b/, ['ADR 0046', '(ADR 0104)']],
  ['framework.md', /framework(\.md|\s§)/i, ['docs/framework.md', 'framework §8']],
  ['facts.mjs', /feiten|facts\.mjs/, ['node scripts/kit/facts.mjs integrations']],
  ['check-docs', /check-docs/, ['`check-docs` checks the path']],
  ['scripts/kit', /scripts\/kit/, ['node scripts/kit/facts.mjs']],
  ['a kit spec name', /\(spec [a-z-]+/, ['(spec spec-koppen)', '(spec ac-toets, AC-7)']],
];

function read(rel: string): string {
  return readFileSync(path.join(REAL_REPO, rel), 'utf8');
}

describe('starter spec and ADR templates', () => {
  test.each(TEMPLATES)('%s exists and names no kit-only rule or tooling', (rel) => {
    const text = read(rel);

    for (const [, pattern, forms] of KIT_ONLY) expectAbsent(text, pattern, { recognizes: forms });
  });

  test.each(TEMPLATES)('%s is not listed in the starter manifest (the overlay is the only source)', (rel) => {
    const manifest = read('.kit/starter.json');
    const kitPath = rel.replace(/^starter\//, '');

    expect(manifest).not.toContain(`"${kitPath}"`);
  });

  test.each(['starter/docs/specs/_template.md', 'starter/docs/specs/_mini.md'])(
    '%s keeps the sections and the AC id format an app needs',
    (rel) => {
      const text = read(rel);

      for (const heading of ['## Goal', '## Roles and who sees what', '## Routes and error codes'])
        expect(text, heading).toContain(heading);
      expect(text).toContain('## Acceptance criteria');
      expect(text).toContain('## Open questions');
      expect(text).toContain('## Data changes (with grants)');
      expect(text).toMatch(/\*\*<namespace>\/AC-1\*\*/);
      expect(text).toMatch(/^status: proposed/m);
    },
  );

  test('the ADR template keeps its four sections', () => {
    const text = read('starter/docs/adr/_template.md');

    for (const heading of ['## Context', '## Decision', '## Alternatives', '## Consequences'])
      expect(text, heading).toContain(heading);
  });

  test('the referenced starter golden path and its cited section exist', () => {
    expect(existsSync(path.join(REAL_REPO, 'starter/docs/golden-path.md'))).toBe(true);
    expect(read('starter/docs/golden-path.md')).toContain('## Path parameters and error order');

    for (const file of ['starter/docs/specs/_template.md', 'starter/docs/specs/_mini.md'])
      expect(read(file), file).toContain('"Path parameters\nand error order"');
  });
});
