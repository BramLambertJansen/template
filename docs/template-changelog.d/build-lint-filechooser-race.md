---
soort: toegevoegd
---

- Lintregel `rails/bestandskiezer` en helper `armFileChooser` (`e2e/support/file-chooser.ts`, leerpunt uit PR #1054): een
  test wacht op de bestandskiezer alleen via `const chooser = await armFileChooser(page)` vóór de actie, daarna
  `await chooser.opened`. Een kale `waitForEvent('filechooser')` of `on('filechooser')` racet met het aanzetten van het
  onderscheppen in Playwright (een niet afgewacht bericht); opent de actie de kiezer eerder, dan annuleert headless
  Chromium hem en blijft het event uit (instabiele e2e files/AC-22).

### Bij een update

- Een e2e-test van de app met `waitForEvent('filechooser')` of `on('filechooser')` faalt nu op `rails/bestandskiezer`:
  vervang hem door `const chooser = await armFileChooser(page)` uit `e2e/support/file-chooser.ts` vóór de actie die de
  kiezer opent, en `await chooser.opened` erna.
