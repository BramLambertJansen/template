// @vitest-environment jsdom
import { beforeEach, describe, expect, test } from 'vitest';
import { createIdleClock, type IdleClock } from './idle-clock.ts';

// Spec idle-sign-out, "The report": when a report is due, against a small model of the server. All times in ms.
const START = 1_800_000_000_000;
const TICK_MS = 5000;

// What the simulation asks of a client: the clock, or one of the two written-out rules below.
interface Reporter {
  readonly input: () => void;
  readonly reportDue: () => boolean;
  readonly reportSent: () => number;
  readonly reportAnswered: (sentAt: number) => void;
}

interface Time {
  now: number;
}

function realClock(idleSeconds: number, time: Time): IdleClock {
  localStorage.clear();
  return createIdleClock({ idleSeconds, wallNow: () => time.now, monotonicNow: () => time.now - START });
}

// A written-out rule: due while the last report was sent before A + margin, and at least R after the previous one.
function ruleReporter(refreshMs: number, marginMs: number, time: Time): Reporter {
  let lastInput = time.now;
  let lastSent = Number.NEGATIVE_INFINITY;
  return {
    input: () => {
      lastInput = time.now;
    },
    reportDue: () => lastSent < lastInput + marginMs && time.now >= lastSent + refreshMs,
    reportSent: () => {
      lastSent = time.now;
      return lastSent;
    },
    reportAnswered: () => undefined,
  };
}

// mulberry32: fixed seeds, so every run sees the same input times and fetches.
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d_2b_79_f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

interface Episode {
  readonly inputs: readonly number[];
  readonly fetches: readonly number[];
}

// Someone signs in at START, gives input a few times (never with a gap that reaches the warning), and walks away.
// Other requests of the app happen in between, often less than R before the last input.
function episode(seed: number, idleSeconds: number): Episode {
  const next = random(seed);
  const refresh = Math.floor(idleSeconds / 12);
  const longest = idleSeconds - 130;
  const between = (low: number, high: number) => low + Math.floor(next() * (high - low + 1));
  const inputs: number[] = [];
  const fetches: number[] = [];
  let at = START;
  for (let count = between(1, 6); count > 0; count -= 1) {
    const gap = next() < 0.7 ? between(1, Math.min(2 * refresh, longest)) : between(1, longest);
    if (next() < 0.5) fetches.push(at + between(0, gap) * 1000);
    at += gap * 1000;
    inputs.push(at);
  }
  if (next() < 0.7) fetches.push(at - between(0, refresh - 1) * 1000);
  return { inputs, fetches };
}

interface Event {
  readonly at: number;
  readonly kind: 'input' | 'fetch' | 'tick';
}

function eventsOf({ inputs, fetches }: Episode, until: number): Event[] {
  const ticks: Event[] = [];
  for (let at = START; at <= until; at += TICK_MS) ticks.push({ at, kind: 'tick' });
  return [
    ...inputs.map((at): Event => ({ at, kind: 'input' })),
    ...fetches.filter((at) => at > START).map((at): Event => ({ at, kind: 'fetch' })),
    ...ticks,
  ].sort((a, b) => a.at - b.at);
}

// The server: it ends the session at E + I and extends it at a request only when R has passed. True when it can end the
// session before A + I.
function endsTooEarly(run: Episode, idleSeconds: number, make: (time: Time) => Reporter): boolean {
  const idle = idleSeconds * 1000;
  const refresh = Math.floor(idleSeconds / 12) * 1000;
  const time: Time = { now: START };
  const client = make(time);
  const server = { extended: START, ended: false };
  let lastInput = START;
  const request = (): void => {
    if (time.now >= server.extended + idle) server.ended = true;
    else if (time.now >= server.extended + refresh) server.extended = time.now;
  };
  // Long enough after the last input for every report that the rule still asks for; E does not change after that.
  const until = (run.inputs.at(-1) ?? START) + 3 * refresh + 2 * TICK_MS;
  for (const event of eventsOf(run, until)) {
    time.now = event.at;
    if (time.now >= server.extended + idle && time.now < lastInput + idle) return true;
    if (event.kind === 'input') {
      lastInput = time.now;
      client.input();
    } else if (event.kind === 'fetch') request();
    else if (client.reportDue()) {
      const sentAt = client.reportSent();
      request();
      client.reportAnswered(sentAt);
    }
  }
  return server.ended || server.extended < lastInput;
}

