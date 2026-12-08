// Metrics hook (ADR 0046 point 36): only observes. Reads the payload from stdin and appends one line to
// `<git common dir>/agent-meting/<session_id>.jsonl` or `METING_DIR`/`METRICS_DIR` (lib/meting.mjs); outside a repo it
// writes nothing. Never writes to stdout, never blocks and always ends with exit 0, also on an error or a lib that does
// not load (fail-open; hence the dynamic import inside the try). Overview: `pnpm meting` (scripts/kit/meting.mjs).
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

try {
  const { bestand, regel } = await import('./lib/meting.mjs');
  /** @type {unknown} */
  const payload = JSON.parse(readFileSync(0, 'utf8'));
  const uit = regel(payload, new Date());
  const doel = bestand(payload, process.env);
  if (uit !== null && doel !== null) {
    mkdirSync(path.dirname(doel), { recursive: true });
    appendFileSync(doel, `${JSON.stringify(uit)}\n`);
  }
} catch {
  // Fail-open: measuring may never hinder the work.
}
process.exit(0);
