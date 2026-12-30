// The component search in an assembled starter (docs/template/specs/component-search.md, factory only).
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { git } from '../support/github-route-fixture.ts';
import { assembleApp, removeApps, runInApp, writeInApp } from './helpers/assembled-app.ts';

vi.setConfig({ testTimeout: 120_000 });
const REPO = path.join(import.meta.dirname, '../..');
const PAGE = 'src/web/features/stock/stock-page.tsx';

let app = '';
beforeAll(() => {
  if (!inTemplate(REPO)) return;
  app = assembleApp();
  writeInApp(
    app,
    'src/web/ui/stock-state.tsx',
    [
      '/** @purpose Shows the status of a stock as a coloured badge. Also: level. */',
      'export function StockState() {\n  return <span />;\n}\n',
    ].join('\n'),
  );
  writeInApp(
    app,
    'src/web/ui/tank-gauge.tsx',
    '/** @purpose Shows how full a tank of liquid is. */\nexport function TankGauge() {\n  return <span />;\n}\n',
  );
  writeInApp(
    app,
    PAGE,
    [
      "import { StockState } from '../../ui/stock-state.tsx';\n",
      'function PalletStepper() {\n  return <div />;\n}\n',
      'export function StockPage() {\n  return (\n    <div>\n      <StockState />\n      <PalletStepper />\n    </div>\n  );\n}\n',
    ].join('\n'),
  );
  // The code map reads the files of a git repo; the link to the packages stays out.
  git(app, ['init', '-q', '-b', 'main']);
  writeInApp(app, '.git/info/exclude', 'node_modules\n');
}, 120_000);
afterAll(removeApps);

const search = (...words: string[]) => runInApp(app, ['scripts/kit/code-map.mjs', '--components', ...words]);

/** The hit lines under a group heading. */
function hits(output: string, group: string): string[] {
  const lines = output.split('\n');
  const start = lines.findIndex((line) => line.startsWith(`${group} (`));
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => !line.startsWith('- '));
  return rest.slice(0, end === -1 ? rest.length : end);
}

describe('the component search in the assembled starter', () => {
  test('component-search/AC-17: the own and the framework component for one purpose, own first', async () => {
    if (!inTemplate(REPO)) return;
    const { status, output } = await search('status', 'badge');
    expect(status, output).toBe(0);
    expect(output.indexOf('own (')).toBeLessThan(output.indexOf('framework ('));
    expect(hits(output, 'own')[0]).toMatch(
      /^- StockState · Shows the status of a stock as a coloured badge\. Also: level\. · src\/web\/ui\/stock-state\.tsx:2 · used by 1 \(src\/web\/features\/stock\/stock-page\.tsx\)$/,
    );
    const framework = hits(output, 'framework').find((line) => line.startsWith('- StatusBadge · '));
    expect(framework, output).toMatch(/ · src\/core\/web\/ui\/status-badge\.tsx:\d+ · .*used (by \d+ \(.+\)|nowhere)$/);
    expect(framework).not.toContain('no @purpose line');
  });

  test('component-search/AC-17: a component that no screen uses says used nowhere', async () => {
    if (!inTemplate(REPO)) return;
    const { status, output } = await search('tank', 'liquid');
    expect(status, output).toBe(0);
    expect(hits(output, 'own')).toStrictEqual([
      '- TankGauge · Shows how full a tank of liquid is. · src/web/ui/tank-gauge.tsx:2 · used nowhere',
    ]);
  });

  test('component-search/AC-17: the name of a component in a screen finds it there', async () => {
    if (!inTemplate(REPO)) return;
    const { status, output } = await search('pallet', 'stepper');
    expect(status, output).toBe(0);
    expect(hits(output, 'in a screen')[0]).toMatch(
      /^- PalletStepper · src\/web\/features\/stock\/stock-page\.tsx:\d+$/,
    );
  });
});
