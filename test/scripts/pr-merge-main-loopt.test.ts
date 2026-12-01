import { describe, expect, test } from 'vitest';
import { mainRedenen } from '../../scripts/kit/pr-merge.mjs';

// `pnpm pr:merge` onderscheidt een lopende CI op main van een rode main. opleveren stopt na een rode main met zelf mergen
// (ADR 0069 punt 5); een lopende run is geen rode main en vraagt alleen wachten (review 2026-12-01, pr-merge-main-pending).
const MAIN = 'b'.repeat(40);
const VEREIST = { names: ['gate:fast', 'check-core'], sha: MAIN };

function check(name: string, extra: Record<string, unknown> = {}) {
  return { id: 1, name, head_sha: MAIN, status: 'completed', conclusion: 'success', app: { id: 15368 }, ...extra };
}

describe('pr:merge: main loopt nog of is rood', () => {
  test('alle verplichte checks groen: geen reden', () => {
    expect(mainRedenen([check('gate:fast'), check('check-core')], VEREIST)).toStrictEqual([]);
  });

  test('alleen lopende checks: wachten, geen rode main', () => {
    const redenen = mainRedenen(
      [
        check('gate:fast', { status: 'in_progress', conclusion: null }),
        check('check-core', { status: 'queued', conclusion: null }),
      ],
      VEREIST,
    );
    expect(redenen).toHaveLength(1);
    expect(redenen[0]).toMatch(/loopt nog/);
    expect(redenen[0]).toMatch(/geen rode main/);
    expect(redenen[0]).toMatch(/gate:fast in_progress, check-core queued/);
  });

  test('een rode check naast een lopende: rode main, zonder wachtadvies', () => {
    const redenen = mainRedenen(
      [check('gate:fast', { conclusion: 'failure' }), check('check-core', { status: 'in_progress', conclusion: null })],
      VEREIST,
    );
    expect(redenen).toStrictEqual(['main is niet groen: gate:fast failure, check-core in_progress']);
  });

  test('herstart na een rode run op dezelfde SHA: blijft rode main, geen wachtadvies', () => {
    const redenen = mainRedenen(
      [
        check('gate:fast', { id: 1, conclusion: 'failure' }),
        check('gate:fast', { id: 2, status: 'in_progress', conclusion: null }),
        check('check-core'),
      ],
      VEREIST,
    );
    expect(redenen).toStrictEqual(['main is niet groen: gate:fast in_progress']);
  });

  test('herstart van een andere check na rood is groen, een check loopt nog: blijft rode main', () => {
    const redenen = mainRedenen(
      [
        check('gate:fast', { id: 1, conclusion: 'failure' }),
        check('check-core', { id: 2, status: 'in_progress', conclusion: null }),
        check('gate:fast', { id: 3 }),
      ],
      VEREIST,
    );
    expect(redenen).toStrictEqual(['main is niet groen: check-core in_progress']);
  });

  test('afgerond zonder succes (geannuleerd): rode main', () => {
    const redenen = mainRedenen([check('gate:fast', { conclusion: 'cancelled' })], VEREIST);
    expect(redenen).toStrictEqual(['main is niet groen: gate:fast cancelled']);
  });
});
