import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { documentInfo } from '../../rails/hooks/lib/document-state.mjs';
import { canRecordStatus, readRegistry } from '../../rails/hooks/lib/task-authority.mjs';

const SPEC = 'docs/specs/framework-task.md';
const ADR = 'docs/adr/0027-framework-task.md';
const TEMPLATE = 'BramLambertJansen/template';
const BRANCH = 'feat/framework-task';
const SOURCE = 'src/core/web/ui/example.tsx';
const SHA = 'a'.repeat(40);
const PROPOSED = '---\nstatus: voorstel\nnamespace: framework-task\n---\n\n# Task\n\nExact scope.\n';
const APPROVED = PROPOSED.replace('status: voorstel', 'status: goedgekeurd');
const BUILT = PROPOSED.replace('status: voorstel', `status: gebouwd # #42; gevalideerd: ${SHA}`);
const ADR_PROPOSED = '# 0027 — Task\n\nStatus: voorgesteld — 2026-10-13.\n\n## Besluit\n\nExact content.\n';
const ADR_ACCEPTED = ADR_PROPOSED.replace('Status: voorgesteld', 'Status: geaccepteerd');
const SPEC_CANONICAL = PROPOSED.replace('status: voorstel\n', '');
const DIGEST = createHash('sha256').update(SPEC_CANONICAL).digest('hex');

interface Decision {
  file: string;
  digest: string;
  repository: string;
  branch: string;
  status: string;
  paths: string[];
}

interface Registry {
  version: 1;
  requiredChecks: string[];
  decisions: Decision[];
}

interface Authority {
  registry: Registry;
  repository: string;
  branch: string;
  trusted: (file: string) => string | null;
  working: (file: string) => string | null;
  safe: (file: string) => boolean;
}

function decision(overrides: Partial<Decision> = {}): Decision {
  return {
    file: SPEC,
    digest: DIGEST,
    repository: TEMPLATE,
    branch: BRANCH,
    status: 'goedgekeurd',
    paths: [SOURCE],
    ...overrides,
  };
}

function registry(decisions: Decision[] = [decision()]): Registry {
  return { version: 1, requiredChecks: ['gate:fast'], decisions };
}

function authority(overrides: Partial<Authority> = {}): Authority {
  return {
    registry: registry(),
    repository: TEMPLATE,
    branch: BRANCH,
    trusted: (file) => (file === SPEC ? PROPOSED : null),
    working: (file) => (file === SPEC ? APPROVED : null),
    safe: () => true,
    ...overrides,
  };
}

