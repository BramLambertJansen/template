import type { AppExample } from '../design-system/app-example.ts';

// The app's own examples in the catalogue (spec kit-and-app-parts, PR 4a), one entry per example. `/design-system` shows
// them in the last tab, and only when there is one. Their code can be downloaded without signing in and every example is
// mounted on each visit: only invented data, and no requests or effects.
export const appExamples: readonly AppExample[] = [];
