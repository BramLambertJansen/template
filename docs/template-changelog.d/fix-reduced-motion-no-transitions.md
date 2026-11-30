---
soort: opgelost
---

- Bij `prefers-reduced-motion` start de globale regel in `src/core/web/styles/index.css` geen CSS-overgang meer
  (`transition-duration: 0s`, was 0,01 ms). Door de standaardwaarde `transition-property: all` zette 0,01 ms een overgang
  aan op élk element, ook waar een component er geen declareert; tot het volgende frame gaf `getComputedStyle` dan de
  oude waarde (instabiele e2e app-thema/AC-18, PR #1054). Animaties houden 0,01 ms (Radix Presence wacht op
  `animationend`).
