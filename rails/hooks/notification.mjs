// Entry for the notification hook (Notification, framework §8): the decision is in lib/notification.mjs (tested in
// test/hooks/notification.test.ts). Starts the notification detached, never writes to stdout and always ends with exit 0:
// notifying may never hinder the work (fail-open, like the metrics hook).
import { spawn } from 'node:child_process';
import { accessSync, constants, readFileSync } from 'node:fs';
import path from 'node:path';

/** @param {string} program */
function onPath(program) {
  return (process.env['PATH'] ?? '').split(path.delimiter).some((map) => {
    if (map === '') return false;
    try {
      accessSync(path.join(map, program), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

function readPayload() {
  try {
    /** @type {unknown} */
    const payload = JSON.parse(readFileSync(0, 'utf8'));
    return payload;
  } catch {
    return {};
  }
}

try {
  const { messageError, messageCommand } = await import('./lib/notification.mjs');
  const error = messageError(process.env);
  if (error !== null) process.stderr.write(`${error}\n`);
  const command = messageCommand(readPayload(), { env: process.env, has: onPath });
  if (command !== null) {
    const kind = spawn(command.command, command.args, {
      detached: true,
      stdio: 'ignore',
      env: { ...process.env, ...command.env },
    });
    kind.on('error', () => {});
    kind.unref();
  }
} catch {
  // Fail-open: a notification that fails hinders nothing.
}
process.exitCode = 0;
