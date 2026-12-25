---
soort: gewijzigd
---

- The role gate (`rails/hooks/lib/rolhek.mjs`) and the starter guard (`starter/hooks/guard.mjs`) refuse a `gh api` write
  that can set labels on one issue or pull request, or that carries a branch name `gh` fills in after the check
  (spec gh-endpoint-form, AC-19 to AC-30). The starter guard now reads an endpoint in the same normal form as the role gate.

### Bij een update

- A `gh api` write on one issue or pull request takes each field with `-f` or `-F`; `--input` and a query in the URL are
  refused there.
