---
soort: gewijzigd
---

- The `device` of `GET /api/me/sessions` holds no word of a language (spec `eigen-account`): `<browser>, <system>`, for
  example `Firefox, Windows`, or `null` when not both are recognised. For `null` the screen of core shows its own text
  `unknownDevice`.

### Bij een update

- A Dutch app shows "Firefox, Windows" for a session where it showed "Firefox op Windows". The screen of core needs
  nothing.
- An app with its own caller of `/api/me/sessions` handles `null` in `device` and no longer looks for " op " or
  "Onbekend apparaat".
- An `unknownDevice` that an app overrides now also shows in the list of sessions.
