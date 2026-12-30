# Push, PR and CI in this app

There is no PR template and no script for CI: everything goes through `gh api`, one simple command per call.

1. **Push** with `git push origin HEAD`. Being behind `main` is no reason to bring it in; a conflict, or a red check that names `main`, is.
2. **The body file**, in the temporary folder (`$TMPDIR`; in a command the guard wants the path written out):
   - what changed and why, in plain words first; a plan card that already stands there stays;
   - under what changed, the line `If it goes wrong: …; undo: …` of "Proof" in the core;
   - the route that was followed, with its reason, and the spec when there is one;
   - every changed existing test, with the reason;
   - `## Evidence` with the proof block;
   - as the last section `## Retro`, as `AGENTS.md` asks it.
3. **Open the PR**, title and body from files, the title on one line:

   ```text
   gh api -X POST "repos/{owner}/{repo}/pulls" -F title=@<title-file> -F body=@<body-file> -f head=<branch> -f base=main --jq .html_url
   ```

4. **The expected checks** are those of the active rules on `main`:

   ```text
   gh api "repos/{owner}/{repo}/rules/branches/main" --jq '.[] | select(.type == "required_status_checks") | .parameters.required_status_checks[].context'
   ```

   Nothing comes back: the expected checks are unknown, so nothing is green. Ask the owner.
5. **Wait.** Read the check runs of the head SHA:

   ```text
   gh api --paginate "repos/{owner}/{repo}/commits/<sha>/check-runs" --jq '.check_runs[] | {id, name, status, conclusion, app: .app.id}'
   ```

   Each expected check must be there, from GitHub Actions (`app` 15368), `completed` and `success`; of two runs with one name the highest `id` counts. Still running: end the turn when the
   platform wakes the session on CI events, otherwise read again after a few minutes.
6. **Red:** after the fix, commit, push, have the difference reviewed and wait again. "Stop rules" say how often.
7. **After green** update the body once: CI moves to `Checked`, and the retro is filled in.

   ```text
   gh api -X PATCH "repos/{owner}/{repo}/pulls/<nr>" -F body=@<body-file> --jq .html_url
   ```
