// Derives the starter overlays that are copies of a template file with a small cut, so that they cannot drift:
//   starter/eslint.config.js.overlay  <- eslint.config.js (without the KIT-ONLY block and the constant only it used)
//   starter/scripts/kit/kooi.mjs      <- scripts/kit/kooi.mjs (without the lazy import of the Dutch flag table)
//   starter/scripts/kit/templates/spec.md.tmpl <- the spec skeleton of `pnpm new:resource` (without ADR numbers, ratchet, kit specs)
//   starter/scripts/db-generate.sh    <- scripts/db-generate.sh (without --from-pr/--van-pr, which needs kit tooling)
//   starter/scripts/check-snapshot.sh <- scripts/check-snapshot.sh (without the CI log dump and hint for that same kit tooling)
//   starter/.dependency-cruiser.mjs   <- .dependency-cruiser.mjs (the layer rules of an app; without the kit-only rules and comments)
// test/scripts/starter-overlays.test.ts asserts the committed overlays equal the derivation.
// Regenerate: node scripts/kit/starter-overlays.mjs --write
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const OVERLAYS = /** @type {const} */ ([
  { source: 'eslint.config.js', overlay: 'starter/eslint.config.js.overlay' },
  { source: 'scripts/kit/kooi.mjs', overlay: 'starter/scripts/kit/kooi.mjs' },
  { source: 'scripts/kit/templates/spec.md.tmpl', overlay: 'starter/scripts/kit/templates/spec.md.tmpl' },
  { source: 'scripts/db-generate.sh', overlay: 'starter/scripts/db-generate.sh' },
  { source: 'scripts/check-snapshot.sh', overlay: 'starter/scripts/check-snapshot.sh' },
  { source: '.dependency-cruiser.mjs', overlay: 'starter/.dependency-cruiser.mjs' },
]);

const ESLINT_HEADER =
  '// Starter overlay of eslint.config.js (scripts/kit/starter-assemble.mjs): the template config without its KIT-ONLY block\n' +
  '// (the ac-sjabloon rule, which names the AC coverage that stays in the kit). Derived by scripts/kit/starter-overlays.mjs.\n';
const KOOI_HEADER =
  '// Starter overlay of scripts/kit/kooi.mjs (scripts/kit/starter-assemble.mjs): the template file without the lazy import of\n' +
  '// rails/hooks/lib/bilingual.mjs (Dutch flag names). Derived by scripts/kit/starter-overlays.mjs.\n';

/** @param {string} text @param {string} part @returns {number} */
function occurrences(text, part) {
  return text.split(part).length - 1;
}

/**
 * Replaces `part` with `by`; throws unless `part` occurs exactly once, so a changed template fails loudly.
 * @param {string} text @param {[string, string]} cut the text to cut and what replaces it @param {string} file
 */
function replaceOnce(text, [part, by], file) {
  const count = occurrences(text, part);
  if (count !== 1)
    throw new Error(`${file}: expected the text to cut exactly once, found ${String(count)}: ${part.trim()}`);
  return text.replace(part, () => by);
}

/** The index of the only line that satisfies `test`; throws unless there is exactly one. @param {string[]} lines @param {(line: string) => boolean} test @param {{ what: string, file: string }} where */
function onlyLine(lines, test, { what, file }) {
  const found = lines.flatMap((line, index) => (test(line) ? [index] : []));
  if (found.length !== 1 || found[0] === undefined) {
    throw new Error(`${file}: expected exactly one ${what}, found ${String(found.length)}`);
  }
  return found[0];
}

/** @param {string} source the template eslint.config.js @returns {string} */
export function deriveEslintOverlay(source) {
  const lines = source.split('\n');
  const start = onlyLine(lines, (line) => line.includes('// KIT-ONLY (repo split, S2)'), {
    what: 'KIT-ONLY start marker',
    file: 'eslint.config.js',
  });
  const end = onlyLine(lines, (line) => line.includes('// END KIT-ONLY (ac-sjabloon)'), {
    what: 'KIT-ONLY end marker',
    file: 'eslint.config.js',
  });
  if (end <= start) throw new Error('eslint.config.js: the KIT-ONLY end marker comes before its start marker');
  const entry = onlyLine(lines, (line) => line.includes("'ac-sjabloon',") && line.includes('KIT-ONLY'), {
    what: "'ac-sjabloon' ruleNames entry",
    file: 'eslint.config.js',
  });
  const constant = onlyLine(lines, (line) => line.startsWith('const TESTFUNCTIE ='), {
    what: 'const TESTFUNCTIE line',
    file: 'eslint.config.js',
  });
  const kept = lines.filter((_, index) => index !== entry && index !== constant && (index < start || index > end));
  return ESLINT_HEADER + kept.join('\n');
}

