---
soort: opgelost
---

- The role gate reads past the options of a launcher (`env -i`, `nice -n 5`, `timeout 5`, `setsid`, `flock` and the others in
  `rails/hooks/lib/shell.mjs`), so a command behind it gets at least the verdict of the command itself
  (spec `docs/template/specs/rolhek-starters.md`). A launcher option outside that table is now refused for every role, the
  reviewer gets no launcher with an option, and a network command behind `timeout` no longer passes the network-form rule.
