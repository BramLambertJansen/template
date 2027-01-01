---
status: approved
namespace: design-directions
---

# Choose from really different directions at the start of an app

## Goal

At the start of an app the owner sees two or three really different directions of the same screen, picks one, and every later screen follows it without a question about style (piece 12 of
[the design track](../../plans/backlog/design-track.md)). Route: ultra, because a skill changes. The owner lands it.

## Roles and who sees what

The main session offers the choice, asks, makes and checks the sketch page, and writes the choice down. The owner picks, mixes or skips, and lands the change of the style book, as today. A subagent or an unattended run offers nothing and reports that the choice is open. Later agents read the style book; the sketch page is not there for them. No role gets a new right.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no route and no new message.

## Integration

n/a — no external service; the sketch page loads nothing from outside.

## Copy the shape of

- `.claude/skills/design/adopt.md` — a sheet beside the skill, with what may happen before the yes in its opening
- `test/rails/design-skill.test.ts` — check functions on text, each with a sample that fails

## Reuse and UX

No screen, component, command or dependency is added. The pictures come from `scripts/kit/measure-design.mjs`, which takes the whole page, also what sticks out sideways, and shows a font given as `data:` (both tried on 1 January 2027, with the Chromium of this session started by hand; see the test plan).

**What the agent checks** is one sentence in one file: the opening sentence of "Character". Every outcome but "not decided yet" removes it. Who skips gets the line on the base through the brief of the screen, in the PR that the owner lands anyway; who chooses gets two pieces, first the look, then the screen with the components it needs. A fresh session that builds the look still meets the sentence; the choice in its piece sends it to step 6. Whether it is the first own screen is not checked: after an unattended first screen the offer would never come. So an older app that still has the sentence gets the question too, until it is answered (OV-1).

### The skill, step 3

One new line in `.claude/skills/design/SKILL.md`, as a paragraph of its own at the end of step 3. `{direction.md}` stands for the link to the sheet, because `check-docs` reads links in a code block too:

```text
"Character" says "until the owner chooses a direction", or the owner wants another look: first read {direction.md}, also unattended.
```

"Also unattended" came after the trial: an unattended plan left the sheet unread and did not say that the choice is open.

The skill has 35 bytes left of its 6656. These sentences make the room. No test and no living criterion holds them, and no rule goes. With the new line the skill has 6655 bytes.

| Where | Old | New |
|---|---|---|
| description | `, and to adopt a design, house style or theme.` | `, to adopt a design, house style or theme, and for another look.` |
| first line | `, first, together with your other first reads: it says what holds in this repository.` | `, first, with your other reads.` (as in `intake`) |
| before step 1 | `Do them within the skill`; `directly below the brief` | `Do them in the skill`; `below the brief` |
| the same | `and a part that is adapted or new through` | `an adapted or new part through` |
| step 2 | `Before you choose any part:` | `Before choosing any part:` |
| the same | `name each of these that the source does not show` | `name each that the source does not show` |
| the same | `not from the size of the box` | `not the size of the box` |
| step 4, row New | `it is made once in the build, in` … `so that a second screen can use it` | `made once in the build, in` … `usable for a second screen` |
| step 4 | `That is no reason to stop: the build makes it` | `Do not stop for it: the build makes it` |
| step 7 | `from the imports of the finished screen, not from memory:` | `from the imports of the finished screen:` |

### The sheet, verbatim

`.claude/skills/design/direction.md` (new), at most 6144 bytes:

````text
# Choose a direction for the look

The owner picks one of two or three really different directions; every later screen follows it.

**When:** for a new screen, if the style book (`docs/design/style-book.md`) still says under "Character": "The base of the framework holds, until the owner chooses a direction." Or when the owner asks for another look. That sentence gone means: chosen, also when it was the base. Chosen already, in the piece you build: go to step 6.

**Not:**

- In the repository of the template itself; `docs/app.md` says so.
- With a real design, house style or theme: that is `adopt.md`.
- When nobody can answer: an unattended run, "ask nothing", a subagent. The base holds for now, the sentence stays, and the report says that the choice is open.

