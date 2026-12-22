# 49: A class for every shipped file

**What to build:** the starter manifest says of every file whether it stays with the kit or becomes the app's. The assembled app does not
change.

**Blocked by:** None (can start immediately)

**Lands:** the owner (`.kit/**`, `scripts/**`)

**Status:** built, the owner lands it

**Source:** `../app-updates.md` §3; D26

- [x] `.kit/starter.json` lists classes (kit, seed, merged, generated) with path patterns; `plan()` in
      `scripts/kit/starter-assemble.mjs` returns the class of every path, overlays by their place in the app
- [x] A path with no class or with two stops the assembly, with the path in the message; a test for both
- [x] Merged are `package.json`, `pnpm-workspace.yaml`, `osv-scanner.toml` and `.github/ruleset.json`, with the lists that an app may add to; `codeql.yml` is seed
- [x] A test: a kit file imports an app file only from a fixed list. The list starts with what is there today and may only shrink
- [x] The assembled output is byte-equal to before
