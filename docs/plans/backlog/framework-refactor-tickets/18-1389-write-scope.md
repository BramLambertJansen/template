# 18 / #1389 — Account for scripted writes across role boundaries

**Review recipe** for the main session at handover. Compare the assigned paths with the actual change, including
untracked and staged files. Existing Signals cover only selected paths. A shared worktree diff alone cannot identify
the author. Record ambiguous ownership and stop before committing it.

**Proof** with a docs-only assignment, a pre-existing user change and a new out-of-scope change in a disposable
fixture. The review should identify the mismatch without discarding either change or assigning the user change
to the agent. Coordinate the existing-test case with #1106.