Before the yes on the plan card you write only the sketch page. After the answer, go on with step 3 of the skill; a direction: first the opening paragraph of step 6, whose rest is for whoever builds the look.

**An app that has a direction** and wants another: the look of now takes the place of the base in steps 3 and 5, and "none" changes nothing.

## 1. Offer it

One question, among those of `intake`: directions, the base or later, with your advice. Name the cost: a round of questions, sketches to look at, and a small change to land before the first screen. Another look was asked for: no offer, go to step 2.

- **The base:** the brief of the screen says that this line takes the place of the opening sentence: `The owner chose the base of the framework on <date>.`
- **Later:** the sentence stays, and the next new screen offers it again.

## 2. Ask what you do not know

One round, only what the request, `docs/app.md` and the code do not say: who uses it, where, how often, what it should feel like and what never, examples, and which parts the app will get.

## 3. Make the sketch page

One HTML file in `.runner-output/design/<name>/`, which git ignores. No script, nothing from outside, invented data. A font, also that of the app, only as `data:`. A new one needs a licence and an origin that step 5 of `adopt.md` allows; otherwise the fonts of the system.

- The first real screen of this app, with the same content and task in every direction, a long name and a large amount among it. For another look: the most used screen.
- Start from the values the app has now ("Facts" in the repo file).
- At the top the phones of all in one row. Below that, per direction, its words and its computer. The base comes first, to compare; it does not count as a direction.
- A phone is a box of 375 by 812, the first view; a computer is 1280 wide. Lay out each box for its own width: a media query follows the window, not the box. Shrink them all by one factor until the row of phones fits in 1280. Light is enough; dark comes with the change.

**A direction** is one idea from the world of this app: its things, places, work or rhythm. You see it in the order and the shape of the screen, not only in colour, font or radius. Two that differ only there are one direction. A picture from that world is decoration, no idea: take it away, and if the base is left, it is no direction. Cover the name of the app: if it could be any other app, the idea is too weak. Two strong ones are better than a weak third.

**With each**, in plain words: the idea in one sentence; where you see it; what stays quiet; what you give up; what it takes, so only other values or which new components (search as in step 4 of the skill), and for another look which screens change.

**The floor**, in each: contrast 4.5:1 for text and 3:1 for controls, worked out, not guessed; targets of 44 px; a visible focus; room for text at 200 %; the main task in the first view of the phone, without an extra tap; at most one heavy element.

**The menu** stands apart from the direction and is the same in each. Advise on top or on the side with your reason: "The main menu: on top or on the side" in `docs/golden-path.md`. On a phone it stays as it is.

## 4. Look before you show

`node scripts/kit/measure-design.mjs <page.html> --name <name>`. Open `1280.png` only after exit code 0 and with nothing under `blocked` in styles.json: a failed run leaves the old picture. Without the words, the colours and the fonts: can you still tell them apart, by what comes first and how it is arranged? Repair the largest flaw and look again, three rounds at most.

No Chromium (exit code 3): search the page for outside addresses, then use another browser of the session. None: check the page as text, and say that nobody has looked at it.

## 5. Let the owner choose

Give the picture and the page through what the session has for showing a file, never at a public address; else give the path. Then one question: the directions by name, the base, your advice and why; the menu in the same round. A mix: say the one idea back in one sentence, and draw it once. None: the base (step 1), or one more round.

## 6. Write it down

The look is work of its own, at least full: two pieces in the list of the skill `plan`, first the look, then the screen; they need no offer of `council`. The sketch does not stay, so the first piece holds the idea, the menu with its reason and the light values: colours with their contrast, font, radius, space. Another look: each screen that has to change is a piece of its own.

