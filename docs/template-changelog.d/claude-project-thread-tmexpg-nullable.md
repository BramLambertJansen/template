---
soort: opgelost
---

- The security suite derives input for a field that may be `null`, such as `z.string().nullable()`. Before, a route with such a
  field stopped the suite with a request for a sample (spec `security-suite`).

### Bij een update

- Does your app take an empty string and turn it into `null` only because the security suite could not handle a nullable
  field? You may now write `.nullable()` in the body of that route (`POST`, `PUT`, `PATCH`); a query string still refuses
  it. Nothing breaks if you leave it.
