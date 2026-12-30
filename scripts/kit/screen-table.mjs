// The table of screens in e2e/screens.ts against the addresses of the app (spec screen-check). check:catalog runs it.
// Ships to apps.

/**
 * What the table of screens lacks.
 * @param {{ routeTree: string, routeFile: (file: string) => string | null, table: string | null, runner: boolean }} input
 * @returns {string[]} the messages, empty when all is well
 */
export function screenTableErrors(input) {
  throw new Error(`screen-table: not built yet (${String(input.runner)})`);
}
