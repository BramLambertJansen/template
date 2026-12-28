---
status: approved
namespace: github-front
---

# The front of the repository on GitHub

Route: ultra, because every file under `.github/` is on the ultra list. The tester writes the tests first; the owner lands the PR.
The owner said yes to the plan on 25 December 2026.

## Goal

A visitor of the repository sees at once what it is, what is allowed and how to report something: a contributing page with an AI
policy, a form for a bug, a form for an idea and a shorter README.

## Roles and who sees what

| Who | What they can do |
|---|---|
| Anyone who can see the repository | Open an issue through a form |
| Collaborator | Also open a pull request, and open a blank issue (GitHub gives that to people with write access) |
| Owner | Limits pull requests to collaborators in the GitHub settings, by hand; no file can do this |

An app made with **Use this template** gets the same files, so every sentence in them must be true there too. The settings of the
repository do not come along: "Only collaborators open pull requests" is then a rule in text until the owner of the app sets it.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no HTTP route of the app.

## Integration

n/a — no external service; GitHub reads the files itself.

## Copy the shape of

n/a — no app code, so no path from `docs/gouden-pad.md` applies. The forms take the layout of
`.github/ISSUE_TEMPLATE/leerpunt.yml` (same indentation, so that `leesSjabloon` in `scripts/kit/leerpunt.mjs` can read them); the
tests take the shape of `test/docs/public-files.test.ts`, with its `IS_TEMPLATE` guard.

## Reuse and UX

No component, screen, script or dependency; no states, focus order or keyboard of our own. All texts verbatim, with one
difference: `check-docs` also follows links inside a code block, so a quoted link has a space on both sides of its target here. The
files get it without those spaces.

### `CONTRIBUTING.md` (new, root)

```markdown
# Contributing

Thank you for taking a look. Anyone who can see this repository can open an issue. Only collaborators open pull requests.

## Report a bug or an idea

- Search the open and closed issues first. Your report may already be there.
- Open a new issue and choose the form for a bug or for an idea.
- Keep to one topic per issue.
- Do not report a security weakness in an issue. Follow [SECURITY.md]( SECURITY.md ).

## Pull requests

Only collaborators open pull requests. If you have a fix and are not a collaborator, open an issue and describe the fix there.

Collaborators follow [AGENTS.md]( AGENTS.md ), the [Definition of Done]( docs/dod.md ) and the
[pull request template]( .github/pull_request_template.md ).

## AI policy

Coding agents write most of the code in this repository. The owner decides what is built, and every change passes the same checks
and a separate review.

If you used AI for a report:

- Say so and name the tool.
- Check it yourself first. Report only what you have reproduced.
- Write it short and in your own words.
- You are responsible for what you send, not the tool.

We close reports that nobody checked, without a long discussion.
```

### `.github/ISSUE_TEMPLATE/config.yml` (new)

```yaml
# No contact_links: they need a full address, and an app made from this template copies this file.
blank_issues_enabled: false
```

### `.github/ISSUE_TEMPLATE/bug.yml` (new)

```yaml
name: Bug
description: Something does not work as it should.
labels: [bug]
body:
  - type: markdown
    attributes:
      value: |
        **Is it a security weakness? Then do not open an issue.** Open the **Security** tab of this repository and choose **Report a vulnerability**.

        Everyone who can see this repository can read your issue. Leave out passwords, keys and personal data.
  - type: textarea
    id: happened
    attributes:
      label: What happens
    validations:
      required: true
  - type: textarea
    id: expected
    attributes:
      label: What you expected
    validations:
      required: true
  - type: textarea
    id: steps
    attributes:
      label: Steps to reproduce
      description: Number the steps, from the start to the error. Report only what you have reproduced yourself.
    validations:
      required: true
  - type: input
    id: version
    attributes:
      label: Version or commit
    validations:
      required: false
  - type: dropdown
    id: ai
    attributes:
      label: Use of AI
      description: Did AI help with this report? Then name the tool in your text above.
      options:
        - No AI used
        - AI helped, I checked it myself
    validations:
      required: true
```

### `.github/ISSUE_TEMPLATE/idea.yml` (new)

