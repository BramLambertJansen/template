import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { catalogusFouten, componenten } from '../../scripts/kit/catalogus.mjs';

// design-system/AC-9: pnpm check:catalogus (scripts/kit/catalogus.mjs).
// The task changes the rail: source inventory, render paths and no exceptions. The historical tests keep proving that
// the real repo is green and that missing examples are refused; fixtures now contain real code.
function repo(barrel: string, page: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'catalogus-'));
  mkdirSync(path.join(root, 'src/web/ui'), { recursive: true });
  mkdirSync(path.join(root, 'src/web/features/design-system'), { recursive: true });
  writeFileSync(path.join(root, 'src/web/ui/components.tsx'), barrel);
  writeFileSync(path.join(root, 'src/web/ui/index.ts'), "export * from './components.tsx';");
  writeFileSync(path.join(root, 'src/web/features/design-system/design-system-page.tsx'), page);
  return root;
}

// Reads the whole repo: 6 s alone, above the default 15 s in a full gate:fast run on a slow machine.
test('the real repo: every discovered UI component and every variant has a reachable example', () => {
  expect(catalogusFouten()).toStrictEqual([]);
}, 60_000);

test('a component without an example fails, also when it is exported', () => {
  const root = repo(
    'export function Button() { return <button />; } export function Badge() { return <span />; }',
    "import { Button } from '../../ui/index.ts'; export function DesignSystemPage() { return <Button />; }",
  );
  expect(componenten(root).map(({ naam }) => naam)).toStrictEqual(['Button', 'Badge']);
  expect(catalogusFouten(root)).toStrictEqual([
    'Badge: no reachable example on /design-system (src/web/ui/components.tsx)',
  ]);
});

test('historical exceptions are withdrawn: AsyncView also requires a reachable example', () => {
  const root = repo(
    'export function AsyncView() { return <p>Loading</p>; }',
    'export function DesignSystemPage() { return <div />; }',
  );
  expect(catalogusFouten(root)).toStrictEqual([
    'AsyncView: no reachable example on /design-system (src/web/ui/components.tsx)',
  ]);
});
