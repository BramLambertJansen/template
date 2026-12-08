// Entry for the notification hook (Notification, framework §8): the decision is in lib/melding.mjs (tested in
// test/hooks/melding.test.ts). Starts the notification detached, never writes to stdout and always ends with exit 0:
// notifying may never hinder the work (fail-open, like the metrics hook).
import { spawn } from 'node:child_process';
import { accessSync, constants, readFileSync } from 'node:fs';
import path from 'node:path';

/** @param {string} programma */
function opPad(programma) {
  return (process.env['PATH'] ?? '').split(path.delimiter).some((map) => {
    if (map === '') return false;
    try {
      accessSync(path.join(map, programma), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

function leesPayload() {
  try {
    /** @type {unknown} */
    const payload = JSON.parse(readFileSync(0, 'utf8'));
    return payload;
  } catch {
    return {};
  }
}

try {
  const { meldingFout, meldingOpdracht } = await import('./lib/melding.mjs');
  const fout = meldingFout(process.env);
  if (fout !== null) process.stderr.write(`${fout}\n`);
  const opdracht = meldingOpdracht(leesPayload(), { env: process.env, heeft: opPad });
  if (opdracht !== null) {
    const kind = spawn(opdracht.command, opdracht.args, {
      detached: true,
      stdio: 'ignore',
      env: { ...process.env, ...opdracht.env },
    });
    kind.on('error', () => {});
    kind.unref();
  }
} catch {
  // Fail-open: a notification that fails hinders nothing.
}
process.exitCode = 0;
