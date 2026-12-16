import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';
import { expectAbsent } from '../support/absence.ts';
import { ENV_PAIRS } from '../support/env-pairs.ts';

// Split inventory (docs/plans/backlog/split-inventory.md, section 3): the product helper test/support/env-pairs.ts holds
// fixed pairs and imports no factory code. This factory test keeps those pairs equal to the concepts of the shared word
// table, so a pair added to or renamed in the table cannot drift from the helper.

describe('env-pairs: fixed pairs equal the shared word table', () => {
  test.each(Object.entries(ENV_PAIRS))('the pairs of %s equal the table, pair by pair', (concept, pairs) => {
    expect(pairs.map(([dutch, english]) => [dutch, english])).toStrictEqual(
      conceptOf(concept).pairs.map(([dutch, english]) => [dutch, english]),
    );
  });

  test('the helper imports nothing from rails/ or scripts/', () => {
    const source = readFileSync('test/support/env-pairs.ts', 'utf8');
    expectAbsent(source, /\b(?:from\s+|import\s+|import\(\s*|require\(\s*)['"`](?:[^'"`]*\/)?(?:rails|scripts)\//, {
      recognizes: [
        "import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';",
        "const m = await import('../../scripts/kit/kooi.mjs');",
        'import { x } from "../../rails/hooks/lib/bilingual.mjs";',
        "export { x } from '../../rails/hooks/lib/bilingual.mjs';",
        "import '../../rails/hooks/lib/bilingual.mjs';",
        "const m = require('../../scripts/kit/kooi.mjs');",
        'const m = await import(`../../rails/hooks/lib/bilingual.mjs`);',
        "import { x } from 'rails/hooks/lib/bilingual.mjs';",
      ],
      allows: ["import { describe } from 'vitest';", "import { x } from './env-pairs.ts';"],
    });
  });
});