/** @param {string} source the template scripts/kit/kooi.mjs @returns {string} */
export function deriveKooiOverlay(source) {
  const file = 'scripts/kit/kooi.mjs';
  /** @type {[string, string][]} */
  const cuts = [
    ["    const { dutchFlags, refuseBothNames } = await import('../../rails/hooks/lib/bilingual.mjs');\n", ''],
    [
      '    // kooi refuses a repeated flag (`--proef` stands alone, a second `--streng` is not `--werkmap`), so it also refuses\n' +
        '    // a boolean flag under both names (D23), before the proof can start.\n',
      '',
    ],
    ["    refuseBothNames('kooi.mjs', ruw, ['sandboxCageFlags']);\n", ''],
    ["const argv = dutchFlags('kooi.mjs', ruw, ['sandboxCageFlags']);", 'const argv = ruw;'],
    [
      ' * CLI: `--proef`, or `[--streng] --werkmap <map> -- <commando>`; dutchFlags reads the English names from the shared word\n' +
        ' * table (sandboxCageFlags, AC-19). The table loads only here, so inKooi stays importable without rails/.\n',
      ' * CLI: `--proef`, or `[--streng] --werkmap <map> -- <commando>` (English flag names only in the starter).\n',
    ],
  ];
  const text = cuts.reduce((acc, cut) => replaceOnce(acc, cut, file), source);
  return KOOI_HEADER + text;
}

/** Applies the cuts in order; each must match exactly once. @param {string} source @param {[string, string][]} cuts @param {string} file */
function applyCuts(source, cuts, file) {
  return cuts.reduce((acc, cut) => replaceOnce(acc, cut, file), source);
}

/** @param {string} source the template spec skeleton @returns {string} no header: the text is written into app specs */
export function deriveSpecSkeletonOverlay(source) {
  return applyCuts(
    source,
    [
      ['; built follows from the AC coverage (ADR 0104)', ''],
      [' (phase 1, ADR 0047)', ' (phase 1)'],
      [' (spec spec-koppen)', ''],
      ['(only then does `check-docs` allow `approved`)', '(only then may the spec go to `approved`)'],
      [' (table-pattern review, B2)', ''],
      [' (table-pattern review, B3)', ''],
      [' (table-pattern review, A1/A2)', ''],
      ['"Padparameters en foutvolgorde"', '"Path parameters and error order"'],
      ['Search and sort (spec lijstpagina): ', 'Search and sort: '],
      [' (spec lijstpagina, key budget)', ''],
      ['what you take over; `check-docs` checks the\npath.', 'what you take over.'],
      ['\n  (`node scripts/kit/feiten.mjs componenten`)', ''],
      [
        'A new or changed AC without a valid `Test:` turns `pnpm ratchet` red at once. When a test names the id, the AC\n' +
          'is built; in the PR that builds or changes it, the `Test:` path must then exist, without `(new)`, and name the id,\n' +
          'otherwise `pnpm ratchet` is red (spec ac-toets, AC-7). If the proof',
        'Remove `(new)` in the PR that builds the criterion. If the proof',
      ],
      [', with the rows under `Wat standhoudt` and A1/A2 from the table-pattern review.', '.'],
    ],
    'scripts/kit/templates/spec.md.tmpl',
  );
}

/** Inserts the overlay note after the shebang. @param {string} text @param {string} name */
function shellHeader(text, name) {
  const [shebang = '', ...rest] = text.split('\n');
  const note =
    `# Starter overlay of scripts/${name} (scripts/kit/starter-assemble.mjs): the template script without the kit-only\n` +
    '# snapshot-from-CI route. Derived by scripts/kit/starter-overlays.mjs.';
  return [shebang, note, ...rest].join('\n');
}

/** @param {string} source the template scripts/db-generate.sh @returns {string} */
export function deriveDbGenerateOverlay(source) {
  const text = applyCuts(
    source,
    [
      [' (pg_dump from the pinned\n# image, ADR 0042)', ' (pg_dump from the pinned\n# image)'],
      [' (framework §6)', ''],
      [
        '# Cloud route without docker (lessons #1079 and #1047): the files from the job log of the red check:snapshot of the PR.\n' +
          '# --from-pr is the English synonym (spec english-conversion-expand, D22; test/scripts/expand-cli.test.ts keeps the pair\n' +
          '# equal to bilingual.mjs).\n' +
          'case "${1:-}" in\n' +
          '  --van-pr|--from-pr)\n' +
          '    shift\n' +
          '    exec node scripts/kit/snapshot-van-ci.mjs "$@"\n' +
          '    ;;\n' +
          'esac\n',
        '',
      ],
      [
        '(the runner needs it). In a cloud session: commit and push the" \\\n' +
          '    "migration, wait for the red gate:slow (check:snapshot) and then run pnpm db:generate --van-pr <nr>" \\\n' +
          '    "(docs/operations/agent-doorloop.md, \\"Migratie in de cloud\\")." >&2',
        '(the runner needs it). Start docker and run pnpm db:generate again." >&2',
      ],
    ],
    'scripts/db-generate.sh',
  );
  return shellHeader(text, 'db-generate.sh');
}

