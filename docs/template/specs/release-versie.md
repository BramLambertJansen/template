---
status: approved # #724
namespace: release-versie
---

# Template version, own changelog and the first release

## Goal

The template has a version that an app can name and a running server can show, and an own changelog that does not clash with the app's changelog on a template update; with that the first release `v0.1.0` can be tagged and the trial app can pull in a real update.

## Roles and who sees what

`GET /api/health` is public (without a session, R-EXC-03) and from now on also shows the template version and the build SHA (owner decision 2026-11-15). Accepted risk: an outsider sees which template version and commit a host runs and can look up known bugs of that version. No permission or screen changes.

## Design

- **Version in code.** `src/core/shared/template-version.ts` exports `TEMPLATE_VERSION` (`'0.1.0'`, semver). Core belongs to the template, so an app gets a new version with the template merge. A test keeps the constant equal to the newest release heading in the template's changelog. `package.json` gets no version: that file belongs to the app.
- **Own changelog.** The template's changes move from `CHANGELOG.md` to `docs/template-changelog.md` (owner decision 2026-11-15: a plain docs file with decision `agent`, so that a PR with only app code and a line in the list does not need an owner merge), with `## [Unreleased]` and below it `## [0.1.0] - 2026-11-15` with everything that is now under `[Unreleased]`. `CHANGELOG.md` in the root belongs to the app: in the template it holds only a heading and a reference to the template file, and the template does not change that file after that.
- **Transition for an existing app.** Its first update after this change gives a conflict on `CHANGELOG.md` once (the template replaces the file, the app has changed it); the app keeps its own version. After that it no longer clashes. `docs/template-changelog.md` comes in without a conflict. This is under "When updating" in the changelog.
- **`pnpm app:init`** rewrites the app's `CHANGELOG.md` with `## [Unreleased]` and one line `- Started from template v<TEMPLATE_VERSION> (<sha>).`, and leaves `docs/template-changelog.md` alone. The script imports `TEMPLATE_VERSION` from `src/core/shared/template-version.ts`.
- **Build SHA.** New optional environment variable `BUILD_SHA` in the env schema (`src/core/api/env.ts`, field `buildSha`): 7 to 40 lowercase hexadecimal characters; empty counts as not set; the server refuses any other form at startup. The `Dockerfile` gets `ARG BUILD_SHA` in the runtime stage, after the `COPY` steps, and sets it as `ENV`. Locally and in tests it is empty.
- **The path to the response.** `env.buildSha` → `ServerAppDeps.build?` (`src/core/api/server/compose.ts`, absent if the variable is empty) → `BuildAppConfig.build?` in `src/api/app.ts` (the app's composition root passes it on) → the config field `build?` of `createApp`. `createApp` imports `TEMPLATE_VERSION` itself.
- **Health.** `GET /api/health` returns `{ ok: true, version: TEMPLATE_VERSION }` and, if `build` is passed, also `build`. The route still depends on nothing (no database, no rate limit). `GET /api/ready` stays `{ ok }`.
- **The image check.** `scripts/check-image.sh` reads `version` and compares it with `TEMPLATE_VERSION` from the source file. With the environment variable `EXPECT_BUILD_SHA` the script requires `build` equal to that value; without it, it requires that `build` is absent. The job `image` stays without a build arg in this PR and is therefore green; the build arg and `EXPECT_BUILD_SHA` in `.github/workflows/ci.yml` come in a small follow-up PR that the owner pushes (the App may not push a workflow), with `github.event.pull_request.head.sha || github.sha`.
- **The tag.** The owner sets `v0.1.0` on the merge commit after the merge; the agent does not tag (R-REL-01).

## Data changes (with grants)

n/a — no table or migration.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|
| GET | `/api/health` | none (public) | none |

Response: `200 { ok: true, version: string, build?: string }`. No input, no path parameters.

## Integration

n/a — no external service.

## Copy the shape of

- `src/core/shared/limits.ts` with its equality test: a constant in core that a test keeps equal to a second place.
- `src/core/api/env.ts`: an optional variable with a form check (like `CLIENT_IP_HEADER`) and `unsetIfEmpty`.
- `scripts/kit/app-init.mjs` (withdrawn) with `test/scripts/app-init.test.ts` (withdrawn), and `test/scripts/check-image-inputs.test.ts` (the script with a faked docker and curl).

## Reuse and UX

No new screens. Addendum (owner decision 2026-11-26, roadmap phase 1, part 3f): version and build also show at the bottom of the app.

- **Footer in the frame.** `ShellFrame` (`src/core/web/ui/shell-frame.tsx`) gets the optional prop `buildInfo`
  (`{ version: string; build?: string }`) and renders it below `main` as a `<footer>` with small, muted text:
  `Versie <version>`, and if `build` is present ` · build <eerste 7 tekens>`. Without `buildInfo` no footer. Hidden when
  printing. Every shell passes `buildInfo` from `ShellProps` to the frame; so in every shell, not on screens without a
  shell (`CenteredCard`: sign-in, verification code). `shellContract` gets a case that requires this, so also an app's own
  shell.
- **Data.** Next to `health()` (which reads only `ok`), the API client in core gets `buildInfo()`: `GET /api/health`, and on a
  2xx status with a non-empty string `version` the object `{ version, build? }` (a `build` that is not a non-empty string is
  dropped); on a status outside 2xx, a network error or another shape `null`, never an error. The app fetches it
  in `src/web/features/layout/queries.ts` (`useBuildInfo`: once per session, no retry) and `AppLayout` passes it
  to the shell, except on `/design-system`: that page uses only sample data and makes no call outside `/api/me`
  (design-system/AC-10, R-WEB-08), so no footer there (owner decision 2026-11-27). Without `BUILD_SHA` (locally, tests) only the version shows; if health does not respond, nothing shows.

## Acceptance criteria

Existing tests stay green; only the tests named under "Also affects" change (a condition for the whole change, not a testable criterion of its own).

- **release-versie/AC-1**: `TEMPLATE_VERSION` is a semver string and equal to the newest heading `## [x.y.z] - JJJJ-MM-DD` in `docs/template-changelog.md`; a test fails on a difference, on a release heading without a date and if `## [Unreleased]` is missing or is not the first heading. Test: `src/core/api/http/health-build.test.ts`
- **release-versie/AC-2**: `docs/template-changelog.md` contains `## [Unreleased]` and `## [0.1.0] - 2026-11-15`. That every line that was under `[Unreleased]` in `CHANGELOG.md` is now under `[0.1.0]` is one-time evidence in the PR (the move in the diff, checked by the reviewer), not a lasting test. Test: `test/scripts/template-version.test.ts`
- **release-versie/AC-3**: `CHANGELOG.md` in the template's root contains only a heading and a reference to `docs/template-changelog.md` (the test asserts that it holds no release heading of the template; it also applies in an app, where the file belongs to the app, and is skipped nowhere). Test: `test/scripts/template-version.test.ts`
- **release-versie/AC-4** — Withdrawn by ADR 0133 (`app:init` is gone). Was: `pnpm app:init` writes `CHANGELOG.md` with `## [Unreleased]` and the line `- Started from template v<TEMPLATE_VERSION> (<sha>).`, and does not change `docs/template-changelog.md`. If `src/core/shared/template-version.ts` is missing, the script stops with a message that names the file. Test: `test/scripts/app-init-changelog.test.ts`
- **release-versie/AC-5** — Withdrawn by ADR 0133 (`app:init` is gone). Was: The compatibility test of `app:init` (`test/scripts/app-init-template.test.ts` (withdrawn), which in an app reads the input from the git history) stays green for an app started from an older template, where `template-version.ts` and `docs/template-changelog.md` are not in that history. Test: `test/scripts/app-init-changelog.test.ts`
- **release-versie/AC-6**: `GET /api/health` without `build` in the config returns `200 { ok: true, version: TEMPLATE_VERSION }` without the key `build`; with `build: 'abc1234'` it also returns `build: 'abc1234'`. Without a session, without a database call. `GET /api/ready` stays `{ ok }`. Test: `src/core/api/http/health-build.test.ts`
- **release-versie/AC-7**: `BUILD_SHA` is missing or empty: valid, `buildSha` is `undefined`. Seven and forty lowercase hexadecimal characters: valid. Six characters, 41 characters, an uppercase letter or another character: the environment is refused with the name `BUILD_SHA` in the message and without the value. Test: `src/core/api/env-build-sha-form.test.ts`
- **release-versie/AC-8**: `composeServer` passes `build` in `deps` to `buildApp` if `env.buildSha` is set, and omits the key otherwise; the app's `buildApp` passes it on to `createApp` (a test on `src/api/app.ts` with `build: 'abc1234'` sees it back on `/api/health`). Test: `src/api/app-health-build.test.ts`
- **release-versie/AC-9**: `scripts/check-image.sh` with the faked docker and curl: succeeds on `{"ok":true,"version":"<TEMPLATE_VERSION>"}` without `EXPECT_BUILD_SHA`; fails on a different or missing `version`; fails if `build` is present without `EXPECT_BUILD_SHA`; with `EXPECT_BUILD_SHA=abc1234` it succeeds only on `"build":"abc1234"`. That the real image with `--build-arg BUILD_SHA=<sha>` shows that value can only be proven in CI or by the owner and belongs to the follow-up PR. Test: `test/scripts/check-image-version.test.ts`
- **release-versie/AC-10**: A PR that changes code and updates `docs/template-changelog.md` gives no docs drift warning (`test/rails/check-docs-drift-template-changelog.test.ts`; `check-docs-drift` itself does not change, it already counts everything under `docs/` as docs). Test: `test/rails/check-docs-drift-fragment.test.ts`
- **release-versie/AC-11**: `ShellFrame` with `buildInfo={{ version: '0.2.0', build: '<40 hextekens>' }}` shows in a `contentinfo` the text `Versie 0.2.0 · build <eerste 7 tekens>`; with only `version` `Versie 0.2.0` without the word build; without `buildInfo` there is no `contentinfo`. The footer is outside `main` and hidden when printing. `SidebarShell` and `TopbarShell` pass `buildInfo` on, and `shellContract` fails a shell that does not pass it on. Test: `src/core/web/ui/shell-build-info.test.tsx`, `src/core/web/ui/shell-contract.test.tsx`.
- **release-versie/AC-12**: `buildInfo()` of the API client returns, on a 2xx status with `{ ok, version, build }`, the object `{ version, build }`, with `{ ok, version }` only `{ version }`, with a `build` that is not a string also only `{ version }`, and `null` on a status outside 2xx, a network error, a response that is not JSON or a `version` that is not a non-empty string; it never throws. Test: `src/core/web/lib/api-client-build-info.test.ts`.
- **release-versie/AC-13**: Against the real stack, below a signed-in screen the footer shows exactly `Versie <version>`, with ` · build <eerste 7 tekens>` only if `GET /api/health` returns a `build` (both from that response), and axe finds no violation in that state. Test: `e2e/shell.spec.ts`.
- **release-versie/AC-14**: On `/design-system` (also with a trailing slash) `AppLayout` fetches no buildInfo and there is no footer, so the page makes no call outside `/api/me` (design-system/AC-10 and designsystem-toolbox/AC-8 stay unchanged, R-WEB-08); on every other path it does. Test: `src/web/features/layout/build-info-path.test.ts`, `e2e/design-system.spec.ts`.

## Edge cases

n/a — the edge cases are in "Design" (an empty or differently shaped `BUILD_SHA`, a missing `src/core/shared/template-version.ts`, health without `build`) and in the Acceptance criteria.

## Also affects

- Critical work (ADR 0049 changes, `Dockerfile`, `scripts/**`, `src/core/**`): the owner approves the PR. No separate tester: the developer writes the tests first (env form, health, `app:init`, the image script).
- New: `src/core/shared/template-version.ts`, `docs/template-changelog.md`. Changed: `CHANGELOG.md`, `src/core/api/env.ts`, `src/core/api/http/create-app.ts`, `src/core/api/server/compose.ts`, `src/api/app.ts`, `Dockerfile`, `scripts/check-image.sh`, `scripts/kit/app-init.mjs` (withdrawn).
- Existing tests that follow, with the reason: `test/scripts/app-init.test.ts` (withdrawn), `test/scripts/app-init-template.test.ts` (withdrawn) and `test/scripts/trial-base-fixture.ts` (split changelog, new input file); `src/core/api/http/create-app.test.ts` (title and expectation "only { ok: true }"), `src/core/api/server/compose.test.ts` (the two places that compare the health response) and `test/scripts/check-image-inputs.test.ts` (the faked response): health gets `version`. The `{ ok: true }` of `/api/ready` in those tests stays.
- Not in this PR: `.github/workflows/ci.yml`, `.env.example` (the variable is optional), `scripts/kit/check-docs-drift.mjs`, `rails/hooks/**`, `.claude/gates.json` (the row `CHANGELOG.md` with decision `agent` stays for the app's file; `docs/**` covers the new file).
- Docs: R-DEPLOY-01 split (health `{ ok, version, build? }`, ready `{ ok }`) with mirrors, ADR 0049 point 1 (health shows version and build, with the accepted risk) with a revision line, `docs/README.md` (the link "what a template update changes"), `docs/nieuwe-app.md` and `docs/operations/agent-doorloop.md` where they name `CHANGELOG.md` as the place for template changes, `AGENTS.md`/`CLAUDE.md` only if they name the path.
- Changelog, "Bij een update": on the conflict an app keeps its own `CHANGELOG.md`, and passes `build` on in `buildApp` if it unpacks its config instead of passing it on.
- References to `CHANGELOG.md` in specs with status built or withdrawn stay. Roadmap: the item that asks for version and build "at the bottom of the app" stayed open in the first PR; the addendum (AC-11 to AC-14) builds it and checks it off.
- Addendum: new `src/web/features/layout/queries.ts`; changed `src/core/web/lib/api-client.ts`, `src/core/web/ui/shell-frame.tsx`, `sidebar-shell.tsx`, `topbar-shell.tsx`, `testing.tsx` (contract case), `src/core/web/copy/ui.ts`, `src/web/features/layout/app-layout.tsx`; docs `docs/gouden-pad.md` (an own shell passes `buildInfo` on). Critical work (`src/core/**`): the owner approves the PR. Existing test that follows, with the reason: `src/core/web/ui/shell-contract.test.tsx` (the sample shell `EigenSchil` passes `buildInfo` on, otherwise the new contract case fails).
- Addendum, changelog "Bij een update": `AppLayout` and `queries.ts` are app code; an app adopts `useBuildInfo` and passes `buildInfo` to its shell, and an own shell passes `buildInfo` from `ShellProps` on to `ShellFrame` (otherwise its `shellContract` fails).

## Out of scope

The update procedure in `docs/nieuwe-app.md` and the check on migration order (next PR); app configuration next to template configuration; a release workflow; version and build on screens without a shell (`CenteredCard`).

## Test plan

n/a — every AC names its test file after `Test:`; the condition for the existing tests is at the top of the Acceptance criteria.

## Open questions

None. Decided by the owner on 2026-11-15: version and build SHA in the public health response; the template's changelog is in `docs/template-changelog.md`.
