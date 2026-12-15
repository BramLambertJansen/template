import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Spec cloud-toolchain-zelfherstel, AC-12: the documentation says that the environment cache is not invalidated by a pin
// bump, that the startup hook then repairs it if the input equals main, and what a session sees and does; R-TOOL-01 names
// ADR 0112.
const lees = (pad: string) => readFileSync(new URL(`../../${pad}`, import.meta.url), 'utf8');
const environment = lees('docs/ENVIRONMENT.md');
const framework = lees('docs/framework.md');

/** The text of a ## section up to the next ## heading. */
function sectie(tekst: string, kop: string): string {
  const deel = tekst.split(new RegExp(`^## ${kop}$`, 'm'))[1];
  if (deel === undefined) throw new Error(`section "## ${kop}" is missing`);
  return deel.split(/^## /m)[0] ?? '';
}

/** The heading (###) or list item (- **...**) in Problemen that covers `✗ toolchain ontbreekt` in the cloud, with its text. */
function cloudProbleem(problemen: string): string {
  const koppen = problemen.split(/^(?=### )/m).filter((deel) => deel.startsWith('### '));
  const kop = koppen.find((deel) => /^### .*✗ toolchain missing/.test(deel) && /cloud/i.test(deel.split('\n')[0] ?? ''));
  if (kop === undefined) throw new Error('Problemen has no heading (###) for `✗ toolchain missing` in the cloud');
  return kop;
}

describe('cloud-toolchain-zelfherstel/AC-12 docs', () => {
  test('cloud-toolchain-zelfherstel/AC-12 Opzetten: the cache does not expire on a pin-bump, the startup hook repairs when the input equals main', () => {
    const opzetten = sectie(environment, 'Opzetten');

    expect(opzetten).toMatch(/pin-bump/);
    // CHANGED (english-conversion-docs/AC-23): ENVIRONMENT.md is English; the Dutch phrases became English key words
    expect(opzetten).toMatch(/does not expire on a pin-bump/);
    // CHANGED (english-conversion-docs/AC-23): "startup-hook" became "startup hook"
    expect(opzetten).toMatch(/startup hook/);
    // CHANGED (english-conversion-docs/AC-23): "gelijk aan main" became "equal to main"
    expect(opzetten).toMatch(/equal to `?main`?/);
  });

  test('cloud-toolchain-zelfherstel/AC-12 Problemen: a heading for ✗ toolchain missing in the cloud with cause, hook lines and repair', () => {
    const tekst = cloudProbleem(sectie(environment, 'Problemen'));

    // CHANGED (english-conversion-docs/AC-23): ENVIRONMENT.md is English; the cause reads as English key words
    expect(tekst).toMatch(/environment cache from before a pin-bump/);
    expect(tekst).toContain('✓ toolchain repaired');
    expect(tekst).toContain('! toolchain not repaired');
    expect(tekst).toContain('✗ toolchain not repaired');
    // CHANGED (english-conversion-docs/AC-23): "nieuwe sessie" became "new session"
    expect(tekst).toMatch(/new session/);
    expect(tekst).toContain('Setup script');
  });

  test('cloud-toolchain-zelfherstel/AC-12 framework.md names ADR 0112 at R-TOOL-01', () => {
    const regel = framework.split('\n').find((r) => r.includes('**R-TOOL-01**'));

    expect(regel).toBeDefined();
    expect(regel).toMatch(/0112/);
  });
});
