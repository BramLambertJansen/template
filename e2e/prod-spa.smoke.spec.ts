import { expect, test, type ConsoleMessage, type Page } from '@playwright/test';

// Prod SPA smoke (ADR 0049) without a database: proves that the production bundle loads from the image and that the
// router and the error screen of the app (RouteError, src/core/web/ui/route-error.tsx) render, without a CSP violation,
// an uncaught JS error, an unexpected console.error or a failed asset. Without a database Better Auth already fails in
// getSession, so /api/me returns 500 and the guard ends on the error screen. A crash in a specific screen (e.g. login)
// is out of scope: without a database it is not reached.
// Runs over http in an internal Docker network: the CSP (security-headers.ts) has no upgrade-insecure-requests and
// browsers ignore HSTS over http, so the assets simply load from the same origin.

// A CSP violation is not always a console message; this event is. As a string: init scripts fall outside the CSP.
const CSP_LUISTERAAR = `document.addEventListener('securitypolicyviolation', (event) => {
  console.error('Content Security Policy violation: ' + event.violatedDirective + ' ' + event.blockedURI);
});`;

function isApiPath(url: string): boolean {
  return url !== '' && new URL(url).pathname.startsWith('/api/');
}

// Expected 1: the browser reports the 500 of /api/me as "Failed to load resource"; the source URL is in location.
function isApiLoadFailure(message: ConsoleMessage): boolean {
  return message.text().startsWith('Failed to load resource') && isApiPath(message.location().url);
}

// Expected 2: the guard rethrows the ApiError of /api/me (guard.ts, actorOrNull), the router throws it in MatchInner,
// and its CatchBoundary catches it; in production React 19 logs every error a boundary caught with console.error(error)
// (react-dom, defaultOnCaughtError). Only exactly one argument that is an ApiError (api-client.ts) with status ≥ 500.
async function isCaughtServerApiError(message: ConsoleMessage): Promise<boolean> {
  const args = message.args();
  const [first] = args;
  if (args.length !== 1 || first === undefined) return false;
  return first.evaluate(
    (value: unknown) =>
      value instanceof Error &&
      value.name === 'ApiError' &&
      'status' in value &&
      typeof value.status === 'number' &&
      value.status >= 500,
  );
}

interface Problems {
  readonly list: string[];
  readonly pending: Promise<void>[];
}

function onConsoleError(problems: Problems, message: ConsoleMessage): void {
  if (message.type() !== 'error' || isApiLoadFailure(message)) return;
  const text = message.text();
  problems.pending.push(
    isCaughtServerApiError(message).then((expected) => {
      if (!expected) problems.list.push(`console.error: ${text}`);
    }),
  );
}

function collectProblems(page: Page): Problems {
  const problems: Problems = { list: [], pending: [] };
  page.on('pageerror', (error) => problems.list.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    onConsoleError(problems, message);
  });
  page.on('requestfailed', (request) => {
    if (!isApiPath(request.url())) problems.list.push(`requestfailed: ${request.url()}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400 && !isApiPath(response.url())) {
      problems.list.push(`http ${String(response.status())}: ${response.url()}`);
    }
  });
  return problems;
}

// The title of RouteError in either shipped set (spec ui-language): a smoke spec imports nothing from src/
// (kit-app-parts/AC-91), so it cannot read the set of APP_LANGUAGE.
const ERROR_TITLE = /^(?:Er ging iets mis|Something went wrong)$/;

for (const path of ['/', '/admin/accounts']) {
  test(`production SPA shows at ${path} the error screen without a console error or CSP violation`, async ({
    page,
  }) => {
    const problems = collectProblems(page);
    await page.addInitScript(CSP_LUISTERAAR);

    await page.goto(path);

    // soft: if the heading fails, the full list of problems below still lands in the CI log.
    await expect
      .soft(page.locator('#root').getByRole('heading', { level: 1, name: ERROR_TITLE }))
      .toBeVisible({ timeout: 20_000 });
    await page.waitForLoadState('networkidle');
    await Promise.all(problems.pending);
    expect(problems.list).toEqual([]);
  });
}
