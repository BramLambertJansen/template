# 18 / #1106 — Stop and hand over a refused test edit

**Recipe** at developer handover. On PR #1551 the review process caught the retry and required owner approval.
Keep that safeguard. Before assigning a change to an existing test, identify who may write it under R-TEST-02.
After a refusal, return the path and reason to the main session before trying another tool. The main session
checks the task and permissions before assigning any further work. This instruction cannot enforce filesystem isolation.

**Proof** with two cases, a planned existing-test change and an unexpected refusal. In the first the permitted
writer gets the task. In the second the handover names the file and reason with no second write. Confirm a
scripted retry still triggers review under tickets 22 and 23.
