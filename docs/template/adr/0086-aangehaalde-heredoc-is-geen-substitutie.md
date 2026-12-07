# 0086 — The text of a quoted heredoc is not a substitution

Status: accepted

Revised: 2026-11-19: verwijzingen naar verwijderde documenten wijzen naar de opvolger of zijn weg (spec vervallen-documenten-weg)
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Changes [0083](0083-bewaking-met-minder-wrijving.md) point 3 (safety nets per segment) for one form. Threshold: A3 (a
safety net becomes narrower) and A4. Trigger: lesson #619 (PR #616, 7 November 2026), earlier #587. Worked out in:
[spec rolhek-vooraf](../specs/rolhek-vooraf.md) rolhek-vooraf/AC-4.

## Context

`decideBash` in `rails/hooks/lib/rolhek.mjs` looks for substitutions (`$(…)` and backtick pairs) in the raw command text and checks
the content as a command of its own. That raw text also contains the body of a heredoc. The tokenizer in `rails/hooks/lib/shell.mjs`
already skips that body, but `substitutions()` does not. Result, reproduced on main `d7de2dd`: `cat > f <<'EOF'` with in the body
text such as `` `g*.md` `` or `` `lefthook.ym[]l]` `` is refused with "een commandowoord dat niet letterlijk is", for every
role. Bash executes nothing in a heredoc with a quoted delimiter: no substitution, no expansion. This affects every
commit message with Markdown code (`git commit -F - <<'EOF'`); the workaround (Write to a file, then `-F`) costs an
extra step every time.

## Decision

1. **The body of a heredoc with a quoted delimiter is literal for `substitutions()`.** Quoted means
   `<<'EOF'`, `<<"EOF"`, `<<\EOF` and the same forms with `<<-`. With an unquoted delimiter, a delimiter that cannot be
   read literally (`<<$x`) or a body without a closing line, everything stays as it is now: the body is read and checked.
2. **The boundary comes from the tokenizer, not from a second reader.** Only a `<<` operator at command level that `tokenize`
   itself reads as an operator opens a body; a `<<` inside `(( … ))` or `[[ … ]]` is an arithmetic shift and opens nothing
   (bash does execute the lines after it there; measured with bash 5.2). For that, `tokenize` returns the body ranges, with whether
   the body is quoted and closed; an unclosed body fails closed. `<<'EOF'` in a string, comment or `$'…'` does not do that, so that text after a
   fake heredoc is not hidden from view (the lesson of #603: a second bash model leaves a loophole open every time).
3. **Only the substitution finder changes.** The rest of the line with the operator is still read in full (`cat <<'E'; $(x)`).
   The raw safety nets (`RAW_*`, `SHELL_TRICKS`) keep looking at the heredoc text (owner decision 26 October 2026): a
   body that contains `gh pr merge` stays suspect.

## Alternatives

- **All heredoc text literal, unquoted too.** Bash does execute `$(…)` and backticks there; that is a loophole.
- **A heredoc detection of its own with a regex in `substitutions()`.** A second reader that deviates from bash and from `tokenize`
  is exactly what let #603 leak (`echo "<<'EOF'"` followed by a line with a backtick).
- **Doing nothing, the workaround via Write.** Costs an extra step on every commit and teaches agents to get around role gate messages.

## Consequences

- A commit message or note with code between backticks goes through in one Bash call, in a heredoc with a quoted
  delimiter.
- A new heredoc form that `tokenize` does not know falls back to the current behaviour (checking), so closed.
- The rulebook does not change; R-ROLE-11 does not mention this.