/** @param {string} source the template scripts/check-snapshot.sh @returns {string} */
export function deriveCheckSnapshotOverlay(source) {
  const file = 'scripts/check-snapshot.sh';
  const lines = source.split('\n');
  const start = onlyLine(lines, (line) => line.startsWith('# Lessons #1079 and #1047'), {
    what: 'dump comment start',
    file,
  });
  const end = onlyLine(lines, (line) => line === 'fail=0', { what: 'fail=0 line', file });
  if (end <= start) throw new Error(`${file}: the dump comment comes after the fail=0 line`);
  const text = [...lines.slice(0, start), ...lines.slice(end)].join('\n');
  const cut = applyCuts(
    text,
    [
      [' (gate:slow, framework §6)', ' (gate:slow)'],
      [' (spec template-update, AC-7)', ''],
      [' (lesson #810)', ''],
      [' (docs/nieuwe-app.md, \\"Een template-update binnenhalen\\")', ''],
      [' (docs/nieuwe-app.md, error table)', ''],
      [
        '  if [[ "${GITHUB_ACTIONS:-}" == "true" ]]; then\n' +
          '    print_generated\n' +
          '    # Keep the diagnostic on the same stream so Actions cannot insert it inside a snapshot block (#1395).\n' +
          '    exec 2>&1\n' +
          '  fi\n',
        '',
      ],
      [' (without docker, in a cloud session: pnpm db:generate --van-pr <nr>)', ''],
    ],
    file,
  );
  return shellHeader(cut, 'check-snapshot.sh');
}

/** The kit-only rules of `.dependency-cruiser.mjs`: they guard kit modules (testing helpers, outbound client, ports). */
const DEPCRUISE_KIT_RULES = [
  'uitgaande-client-alleen-in-core',
  'testing-alleen-in-tests',
  'koppeling-via-poort',
  'poort-zonder-http',
];

/** Removes the rule object named `name` (from its `{` to its `},`); throws unless it exists once. @param {string[]} lines @param {string} name @param {string} file */
function dropRule(lines, name, file) {
  const at = onlyLine(lines, (line) => line === `      name: '${name}',`, { what: `rule ${name}`, file });
  const end = lines.findIndex((line, index) => index > at && line === '    },');
  if (lines[at - 1] !== '    {' || end === -1) throw new Error(`${file}: rule ${name} has an unexpected shape`);
  return [...lines.slice(0, at - 1), ...lines.slice(end + 1)];
}

/** @param {string} source the template .dependency-cruiser.mjs @returns {string} */
export function deriveDependencyCruiserOverlay(source) {
  const file = '.dependency-cruiser.mjs';
  const head = source.slice(0, Math.max(source.indexOf('const WEB ='), 0));
  const text = applyCuts(
    source,
    [
      [
        head,
        '// Layers and zones of the app (`pnpm check:layers`): every violation fails, there is no baseline.\n' +
          '// Starter overlay of .dependency-cruiser.mjs, derived by scripts/kit/starter-overlays.mjs.\n',
      ],
      [
        '// The test modules in core (spec koppelingsvorm, spec schillen): only from tests, and the factory may use the fake\n' +
          '// partner.\n' +
          "const TESTING = '^src/core/(api/(auth|db|outbound|integrations)/testing\\\\.ts|web/ui/testing\\\\.tsx)$';\n" +
          'const TESTING_VAN = `\\\\.test\\\\.tsx?$|${TESTING}`;\n\n',
        '',
      ],
      ['the app passes what core needs as an argument (ADR 0040).', 'the app passes what core needs as an argument.'],
      [
        "comment:\n        'Web imports nothing from the API, not even types: the contracts are in src/shared/contracts (ADR 0040).',",
        "comment: 'Web imports nothing from the API, not even types: the contracts are in src/shared/contracts.',",
      ],
      [
        ' A job builds its own queries next to its code, like a route (spec mail-outbox, part B); privacy runs app.delete_account in the tx of the request (spec privacy, part C).',
        '',
      ],
      [
        'reads only the switch in the tx; spec koppelingsregister) and testing.ts',
        'reads only the switch in the tx) and testing.ts',
      ],
    ],
    file,
  );
  return DEPCRUISE_KIT_RULES.reduce((acc, name) => dropRule(acc, name, file), text.split('\n')).join('\n');
}

const DERIVE = {
  'eslint.config.js': deriveEslintOverlay,
  'scripts/kit/kooi.mjs': deriveKooiOverlay,
  'scripts/kit/templates/spec.md.tmpl': deriveSpecSkeletonOverlay,
  'scripts/db-generate.sh': deriveDbGenerateOverlay,
  'scripts/check-snapshot.sh': deriveCheckSnapshotOverlay,
  '.dependency-cruiser.mjs': deriveDependencyCruiserOverlay,
};

/** The derived text for each overlay: `{ overlay, text }`. @param {string} [repo] */
export function derivedOverlays(repo = REPO) {
  return OVERLAYS.map(({ source, overlay }) => ({
    overlay,
    text: DERIVE[source](readFileSync(path.join(repo, source), 'utf8')),
  }));
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv.includes('--write')) {
    console.error('usage: node scripts/kit/starter-overlays.mjs --write');
    process.exit(2);
  }
  for (const { overlay, text } of derivedOverlays()) {
    writeFileSync(path.join(REPO, overlay), text);
    console.log(`wrote ${overlay}`);
  }
}
