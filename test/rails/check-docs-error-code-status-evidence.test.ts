import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

// Evidence for lesson #1037 through the existing entry point `docsViolations` (check-docs rule 22), on a temporary git
// repo: an app error code on HTTP 422 in a spec is red, because `statusFor` gives every app code 409. The behaviour per
// case is in test/rails/check-docs-error-code-status.test.ts.
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

test('an app error code on HTTP 422 in a spec gives docs:<spec>:error-code-status:<CODE>', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-foutcode-status-'));
  dirs.push(root);
  mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: {} }));
  writeFileSync(
    path.join(root, 'docs/specs/uploads.md'),
    '---\nstatus: proposed\n---\n\n# Uploads\n\n| Code | Place | HTTP |\n|---|---|---|\n| `FILE_TOO_LARGE` | app | 422 |\n',
  );
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });

  const keys = (await docsViolations(root)).map((v) => v.key);

  expect(keys).toContain('docs:docs/specs/uploads.md:error-code-status:FILE_TOO_LARGE');
});