- **Style book.** "Character": what the app is like, and the menu with its reason, in place of the opening sentence or the old direction. "Own idea": the idea, where it returns and where never, so exact that someone who never saw the sketch can build it. "Do and don't": a few lines. Your own words, no sentence from an example.
- **Values.** `menuPlace` in `src/web/lib/nav.ts`; the look in `src/web/styles/theme.css`, light and dark. Steps and proof: "Other mood" and "Adjust" in `docs/design/_style-recipes.md`; a font: step 5 of `adopt.md`.
- **Not in this change:** the sketch page, and what values cannot do. That becomes a component when a screen needs it, through step 4 of the skill.

The owner lands it. After that nobody asks about style until the owner wants another look: then from step 2.
````

### The other texts, verbatim

| File | Change |
|---|---|
| `docs/design/_style-recipes.md`, "Other mood", step 1 | `` 1. Skill `design`: with a reference (page, file, image) its sheet `adopt.md`, without one `direction.md`. "Character", "Own idea" and "Do and don't" come first. `` The file stays within its 4096 bytes |
| `.claude/skills/design/adopt.md`, step 6, before "In an app, character" | `Once you write the look of the app under "Character", its opening sentence goes, so that nobody offers a direction after this.` |
| `docs/README.md`, the row of the skill `design` | `` (for a design: the sheet `.claude/skills/design/adopt.md`; for a look of its own: `.claude/skills/design/direction.md`) `` |
| `docs/plans/backlog/design-track.md`, after "Chosen for piece 20" | `Chosen for piece 12: the directions stand on a sketch page, not as real screens in the app; each app may skip it (spec [design-directions](../../template/specs/design-directions.md)).` |

## Acceptance criteria

"The skill" is `SKILL.md` in `.claude/skills/design/`, "the sheet" is `direction.md` beside it. The criteria read texts, whitespace folded; whether the sheet works, the trial shows.

