// Part test of part J (`scripts/kit`, the top-level files from `new-resource.mjs` on in byte order) of the English
// conversion of comments (spec english-conversion-comments, AC-15, D5, D9, D10). The fixture fixes the file list at the
// part's base: the tracked top-level files of `scripts/kit` that sort at or after `scripts/kit/new-resource.mjs`
// (`LC_ALL=C`; `scripts/kit/templates/` is out of scope) with at least one Dutch `comment` unit by the same extractor
// and detector used here. The standard part suite and its checks (a, b, c) are in
// `test/scripts/helpers/english-comments-part.ts`; only ids with a namespace are pinned, a bare `AC-n` without one
// (also a pair such as `AC-2/AC-3`) is not.
// No template gate, unlike part B: `scripts/kit` is template tooling that stays in an app, and neither `pnpm app:init`
// nor `pnpm new:resource` (the CI job check:new-resource runs this suite in a copy after both) writes a listed file;
// app:init writes package.json, README.md, CHANGELOG.md, docs/app.md, src/shared/app.ts, src/web/index.html,
// .claude/gates.json and .github/CODEOWNERS, the generator writes under src/, db/, test/security/ and docs/specs/. So the
// head checks hold in the template and in an app alike.
// The area has no `.css` or `.html` file, so the fixture has no `awaitingExtractor` list.
import { expect } from 'vitest';
import { byteOrder, readPart, registerPartSuite } from './helpers/english-comments-part.ts';

const AREA = 'scripts/kit/';
const FIRST = 'scripts/kit/new-resource.mjs';
const part = readPart('j');

registerPartSuite(part, {
  ac: 'english-conversion-comments/AC-15',
  area: 'scripts/kit',
  templateGate: false,
  namespaceRequired: true,
  checkShape: () => {
    for (const file of part.files) {
      expect(file.startsWith(AREA), `${file} is under ${AREA}`).toBe(true);
      expect(file.slice(AREA.length).includes('/'), `${file} is a top-level file of ${AREA}`).toBe(false);
      expect(byteOrder(file, FIRST) >= 0, `${file} sorts at or after ${FIRST}`).toBe(true);
    }
    expect(part.fixture.awaitingExtractor, 'the area has no file the extractor does not read').toBeUndefined();
  },
});
