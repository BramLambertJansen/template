import { describe, expect, test } from 'vitest';
import { decideTransition, documentKind } from '../../rails/hooks/lib/document-state.mjs';

// compacte-kennisbasis-rails PR 2 (docs/specs/compacte-kennisbasis-rails.md, ADR 0063 point 1 and 4, ADR 0053 point 2):
// `documentKind` knows the archive and the template specs; `decideTransition` then gives `a4` on an archived ADR.
const ARCHIVE = 'docs/adr/archief/0096-oud.md';

const adr = (status: string, decision = 'Something.'): string =>
  `# 0096 — Old\n\nStatus: ${status}\n\n## Besluit\n\n${decision}\n`;

describe('compacte-kennisbasis-rails/AC-2: documentKind knows the archive', () => {
  test.each([
    ['docs/adr/archief/0096-oud.md', 'adr'],
    ['docs/adr/0096-oud.md', 'adr'],
  ])('compacte-kennisbasis-rails/AC-2 documentKind(%s) is %s', (path, kind) => {
    expect(documentKind(path)).toBe(kind);
  });

  test.each([
    'docs/adr/archief/README.md',
    'docs/adr/archief/_sjabloon.md',
    'docs/adr/archief/sub/0096-oud.md',
    'docs/adr/archief/096-oud.md',
    'docs/archief/0096-oud.md',
  ])('compacte-kennisbasis-rails/AC-2 documentKind(%s) is no ADR', (path) => {
    expect(documentKind(path)).toBeNull();
  });
});

describe('compacte-kennisbasis-rails/AC-2: every change or removal in archief/ gives a4', () => {
  test.each([
    ['vervallen', 'vervallen'],
    ['vervangen door 0060', 'vervangen door 0060'],
    ['geaccepteerd', 'geaccepteerd'],
  ])('compacte-kennisbasis-rails/AC-2 a changed text with status %s: a4', (_name, status) => {
    expect(decideTransition(ARCHIVE, adr(status), adr(status, 'Something else.')).result).toBe('a4');
  });

  test('compacte-kennisbasis-rails/AC-2 a removed archived ADR: a4', () => {
    expect(decideTransition(ARCHIVE, adr('vervallen'), '').result).toBe('a4');
  });

  test('compacte-kennisbasis-rails/AC-2 an archived ADR back to proposed: a4', () => {
    expect(decideTransition(ARCHIVE, adr('vervallen'), adr('voorgesteld')).result).toBe('a4');
  });

  // Owner decision: every change is refused; `a4` or `geweigerd` does not matter.
  test('compacte-kennisbasis-rails/AC-2 only the status changed (withdrawn to superseded by 0060): not allowed', () => {
    expect(['a4', 'geweigerd']).toContain(
      decideTransition(ARCHIVE, adr('vervallen'), adr('vervangen door 0060')).result,
    );
  });

  test('compacte-kennisbasis-rails/AC-2 an unchanged archived ADR: vrij', () => {
    expect(decideTransition(ARCHIVE, adr('vervallen'), adr('vervallen')).result).toBe('vrij');
  });
});

describe('compacte-kennisbasis-rails/AC-5: documentKind recognizes docs/template/specs/ as a spec', () => {
  test.each(['docs/template/specs/demo.md', 'docs/template/specs/demo-twee.md', 'docs/specs/demo.md'])(
    'compacte-kennisbasis-rails/AC-5 documentKind(%s) is spec',
    (path) => {
      expect(documentKind(path)).toBe('spec');
    },
  );

  test.each([
    'docs/template/specs/_template.md',
    'docs/template/specs/sub/demo.md',
    'docs/template/demo.md',
    'docs/template/specs/Demo.md',
  ])('compacte-kennisbasis-rails/AC-5 documentKind(%s) is no spec', (path) => {
    expect(documentKind(path)).toBeNull();
  });

  test('compacte-kennisbasis-rails/AC-5 a changed approved spec under docs/template/specs/ is a decision, no refusal', () => {
    const spec = (text: string) =>
      `---\nstatus: goedgekeurd\nnamespace: demo\n---\n\n# Demo\n\n## Hergebruik en UX\n\n${text}\n`;
    expect(decideTransition('docs/template/specs/demo.md', spec('Kit.'), spec('Another kit.'))).toStrictEqual({
      result: 'besluit',
      fresh: false,
    });
  });
});