```yaml
name: Idea
description: Something that could be better, or that is missing.
labels: [enhancement]
body:
  - type: markdown
    attributes:
      value: |
        **Is it a security weakness? Then do not open an issue.** Open the **Security** tab of this repository and choose **Report a vulnerability**.

        Everyone who can see this repository can read your issue. Leave out passwords, keys and personal data.
  - type: textarea
    id: problem
    attributes:
      label: The problem
      description: What does not work well now, and for whom?
    validations:
      required: true
  - type: textarea
    id: proposal
    attributes:
      label: The proposal
    validations:
      required: true
  - type: textarea
    id: now
    attributes:
      label: What you do now instead
    validations:
      required: false
  - type: dropdown
    id: ai
    attributes:
      label: Use of AI
      description: Did AI help with this report? Then name the tool in your text above.
      options:
        - No AI used
        - AI helped, I checked it myself
    validations:
      required: true
```

### `README.md` (changed)

Every heading stays, in the same order. The first three lines, `## What is here` up to its list, `## Documentation` and `## Checks`
do not change. What changes:

**Below the "Foundation" line**, in this order: the status paragraph (now the last paragraph of `## What is here`, removed there),
the two existing paragraphs ("Shared parts live in…", "Agents work with…"), and a new last paragraph:

```markdown
The foundation is still in development. You choose hosting and a database provider per app.
```

```markdown
To report a bug or an idea, or to read our AI policy, see [CONTRIBUTING.md]( CONTRIBUTING.md ). For a security weakness, follow [SECURITY.md]( SECURITY.md ).
```

The status paragraph no longer lists what is built: the old one still called background jobs future work, while they
are built (`docs/roadmap.md:72`). What is true only of the template goes to `## Starting a new app`, which `app:init` removes.

**`## Running locally`**: the paragraphs "Ports are in `.env.local`…" and "If the local environment does not start properly…" become:

```markdown
If something does not start, run `scripts/doctor.sh`: it gives a repair step per problem. `pnpm dev` says when a port is taken; how to choose other ports is in the [reference]( docs/app-naslag.md#reference-daily-work ).
```

**`### Local accounts`**, the whole section:

```markdown
`pnpm dev` creates an admin and a user, for local use only. Their addresses, the password and the code for your authenticator app are in the [reference]( docs/app-naslag.md#local-accounts ).
```

**`## Cloud`**, the whole section:

```markdown
You can also give tasks from a phone or browser, through a cloud session of Claude Code. Set up one environment for all repos from the template once, with the content of `scripts/cloud-omgeving.sh` as its setup script. The steps are in [docs/ENVIRONMENT.md]( docs/ENVIRONMENT.md#opzetten ).
```

**`## Starting a new app`**, the whole section:

```markdown
Check the [supported operating systems]( START-NIEUWE-APP.md#supported-operating-systems ) first. Then start through [START-NIEUWE-APP.md]( START-NIEUWE-APP.md ), the only start route. The [setup playbook]( docs/nieuwe-app.md ) has the steps after that. An app is made from [app-starter]( https://github.com/BramLambertJansen/app-starter ), not from this repository, and cannot take over a newer version yet.

A first app must still prove that starting goes smoothly; open work is in the [issues](https://github.com/BramLambertJansen/template/issues).

The template has the [MIT licence]( LICENSE ). An app keeps that text for the code of the starter, and chooses its own licence for its own code, or none.
```

The link to `LICENSE` stands only here, because `app:init` removes this section together with the file
(`scripts/kit/app-init.mjs:123-125` and `:270`). Elsewhere it would be a dead link in every new app.

### `docs/app-naslag.md` (changed): what moves out of the README

It already holds the port and `doctor.sh` steps. In `## Reference: daily work`:

- After step 1's sentence that ends in `nieuwe-app.mjs poorten`: "With `--env` it picks a free set and writes a missing `.env.local`
  with the matching ports in the database URLs, `SMTP_URL` and the origin. An existing `.env.local` keeps its ports: change them there, also in the URLs."
- After the first sentence of step 2: "The script checks the toolchain, sandbox packages, Docker, git hooks, the ports in
  `.env.local` and whether the local stack can be reached, with a repair step per problem."

New section `## Local accounts` directly after `## Reference: daily work`: `README.md:57-70` moved byte for byte, with the link to
the runbook as `operations/eerste-admin.md`. This spec does not repeat the authenticator URI.

The other removed details already have a place: the cloud steps in `docs/ENVIRONMENT.md` ("Opzetten"); the template checkbox, the
history merge and updates in `docs/nieuwe-app.md` (4.2, 5.1, "Een template-update binnenhalen"); the two ADR folders in
`docs/README.md` ("Agreements and background").

