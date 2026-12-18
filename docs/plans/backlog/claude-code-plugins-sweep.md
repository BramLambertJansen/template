# Claude Code plugins: sweep of trusted options

> **Frozen record (18 December 2026).** Evidence only; do not act on this file. The plan and its decisions are in
> `docs/plans/backlog/framework-refactor.md`.

**16 December 2026.** Research only. Part A reports what is out there, without reference to our plan. Part B compares
it with the decisions in `framework-refactor-review.md`.

Sources: the official marketplace (`anthropics/claude-plugins-official`, `marketplace.json`, about 383 entries; the
claude.com directory lists 772), `anthropics/skills`, `awesome-claude-code` (first 40% read), vendor repos, and
code.claude.com docs. One ranking site was blocked by the session's network; install counts come from search
summaries of third-party roundups and are unverified.

## Part A. Findings

### A1. How to judge a plugin

| Criterion | Why |
|---|---|
| Publisher: Anthropic, established vendor, known individual, unknown | Anthropic states it "does not control" plugin contents; the "Anthropic verified" badge has no published criteria |
| What it installs: skills, agents, commands, hooks, MCP server, background process | **Plugin hooks, MCP servers and monitors run outside the sandbox and outside permission rules** (code.claude.com plugins security) |
| Always-on context cost | The marketplace shows "Every turn" and "When invoked" estimates; `claude plugin details <name>` prints the always-on token count |
| Pinning | Auto-update is on by default for the official marketplace: files you reviewed can change later. Pin with `#ref` or turn auto-update off per marketplace |
| Cloud | Cloud sessions take plugins from claude.ai/customize/plugins; local user or project installs do not carry over |
| Telemetry, SessionStart injection | Both cost trust or tokens in every session |

### A2. Most recommended and trusted

| Plugin or pack | Publisher | What it does | Installs | Trust |
|---|---|---|---|---|
| typescript-lsp | Anthropic | TS diagnostics and navigation | LSP | High |
| context7 | Upstash (official marketplace) | Current library docs | Remote MCP; queries go to Upstash | Medium-high |
| skill-creator | Anthropic | Create, eval and benchmark skills | Skills | High |
| claude-md-management | Anthropic | Audit and trim `CLAUDE.md` | Skills, commands | High |
| claude-code-setup | Anthropic | Recommends automations | Skill | High |
| session-report | Anthropic | Usage report from transcripts | Skill | High |
| code-review | Anthropic | Multi-agent PR review with per-finding validation | Agents, command | High |
| **pr-review-toolkit** | Anthropic | Six review agents: silent-failure-hunter, type-design-analyzer, pr-test-analyzer, comment-analyzer, code-reviewer, code-simplifier | Agents, commands; no hooks listed | High |
| **claude-security** | Anthropic | On demand: threat model, attack surface, branch scan, verified findings, SARIF, proposed patches (never applied) | Agents, skills, commands; a `hooks/` folder whose contents are undocumented | High |
| security-guidance | Anthropic | ~37 regex warnings on every edit, an LLM diff review at every Stop, a review and key scan on commit | Hooks on edit, Stop, commit, SessionStart; installs a large Python SDK | High publisher, heavy cost |
| code-simplifier | Anthropic | Simplifies recently changed code | Agent | High |
| feature-dev | Anthropic | Explorer, architect and reviewer agents | Agents, command | High |
| **hookify** | Anthropic | Turns a correction into a markdown rule that warns or blocks | Hooks (configurable per event) | High |
| **plugin-dev** | Anthropic | Toolkit for building plugins | Skills, agents | High |
| ralph-loop | Anthropic | Stop hook re-feeds the prompt until a completion phrase | Stop hook; unlimited iterations by default | High publisher, risky default |
| commit-commands | Anthropic | Commit, push, PR | Commands | High |
| superpowers | Jesse Vincent (MIT) | TDD, debugging, plans, subagent-driven development | Skills plus a SessionStart injection; small telemetry ping (opt-out) | Medium-high |
| mattpocock-skills | Matt Pocock (MIT) | grilling, tdd, to-spec, handoff, writing-for-agents and more | Skills only | High |
| **trailofbits/skills** | Trail of Bits (CC-BY-SA-4.0) | insecure-defaults, differential-review, supply-chain-risk-auditor, agentic-actions-auditor (GitHub Actions), property-based and mutation testing, static analysis | Skills only | High |
| **supabase/agent-skills: postgres-best-practices** | Supabase (MIT) | Postgres guidance incl. a critical "Security & RLS" section | Skills only (not the Supabase MCP) | High |
| playwright | Microsoft | Browser automation | MCP via `npx @playwright/mcp@latest` (unpinned). Microsoft recommends `playwright-cli` plus a skill for agents with a shell | Medium |
| github | GitHub | Issues, PRs, code search | Remote MCP with a read-write token | Medium-high |
| serena | Community | Semantic code tools over LSP | Unpinned git HEAD | Medium-low |
| vercel | Vercel | Vercel skills, agents, MCP | Telemetry on by default | Medium-high |
| anthropics/skills | Anthropic | Example and document skills, "demonstration/educational" | Skills | High, reference only |

