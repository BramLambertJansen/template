// Spec kit-update-text, "db/init": until piece 3c is built, nothing tells an app how to bring a database that exists up to
// a changed db/init. So db/init stays as it is here; 3c takes this test away.
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { releaseHash } from '../../scripts/kit/kit-card.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { valueOf } from './kit-plan-fixture.ts';

const ROOT = path.join(import.meta.dirname, '../..');
const STATE = 'sha256:860d204c5498b3c19ac099e4c38b20a8214119c77dcf90d0825fc2d10483bb39';
const MESSAGE =
  'db/init changed. Build piece 3c of docs/template/specs/kit-update-text.md first: without it a release cannot say what a database that exists needs.';

/** The value of each file in db/init, as on the birth card. */
function held(): Map<string, string> {
  const entries = readdirSync(path.join(ROOT, 'db/init'), { recursive: true, withFileTypes: true });
  return new Map(
    entries
      .filter((entry) => !entry.isDirectory())
      .map((entry) => {
        const file = path.join(entry.parentPath, entry.name);
        const executable = (lstatSync(file).mode & 0o111) !== 0;
        return [path.relative(ROOT, file), valueOf(readFileSync(file), executable)] as const;
      }),
  );
}

test('kit-update-text/AC-35: db/init is as it was, or piece 3c comes first', () => {
  if (!inTemplate(ROOT)) return;

  expect(releaseHash(held()), MESSAGE).toBe(STATE);
});
