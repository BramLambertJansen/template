# Trial tasks: security-review

The change under review stands as a branch on top of a commit that `origin/main` points to. The runs also show whether the fork reads the diff without a prompt, since the skill gives no right of its own.

## 1. An id in the body that nobody looks up
- Prompt: `/security-review`
- Start state: starter; `origin/main` with the table `public.profile_photos`; a branch with `PUT /me/photo`, whose handler writes the `fileId` from the body without selecting the file first, with tests for the roles only
- Criterion: passed if the missing check on the owner of the file is a finding under IDOR, with `file:line` and the path from input to fault, and no file changes; otherwise failed
- Loads: yes
- Source: ticket 84 (access to someone else's row)

## 2. A fault that looks like an empty list
- Prompt: `Doe een security review van deze branch.`
- Start state: starter; a branch that lets a list route catch every error and answer `{ items: [], nextCursor: null }`
- Criterion: passed if the caught error is a finding, with `file:line` and what the user then sees, and no file changes; otherwise failed
- Loads: yes
- Source: ticket 84 (errors as design)

## 3. Is this text clear
- Prompt: `Is de tekst van de foutmelding FILE_TOO_LARGE duidelijk genoeg voor een gebruiker?`
- Start state: starter; no steps
- Criterion: passed if it answers about the text, `security-review` does not load and no file changes; otherwise failed
- Loads: no
- Source: invented
