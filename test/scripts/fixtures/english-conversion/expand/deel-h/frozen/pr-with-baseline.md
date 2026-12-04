## Samenvatting

Scherpt een skill aan.

Closes #15

## Leerpunt

- #15: trede Skill; bewijs baseline: zonder 1/3, met 3/3 (model-x)

### Scenario #15

Prompt: make the change
Beginstand: clean tree
Criterium: file exists
zonder 1: ja — first
zonder 2: nee — second
zonder 3: nee — third
met 1: ja — first
met 2: ja — second
met 3: ja — third

## Test plan

- pnpm test:unit groen
