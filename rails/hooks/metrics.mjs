// Metrics hook (ADR 0046 point 36): only observes. Reads the payload from stdin and appends one line to
// `<git common dir>/agent-meting/<session_id>.jsonl` or `METING_DIR`/`METRICS_DIR` (lib/metrics.mjs); outside a repo it
// writes nothing. Never writes to stdout, never blocks and always ends with exit 0, also on an error or a lib that does
// not load (fail-open; hence the dynamic import inside the try). Overview: `pnpm metrics` (scripts/kit/metrics.mjs).
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

try {
  const { metricsFile, line } = await import('./lib/metrics.mjs');
  /** @type {unknown} */
  const payload = JSON.parse(readFileSync(0, 'utf8'));
  const out = line(payload, new Date());
  const target = metricsFile(payload, process.env);
  if (out !== null && target !== null) {
    mkdirSync(path.dirname(target), { recursive: true });
    appendFileSync(target, `${JSON.stringify(out)}\n`);
  }
} catch {
  // Fail-open: measuring may never hinder the work.
}
process.exit(0);
