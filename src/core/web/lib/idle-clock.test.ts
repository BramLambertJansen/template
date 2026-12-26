// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { clearIdleKey, createIdleClock, idleKeyRefuses, type IdleClock } from './idle-clock.ts';

// Spec idle-sign-out, "Phases" and "On mount": the clock without React. Both clocks go in as arguments; the storage is
// the localStorage of jsdom.
const KEY = 'app-last-input';
const IDLE = 1800;
const START = 1_800_000_000_000;

// The wall clock and the monotonic clock apart, so a test can let one stand still or go back.
function createTime() {
  const time = { wall: START, mono: 5000 };
  return {
    time,
    wallNow: () => time.wall,
    monotonicNow: () => time.mono,
    pass: (seconds: number) => {
      time.wall += seconds * 1000;
      time.mono += seconds * 1000;
    },
  };
}

function mount(t = createTime(), idleSeconds = IDLE): { clock: IdleClock; t: ReturnType<typeof createTime> } {
  const clock = createIdleClock({ idleSeconds, wallNow: t.wallNow, monotonicNow: t.monotonicNow });
  return { clock, t };
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('phases', () => {
  test('idle-sign-out/AC-12: at 1800 the phase is active at 1679 s, warning at 1680 s and 1799 s, and ended at 1800 s', () => {
    const { clock, t } = mount();
    const phaseAt = (seconds: number) => {
      t.pass(seconds - (t.time.wall - START) / 1000);
      return clock.phase();
    };

    expect([1679, 1680, 1799, 1800].map((s) => phaseAt(s))).toStrictEqual(['active', 'warning', 'warning', 'ended']);
  });

  test('idle-sign-out/AC-13: input in the phase warning or ended does not move A', () => {
    const { clock, t } = mount();
    t.pass(100);
    clock.input();
    const endsAt = START + (100 + IDLE) * 1000;
    expect(clock.endsAt()).toBe(endsAt);

    // Into the warning, with input as the first thing that happens there.
    t.pass(IDLE - 60);
    clock.input();
    expect([clock.phase(), clock.endsAt()]).toStrictEqual(['warning', endsAt]);
    expect(localStorage.getItem(KEY)).toBe(`${String(START + 100_000)}:1800`);

    t.pass(60);
    clock.input();
    expect([clock.phase(), clock.endsAt()]).toStrictEqual(['ended', endsAt]);
    expect(localStorage.getItem(KEY)).toBe(`${String(START + 100_000)}:1800`);
  });

  test('idle-sign-out/AC-14: the wall clock jumps past I while the monotonic clock stands still (sleep): ended', () => {
    const { clock, t } = mount();
    expect(clock.phase()).toBe('active');

    t.time.wall += (IDLE + 1) * 1000;

    expect(clock.phase()).toBe('ended');
  });

  test('idle-sign-out/AC-15: the wall clock goes back 1 hour while the monotonic clock passes I: ended', () => {
    const { clock, t } = mount();
    t.pass(10);
    expect(clock.phase()).toBe('active');
    t.time.wall -= 3_600_000;

    // The check of every 5 s, so that reading the key (now in the future) again cannot restart the count.
    for (let passed = 10; passed < IDLE; passed += 5) {
      clock.phase();
      t.pass(5);
    }

    expect(clock.phase()).toBe('ended');
  });
});

describe('the stored key', () => {
  test('idle-sign-out/AC-16: a stored A in the future counts as now', () => {
    localStorage.setItem(KEY, `${String(START + 3_600_000)}:1800`);
    const { clock, t } = mount();

    expect(clock.phase()).toBe('active');
    expect(clock.endsAt()).toBe(START + IDLE * 1000);
    t.pass(IDLE);
    expect(clock.phase()).toBe('ended');
  });

  // 2000 s old: taken as a key at 1800 it would give the phase ended and refuse.
  const old = String(START - 2_000_000);
  const otherShapes = ['yesterday', old, ':1800', `${old}:1800:x`, 'abc:1800'];
  const underMinimum = `${String(START - 400_000)}:299`;
  const overMaximum = `${String(START - 50_000_000)}:43201`;

  test('idle-sign-out/AC-16: a key of another shape, or with an I outside the limits, refuses nothing', () => {
    const refusing = (keys: readonly string[]) =>
      keys.filter((stored) => {
        localStorage.setItem(KEY, stored);
        return idleKeyRefuses(START);
      });
    // Controls: the same ages with a key of the right shape and an I inside the limits do refuse.
    const valid = [`${old}:1800`, `${String(START - 400_000)}:300`, `${String(START - 50_000_000)}:43200`];
    expect(refusing(valid)).toStrictEqual(valid);

    expect(refusing([...otherShapes, underMinimum, overMaximum])).toStrictEqual([]);
  });

  test.each([...otherShapes, underMinimum, overMaximum])(
    'idle-sign-out/AC-16: the key "%s" counts as no key when the clock mounts',
    (stored) => {
      localStorage.setItem(KEY, stored);
      const { clock } = mount();

      expect(clock.phase()).toBe('active');
      expect(clock.endsAt()).toBe(START + IDLE * 1000);
      expect(localStorage.getItem(KEY)).toBe(`${String(START)}:1800`);
    },
  );

  test('idle-sign-out/AC-55: a key that disappears during the phase active does not change A or the phase; the next input writes it again', () => {
    const { clock, t } = mount();
    t.pass(100);
    clock.input();
    localStorage.removeItem(KEY);
    // Within 1 s of the last write: only the missing key can make the next input write.
    t.pass(0.5);

    expect([clock.phase(), clock.endsAt()]).toStrictEqual(['active', START + (100 + IDLE) * 1000]);
    clock.input();

    expect(localStorage.getItem(KEY)).toBe(`${String(START + 100_500)}:1800`);
  });

  test('idle-sign-out/AC-49: with a localStorage that throws on every call, a clock that ended and is mounted again after signing in starts active', () => {
    const refuse = () => {
      throw new DOMException('refused', 'SecurityError');
    };
    vi.stubGlobal('localStorage', {
      getItem: refuse,
      setItem: refuse,
      removeItem: refuse,
      clear: refuse,
      key: refuse,
      get length(): number {
        return refuse();
      },
    });
    const first = mount();
    first.t.pass(IDLE);
    expect(first.clock.phase()).toBe('ended');

    clearIdleKey();
    const { clock } = mount(first.t);

    expect(clock.phase()).toBe('active');
    expect(clock.endsAt()).toBe(first.t.time.wall + IDLE * 1000);
  });
});