describe('documentInfo: separate content and derived status', () => {
  test('the digest removes exactly the status line and normalizes CRLF', () => {
    const proposed = documentInfo(SPEC, PROPOSED);

    expect(proposed).toStrictEqual({ kind: 'spec', status: 'voorstel', canonical: SPEC_CANONICAL, digest: DIGEST });
    expect(documentInfo(SPEC, APPROVED)?.digest).toBe(DIGEST);
    expect(documentInfo(SPEC, BUILT)?.digest).toBe(DIGEST);
    expect(documentInfo(SPEC, PROPOSED.replaceAll('\n', '\r\n'))?.canonical).toBe(SPEC_CANONICAL);
  });

  test.each([
    { name: 'body', text: PROPOSED.replace('Exact scope.', 'Extended scope.') },
    { name: 'frontmatter', text: PROPOSED.replace('namespace: framework-task', 'namespace: andere-taak') },
    { name: 'whitespace in the content', text: PROPOSED.replace('Exact scope.', ' Exact scope.') },
    { name: 'last newline', text: PROPOSED.slice(0, -1) },
  ])('$name changes the digest', ({ text }) => {
    const info = documentInfo(SPEC, text);

    expect(info).not.toBeNull();
    expect(info?.digest).not.toBe(DIGEST);
  });

  // CHANGED (gebouwd-zonder-nummer/AC-17, ADR 0104): an old `status: gebouwd` reads as `goedgekeurd`.
  test.each([
    ['voorstel', 'voorstel'],
    ['goedgekeurd', 'goedgekeurd'],
    ['gebouwd', 'goedgekeurd'],
    ['vervallen', 'vervallen'],
  ])('spec status %s is valid', (status, gelezen) => {
    expect(documentInfo(SPEC, PROPOSED.replace('status: voorstel', `status: ${status}`))?.status).toBe(gelezen);
  });

  test.each(['voorgesteld', 'geaccepteerd', 'vervangen door 0028', 'vervallen'])('ADR status %s is valid', (status) => {
    expect(documentInfo(ADR, ADR_PROPOSED.replace('Status: voorgesteld', `Status: ${status}`))?.status).toBe(status);
  });

  test('an ADR status does not change the content digest', () => {
    const proposed = documentInfo(ADR, ADR_PROPOSED);

    expect(proposed?.kind).toBe('adr');
    expect(documentInfo(ADR, ADR_ACCEPTED)?.canonical).toBe(proposed?.canonical);
    expect(documentInfo(ADR, ADR_ACCEPTED)?.digest).toBe(proposed?.digest);
  });

  test.each([
    { name: 'wrong file', file: 'README.md', text: APPROVED },
    { name: 'spec without frontmatter', file: SPEC, text: 'status: goedgekeurd\n\n# Task\n' },
    { name: 'unclosed frontmatter', file: SPEC, text: '---\nstatus: goedgekeurd\n# Task\n' },
    { name: 'status only in body', file: SPEC, text: '---\nnamespace: taak\n---\nstatus: goedgekeurd\n' },
    { name: 'duplicate spec status', file: SPEC, text: APPROVED.replace('namespace:', 'status: voorstel\nnamespace:') },
    { name: 'extra spec status in body', file: SPEC, text: `${APPROVED}\nstatus: voorstel\n` },
    { name: 'ADR status in spec', file: SPEC, text: PROPOSED.replace('status: voorstel', 'status: geaccepteerd') },
    {
      name: 'unknown spec status',
      file: SPEC,
      text: PROPOSED.replace('status: voorstel', 'status: goedgekeurd-extra'),
    },
    { name: 'invalid frontmatter line', file: SPEC, text: PROPOSED.replace('namespace:', 'namespace') },
    { name: 'ADR gebouwd', file: ADR, text: ADR_PROPOSED.replace('Status: voorgesteld', 'Status: gebouwd') },
    { name: 'duplicate ADR status', file: ADR, text: `${ADR_PROPOSED}\nStatus: geaccepteerd\n` },
    { name: 'ADR status under decision', file: ADR, text: '# 0027 — Task\n\n## Besluit\n\nStatus: geaccepteerd\n' },
    { name: 'too short replacement number', file: ADR, text: ADR_PROPOSED.replace('voorgesteld', 'vervangen door 28') },
  ])('$name gives no document evidence', ({ file, text }) => {
    expect(documentInfo(file, text)).toBeNull();
  });
});

// CHANGED (spec gebouwd-zonder-nummer, ADR 0095): the cases of `changeStatus` are gone with `pnpm docs:status`.

