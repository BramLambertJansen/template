---
soort: gewijzigd
---

- The role gate (`rails/hooks/lib/rolhek.mjs`) and the starter guard (`starter/hooks/guard.mjs`) refuse deleting a
  repository, through `gh repo delete` or a `gh api` DELETE (spec gh-endpoint-form, AC-31 to AC-36). The starter guard
  also refuses a write to `repositories/<id>`, as it does for `repos/<o>/<r>`.

### Bij een update

- In an app, options of `gh api` stand behind `api`: `gh api -X POST …`, not `gh -X POST api …`.
- Deleting a repository is done by the owner in the settings on GitHub.
