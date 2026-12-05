import { describe, expect, test } from 'vitest';
import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';
import { envPairs, envWith, envWithout, namesOf } from './env-pairs.ts';

// Spec english-conversion-expand, D17 deel L: a test that removes or sets one of the environment names a person sets does
// it for both names of the pair, so a host with the English name set does not change its result (AC-44).

const PAIRS = [
  ['KIT_MELDING', 'KIT_NOTIFY'],
  ['GATE_WEINIG_GEHEUGEN', 'GATE_LOW_MEMORY'],
  ['METING_DIR', 'METRICS_DIR'],
  ['METING_GH', 'METRICS_GH'],
  ['METING_GH_TIMEOUT_MS', 'METRICS_GH_TIMEOUT_MS'],
] as const;

/** The pairs of a concept, or none when the table does not hold it yet (the fixed fallback of the helper applies). */
function tablePairs(concept: string): readonly (readonly string[])[] {
  try {
    return conceptOf(concept).pairs;
  } catch {
    return [];
  }
}

describe('envPairs', () => {
  test('holds the five pairs of the environment names a person sets', () => {
    expect(envPairs()).toStrictEqual(expect.arrayContaining(PAIRS.map((pair) => [...pair])));
    expect(envPairs()).toHaveLength(PAIRS.length);
  });

  test('takes the pairs from the shared table where it holds the concept', () => {
    for (const concept of ['notifyEnv', 'memoryEnv', 'metricsEnv']) {
      const pairs = tablePairs(concept);
      for (const pair of pairs) expect(envPairs(), concept).toContainEqual([...pair]);
    }
  });
});

describe('namesOf', () => {
  test.each(PAIRS)("%s and %s are each other's partner", (dutch, english) => {
    expect(namesOf(dutch)).toStrictEqual([dutch, english]);
    expect(namesOf(english)).toStrictEqual([dutch, english]);
  });

  test('a name in no pair stands alone', () => {
    expect(namesOf('WSL_DISTRO_NAME')).toStrictEqual(['WSL_DISTRO_NAME']);
  });
});

describe('envWithout', () => {
  test.each(PAIRS)('%s removes both names of its pair, whichever name is given', (dutch, english) => {
    const base = { [dutch]: 'a', [english]: 'b', KEEP: 'c' };
    expect(envWithout(base, dutch)).toStrictEqual({ KEEP: 'c' });
    expect(envWithout(base, english)).toStrictEqual({ KEEP: 'c' });
  });

  test('removes several names at once and keeps every other name', () => {
    const base = { KIT_MELDING: 'uit', WSL_DISTRO_NAME: 'Ubuntu', METRICS_DIR: '/x', PATH: '/bin' };
    expect(envWithout(base, 'KIT_MELDING', 'WSL_DISTRO_NAME', 'METING_DIR')).toStrictEqual({ PATH: '/bin' });
  });

  test('drops a name whose value is undefined, as process.env cannot hold it', () => {
    expect(envWithout({ PATH: '/bin', GONE: undefined })).toStrictEqual({ PATH: '/bin' });
  });

  test('does not change its argument', () => {
    const base = { METING_GH: 'gh', METRICS_GH: 'gh' };
    envWithout(base, 'METING_GH');
    expect(base).toStrictEqual({ METING_GH: 'gh', METRICS_GH: 'gh' });
  });
});

describe('envWith', () => {
  test.each(PAIRS)('sets %s and removes its partner %s', (dutch, english) => {
    expect(envWith({ [english]: 'host', KEEP: 'c' }, { [dutch]: '1' })).toStrictEqual({ [dutch]: '1', KEEP: 'c' });
  });

  test('an undefined value only removes both names', () => {
    expect(envWith({ METING_DIR: '/a', METRICS_DIR: '/b', KEEP: 'c' }, { METING_DIR: undefined })).toStrictEqual({
      KEEP: 'c',
    });
  });

  test('an empty value is set as empty and its partner removed', () => {
    expect(envWith({ METRICS_GH: 'gh' }, { METING_GH: '' })).toStrictEqual({ METING_GH: '' });
  });

  test('sets several names at once and does not change its argument', () => {
    const base = { METRICS_DIR: '/host', METRICS_GH: 'host-gh' };
    expect(envWith(base, { METING_DIR: '/d', METING_GH: 'gh' })).toStrictEqual({ METING_DIR: '/d', METING_GH: 'gh' });
    expect(base).toStrictEqual({ METRICS_DIR: '/host', METRICS_GH: 'host-gh' });
  });

  test('a name in no pair is set as it is', () => {
    expect(envWith({ A: '1' }, { WSL_DISTRO_NAME: 'Ubuntu' })).toStrictEqual({ A: '1', WSL_DISTRO_NAME: 'Ubuntu' });
  });
});
