import { spawn } from 'node:child_process';
import { expect, test } from 'vitest';

// Node 26.15.0 could stand still forever in process.exit(): the main thread waited for a V8 background compile, and that
// compile waited for a garbage collection on the main thread. Vitest ends with process.exit(), so a test that starts
// Vitest again kept its CI job busy until the time limit. The V8 flag makes such a compile ask for a collection often,
// the hash job keeps the shutdown waiting for a moment.
// When a later Node drops the V8 flag, all processes end with an error code: the test is then red for that, not for a hang.
const EXITS_WHILE_COMPILING = `
  require('node:crypto').pbkdf2('x', 'y', 1e6, 64, 'sha512', () => {});
  const end = Date.now() + 100;
  for (let i = 0; Date.now() < end; i++) {
    const fresh = new Function('a', 'let s=' + i + ';for(let k=0;k<200;k++){s+=a.x*k;s^=' + i + '}return{s,t:[s,a]}');
    for (let k = 0; k < 60; k++) fresh({ x: k });
  }
  process.exit(0);
`;

function runToEnd(): Promise<number | NodeJS.Signals | null> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--stress-concurrent-allocation', '-e', EXITS_WHILE_COMPILING], {
      stdio: 'ignore',
      timeout: 30_000,
      killSignal: 'SIGKILL',
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      resolve(code ?? signal);
    });
  });
}

test('eight node processes that exit while V8 compiles in the background all end by themselves', async () => {
  const ends = await Promise.all(Array.from({ length: 8 }, runToEnd));

  expect(ends).toStrictEqual(Array.from({ length: 8 }, () => 0));
}, 40_000);
