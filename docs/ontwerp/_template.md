# Design: <source>

Mapping document of the skill `ontwerp-overnemen` (spec [ontwerp-overnemen](../template/specs/ontwerp-overnemen.md)). Copy this
template to `docs/ontwerp/<bron>.md` and link to it from the spec of the PR that adopts the style. Screenshots and
measurement output do not go into the repo (OV-1); name only the origin, the date and the path here.

## Source

- Kind: HTML file / URL / image / none (existing style)
- Origin: <from whom, from where; who holds the rights>
- Date: <YYYY-MM-DD>
- Measured: yes (`node scripts/kit/ontwerp-meten.mjs`) / no (read statically or estimated from an image)
- Output: `.runner-output/ontwerp/<naam>/` (375.png, 1280.png, stijlen.json; not committed)
- Mode: no input / existing style plus reference / styling refactor (only when the task literally asks for it)

## Tokens

Only semantic tokens from `node scripts/kit/feiten.mjs tokens`. A changed existing value also names the old
value.

| Reference | Token | Light value | Dark value | Contrast |
|---|---|---|---|---|
| <e.g. brand blue of the buttons> | `--primary` | `oklch(…)` | `oklch(…)` | <e.g. 5.1:1 on `--primary-foreground`> |

## Components

| Element | Component | Variant |
|---|---|---|
| <e.g. primary button in the header> | `Button` | `default` |

## Proposed variants

Elements without a fitting component or variant, with the proposal through the skill `nieuw-component`. None: "None".

## Fonts

| Family | Version | Licence | Origin |
|---|---|---|---|
| <e.g. Inter> | <e.g. 4.1> | OFL 1.1 / Apache 2.0 | <owner or Fontsource tarball from `registry.npmjs.org`> |

## Deliberately left out

What was not adopted and why (e.g. a colour that does not reach 4.5:1, a size outside the scale, an effect without a
token).