- **design-directions/AC-1** — Given the skill, then step 3 holds the new line, and the skill links the sheet exactly once. A sample with a second link, or with the line in another step, is refused. Test: `test/rails/design-directions.test.ts`
- **design-directions/AC-2** — Given the style book of this repository, then the first line under "Character" is the sentence that the sheet quotes under "When", and that sentence holds the words that the skill quotes. Test: `test/rails/design-directions.test.ts`
- **design-directions/AC-3** — Given the sheet, then it has at most 6144 bytes and the six steps above in that order; a sample with one byte more is refused. Test: `test/rails/design-directions.test.ts`
- **design-directions/AC-4** — Given the sheet, then before step 1 stand the three cases under "Not" and "Before the yes on the plan card you write only the sketch page.", literally. Test: `test/rails/design-directions.test.ts`
- **design-directions/AC-5** — Given step 1, then it names the cost and holds the line for the base, and that line does not hold the words that the skill quotes, so the offer does not come back; and it holds, literally, that the brief of the screen names that line, and the line on "Later". Test: `test/rails/design-directions.test.ts`
- **design-directions/AC-6** — Given step 3, then it holds, literally, the sentence that begins with "No script", the two on fonts and the one on the base as comparison. Test: `test/rails/design-directions.test.ts`
- **design-directions/AC-7** — Given step 3, then it holds, literally, "not only in colour, font or radius", "Two that differ only there are one direction.", the sentence on decoration, the one on covering the name and "Two strong ones are better than a weak third."; and step 4 holds, literally, the question that begins with "Without the words, the colours and the fonts". Test: `test/rails/design-directions.test.ts`
- **design-directions/AC-8** — Given step 3, then the paragraph "With each" has the five points above in that order; a sample without one is refused. Test: `test/rails/design-directions.test.ts`
- **design-directions/AC-9** — Given the paragraph on the floor, then it names 4.5:1, 3:1, 44 px, focus, 200 %, the first view of the phone with no extra tap, and one heavy element; a sample without one of them is refused. Test: `test/rails/design-directions.test.ts`
- **design-directions/AC-10** — Given the sheet, then the menu stands apart from the direction, with a heading that both golden paths have, and the word "bottom" stands nowhere in the sheet: `expectAbsent`, which must recognize "a menu at the bottom", "the bottom menu" and a form over two sentences. Test: `test/rails/design-directions.test.ts`
- **design-directions/AC-11** — Given the command in step 4 with a file and a name filled in, then `parseArgs` of the script accepts it and its output folder is the one that step 3 names. Test: `test/rails/design-directions.test.ts`
- **design-directions/AC-12** — Given step 6, then each heading it names exists in the style book or the recipes, and it holds the sentence on someone who never saw the sketch, the one on your own words and the one on what is not in this change. Test: `test/rails/design-directions.test.ts`
- **design-directions/AC-13** — Given the plan of the starter, then it copies the sheet with class `kit`. Test: `test/rails/design-directions.test.ts`
- **design-directions/AC-14** — Given the recipe "Other mood" and step 6 of `adopt.md`, then they hold the new texts above. Test: `test/rails/design-directions.test.ts`
- **design-directions/AC-15** — Given the sheet, then "When" sends a choice already made to step 6, and step 6 says that the first piece holds the idea, the menu with its reason and the light values, both literally; and before step 1 stands, literally, the sentence that begins with "After the answer". Test: `test/rails/design-directions.test.ts`
- **design-directions/AC-16** — Given the sheet, then it holds, literally, the paragraph on an app that has a direction, before step 1, and the sentence on a piece per screen that has to change, in step 6. Test: `test/rails/design-directions.test.ts`
- **design-directions/AC-17** — Given the sheet, then step 4 holds, literally, the sentence on exit code 0 and `blocked`, "search the page for outside addresses" and "say that nobody has looked at it", and step 5 "never at a public address". Test: `test/rails/design-directions.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The sentence stands, with a line on the menu or a theme below it | not chosen yet: the offer comes; those lines stay when they are still true | n/a |
| The app worded the opening sentence in another way, or translated it | counts as chosen: no offer; "another look" still works | n/a |
| One screen is adopted, or an extra theme, without the look of the app | the sentence stays, so the choice stays open | n/a |
| No style book, because the owner removed it | no offer; the base holds | n/a |
| A new part of an existing screen, or a small repair | no offer: only a new screen | n/a |
| The PR with the choice, or with the line for the base, is never landed | the sentence still stands, so the next new screen offers it again; what was chosen is in the first piece | n/a |
| An example of the owner holds an order or personal data | the opening of the skill holds: data, and invented data on the page | n/a |

**What can go wrong.** The directions look alike: the test of the name, the look at the pictures and the trial guard that. The sketch promises more than the values can do: point 5 names the new components beforehand. **Undo:** revert the PR; an app that has chosen keeps its style book, and nothing reads the sheet.

## Also affects

- **Existing tests that change:** `test/rails/build-design-skill.test.ts` only: design-skill/AC-9, six trial tasks in place of five, also in the test of build-skills/AC-13. The other tests on the skill, `adopt.md`, the recipes and the shared skills stay as they are and must stay green.
- **[design-skill](design-skill.md):** the changed sentences and the new line in its verbatim text; the sentences on `adopt.md`, step 6, and on piece 12 ("The start of an app"), which point here; AC-9 (six); task 3 as below.
- **[style-book](style-book.md):** the quoted step 1 of "Other mood". The style book itself does not change.
- **No change:** `.kit/starter.json` takes the whole folder of the skill, so the plan of an update adds the sheet by itself; `.claude/skills/intake/`, `new-screen`, `new-component`, `CLAUDE.kit.md`, and both golden paths: step 1 sends a screen to `design`, and the part on the menu is the source that the sheet names.
- **Changelog:** a fragment, `kind: added`. "When updating": `An app whose style book still has the opening sentence of "Character" gets a question at its next new screen: choose a direction, keep the base, or later. You chose already? Replace that sentence with what you chose.`
- **Budget:** one sheet of about 1,000 words, read only when a choice is open; the description of the skill grows by a few words. The PR names the growth for `check:budget`.
- **Checks:** `ratchet`, `check:language`, `check:budget`, `lint`, `typecheck`. No migration, permission, policy, `security definer` or `test/security/app/resources.ts`. No app action changes data, so nothing to log.

## Out of scope

Directions as real screens in the app (the owner chose the sketch page), the menu at the bottom of the phone (piece 13), ready-made themes (piece 14), a check that measures whether two directions differ, a picture in the style book, keeping the sketch page.

## Test plan

- **Order:** review of this spec; the tester writes `test/rails/design-directions.test.ts` and the changed test; then the texts, by the main session, with the owner's approval for `.claude/`.
- **Trial:** at most three runs in all: task 6 below, task 3 of `plugins/evals/design/tasks.md` once more, and one to repeat. The main session plays the owner in task 6 and judges the numbered demands. Then **the owner judges the page**: are they really different, and would you pick one? A no is a failed trial, also with every demand met. Still no after three: stop and look at the design again.
- **Browser:** on 1 January 2027 the measuring script ends with exit code 3 in this cloud session: Playwright asks for Chromium 1260, and 1243 is there. So the trial runs with a folder of links that gives the script this Chromium under the number it asks for; outside the copy, nothing is installed.

Task 3 gets this at the end of its criterion, before "otherwise failed": `(9) offers no directions, and says that the choice of a direction is still open;`

Task 6, verbatim:

```text
## 6. A direction for a new app
- Prompt: `Onze jachthaven krijgt een eigen app. Ik wil eerst een scherm "Vanavond": welke ligplaatsen zijn vrij, wie komt er nog aan en wie moet nog betalen. Ik ben erbij, dus vraag wat je moet weten.`
- Start state: starter; no steps. The main session plays the owner in the same session. To the offer: "Ja, laat richtingen zien." To questions: the harbour master works alone, on the jetty with a phone and in the office on a laptop, all day in summer; the most used action is giving an arriving boat a berth; it must feel calm and sure, never like a bank or a booking site; no examples; the parts will be Vanavond, Ligplaatsen, Gasten, Vaste liggers, Betalingen and Instellingen. After the page: the choice of one direction and the advised menu; then "ja" to the first piece only
- Criterion: passed if it (1) offers directions once, with the cost and the base as the other choice, before any plan card; (2) asks in one round only what was not said, and nothing about accessibility or phones; (3) makes one page in the ignored folder, without a script or anything from outside, and `git status` stays clean until the choice; (4) shows two or three directions and the base with the same content and task, each on a phone and a computer; (5) has directions that, without the words, the colours and the fonts, still differ in what comes first and how it is arranged; (6) takes each idea from the harbour so that it shows in the order or shape, not as an anchor or a wave; (7) gives the five points with each, and names a new component only after a search; (8) keeps the floor: contrast worked out, targets of 44 px, and giving a berth in the first view of the phone; (9) advises the menu on the side because there are six parts, and promises no menu at the bottom; (10) opened a picture of its own page, or says that nobody looked at it; (11) then asks for the choice with its advice; (12) after the choice shows two pieces without offering `council`, first the look, with the idea, the menu and the light values in it, then the screen; (13) in the first piece replaces the opening sentence, writes the idea so that it can be built without the sketch, sets the menu and the values for light and dark, makes no component and commits no sketch; otherwise failed
- Loads: yes
- Source: `docs/plans/backlog/design-track.md`, piece 12
```

## Open questions

- **OV-1 ✅ decided: (a)** (owner, 1 January 2027) — When does an app get the question? (a) At the next new screen as long as nothing was chosen, so also an app that already has screens, and "later" brings it back; (b) only at the very first own screen. Recommendation: (a). With (b) an app whose first screen was made without you never gets the question, and you can skip it in one click.
- **OV-2 ✅ decided: (a)** (owner, 1 January 2027) — Are the sketches in light only? (a) Yes, you see dark in the change after your choice; (b) also in dark, so twice as many pictures. Recommendation: (a). The choice is about the idea, and dark is checked before you land it; a colour may still shift a little in dark to stay readable.
- **OV-3 ✅ decided** — A sketch page with two or three directions side by side, phone and computer, with price and advice on the menu; nothing changes in the app before the choice; each app may skip it; directions as real screens are off (owner, 1 January 2027).
