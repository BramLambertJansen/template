# 61: Lessons from an app

**What to build:** an app agent files a lesson in the kit with one command and without leaking anything about the app.

**Blocked by:** 17, 55, 69

**Lands:** the owner (guard, `starter/**`). Risk work: a separate tester

**Status:** done (#1829, #1833), except a try from a local session. Cut in two pieces (agreed by the owner on 26 December 2026), each its own PR, with its own plan card and yes:

1. An app files a lesson with one command. Ultra. Spec: `../../../template/specs/app-lessons.md`. On `main` since 26 December 2026 (PR #1829)
2. A workaround carries a marker, with its check. Ultra. Spec: `../../../template/specs/kit-lesson-marker.md`. On `main` since 27 December 2026 (PR #1833)

**Source:** D27, D30, D50; `../app-updates.md` §11

- [x] First: try from a real app session in the cloud whether it can write an issue in the kit repository. The outcome is recorded here.
      A cloud session with both repositories attached filed #1865 from the trial repository of ticket 62 on 27 December 2026, with its label
- [ ] The same from a local session, with the first real app
- [x] The app sorts before it sends (ADR 0127 points 2 to 4): its own problems stay in the app; a template problem goes at the second occurrence, or at once in the
      cases of point 2. The starter ships the instructions, the `signal:` line and the search of ticket 69
- [x] A weakness that lets someone into a running app, or at its data, goes to the owner and is never sent (ADR 0127 point 10). The command has a required answer to that question and refuses on yes
- [x] A workaround in app code carries `kit-lesson: #<nr>` or `kit-lesson: to-file`; `pnpm lint` of the app refuses any other form (piece 2). A workaround without a marker is not seen
- [x] The linter reads the title, body, update and comment of every form. It refuses the app name, foreign URLs, email addresses, secrets, paths that are
      not in the kit and stack traces. It names the rule and never repeats the match; a test per rule
- [x] The app guard lets the exact forms through without a prompt and nothing around them
- [x] The fields of D30: where it got stuck, which check was bypassed, rounds, tokens. The measuring script does not ship today: ship a small one or
      leave the field open with that reason. Rounds and tokens stay out (owner, 26 December 2026); the text says where it got stuck and which check was bypassed
- [x] A proposal for a skill extension goes the same way (D35) and says what it changed in practice (D53)
- [x] A matching open lesson gets a comment instead of a second issue
- [x] When the token cannot write, the lesson goes in the app PR under `## Lesson (to file)`; the next session that can write files it
