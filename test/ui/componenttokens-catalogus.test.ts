import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { COMPONENT_TOKENS } from '../../src/web/features/design-system/component-tokens.ts';
import { declaredTokens } from './token-resolve.ts';

// app-thema/AC-7: every component token from components.css (except --layer-*, which are under Lagen in the section Tokens) is
// in the section "Componenttokens" on /design-system with component and default, and `scripts/tokens.mjs --json` (the
// product script; `feiten.mjs tokens` shows the same) gives it `laag`, `component` and `standaard` (the check of AC-7).
const root = path.join(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

const COMPONENT_NAMES = ['button', 'control', 'card', 'dialog', 'table', 'badge', 'tabs', 'notice', 'toast', 'shell'];
const GROUP_NAMES = ['focus-ring', 'layer', 'qr'];
const componentOf = (token: string) =>
  [...COMPONENT_NAMES, ...GROUP_NAMES]
    .filter((name) => token.startsWith(`--${name}-`))
    .sort((a, b) => b.length - a.length)[0] ?? '(unknown)';

const byToken = (a: { token: string }, b: { token: string }) => a.token.localeCompare(b.token);

const DECLARATIONS = [...declaredTokens(read('src/core/web/styles/components.css'), 'licht')]
  .filter(([token]) => !token.startsWith('--layer-'))
  .map(([token, standard]) => ({ token, component: componentOf(token), standaard: standard }))
  .toSorted(byToken);

test('app-thema/AC-7: every component token is in the section Componenttokens with component and standaard', () => {
  expect(DECLARATIONS.map(({ token }) => token)).toEqual(
    expect.arrayContaining(['--button-radius', '--control-h', '--focus-ring-width']),
  );
  const listed = COMPONENT_TOKENS.map(({ token, component, standaard: standard }) => ({
    token,
    component,
    standaard: standard,
  }));
  expect(listed.toSorted(byToken)).toStrictEqual(DECLARATIONS);
  expect(read('src/web/features/design-system/vak-panels.tsx')).toContain('<ComponentTokensExamples />');
});

function factsTokenItems(): Record<string, unknown>[] {
  const result = spawnSync(process.execPath, ['scripts/tokens.mjs', '--json'], {
    cwd: root,
    encoding: 'utf8',
  });
  const json: unknown = JSON.parse(result.stdout);
  const groups: unknown = typeof json === 'object' && json !== null ? Reflect.get(json, 'tokens') : undefined;
  if (typeof groups !== 'object' || groups === null) return [];
  return Object.values(groups)
    .flatMap((items: unknown): unknown[] => (Array.isArray(items) ? items.map((item: unknown) => item) : []))
    .filter((item: unknown): item is Record<string, unknown> => typeof item === 'object' && item !== null);
}

test('app-thema/AC-7: scripts/tokens.mjs --json gives every component token laag, component and standaard', () => {
  const items = factsTokenItems();
  const actual = DECLARATIONS.map(({ token }) => {
    const item = items.find((candidate) => candidate['token'] === token);
    return { token, laag: item?.['laag'], component: item?.['component'], standaard: item?.['standaard'] };
  });
  expect(actual).toStrictEqual(DECLARATIONS.map((declaration) => ({ ...declaration, laag: 'component' })));
});
