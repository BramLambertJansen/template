import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Spec pin-toolchain, AC-17: docs/ENVIRONMENT.md heeft onder Problemen twee koppen (###), een voor de gate:fast-melding en een
// voor ERR_PNPM_PRIVATE_INSTALL_CREATE; beide noemen de cloudroute voor een pin-bump.
const environment = readFileSync(new URL('../../docs/ENVIRONMENT.md', import.meta.url), 'utf8');

/** De ###-delen van de ##-sectie Problemen, elk met zijn kop als eerste regel. */
function probleemKoppen(): string[] {
  const problemen = (environment.split(/^## Problemen$/m)[1] ?? '').split(/^## /m)[0] ?? '';
  return problemen.split(/^(?=### )/m).filter((deel) => deel.startsWith('### '));
}

const GATE_FAST_MELDING = '✗ Node <versie> op PATH past niet bij de pin <pin> (mise.toml)';

function kopMet(fragment: string): string {
  const kop = probleemKoppen().find((deel) => (deel.split('\n')[0] ?? '').includes(fragment));
  if (kop === undefined) throw new Error(`Problemen heeft geen kop (###) met "${fragment}"`);
  return kop;
}

function controleerCloudroute(tekst: string): void {
  expect(tekst).toContain('node scripts/kit/pin-toolchain.mjs');
  expect(tekst).toContain('nodejs.org');
  expect(tekst).toContain('registry.npmjs.org');
  expect(tekst).toContain('node scripts/kit/pin-toolchain.mjs exec -- node scripts/kit/pnpm-installeer.mjs --modus werkmap');
  expect(tekst).toMatch(/hele boom/);
  expect(tekst).toMatch(/nieuwe sessie[^.]*(?:lost[^.]*niet op|helpt niet)|(?:lost|helpt)[^.]*niet[^.]*nieuwe sessie/i);
  expect(tekst).toContain('0112');
}

describe('pin-toolchain/AC-17 docs/ENVIRONMENT.md, Problemen', () => {
  test('pin-toolchain/AC-17 een kop met de gate:fast-melding noemt de cloudroute voor een pin-bump', () => {
    controleerCloudroute(kopMet(GATE_FAST_MELDING));
  });

  test('pin-toolchain/AC-17 een kop met ERR_PNPM_PRIVATE_INSTALL_CREATE noemt de cloudroute voor een pin-bump', () => {
    controleerCloudroute(kopMet('ERR_PNPM_PRIVATE_INSTALL_CREATE'));
  });
});