function failingSeeds(idleSeconds: number, make: (time: Time) => Reporter): number[] {
  const seeds = Array.from({ length: 40 }, (_, index) => index + 1);
  return seeds.filter((seed) => endsTooEarly(episode(seed, idleSeconds), idleSeconds, make));
}

// The attempts in ms after START, checked every second; answer decides per attempt whether it got through.
function attempts(seconds: number, options: { input: boolean; answer: (index: number) => number | null }): number[] {
  const time: Time = { now: START };
  const clock = realClock(1800, time);
  const sent: number[] = [];
  const waiting: { at: number; sentAt: number }[] = [];
  for (let second = 0; second < seconds; second += 1) {
    time.now = START + second * 1000;
    if (options.input) clock.input();
    for (const answer of waiting.filter((entry) => entry.at === time.now)) clock.reportAnswered(answer.sentAt);
    if (!clock.reportDue()) continue;
    const sentAt = clock.reportSent();
    const delay = options.answer(sent.length);
    sent.push(sentAt - START);
    if (delay === 0) clock.reportAnswered(sentAt);
    else if (delay !== null) waiting.push({ at: sentAt + delay * 1000, sentAt });
  }
  return sent;
}

// Someone answers the warning 100 s before the end. The report of that answer goes out at once and fails; from then on
// the clock is asked every second. gotThrough: the attempt (seconds after the answer) that succeeds. Returns the
// moments of the later attempts, in seconds after the answer.
function retriesAfterAnswer(seconds: number, gotThrough?: number): number[] {
  const time: Time = { now: START };
  const clock = realClock(1800, time);
  const answeredAt = START + 1_700_000;
  time.now = answeredAt;
  expect(clock.phase()).toBe('warning');
  clock.stay();
  clock.reportSent();
  const sent: number[] = [];
  for (let second = 1; second <= seconds; second += 1) {
    time.now = answeredAt + second * 1000;
    if (!clock.reportDue()) continue;
    const sentAt = clock.reportSent();
    sent.push(second);
    if (second === gotThrough) clock.reportAnswered(sentAt);
  }
  return sent;
}

beforeEach(() => {
  localStorage.clear();
});

describe('the report against a model of the server', () => {
  test.each([300, 1800, 43_200])(
    'idle-sign-out/AC-17: at I = %i the server session never ends before A + I, and one trailing report fails that check',
    (idleSeconds) => {
      const refreshMs = Math.floor(idleSeconds / 12) * 1000;

      // Controls of the model: the rule of the spec passes it, a single trailing report does not.
      expect(failingSeeds(idleSeconds, (time) => ruleReporter(refreshMs, refreshMs, time))).toStrictEqual([]);
      expect(failingSeeds(idleSeconds, (time) => ruleReporter(refreshMs, 0, time))).not.toStrictEqual([]);

      expect(failingSeeds(idleSeconds, (time) => realClock(idleSeconds, time))).toStrictEqual([]);
    },
    60_000,
  );
});

describe('the pace of the reports', () => {
  test('idle-sign-out/AC-18: during continuous input reports are at least R apart', () => {
    // Every answer takes 10 s, so a clock that only counts answered reports would send again meanwhile.
    const sent = attempts(1500, { input: true, answer: () => 10 });

    const gaps = sent.slice(1).map((at, index) => at - (sent[index] ?? 0));
    expect(sent.length).toBeGreaterThanOrEqual(9);
    expect(gaps.filter((gap) => gap < 150_000)).toStrictEqual([]);
  });

  test('idle-sign-out/AC-19: a failed report is tried again after R, until one succeeds that was sent at or after A + R', () => {
    // A = START. The first gets through but was sent before A + R; the next two fail; the fourth gets through.
    const sent = attempts(1500, { input: false, answer: (index) => (index === 1 || index === 2 ? null : 0) });

    expect(sent).toStrictEqual([0, 150_000, 300_000, 450_000]);
  });
});

describe('the report after an answer to the warning', () => {
  test('idle-sign-out/AC-62: a failed report is due again 5 s after the attempt, and from 2 minutes after the answer after R again', () => {
    const everyFiveSeconds = Array.from({ length: 23 }, (_, index) => (index + 1) * 5);

    expect(retriesAfterAnswer(500)).toStrictEqual([...everyFiveSeconds, 265, 415]);
  });

  test('idle-sign-out/AC-62: after one gets through the next one waits R again', () => {
    // The third retry gets through. It was sent before A + R, so one more is due, R later, and that one fails.
    expect(retriesAfterAnswer(300, 15)).toStrictEqual([5, 10, 15, 165]);
  });
});
