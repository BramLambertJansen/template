import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { catalogusFouten, componenten } from '../../scripts/kit/catalogus.mjs';

function fixture(component: string, page: string, barrel = '') {
  const root = mkdtempSync(path.join(tmpdir(), 'catalogus-coverage-'));
  const files = {
    'src/core/web/ui/badge.tsx': component,
    'src/web/ui/index.ts': barrel,
    'src/web/features/design-system/design-system-page.tsx': page,
  };
  for (const [file, source] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), source);
  }
  return root;
}

const BADGE = 'export function Badge() { return <span>Badge</span>; }';
const IMPORT = "import { Badge } from '../../../core/web/ui/badge.tsx';\n";

test('a UI component without a barrel export is still discovered', () => {
  const root = fixture(BADGE, 'export function DesignSystemPage() { return <div />; }');
  expect(catalogusFouten(root)).toContainEqual(expect.stringContaining('Badge:'));
  expect(componenten(root)).toMatchObject([
    { naam: 'Badge', bron: 'src/core/web/ui/badge.tsx', publiek: true, importnamen: [] },
  ]);
});

test.each([
  'export function DesignSystemPage() { return <Section title="Badge" />; }',
  'export function DesignSystemPage() { return <div />; } // <Badge />',
  'function Unused() { return <Badge />; } export function DesignSystemPage() { return <div />; }',
  'export function DesignSystemPage() { return <div>{"<Badge />"}</div>; }',
  'export function DesignSystemPage() { function Unused() { return <Badge />; } return <div />; }',
  'export function DesignSystemPage() { const unused = <Badge />; return <div />; }',
  'export function DesignSystemPage() { return <div>{false && <Badge />}</div>; }',
])('a title, comment, string or unreachable example does not count: %s', (page) => {
  const root = fixture(BADGE, IMPORT + page, "export { Badge } from '#core/web/ui/badge.tsx';");
  expect(catalogusFouten(root)).toContainEqual(expect.stringContaining('Badge:'));
});

test('a reachable example with an import alias and passed JSX counts', () => {
  const root = fixture(
    BADGE,
    "import { Badge as Example } from '../../../core/web/ui/badge.tsx'; function Demo() { return <Example />; } export function DesignSystemPage() { const preview = <Demo />; return <div>{preview}</div>; }",
    "export * from '#core/web/ui/badge.tsx';",
  );
  expect(catalogusFouten(root)).toStrictEqual([]);
});

test.each([
  'export const Badge = () => <span>Badge</span>;',
  'export default function Badge() { return <span>Badge</span>; }',
  'export default function() { return <span>Badge</span>; }',
  'export default () => <span>Badge</span>;',
  'export class Badge { render() { return <span>Badge</span>; } }',
])('function and arrow exports are indexed automatically: %s', (component) => {
  const root = fixture(component, 'export function DesignSystemPage() { return <div />; }');
  expect(catalogusFouten(root)).toContainEqual(expect.stringContaining('Badge:'));
});

test('a new variant field is recognized without a field name known in advance', () => {
  const root = fixture(
    "type Emphasis = 'quiet' | 'strong'; export function Badge({ emphasis = 'quiet' }: { emphasis?: Emphasis }) { return <span>{emphasis}</span>; }",
    IMPORT + 'export function DesignSystemPage() { return <Badge />; }',
    "export { Badge as ReusableBadge } from '#core/web/ui/badge.tsx';",
  );
  expect(componenten(root)).toMatchObject([
    { naam: 'Badge', varianten: { emphasis: ['quiet', 'strong'] }, importnamen: ['ReusableBadge'] },
  ]);
  expect(catalogusFouten(root)).toContainEqual(expect.stringContaining('emphasis="strong"'));
});

test('public UI hook methods require a reachable usage example', () => {
  const root = fixture(
    BADGE +
      ' export function useNotification(): { success: () => void; error: () => void } { return { success() {}, error() {} }; }',
    IMPORT +
      "import { useNotification } from '../../../core/web/ui/badge.tsx'; export function DesignSystemPage() { const notice = useNotification(); return <Badge onClick={() => notice.success()} />; }",
    "export { Badge, useNotification } from '#core/web/ui/badge.tsx';",
  );
  expect(catalogusFouten(root)).toStrictEqual(['useNotification: reachable example for .error() missing']);
});

test('all variants in real examples make the rail green', () => {
  const root = fixture(
    "export function Badge({ tone = 'info' }: { tone?: 'info' | 'error' }) { return <span>{tone}</span>; }",
    IMPORT + 'export function DesignSystemPage() { return <div><Badge /><Badge tone="error" /></div>; }',
    "export { Badge } from '#core/web/ui/badge.tsx';",
  );
  expect(catalogusFouten(root)).toStrictEqual([]);
});

test('namespaced UI elements are indexed with their real import path', () => {
  const root = fixture(
    'export const Badge = { Label: () => <span>Badge</span> };',
    IMPORT + 'export function DesignSystemPage() { return <Badge.Label />; }',
    "export { Badge } from '#core/web/ui/badge.tsx';",
  );
  expect(componenten(root)).toMatchObject([{ naam: 'Badge.Label', importnamen: ['Badge.Label'] }]);
  expect(catalogusFouten(root)).toStrictEqual([]);
});

test('an unused class method does not mask a missing example', () => {
  const root = fixture(
    BADGE + ' export class Display { render() { return <div />; } static unused() { return <Badge />; } }',
    "import { Display } from '../../../core/web/ui/badge.tsx'; export function DesignSystemPage() { return <Display />; }",
    "export { Badge, Display } from '#core/web/ui/badge.tsx';",
  );
  expect(catalogusFouten(root)).toStrictEqual([
    'Badge: no reachable example on /design-system (src/core/web/ui/badge.tsx)',
  ]);
});

test('a new component variant requires an actual example', () => {
  const root = fixture(
    "export function Badge({ tone = 'info' }: { tone?: 'info' | 'error' }) { return <span>{tone}</span>; }",
    IMPORT + 'export function DesignSystemPage() { return <Badge />; }',
    "export { Badge } from '#core/web/ui/badge.tsx';",
  );
  expect(catalogusFouten(root)).toContainEqual(expect.stringContaining('tone="error"'));
});