### Small texts that follow

- `docs/README.md`, new row under "Where do you start?": `| Report a bug or an idea, or read the AI policy | [Contributing]( ../CONTRIBUTING.md ) |`
- "The URI is in the README" is no longer true in four places, and becomes `docs/app-naslag.md`: `docs/nieuwe-app.md:913` ("accounts
  following the README"), the comment in
  `src/core/api/dev/seed-accounts.ts:7-8`, `docs/operations/eerste-admin.md:4` and `docs/template/specs/accountbeheer.md:26` (the last
  by the main session).
- `docs/template-changelog.d/claude-project-thread-j4rj9z.md` (new), `soort: toegevoegd`:
  - Item: "`CONTRIBUTING.md` with an AI policy, and issue forms for a bug and an idea (spec github-front)."
  - Under `### Bij een update`: "Read `CONTRIBUTING.md` and the forms in `.github/ISSUE_TEMPLATE/`, and change or delete what is not true for your app. People without write access can no longer open a blank issue." and
    "If your repository is public, switch on private vulnerability reporting (Settings, Advanced Security): the forms point to it."

## Acceptance criteria

All in one new test file; "fields" of a form leaves out its `markdown` block. All criteria hold only in the template: an app may
change or delete these files, so the tests return early there, like `test/docs/public-files.test.ts`. AC-7 and AC-10 prove what a
new app gets.

- **github-front/AC-1** — Given `CONTRIBUTING.md`, then its headings are, in order, `# Contributing`, `## Report a bug or an idea`,
  `## Pull requests` and `## AI policy`, and the section "Pull requests" contains "Only collaborators open pull requests."
  Test: `test/docs/github-front.test.ts`
- **github-front/AC-2** — Given the section "AI policy", then it contains "Say so and name the tool.", "Report only what you have
  reproduced.", "in your own words", "You are responsible for what you send, not the tool." and "We close reports that nobody
  checked". Test: `test/docs/github-front.test.ts`
- **github-front/AC-3** — Given every relative link in `CONTRIBUTING.md` (at least `SECURITY.md`, `AGENTS.md`, `docs/dod.md` and
  `.github/pull_request_template.md`), then its file exists; `check-docs` reads only `docs/` and `README.md`.
  Test: `test/docs/github-front.test.ts`
- **github-front/AC-4** — Given `config.yml`, then its only line that is not empty and no comment is `blank_issues_enabled: false`,
  so there is no contact link. Test: `test/docs/github-front.test.ts`
- **github-front/AC-5** — Given `bug.yml`, then `labels: [bug]` is a line, and its fields are, in order, What happens, What you
  expected, Steps to reproduce, Version or commit and Use of AI, all required except Version or commit; Use of AI has exactly the
  options `No AI used` and `AI helped, I checked it myself`. Test: `test/docs/github-front.test.ts`
- **github-front/AC-6** — Given `idea.yml`, then `labels: [enhancement]` is a line, and its fields are, in order, The problem, The
  proposal, What you do now instead and Use of AI, all required except What you do now instead; Use of AI has the same two options as
  in AC-5. Test: `test/docs/github-front.test.ts`
- **github-front/AC-7** — Given `CONTRIBUTING.md`, `config.yml`, `bug.yml` and `idea.yml`, then none holds a web or mail address:
  `expectAbsent` per file with `/https?:\/\/|github\.com|\S@\S/`, which recognizes `https://example.com`, `github.com/owner/repo` and
  `security@example.com`. Test: `test/docs/github-front.test.ts`
- **github-front/AC-8** — Given `bug.yml` and `idea.yml`, then the first item of `body` is a `markdown` block that contains
  "do not open an issue", "**Security**" and "**Report a vulnerability**". Test: `test/docs/github-front.test.ts`
- **github-front/AC-9** — Given `README.md`, then line 5 starts with "The foundation is still in development.", and the text before
  the first `## ` links `CONTRIBUTING.md` and `SECURITY.md`. Test: `test/docs/github-front.test.ts`
- **github-front/AC-10** — Given `README.md`, then it holds a link to `LICENSE`; given the README that `planAppInit` plans for a new app,
  then it holds the link to `CONTRIBUTING.md` and none to `LICENSE`: `expectAbsent` with `/\]\(LICENSE\)/`, which recognizes
  that link from the template README. Test: `test/docs/github-front.test.ts`
- **github-front/AC-11** — Given `README.md`, then it holds no authenticator URI, demo password or port script: `expectAbsent` with
  `/otpauth:|lokaal-demo-wachtwoord|poorten --env/`, which recognizes each of the three. Test: `test/docs/github-front.test.ts`
- **github-front/AC-12** — Given the section `## Local accounts` of `docs/app-naslag.md`, then it holds both account addresses,
  `SEED_DEMO_WACHTWOORD` and a URI whose `secret`, decoded from base32, equals `SEED_ADMIN_TOTP_SLEUTEL` (both from
  `src/core/api/dev/seed-accounts.ts`; the addresses are those of `src/api/dev/seed-accounts.ts`). Test: `test/docs/github-front.test.ts`
- **github-front/AC-13** — Given the README links with an anchor into `docs/app-naslag.md` and `docs/ENVIRONMENT.md`, then the
  headings `## Reference: daily work`, `## Local accounts` and `## Opzetten` exist there. Test: `test/docs/github-front.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Someone without write access wants a blank issue | GitHub offers only the forms | n/a |
| A lesson through `pnpm issue:leerpunt`, or an issue through the API | Unchanged: `config.yml` steers only the web page | n/a |
| A visitor opens the lesson form | Unchanged: it stays in the list, and its description says what it is for | n/a |
| An app deleted the label `bug` or `enhancement` | GitHub opens the issue without that label | n/a |
| A private app, or one without private vulnerability reporting | The Security tab may not show **Report a vulnerability**; the same limit as `SECURITY.md` has now | n/a |

## Also affects

- **Lesson form**: `leerpunt.yml` stays byte-equal. Its workflow runs only on the label `leerpunt` (`.github/workflows/leerpunt.yml`,
  the `if` of the job), which the new forms do not set. `scripts/kit/leerpunt-check.mjs:339` and `scripts/kit/issue-leerpunt.mjs:14`
  read `leerpunt.yml` by name; nothing reads every file in the folder.
- **Language checks**: `scripts/kit/invariance-literals.mjs:75` matches the whole folder, but only to compare a translation commit.
  `test/docs/rulebook-english.test.ts` (withdrawn) holds `README.md`, `docs/README.md` and `docs/app-naslag.md` to their list of Dutch units, not
  to their text; the list of the README is empty. All new texts are English.
- **Starter**: `.kit/starter.json` lists none of the new files, so the starter does not get them and needs no class for them.
- **Existing tests**: none changes. `english-docs-setup`, `cloud-zelfinstallatie` and `setup-platforms` pin headings, the sentence
  about one environment and the link to the operating systems; all of these stay.
- **Budget**: `README.md`, `CONTRIBUTING.md` and `.github/` count in `pnpm check:budget`. If it reports growth, the PR body gets a
  line `Factory-growth:` with the reason.
- **Leak scan**: the authenticator URI moves to another file. If the scan reports it there, stop and ask; add no exception.
- No migration, policy, permission or `test/security/app/resources.ts`.

## Out of scope

- The layout of the pull request template, app-starter, cleaning up issues and branches.
- `LICENSE` and `SECURITY.md` (#1744), `scripts/kit/app-init.mjs`, and any GitHub setting.
- A bot that closes or labels reports.

## Test plan

- The tester writes `test/docs/github-front.test.ts` first; without the new files and texts every criterion is red.
- With it run `test/docs/` and `test/scripts/app-init-changelog.test.ts`, `template-repo-app-init.test.ts`,
  `leerpunt-check.test.ts` and `test/rails/leerpunt-sjabloon.test.ts`, then `pnpm ratchet` (dead links in the README).
- In the PR, not as a criterion: `git diff --stat origin/main -- .github/ISSUE_TEMPLATE/leerpunt.yml LICENSE SECURITY.md` is empty.
- GitHub shows the forms only from the default branch. After landing, the owner opens **New issue** and sees Bug, Idea and Lesson; an
  account without write access sees no blank issue. GitHub shows a mistake in a form on its file page. Until then the PR
  says under "Not checked" that nobody has seen the forms.

## Open questions

- **OV-1** — Are "What happens" and "What you expected" required in the bug form? The plan names only the steps and the AI field as
  required. Recommendation: yes, as written above; a bug report without them cannot be checked. "Version or commit" stays optional,
  because a visitor may not know it.
