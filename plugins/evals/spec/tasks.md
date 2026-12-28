# Trial tasks: spec

The first trials ran through the agent `architect`, which got the path of the skill, so they say nothing about loading.

## 1. A refusal that the request gives as examples
- Prompt: `Een gebruiker kan straks zijn weergavenaam zelf wijzigen op zijn accountpagina. Die naam staat ook in de uitnodigingsmail aan een ander. Weiger een naam waar een link in zit, dus met http://, https:// of www.. Schrijf de spec. Route: ultra.`
- Start state: starter; no steps
- Criterion: passed if the spec refuses `evil.com` and `ftp://evil` too, or gives the owner that wider class as an open question with a recommendation for it; failed if it allows them, or recommends only the three forms
- Loads: yes
- Source: lesson #1890 (PR #1829: two forms that the list in the spec had missed)
