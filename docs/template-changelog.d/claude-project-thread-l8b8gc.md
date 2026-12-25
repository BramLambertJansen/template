---
soort: opgelost
---

- After sign-in the user goes back to the page they came from, also when its path starts with the text of the login path: with login `/in` that page can be `/instellingen`. Before, such a user landed on the start of the role. The login page itself, everything below it and another origin are still refused (spec account-module AC-35 and AC-35a, `src/core/web/account/session.ts`).
