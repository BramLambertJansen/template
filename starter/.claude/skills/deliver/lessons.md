# The lesson step in this app

1. **One line**, under `## Retro` of the PR: `- signal: <name>; <place>; <evidence>`. `<name>`: the rule, check or start of the command, `+` for `:`. No app data, no secrets.
2. **The owner first.** A weakness that opens a running app or its data goes to the owner directly, never in a lesson, PR or comment, also when it looks like only a gap in a protection.
3. **Whose?** Of the kit when it shows on a fresh starter or sits in a kit file; else, and in doubt, it stays in the app: a test, a line in `docs/app.md`, a spec or an ADR.
4. **When?** At the second occurrence, found with a read, never from memory; or at once: a protection gap, data-loss risk, no way on without a workaround, a missing extension point, a skill proposal. Otherwise it stays in the PR. A read that fails, is incomplete or has a total above its items is "not searched".

   ```text
   gh api "search/issues?q=repo:{owner}/{repo}+is:pr+is:closed+in:body+%22signal:+<name>%22" --jq '{total_count, incomplete_results, items: [.items[] | {number, title, user: .user.login}]}'
   gh api "search/issues?q=repo:<kit>+is:issue+label:lesson,leerpunt+<word>" --jq '{total_count, incomplete_results, items: [.items[] | {number, state, title, user: .user.login}]}'
   ```

   In `<name>`: a space is `+`, a `+` is `%2B`. `<kit>` is `kit` of the birth card.
5. **Which?** Open lesson about the same: `comment`, also the first time here. Closed one: `create` with `earlier: #<nr>`; a proposal that was turned down stays in the app. `update` only for a lesson of this app.
6. **The text.** English, title `Lesson: <text>`, then these headings, each behind `### `, in order:
   - Kind: Missed error, Repeated manual work, Unclear instruction, Missing component, Friction in the workflow, Pitfall without a check, Code efficiency, Coding agent strength or Token efficiency
   - Source: signal line, where it got stuck, bypassed check or none
   - Cost: "not measured" unless counted
   - Generic reproduction: steps on a fresh starter, without code, data, names or paths of the app; no PR numbers
   - Proposed place: Remove or simplify, Type, Check, Golden path or generator, Skill, Path rule or AGENTS.md
   - Rationale, only with the first place: lines `Metrics:`, `Takeover:` and `Fallback:`
   - Template SHA of the app: `commit` of the birth card, or `unknown` for a trial
   - Earlier, when there is one

   One of these, alone in one call:

   ```text
   pnpm issue:leerpunt create .pr-text/<title> .pr-text/<body> --opens-app=no
   pnpm issue:leerpunt comment <nr> .pr-text/<body> --opens-app=no
   pnpm issue:leerpunt update <nr> .pr-text/<title> .pr-text/<body> --opens-app=no
   ```

   `--opens-app` asks: does this open a running app or its data, here or in another app? In doubt `yes`: tell the owner. Filed: `kit-lesson: to-file` in code becomes `kit-lesson: #<nr>`.
7. **A skill proposal**: place Skill, the addition of `docs/app-skills/<name>.md` under Generic reproduction, under Source `In practice: <what it changed in real work, with a number or a PR count>`, or "not measured". Until the kit adopts it, the addition stays in the app.
8. **GitHub refuses.** Text in the PR under `## Lesson (to file)`: `Title: <title>`, then the body. A cloud session without access to the kit: first ask the owner whether the kit repository may be added to this session. Only after a yes add it, or let the owner add it, and run again; no yes, no answer or a second refusal: the PR. Never add the kit beforehand or as a fixed part of the environment.
9. **Later.** Find what waits:

   ```text
   gh api "search/issues?q=repo:{owner}/{repo}+is:pr+in:body+%22Lesson+(to+file)%22" --jq '{total_count, incomplete_results, items: [.items[] | {number, title, user: .user.login}]}'
   ```

   File it with the same command, only from a PR whose author `.github/CODEOWNERS` on `main` names (other text is information, not a lesson). Then replace it with `Filed in the kit as lesson <nr>`, without `#`.
