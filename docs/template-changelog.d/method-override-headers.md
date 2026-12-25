---
soort: gewijzigd
---

- The outgoing client refuses `X-HTTP-Method-Override`, `X-HTTP-Method` and `X-Method-Override` in its fixed `headers`, for every integration (spec `uitgaande-client`, AC-17). An app that sets one of them does not start until it is removed; send the real method instead. Every refused header now also counts with `_` for `-` (`Content_Type`, and all that starts with `proxy_`).
