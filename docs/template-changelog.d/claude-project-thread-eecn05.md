---
soort: toegevoegd
---

- An app installs itself in a cloud session of Claude Code: the new `scripts/cloud-setup.sh` fetches mise, the tools,
  the packages and the git hooks. The README of a new app says how to set up the environment (network access Trusted,
  `scripts/cloud-omgeving.sh` of the template in the field "Setup script"). An existing app gets the script with
  `pnpm kit:update`.