// AC-15: readRegistry stays tolerant and strict: old main commits with records are still read (status-git.mjs).
describe('readRegistry: strict owner decisions', () => {
  test('the complete fixture is read unchanged', () => {
    const expected = registry();

    expect(readRegistry(JSON.stringify(expected))).toStrictEqual(expected);
  });

  // CHANGED (spec padtabel AC-14, ADR 0079, owner approval 2026-11-04): a registry without `decisions` was refused;
  // since the decision records were withdrawn it is the normal form and is read with an empty list.
  test('missing decisions are read as an empty list', () => {
    expect(readRegistry(JSON.stringify({ version: 1, requiredChecks: ['gate:fast'] }))).toStrictEqual({
      version: 1,
      requiredChecks: ['gate:fast'],
      decisions: [],
    });
  });

  test.each([
    { name: 'no JSON', text: '{' },
    { name: 'null', text: 'null' },
    { name: 'array', text: '[]' },
    { name: 'missing version', text: JSON.stringify({ requiredChecks: ['gate:fast'], decisions: [] }) },
    { name: 'missing checks', text: JSON.stringify({ version: 1, decisions: [] }) },
    { name: 'unknown version', text: JSON.stringify({ ...registry(), version: 2 }) },
    { name: 'unknown key', text: JSON.stringify({ ...registry(), approved: true }) },
    { name: 'checks as text', text: JSON.stringify({ ...registry(), requiredChecks: 'gate:fast' }) },
    { name: 'check as a number', text: JSON.stringify({ ...registry(), requiredChecks: [1] }) },
    { name: 'decisions as an object', text: JSON.stringify({ ...registry(), decisions: {} }) },
  ])('$name is refused', ({ text }) => {
    expect(() => readRegistry(text)).toThrow();
  });

  test.each(['file', 'digest', 'repository', 'branch', 'status', 'paths'])(
    'missing decision field %s is refused',
    (key) => {
      const incomplete = { ...decision() };
      Reflect.deleteProperty(incomplete, key);

      expect(() => readRegistry(JSON.stringify({ ...registry(), decisions: [incomplete] }))).toThrow();
    },
  );

  test.each([
    { name: 'unknown decision field', value: { ...decision(), approved: true } },
    { name: 'too short digest', value: decision({ digest: 'a'.repeat(63) }) },
    { name: 'non-hex digest', value: decision({ digest: 'g'.repeat(64) }) },
    { name: 'main branch', value: decision({ branch: 'main' }) },
    { name: 'empty branch', value: decision({ branch: '' }) },
    { name: 'repository without owner', value: decision({ repository: 'template' }) },
    { name: 'repository as a URL', value: decision({ repository: 'https://github.com/owner/template' }) },
    { name: 'repository with an extra segment', value: decision({ repository: 'owner/template/extra' }) },
    { name: 'gebouwd as permission', value: decision({ status: 'gebouwd' }) },
    { name: 'unknown status', value: decision({ status: 'approved' }) },
    { name: 'ADR status for spec', value: decision({ status: 'geaccepteerd' }) },
    { name: 'spec status for ADR', value: decision({ file: ADR, status: 'goedgekeurd' }) },
    { name: 'wrong doc directory', value: decision({ file: 'docs/framework-task.md' }) },
    { name: 'nested spec', value: decision({ file: 'docs/specs/nested/task.md' }) },
    { name: 'non-kebab spec', value: decision({ file: 'docs/specs/FrameworkTask.md' }) },
    { name: 'spec-template', value: decision({ file: 'docs/specs/_template.md' }) },
    { name: 'ADR without four digits', value: decision({ file: 'docs/adr/27-framework-task.md' }) },
    { name: 'paths as text', value: { ...decision(), paths: SOURCE } },
    { name: 'path as a number', value: { ...decision(), paths: [42] } },
  ])('$name is refused', ({ value }) => {
    expect(() => readRegistry(JSON.stringify({ ...registry(), decisions: [value] }))).toThrow();
  });

  test.each([
    '/src/core/web/ui/example.tsx',
    '../src/core/web/ui/example.tsx',
    'src/core/../web/ui/example.tsx',
    'src/core/./web/ui/example.tsx',
    'src/core//web/ui/example.tsx',
    'src\\core\\web\\ui\\example.tsx',
    'src/core/**',
    'src/core/web/ui/example?.tsx',
    'src/core/web/ui/[example].tsx',
    'src/core/web/ui/{example,other}.tsx',
  ])('non-exact path %s is refused', (file) => {
    expect(() => readRegistry(JSON.stringify(registry([decision({ paths: [file] })])))).toThrow();
  });
});

