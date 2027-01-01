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
