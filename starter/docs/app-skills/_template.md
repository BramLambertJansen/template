# Extension of a kit skill or agent

A kit skill or agent is never edited in an app: an update replaces it. What this app adds goes in `docs/app-skills/<name>.md`, with the name of that skill or agent. The agent that follows it reads the file by itself. The owner lands every change here.

An extension has a title and then only additions. An addition is a level 2 heading in one of two forms, with its text below it:

- `## After <place>: add`: something extra, done right after that place.
- `## <place> becomes stricter`: a limit on that place. The text of the kit stays in force beside it.

A place is copied from the kit file, in one of three forms:

- `step 3`: the step with that number.
- `step 3 of "Order"`: the same, when more than one heading has numbered steps.
- `"Cut"`: the whole part under that heading, for a file without numbered steps.

## Rules

- Never lift, loosen or replace a rule. Where an addition does, the kit rule holds.
- On a floor step only `add`. A floor step says when to stop or ask, what is tested, reviewed or proven, who may do or land something, or how data and secrets stay safe. In doubt it is one.
- One subject per addition: when the kit takes it over, the update removes that addition.
- Write the text out here. A link to another file moves the rule to a place the owner does not land.
- A whole new way of working is a skill of the app: `.claude/skills/app-<name>/`.
- An addition that would help every app is proposed to the kit through the lesson step of `deliver`.

## Examples

`docs/app-skills/new-route.md`:

```markdown
# Extension of new-route

## After step 3: add

A contract with an amount also has the field `currency`.
```

`docs/app-skills/plan.md`:

```markdown
# Extension of plan

## "Cut" becomes stricter

A piece touches at most one of the modules booking and invoicing.
```
