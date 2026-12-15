import { describe, expect, test } from 'vitest';
import { exportVan, roep } from '../hooks/follow-up-kit';

// compacte-kennisbasis-rails/AC-10 (ADR 0053 points 3 and 5, ADR 0063 point 4): `heeftAdr` in check-roadmap also finds
// an ADR in `docs/adr/archief/`. `heeftAdr` is not exported; this test goes through `heeftBewijs`, which counts an ADR
// reference as evidence for a withdrawn (struck-through) roadmap item.
const ROADMAP_MODULE = ['../../scripts/kit', 'check-roadmap.mjs'].join('/');

async function bewijs(tekst: string, bestanden: string[]): Promise<unknown> {
  const items: unknown = await roep(ROADMAP_MODULE, 'leesItems', tekst);
  if (!Array.isArray(items)) throw new Error('not a list of items');
  const lijst: unknown[] = items;
  const [item] = lijst;
  const kader = { scripts: {}, testpaden: [], bestanden, register: new Set<string>() };
  return roep(ROADMAP_MODULE, 'heeftBewijs', item, kader);
}

const ITEM = '- [x] ~~Old task~~ withdrawn by ADR 0050\n';

describe('compacte-kennisbasis-rails/AC-10: heeftAdr knows the archive', () => {
  test('compacte-kennisbasis-rails/AC-10 heeftBewijs is exported', async () => {
    expect(typeof (await exportVan(ROADMAP_MODULE, 'heeftBewijs'))).toBe('function');
  });

  test('compacte-kennisbasis-rails/AC-10 an ADR in docs/adr/: evidence (existing behavior)', async () => {
    expect(await bewijs(ITEM, ['docs/adr/0050-besluit.md'])).toBe(true);
  });

  test('compacte-kennisbasis-rails/AC-10 an ADR only in docs/adr/archief/: evidence', async () => {
    expect(await bewijs(ITEM, ['docs/adr/archief/0050-besluit.md'])).toBe(true);
  });

  test('compacte-kennisbasis-rails/AC-10 another number in archief/: no evidence', async () => {
    expect(await bewijs(ITEM, ['docs/adr/archief/0051-besluit.md'])).toBe(false);
  });

  test('compacte-kennisbasis-rails/AC-10 an ADR number that exists nowhere: no evidence', async () => {
    expect(await bewijs(ITEM, ['docs/adr/0049-besluit.md'])).toBe(false);
  });

  test('compacte-kennisbasis-rails/AC-10 a file in archief/ that is not an ADR (README.md): no evidence', async () => {
    expect(await bewijs(ITEM, ['docs/adr/archief/README.md'])).toBe(false);
  });
});
