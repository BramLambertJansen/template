# 73: A map of the code, made from the code

**What to build:** one command that answers "where is upload?" and "which files belong to customers?", in the template and in every app,
so that an agent in a large app finds its place without searching around.

**Blocked by:** None (can start immediately)

**Lands:** the owner (`scripts/**`, `starter/**`)

**Status:** done (#1673); the last box is counted from real PRs

**Source:** the owner on 23 December 2026: meant for maintaining large apps later, and it has to stay up to date. A low search count in
today's small template is therefore no reason to drop it

graphify was looked into first (ticket 30, `../graphify-run.md`): as a map it missed more than half of the files, and its graph is stored, so it
falls behind. Its idea of showing what uses a file is taken over.

- [x] The map is computed from the files at each call. Nothing is stored or written by hand, so there is nothing to update and nothing that
      goes stale; new files that are not committed yet count too
- [x] A word gives the matching files per layer (documents, database, shared, API, screen, core, tests) with `path:line`, the names that match and what uses them
- [x] Without a word: the areas of the app with their size, short enough for an app with a few hundred areas
- [x] The answer stays short however large the app is: a limit per layer, the best hits first, and a line that says how many are left out
- [x] A test on a generated codebase much larger than the template guards the size of the answer, the order and that nothing is parsed in vain
- [x] On the twelve searches of `../graphify-run.md` it finds more of the expected files than graphify, in a shorter answer
- [x] It goes along to apps: on the list in `.kit/starter.json`, without factory code, named in the starter's instructions, so `kit:update` (59) keeps it current there
- [x] The instructions of the template and the starter name it in one line; the fixed load grows by no more than that line
- [ ] Counted in a few real PRs, from their retros (28): how many searches an agent does before its first edit (now in #1959)
