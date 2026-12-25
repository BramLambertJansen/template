# 53: Account list to core

**What to build:** the account list works from core through every layer. It is the first piece and proves the shape for the rest.

**Blocked by:** 51 (the override of a text), 52

**Lands:** the owner (core, permissions). Risk work (R-WORK-04): a separate tester

**Status:** done: PR 1 (core schema and rails, #1739); PR 2 (session base and account list) built, the owner lands it

**Spec:** `docs/template/specs/account-module.md`, PR 1 (core schema and rails) and PR 2 (session base and account list). The list screen renders its dialogs, so the whole screen
folder and all ten contracts move in PR 2; the nine action routes follow in 54

**Source:** ST-17 in `docs/roadmap.md`; owner decision 22 December 2026 (D45); `../app-updates.md` §5

- [x] Contract, permission, query and screen of the list are in `src/core`; the app registers them in its composition roots. The module makes its own API client
- [x] Core imports no app code and the browser bundle holds no API code; the layer checks prove it
- [x] The rules `klassen`, `lijstquery`, `hono` and `api-alleen-querybouwer` apply to the module in core, each with a failing fixture
- [x] HTTP path, contract, error codes and texts are unchanged. Existing tests stay green; a test that only moves is named in the PR. An app that
      overrides the texts stays green
- [x] `pnpm new:resource` refuses a name that a kit text group has in every file of `src/core/web/copy`; today it reads only `design-system.ts` (`KIT_TEXTS`)
- [x] What the shape costs in lines and tokens is recorded. If it does not hold, stop and ask the owner before 54
