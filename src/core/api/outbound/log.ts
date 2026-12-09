import type { OutboundLog, OutboundLogEntry } from './types.ts';

// Default writer, like src/core/api/obs/request-log.ts: one JSON line per attempt on stdout.
export const writeOutboundLine: OutboundLog = (entry) => {
  console.log(JSON.stringify(entry));
};

// A throwing log writer does not stop the call (spec uitgaande-client, Log).
export function safeLog(log: OutboundLog, entry: OutboundLogEntry): void {
  try {
    log(entry);
  } catch {
    // Deliberately ignored: the log may never break the integration.
  }
}
