# 61: Lessons from an app

**What to build:** an app agent files a lesson in the kit with one command and without leaking anything about the app.

**Blocked by:** 17, 55

**Lands:** the owner (guard, `starter/**`). Risk work: a separate tester

**Status:** waits

**Source:** D27, D30, D49; `../app-updates.md` §11

- [ ] First: try from a real app session, local and cloud, whether it can write an issue in the kit repository. The outcome is recorded here
- [ ] The app sorts before it sends (ADR 0126 points 2 to 4): its own problems stay in the app; a template problem goes at the second occurrence, or at once when
      it is serious or blocks the app. The shipped instructions say so in a few lines
- [ ] A weakness that lets someone into a running app, or at its data, is refused as a lesson and goes to the owner (ADR 0126 point 9); the shipped instructions say so
- [ ] A workaround in app code carries `kit-lesson: #<nr>`; a check refuses the marker without a number
- [ ] The linter refuses the app name, foreign URLs, email addresses, secrets, paths that are not in the kit and stack traces. It names the rule and never repeats
      the match; a test per rule
- [ ] The app guard lets the exact forms through without a prompt and nothing around them
- [ ] The fields of D30: where it got stuck, which check was bypassed, rounds, tokens. The measuring script does not ship today: ship a small one or
      leave the field open with that reason
- [ ] A proposal for a skill extension goes the same way (D35); the eval result joins it when F3 has the harness
- [ ] A matching open lesson gets a comment instead of a second issue
- [ ] When the token cannot write, the lesson goes in the app PR under `## Lesson (to file)`
