import type { Locator } from '@playwright/test';

// One call that looks at a screen as "accessible and responsive by default" asks (spec screen-check). Works on any page.

/** Under `checkScreen`: the same check with a folder of its own for the pictures. */
export function inspectScreen(input: {
  readonly name: string;
  readonly shows: Locator;
  readonly folder: string;
}): Promise<void> {
  return Promise.reject(new Error(`screen-check: not built yet (${input.name})`));
}

export function checkScreen(name: string, shows: Locator): Promise<void> {
  return inspectScreen({ name, shows, folder: '' });
}
