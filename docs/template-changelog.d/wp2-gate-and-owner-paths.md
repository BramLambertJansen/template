---
soort: gewijzigd
---

- Twee vaste termen voor de padtabel (framework R-REPO-03): een **gate-pad** (schrijven `gate` of hoger: het rolhek meldt
  of weigert het schrijven) en een **eigenaarpad** (de eigenaar merget, `pnpm pr:merge` weigert). "Beschermd pad" is geen
  term meer in het regelboek, AGENTS.md, de skills, het gouden pad en de agentdoorloop.
- `pnpm pr:merge` weigert een PR die de statusregel van een spec raakt (`docs/specs/**`, `docs/template/specs/**`), ook in
  een app: de specstatus blijft een eigenaarbesluit (spec agent-samenvoegen/AC-12).
- `node scripts/kit/feiten.mjs pad <pad>` zegt ook wie merget: `merge eigenaar` of `merge hoofdsessie`
  (agent-samenvoegen/AC-13).

### Bij een update

- Een app-PR met een nieuwe of gewijzigde specstatus merget voortaan de eigenaar, ook zonder ander eigenaarpad.
