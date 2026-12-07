# 0114 — Carousel is withdrawn from ui-data-display

Status: accepted

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

An ADR because it withdraws an AC of an approved spec (R-WORK-07: an AC id never disappears, a withdrawn AC names the
ADR); it changes no accepted ADR. Decision of the owner: 2026-10-15 (Carousel out of the tranche), 2026-11-26 (withdraw
AC-7 instead of building the Carousel again).

## Context

The spec [ui-data-display](../specs/ui-data-display.md) described five components. On 2026-10-15 the owner took the
Carousel out of the tranche: a touch regression (tap on a slide action after a swipe) kept failing in `gate:slow`.
Component, example and tests were removed then (`docs/ui-data-display.md`, "Carousel"); the spec put it under "Out of
scope". AC-7 however stayed as a live criterion. As a result the AC coverage (ADR 0104) could never call the spec
`gebouwd` and the roadmap line "UI kit: table, tabs, gallery and filter bar" stayed open, although DataTable, Tabs,
Gallery and ListToolbar are built and tested.

## Decision

1. **ui-data-display/AC-7 is withdrawn** by this ADR, with the text behind `Was:`. The Carousel paragraph of the spec
   stays as a record; it no longer gives a right to build.
2. **A Carousel only comes back with a new spec**, with its own trigger (R-PRIN-08), for example when the trial app
   needs one. That spec solves the touch regression before the build.

## Alternatives

- **Build the Carousel after all:** the same touch regression did not get green in `gate:slow` before, and no app asks
  for it.
- **Keep AC-7:** the spec stays `deels` forever and the roadmap line cannot be ticked off, without anything left to
  build.

## Consequences

- The AC coverage of ui-data-display counts without AC-7; with tests that name AC-1 to AC-6 and AC-8 to AC-10, the spec
  is built.
- The roadmap line of #156 can be ticked off with evidence.
