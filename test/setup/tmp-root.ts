import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Lesson #396: tests make temporary directories with mkdtemp(tmpdir()) and do not always clean them up, so /tmp fills up.
// This globalSetup gives every test run one root directory of its own under the caller's tmpdir and points TMPDIR at it,
// before the workers start: workers and their child processes therefore make their directories under it. The teardown
// removes only that root directory, also when tests fail; the rest of /tmp stays untouched. Tested in
// test/setup/tmp-root.test.ts.
export default function setup(): () => void {
  const vorige = process.env['TMPDIR'];
  const root = mkdtempSync(path.join(tmpdir(), 'vitest-run-'));
  process.env['TMPDIR'] = root;
  return () => {
    if (vorige === undefined) Reflect.deleteProperty(process.env, 'TMPDIR');
    else process.env['TMPDIR'] = vorige;
    rmSync(root, { recursive: true, force: true });
  };
}
