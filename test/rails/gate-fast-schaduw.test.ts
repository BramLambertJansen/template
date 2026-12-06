import { describe, expect, test } from 'vitest';
import { gateFast } from '../../scripts/kit/gate-fast.mjs';

// ADR 0106 point 4: a shadow check reports its hits in the `meldingen` channel as `schaduw: <naam>: <treffer>`. The ratchet
// stays green on them, so gate:fast must pass those lines through under a green gate; otherwise the CI log (read by agents
// and `pnpm pr:verify`) never shows them and the shadow decision has no evidence.
type Uitslag = { script: string; code: number; output: string; seconds: number };

const TREFFER = 'schaduw: check-language: src/web: +1 (Dutch units in changed files)';

async function draai(uitvoer: Record<string, string>, rood: string[] = []) {
  const scripts = Object.keys(uitvoer);
  const run = (script: string): Promise<Uitslag> =>
    Promise.resolve({ script, code: rood.includes(script) ? 1 : 0, output: uitvoer[script] ?? '', seconds: 0 });
  let tekst = '';
  const code = await gateFast(scripts, run, (t: string) => {
    tekst += t;
  });
  return { code, tekst };
}

describe('gate-fast shadow hits', () => {
  test('a shadow hit of a green ratchet is in the output, before the list, and the gate stays green', async () => {
    const { code, tekst } = await draai({ ratchet: `✓ ratchet groen\n${TREFFER}\n`, lint: 'schoon\n' });

    expect(code).toBe(0);
    expect(tekst.split('\n')).toContain(TREFFER);
    expect(tekst.indexOf(TREFFER)).toBeLessThan(tekst.indexOf('✓ ratchet ('));
    expect(tekst).toContain('✓ gate:fast groen');
  });

  test('only lines that start with "schaduw: "; other notices of a green gate stay out', async () => {
    const { tekst } = await draai({
      ratchet: [
        'schaduw-termijn: check-language loopt af op 2026-12-17 (nog 3 dagen)',
        '  schaduw: ingesprongen',
        'tekst schaduw: midden',
        'let op: AGENTS.md: 8829 van 9216 bytes',
        TREFFER,
      ].join('\n'),
    });

    expect(tekst).toContain(TREFFER);
    expect(tekst).not.toContain('schaduw-termijn');
    expect(tekst).not.toContain('ingesprongen');
    expect(tekst).not.toContain('midden');
    expect(tekst).not.toContain('AGENTS.md');
  });

  test('a red ratchet shows its own output once, the hit included', async () => {
    const { code, tekst } = await draai({ ratchet: `${TREFFER}\nFOUT\n` }, ['ratchet']);

    expect(code).toBe(1);
    expect(tekst.split(TREFFER)).toHaveLength(2);
  });
});
