# Landing in this app

Who lands stands in "Merging" in `CLAUDE.kit.md`; what the script refuses stands in `docs/landing-boundary.md`. In doubt the owner lands.

**The owner lands:** give the link, say what waits and why it is theirs, and wait. Land nothing yourself.

**You land**, only when all of this holds:

1. "Merging" gives this PR to the main session. The script does not see the route: ultra, and full with new or changed behaviour, are the owner's.
2. A reviewer approved exactly the head, again after every later commit.
3. Every expected check is green on that head.

Then `pnpm pr:merge <nr>`, the only way. It names what is missing: solve that, or leave the PR to the owner; never look for another way.

Report the PR and the SHA it printed, and follow the CI on `main`. Red: tell the owner at once and open a revert PR, which the owner lands. Land nothing until `main` is green.
