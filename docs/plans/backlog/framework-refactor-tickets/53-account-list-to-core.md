# 53: Account list to core

**What to build:** the account list works from core through every layer. It is the first piece and proves the shape for the rest.

**Blocked by:** 51 (the override of a text), 52

**Lands:** the owner (core, permissions). Risk work (R-WORK-04): a separate tester

**Status:** waits

**Source:** ST-17 in `docs/roadmap.md`; owner decision 22 December 2026 (D45); `../app-updates.md` §5

- [ ] Contract, permission, query, API client and screen of the list are in `src/core`; the app registers them in its composition roots
- [ ] Core imports no app code and the browser bundle holds no API code; the layer checks prove it
- [ ] The rules `klassen`, `lijstquery`, `hono` and `api-alleen-querybouwer` apply to the module in core, each with a failing fixture
- [ ] HTTP path, contract, error codes and texts are unchanged. Existing tests stay green; a test that only moves is named in the PR. An app that
      overrides the texts stays green
- [ ] What the shape costs in lines and tokens is recorded. If it does not hold, stop and ask the owner before 54
