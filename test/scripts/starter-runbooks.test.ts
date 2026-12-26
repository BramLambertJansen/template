import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { manifestFiles } from '../../scripts/kit/starter-assemble.mjs';

// The runbooks an app needs on the day something goes wrong ship with the starter, and none of them links to a page that
// stays behind in the template.
const REPO = path.join(import.meta.dirname, '../..');
const shipped = manifestFiles(REPO);
const runbooks = shipped.filter((file) => file.startsWith('docs/operations/'));

/** The relative link targets of a page as repo paths, without their anchor. */
function linked(page: string): string[] {
  return [...readFileSync(path.join(REPO, page), 'utf8').matchAll(/\]\(([^)#\s]+)[^)]*\)/g)]
    .map((match) => match[1] ?? '')
    .filter((target) => !URL.canParse(target))
    .map((target) => path.posix.join(path.posix.dirname(page), target));
}

describe('runbooks in the starter', () => {
  test.each(['achtergrondtaken', 'auth-key-rotation', 'eerste-admin', 'incidents', 'mail-outbox', 'rollen'])(
    '%s ships',
    (name) => {
      expect(runbooks).toContain(`docs/operations/${name}.md`);
    },
  );

  test('the reader of links finds them', () => {
    expect(linked('docs/operations/incidents.md')).toContain('docs/operations/auth-key-rotation.md');
  });

  test.each(runbooks)('%s links only to files that ship', (page) => {
    expect(linked(page).filter((target) => !shipped.includes(target))).toStrictEqual([]);
  });
});