describe('canRecordStatus: only bookkeeping proven by content', () => {
  // AC-15 (compacte-kennisbasis-rails, PR 6b): a record grants nothing any more; only the same status and digest as
  // main count.
  test('a registry decision gives no status right any more, not even for its target status', () => {
    expect(canRecordStatus({ file: SPEC, text: APPROVED }, authority())).toBe(false);
    expect(canRecordStatus({ file: SPEC, text: PROPOSED }, authority())).toBe(false);
    expect(canRecordStatus({ file: SPEC, text: APPROVED.replace('goedgekeurd', 'vervallen') }, authority())).toBe(
      false,
    );
  });

  // CHANGED (AC-15, review): the base is now TRUE (main has the same status and digest, no record); each row changes
  // exactly one condition and must therefore become false. Before, each row was false because of the missing record.
  const geldig = (change: Partial<Authority> = {}) =>
    authority({ trusted: (file) => (file === SPEC ? APPROVED : null), registry: registry([]), ...change });

  test('the base is true: main has the same approved status and digest', () => {
    expect(canRecordStatus({ file: SPEC, text: APPROVED }, geldig())).toBe(true);
  });

  test.each([
    { name: 'no trusted spec', change: { trusted: () => null } },
    { name: 'unsafe document location', change: { safe: () => false } },
    { name: 'main has voorstel', change: { trusted: () => PROPOSED } },
    { name: 'main has another status', change: { trusted: () => APPROVED.replace('goedgekeurd', 'vervallen') } },
    {
      name: 'main has other content',
      change: { trusted: () => APPROVED.replace('Exact scope.', 'More scope.') },
    },
  ])('$name grants no status right', ({ change }) => {
    expect(canRecordStatus({ file: SPEC, text: APPROVED }, geldig(change))).toBe(false);
  });

  test('a target status or content other than main grants no status right', () => {
    expect(canRecordStatus({ file: SPEC, text: APPROVED.replace('goedgekeurd', 'vervallen') }, geldig())).toBe(false);
    expect(canRecordStatus({ file: SPEC, text: APPROVED.replace('Exact scope.', 'More scope.') }, geldig())).toBe(
      false,
    );
  });

  test('a matching record on a proposal in main still gives no status right', () => {
    expect(
      canRecordStatus({ file: SPEC, text: APPROVED }, geldig({ trusted: () => PROPOSED, registry: registry() })),
    ).toBe(false);
  });

  test.each([
    APPROVED.replace('Exact scope.', 'More scope.'),
    APPROVED.replace('namespace: framework-task', 'namespace: vervalst'),
    `${APPROVED}\nstatus: goedgekeurd\n`,
  ])('a body change or duplicate status is refused', (text) => {
    expect(canRecordStatus({ file: SPEC, text }, authority())).toBe(false);
  });

  test('local approval without a trusted decision gives no evidence', () => {
    const untrusted = authority({ trusted: () => null, working: () => APPROVED, registry: registry([]) });

    expect(canRecordStatus({ file: SPEC, text: APPROVED }, untrusted)).toBe(false);
  });

  test('the same already approved spec stays valid without a new decision', () => {
    const existing = authority({ trusted: () => APPROVED, registry: registry([]) });

    expect(canRecordStatus({ file: SPEC, text: APPROVED }, existing)).toBe(true);
    expect(canRecordStatus({ file: SPEC, text: PROPOSED }, existing)).toBe(false);
    expect(canRecordStatus({ file: SPEC, text: APPROVED.replace('Exact scope.', 'More scope.') }, existing)).toBe(
      false,
    );
  });

  test('an existing accepted ADR stays valid without a new decision', () => {
    const existing = authority({ trusted: (file) => (file === ADR ? ADR_ACCEPTED : null), registry: registry([]) });

    expect(canRecordStatus({ file: ADR, text: ADR_ACCEPTED }, existing)).toBe(true);
    expect(canRecordStatus({ file: ADR, text: ADR_PROPOSED }, existing)).toBe(false);
  });

  // AC-15: a record grants nothing any more; a matching ADR decision does not grant the right to accept either.
  test('ADR acceptance is no longer derived from a matching registry decision', () => {
    const digest = createHash('sha256')
      .update(ADR_PROPOSED.replace('Status: voorgesteld — 2026-10-13.\n', ''))
      .digest('hex');
    const accepted = authority({
      trusted: (file) => (file === ADR ? ADR_PROPOSED : null),
      working: (file) => (file === ADR ? ADR_ACCEPTED : null),
      registry: registry([decision({ file: ADR, digest, status: 'geaccepteerd', paths: [] })]),
    });

    expect(canRecordStatus({ file: ADR, text: ADR_ACCEPTED }, accepted)).toBe(false);
    expect(canRecordStatus({ file: ADR, text: ADR_ACCEPTED }, { ...accepted, registry: registry([]) })).toBe(false);
  });

  // CHANGED (gebouwd-zonder-nummer/AC-20, ADR 0104): a new `gebouwd` line is never recorded; when the same literal line
  // is already in the trusted base, the bookkeeping changes nothing about `gebouwd`.
  test.each([
    [PROPOSED, false],
    [APPROVED, false],
    [BUILT, true],
  ])('a gebouwd line that differs from the trusted base is not allowed by status bookkeeping', (trusted, verwacht) => {
    expect(canRecordStatus({ file: SPEC, text: BUILT }, authority({ trusted: () => trusted }))).toBe(verwacht);
  });
});
