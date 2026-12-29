---
soort: opgelost
---

- API routes now return `VALIDATION` for NUL in decoded input, including nested values and object keys, before PostgreSQL can reject it (`src/core/api/http/create-app.ts`).
