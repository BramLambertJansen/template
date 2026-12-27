import { createIdleClock, type IdleClock } from '../lib/idle-clock.ts';

// The idle clock that stands still on a device with "stay signed in" (spec stay-signed-in). While it does, there is no
// idle time: no warning, no sign-out, no activity report. Otherwise it is an idle clock, made at that moment. The object
// stays the same, so a question of another window and a report sent before a change still count.
export function createDeviceClock({
  idleSeconds,
  stays,
}: {
  readonly idleSeconds: number;
  readonly stays: () => boolean; // asked at every call
}): IdleClock {
  let idle: IdleClock | null = null;
  const current = () => {
    idle = stays() ? null : (idle ?? createIdleClock({ idleSeconds }));
    return idle;
  };
  // As an idle clock, it reads and writes the key when it is mounted.
  current();
  return {
    phase: () => current()?.phase() ?? 'active',
    endsAt: () => current()?.endsAt() ?? Number.POSITIVE_INFINITY,
    input: () => current()?.input(),
    stay: () => current()?.stay(),
    mustSignOut: () => current()?.mustSignOut() ?? false,
    reportDue: (backOnline) => current()?.reportDue(backOnline) ?? false,
    reportSent: () => current()?.reportSent() ?? Date.now(),
    reportAnswered: (sentAt) => current()?.reportAnswered(sentAt),
  };
}