Not in the official marketplace: ponytail, elephant-goldfish-model, trailofbits/skills, claude-mem.

### A3. Recommended but risky

- **Auto-update plus hooks outside the sandbox:** the largest structural risk; pin or switch auto-update off.
- **security-guidance:** an LLM call with diffs and file contents at every Stop; per-feature switches exist.
- **ralph-loop:** unlimited iterations by default; one exact exit phrase.
- **Memory plugins** (claude-mem, remember): SessionStart injection and nested summarisers.
- **Unpinned launchers:** playwright `@latest`, serena git HEAD.
- **MCP with write tokens:** github, vercel, supabase.
- **Rankings:** partly vendor or affiliate driven; curated lists describe no vetting.

## Part B. Compared with our decisions

### B1. Missed: worth adding

| Item | Where it fits | Mode |
|---|---|---|
| **claude-security** | Ultra tier: risk review of auth, permissions and data isolation; also once over core in step 3 | Per situation; runs only when called |
| **pr-review-toolkit** (silent-failure-hunter, type-design-analyzer, pr-test-analyzer) | Full and ultra review; they match our "no swallowed errors", strict types and "tests per criterion" rules | Per situation; or as sources for our own `review` skill |
| **trailofbits/skills** | `agentic-actions-auditor` for `.github/` changes; `supply-chain-risk-auditor` for dependency updates (one of the four how-tos, O11); `insecure-defaults` and `differential-review` in ultra | Per situation |
| **supabase postgres-best-practices** | Source material for the `migration` recipe (RLS section) | Reference |
| **hookify** | Learning loop: a correction that should never recur becomes a rule. Matches "lowest form that holds" (a check before text) | Trial in the factory |
| **plugin-dev** | Step 4: shipping the ecosystem to apps as a plugin | When step 4 starts |
| **Context cost per plugin** (`claude plugin details`) | Token budget: check always-on cost before enabling anything | Rule |
| **Pinning and auto-update off** | Safety: plugin hooks run outside the sandbox | Rule, part of the clash check |

**Owner decision after this sweep (O9 sharpened, O22, O23):** the line runs by subject. How we work stays our own;
technical knowledge (stack, dependencies, servers, APIs, MCP, vendor integrations, security scanning) may come from
validated or vendor plugins, in apps too; Anthropic's own plugins are welcome. The review's section 6 holds the
resulting approved list and admission check. B2 below is therefore settled.

### B2. Too strict? Two places

1. **"Product: own skills only."** The intent holds (we control what non-developers see). But trusted, skills-only
   packs from established publishers (Trail of Bits, Supabase) can be **sources** for our own skills, credited like the
   gurus. No change to what ships.
2. **security-guidance was not on the list.** Not too strict to keep it off by default given its cost, but a measured
   trial of only its regex rules and commit scan (Stop review off) is fair.

### B3. Correctly strict

- Memory plugins (claude-mem, remember), OmniRoute, BMAD install: confirmed by the risks in A3.
- Superpowers as patterns only: avoids its SessionStart injection and telemetry.
- GitHub MCP: `gh` already covers it, and our rules allow MCP read-only.
- Playwright MCP: `ui:check` and the e2e runner cover it; Microsoft itself prefers its CLI for shell agents.
- ralph-loop as installed: unlimited loops conflict with the Max 5x budget. The idea (re-feed until done) is already in
  our stop gate, with a cap.

### B4. Corrections to the review

- **R7 and section 6.1:** cloud sessions take plugins from claude.ai/customize/plugins. "Enable them in the factory's
  project settings so the cloud has them" is therefore not enough. The owner enables the factory list there as well.
- **Clash check (6.1):** add "pinned, auto-update off" and "always-on cost checked".
