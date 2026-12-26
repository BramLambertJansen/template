// The question a sign-out or sign-in in another window raises: who is signed in now (spec idle-sign-out, #1657)? It
// stays open until a request sent after the latest signal is answered.
import { removesIdleKey } from '../lib/idle-clock.ts';

export function createOtherWindow() {
  let signals = 0;
  let answered = 0; // the number of signals before the latest answered request was sent
  return {
    heard: (event: StorageEvent) => {
      if (removesIdleKey(event)) signals += 1;
    },
    open: () => answered < signals,
    // Call when a request goes out; the result takes whether it was answered.
    sending: () => {
      const sentAfter = signals;
      return (wasAnswered: boolean) => {
        if (wasAnswered) answered = Math.max(answered, sentAfter);
      };
    },
  };
}
