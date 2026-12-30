// Derives the starter overlays that are copies of a template file with a small cut, so that they cannot drift:
//   starter/eslint.config.js.overlay  <- eslint.config.js (without the KIT-ONLY block and the constant only it used)
//   starter/scripts/kit/cage.mjs      <- scripts/kit/cage.mjs (with the message about bubblewrap of an app)
//   starter/scripts/dev.mjs           <- scripts/dev.mjs (without the messages that point to scripts and docs of the kit)
//   starter/scripts/cloud-setup.sh    <- scripts/cloud-setup.sh (own header, plain `pnpm install`, no docs or check of the kit)
//   starter/scripts/kit/templates/spec.md.tmpl <- the spec skeleton of `pnpm new:resource` (without ADR numbers, ratchet, kit specs)
//   starter/scripts/db-generate.sh    <- scripts/db-generate.sh (without --from-pr, which needs kit tooling)
//   starter/scripts/check-snapshot.sh <- scripts/check-snapshot.sh (with the markers and hint of the starter's own
//                                        `pnpm schema:from-ci`, and with the advice for a kit update)
//   starter/scripts/kit/measure-design.mjs <- scripts/kit/measure-design.mjs (without the reference to a spec of the kit)
//   starter/.dependency-cruiser.mjs   <- .dependency-cruiser.mjs (all rules, without the spec, ADR and R-id wording)
//   starter/renovate.json             <- renovate.json (with a manager for the kit release and the rules of an app)
//   starter/hooks/lib/shell-exact.mjs <- rails/hooks/lib/shell-exact.mjs (byte for byte: the guard of an app reads with it)
//   starter/.claude/agents/{architect,developer,tester}.md <- .claude/agents/ (the shared part, with the frontmatter and the
//                                        section "In this repository" of the starter file itself; spec shared-agents)
//   starter/.claude/rules/web.md      <- .claude/rules/web.md (the screen rules of an app, without R-ids, sources and the
//                                        parts "How" and "Built"; spec component-search)
// test/scripts/starter-overlays.test.ts asserts the committed overlays equal the derivation.
// Regenerate: node scripts/kit/starter-overlays.mjs --write
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { templateUrl } from './read-gates.mjs';
import { ownLine } from './starter-extensions.mjs';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const OVERLAYS = /** @type {const} */ ([
  { source: 'eslint.config.js', overlay: 'starter/eslint.config.js.overlay' },
  { source: 'scripts/kit/cage.mjs', overlay: 'starter/scripts/kit/cage.mjs' },
  { source: 'scripts/dev.mjs', overlay: 'starter/scripts/dev.mjs' },
  { source: 'scripts/cloud-setup.sh', overlay: 'starter/scripts/cloud-setup.sh' },
  { source: 'scripts/kit/templates/spec.md.tmpl', overlay: 'starter/scripts/kit/templates/spec.md.tmpl' },
  { source: 'scripts/db-generate.sh', overlay: 'starter/scripts/db-generate.sh' },
  { source: 'scripts/check-snapshot.sh', overlay: 'starter/scripts/check-snapshot.sh' },
  { source: 'scripts/kit/measure-design.mjs', overlay: 'starter/scripts/kit/measure-design.mjs' },
  { source: '.dependency-cruiser.mjs', overlay: 'starter/.dependency-cruiser.mjs' },
  { source: 'renovate.json', overlay: 'starter/renovate.json' },
  { source: 'rails/hooks/lib/shell-exact.mjs', overlay: 'starter/hooks/lib/shell-exact.mjs' },
  { source: '.claude/agents/architect.md', overlay: 'starter/.claude/agents/architect.md' },
  { source: '.claude/agents/developer.md', overlay: 'starter/.claude/agents/developer.md' },
  { source: '.claude/agents/tester.md', overlay: 'starter/.claude/agents/tester.md' },
  { source: '.claude/rules/web.md', overlay: 'starter/.claude/rules/web.md' },
]);

const ESLINT_HEADER =
  '// Starter overlay of eslint.config.js (scripts/kit/starter-assemble.mjs): the template config without its KIT-ONLY block\n' +
  '// (the ac-template rule, which names the AC coverage that stays in the kit). Derived by scripts/kit/starter-overlays.mjs.\n';
const KOOI_HEADER =
  '// Starter overlay of scripts/kit/cage.mjs (scripts/kit/starter-assemble.mjs): the template file with its own way to\n' +
  '// install bubblewrap. Derived by scripts/kit/starter-overlays.mjs.\n';
const MEASURE_HEADER =
  '// Starter overlay of scripts/kit/measure-design.mjs (scripts/kit/starter-assemble.mjs): the template file without the\n' +
  '// reference to a spec of the kit. Derived by scripts/kit/starter-overlays.mjs.\n';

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
  const end = onlyLine(lines, (line) => line.includes('// END KIT-ONLY (ac-template)'), {
    what: 'KIT-ONLY end marker',
    file: 'eslint.config.js',
  });
  if (end <= start) throw new Error('eslint.config.js: the KIT-ONLY end marker comes before its start marker');
  const entry = onlyLine(lines, (line) => line.includes("'ac-template',") && line.includes('KIT-ONLY'), {
    what: "'ac-template' ruleNames entry",
    file: 'eslint.config.js',
  });
  const constant = onlyLine(lines, (line) => line.startsWith('const TEST_FUNCTION ='), {
    what: 'const TEST_FUNCTION line',
    file: 'eslint.config.js',
  });
  const kept = lines.filter((_, index) => index !== entry && index !== constant && (index < start || index > end));
  return ESLINT_HEADER + kept.join('\n');
}

/** @param {string} source the template scripts/kit/cage.mjs @returns {string} */
export function deriveKooiOverlay(source) {
  const file = 'scripts/kit/cage.mjs';
  /** @type {[string, string][]} */
  const cuts = [
    [
      'install it (scripts/bootstrap.sh locally, scripts/cloud-setup.sh in the cloud), see docs/ENVIRONMENT.md',
      'install it with the package manager of the machine (Ubuntu: sudo apt-get install bubblewrap)',
    ],
  ];
  const text = cuts.reduce((acc, cut) => replaceOnce(acc, cut, file), source);
  return KOOI_HEADER + text;
}

/** Applies the cuts in order; each must match exactly once. @param {string} source @param {[string, string][]} cuts @param {string} file */
function applyCuts(source, cuts, file) {
  return cuts.reduce((acc, cut) => replaceOnce(acc, cut, file), source);
}

/** @param {string} source the template scripts/dev.mjs @returns {string} */
export function deriveDevOverlay(source) {
  const head = source.slice(0, Math.max(source.indexOf('import { spawn'), 0));
  return applyCuts(
    source,
    [
      [
        head,
        '// Local development environment (`pnpm dev`): local database URLs only, Docker and free ports checked, .env.local from\n' +
          '// .env.example when it is missing, the stack (Postgres + Mailpit) via compose, migrations, seed, then Hono and Vite.\n' +
          '// Starter overlay of scripts/dev.mjs, derived by scripts/kit/starter-overlays.mjs.\n',
      ],
      [', like `port()` in scripts/doctor.sh', ''],
      [
        '(the stack of another app), stop before the copy: `ports --env` takes over an existing .env.local and then\n' +
          ' * shifts nothing any more.',
        '(the stack of another app), stop before the copy, so that nothing connects to that stack.',
      ],
      [
        'or choose ports with node scripts/kit/new-app.mjs ports`',
        'or give this app its own ports: copy .env.example to .env.local if that is missing and change the port everywhere it occurs`',
      ],
      [
        'choose a free set with node scripts/kit/new-app.mjs ports --env`',
        'copy .env.example to .env.local and change the port everywhere it occurs`',
      ],
      ['sudo systemctl start docker; then scripts/doctor.sh', 'sudo systemctl start docker; then run pnpm dev again'],
      ['logs postgres; see docs/new-app.md, problem table', 'logs postgres shows why the stack did not start'],
    ],
    'scripts/dev.mjs',
  );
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
      ['Search and sort (spec lijstpagina): ', 'Search and sort: '],
      [' (spec lijstpagina, key budget)', ''],
      ['what you take over; `check-docs` checks the\npath.', 'what you take over.'],
      [
        'A new or changed AC without a valid `Test:` turns `pnpm ratchet` red at once. When that test file names the id,\n' +
          'the AC is built; in the PR that builds or changes it, the `Test:` path must then exist, without `(new)`, and name the id,\n' +
          'otherwise `pnpm ratchet` is red (spec ac-toets, AC-7). If the proof',
        'Remove `(new)` in the PR that builds the criterion. If the proof',
      ],
      [', with the rows under `Wat standhoudt` and A1/A2 from the table-pattern review.', '.'],
    ],
    'scripts/kit/templates/spec.md.tmpl',
  );
}

/** The header of the cloud setup in an app: the messages of the script point to it, an app has no environment document. @param {string} url of the template */
const cloudHeader = (
  url,
) => `# Setup of this app in a cloud session of Claude Code: what scripts/bootstrap.sh does on your own computer, without
# Docker and without mise installed beforehand. Starter overlay of the template's cloud setup script.
#
# Set up the environment once on claude.ai/code, with network access Trusted. Put in its field "Setup script" the text of
# ${url}/blob/main/scripts/cloud-environment.sh : it runs this script of your clone.
# Start a session with one repository. Claude Code runs the field once and keeps the result: after an update with another
# version of Node or pnpm, change the text in the field (a comment line is enough) and start a new session.
# Running the script again is safe.
#
# When it stops: the line with ✗ says at which step. A network error: check the network access of the environment. A tool
# or checksum of the fallback: the versions come from mise.toml, a file of the kit, so report it as a problem of the kit.
#
# Network only via the default allowlist of "Trusted": mise from github.com (mise.run is not on that list), then what mise
# install and pnpm install fetch. The proxy can refuse the GitHub API that mise install asks: a fallback per tool then
# fetches the same version. Node and pnpm get on PATH via links in ~/.local/bin (also for git hooks), a line in
# CLAUDE_ENV_FILE and the same line in ~/.bashrc. bubblewrap and socat (for the cage) are not required to start.
`;

const CLOUD_INSTALL = `# The packages exactly as the lockfile says. A second run has no terminal: without the flag pnpm then stops instead of
# replacing node_modules.
install_status=0
mise exec -- pnpm install --frozen-lockfile --config.confirm-modules-purge=false || install_status=$?
if ((install_status != 0)); then
  {
    printf '✗ pnpm install failed (exit %s): see the pnpm error above.\\n' "$install_status"
    printf '  → if it is a network error: is network access of the environment set to Trusted (claude.ai/code)?\\n'
  } >&2
  exit "$install_status"
fi
# lefthook has no postinstall (pnpm-workspace.yaml: allowBuilds); the hooks come only from here.
mise exec -- pnpm exec lefthook install
`;

/** The text from the first `from` up to the first `to`; empty when one is missing, which no cut accepts. @param {string} text @param {string} from @param {string} to */
function between(text, from, to) {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start);
  return start < 0 || end < 0 ? '' : text.slice(start, end);
}

/** @param {string} source the template scripts/cloud-setup.sh @returns {string} */
export function deriveCloudSetupOverlay(source) {
  const see = 'see the top of scripts/cloud-setup.sh';
  const url = templateUrl(readFileSync(path.join(REPO, '.claude/gates.json'), 'utf8')).replace(/\.git$/, '');
  return applyCuts(
    source,
    [
      [between(source, '# Installation of the toolchain', 'set -euo pipefail'), cloudHeader(url)],
      [
        '(what a cloud session gets) makes `pnpm ratchet` red with unrelated messages\n' +
          '# (lesson #1558): blame-ignore-revs SHAs are not reachable and the merge-base with origin/main is missing. An explicit\n' +
          '# refspec, because a single-branch clone may not map main in its fetch refspec; so origin/main is (re)created with its full\n' +
          '# history.',
        '(what a cloud session gets) has no history and no merge-base with origin/main,\n' +
          '# which checks of the kit need. An explicit refspec, because a single-branch clone may not map main in its fetch\n' +
          '# refspec; so origin/main is (re)created with its full history.',
      ],
      ["'  → see docs/ENVIRONMENT.md, Problems.\\n'", `'  → ${see}.\\n'`],
      ['add one in scripts/cloud-setup.sh', 'report this as a problem of the kit'],
      [between(source, '# Pre-check from scripts/kit/toolchain.mjs', 'case "$(uname -m)" in'), ''],
      ['(docs/ENVIRONMENT.md, Fallback)', `(${see})`],
      ['→ see docs/ENVIRONMENT.md, Fallback.', `→ ${see}.`],
      ['# Same version as jdx/mise-action in .github/workflows/.\n', ''],
      [between(source, '# One installation path for pnpm', '\n# Final check:'), CLOUD_INSTALL],
      ['→ see docs/ENVIRONMENT.md, Problems\\n', `→ ${see}\\n`],
    ],
    'scripts/cloud-setup.sh',
  );
}

/** Inserts the overlay note after the shebang. @param {string} text @param {string} name */
function shellHeader(text, name) {
  const [shebang = '', ...rest] = text.split('\n');
  const note =
    `# Starter overlay of scripts/${name} (scripts/kit/starter-assemble.mjs): without docker the files come from the CI\n` +
    '# log through scripts/kit/schema-from-ci.mjs. Derived by scripts/kit/starter-overlays.mjs.';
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
          'case "${1:-}" in\n' +
          '  --from-pr)\n' +
          '    shift\n' +
          '    exec node scripts/kit/snapshot-from-ci.mjs "$@"\n' +
          '    ;;\n' +
          '  --allow-changes) ;;\n' +
          '  --*) echo "db-generate.sh: unknown flag ${1%%=*}" >&2; exit 2 ;;\n' +
          'esac\n',
        '',
      ],
      [
        'updated; commit them with the migration."',
        "updated; commit the first two with the migration. The third is the kit's: when it changed, a migration of this " +
          'app changed a table of the kit: undo that with a new migration."',
      ],
      [
        '(the runner needs it). In a cloud session: commit and push the" \\\n' +
          '    "migration, wait for the red gate:slow (check:snapshot) and then run pnpm pr:snapshot <nr> (or pnpm db:generate --from-pr <nr>)" \\\n' +
          '    "(docs/operations/agent-walkthrough.md, \\"Migration in the cloud\\")." >&2',
        '(the runner needs it). Start docker and run pnpm db:generate again. Without docker: commit and push the ' +
          'migration, open the PR, wait until check:snapshot is red and run pnpm schema:from-ci." >&2',
      ],
    ],
    'scripts/db-generate.sh',
  );
  return shellHeader(text, 'db-generate.sh');
}

/**
 * Stands where the template has its CI log dump: the blocks that `pnpm schema:from-ci` reads, with the starter's own
 * markers and the ids of the inputs. Written out whole, so a change of the template's dump does not reach the starter.
 */
const STARTER_DUMP = String.raw`# Only in CI and only on a difference: every generated file in full in the job log, exactly as ${'`pnpm db:generate`'}
# writes it (without \restrict, with the version lines), as numbered base64 lines between markers with sha256, after the
# ids of what they are made from. Without docker, ${'`pnpm schema:from-ci`'} (scripts/kit/schema-from-ci.mjs) takes them from
# there. stop-commands makes sure a line from a file that starts with ${'`::`'} does not become a workflow command.
print_generated() {
  local token file source_file ids
  grep -v -E '^\\(un)?restrict ' .runner-output/gen/schema.snapshot.sql > .runner-output/gen/schema.snapshot.db-generate.sql
  token="schema-$(sha256sum < .runner-output/gen/schema.snapshot.db-generate.sql | cut -c1-16)"
  echo "::stop-commands::$token"
  # Without these ids the command refuses the log.
  if ids="$(git rev-parse HEAD:db/migrations HEAD:db/ids.json HEAD:db/init HEAD:scripts/db HEAD:scripts/db-introspect.mjs 2>/dev/null)"; then
    echo "schema-from-ci inputs ${"${ids//$'\\n'/ }"}"
  fi
  for file in db/schema.snapshot.sql src/api/db/schema.ts src/core/api/db/schema.ts; do
    case "$file" in
      db/schema.snapshot.sql) source_file=.runner-output/gen/schema.snapshot.db-generate.sql ;;
      src/api/db/schema.ts) source_file=.runner-output/gen/schema.ts ;;
      *) source_file=.runner-output/gen/core-schema.ts ;;
    esac
    echo ">>> schema-from-ci begin $file sha256=$(sha256sum < "$source_file" | cut -d' ' -f1)"
    # Every line of the file as numbered base64 with a fixed prefix: the Actions log interleaves stdout and stderr of a step
    # per line, so the reader keeps only prefixed lines. Base64 also survives secret masking, ${'`##[`'}, tabs and trailing spaces.
    base64 < "$source_file" | fold -w 76 | awk -v name="$file" '{ print "schema-from-ci b64 " name " " NR - 1 " " $0 }'
    echo "<<< schema-from-ci end $file"
  done
  echo "::$token::"
}
`;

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
  const text = [...lines.slice(0, start), ...STARTER_DUMP.split('\n'), ...lines.slice(end)].join('\n');
  const cut = applyCuts(
    text,
    [
      [' (#1395)', ''],
      [' (gate:slow, framework §6)', ' (gate:slow)'],
      [' (spec template-update, AC-7)', ''],
      [' (lesson #810)', ''],
      [
        'kit_case="if it comes from a template release, hold the update back (leave the PR open) until that cause has a fix that can be carried out (docs/new-app.md, error table)"',
        'kit_case="if this PR brings a migration of the kit, also when the one that fails is your own and already on main, the update ' +
          'waits for the kit: leave the PR open and report it as a kit lesson. Nobody edits a migration of the kit or gives it a new timestamp"',
      ],
      [
        'repair="record the intended end result in a new migration (docs/new-app.md, \\"Taking in a template update\\")"',
        'repair="give an older migration of your own, not on main yet, a newer timestamp; $kit_case"',
      ],
      [
        ' (without docker, in a cloud session: pnpm pr:snapshot <nr>, or pnpm db:generate --from-pr <nr>).',
        ", except src/core/api/db/schema.ts: that file is the kit's. When it differs, a migration of this app changed " +
          'a table of the kit: undo that with a new migration." >&2\n' +
          '  echo "  Without docker: commit and push, open the PR, and when this check is red there run pnpm schema:from-ci. ' +
          'It takes the files from the log.',
      ],
    ],
    file,
  );
  return shellHeader(cut, 'check-snapshot.sh');
}

/** @param {string} source the template scripts/kit/measure-design.mjs @returns {string} */
export function deriveMeasureOverlay(source) {
  const text = applyCuts(
    source,
    [
      [' (docs/template/specs/ontwerp-overnemen.md): screenshots', ': screenshots'],
      [' do not belong in the repo (OV-1).', ' do not belong in the repo.'],
    ],
    'scripts/kit/measure-design.mjs',
  );
  return MEASURE_HEADER + text;
}

/** All rules stay (their `from` is app code and the guarded modules ship in the starter); only spec, ADR and R-id wording is cut. @param {string} source the template .dependency-cruiser.mjs @returns {string} */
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
      [' (spec koppelingsvorm, spec schillen): only from tests', ': only from tests'],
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
      ['the switch always applies (spec koppelingsregister).', 'the switch always applies.'],
      [' (cheap password hash, spec test-password-hashing)', ' (cheap password hash)'],
      [' (fake partner, R-EXC-07)', ' (fake partner)'],
      [
        ' (contract test factory with vitest and test reading, spec koppelingsvorm)',
        ' (contract test factory with vitest and test reading)',
      ],
      [
        ' (contract test of a shell with vitest and Testing Library, spec schillen)',
        ' (contract test of a shell with vitest and Testing Library)',
      ],
      [' stay behind the port (spec koppelingsvorm). The port', ' stay behind the port. The port'],
      ['leaks through z.infer to the route; spec koppelingsvorm).', 'leaks through z.infer to the route).'],
    ],
    file,
  );
  return text;
}

// Renovate in an app (spec check-kit-shared). The manager and the rules in the form that Prettier writes.
const RELEASE_MANAGER = `    {
      "description": "The kit release of this app, from its birth card: a newer release tag in the starter repository",
      "customType": "regex",
      "managerFilePatterns": ["/^\\\\.kit/owned\\\\.json$/"],
      "matchStrings": [
        "\\"starter\\": \\"(?<packageName>[^\\"]+)\\",\\\\s*\\"kit\\": \\"[^\\"]+\\",\\\\s*\\"tag\\": \\"(?<currentValue>template-v\\\\d+\\\\.\\\\d+\\\\.\\\\d+)\\""
      ],
      "depNameTemplate": "kit release",
      "datasourceTemplate": "github-tags",
      "versioningTemplate": "regex:^template-v(?<major>\\\\d+)\\\\.(?<minor>\\\\d+)\\\\.(?<patch>\\\\d+)$"
    }
`;
// check:kit refuses another version of what these rules skip. The kit files are named one by one, so that an own workflow
// or image keeps its updates. The last rule wins over the groups and the waiting time above it.
const APP_RULES = `    {
      "description": "The kit ties these to a version in one of its files, and check:kit refuses another one: they come with a kit release",
      "matchManagers": ["npm"],
      "matchPackageNames": ["@playwright/test", "better-auth", "pnpm", "node"],
      "enabled": false
    },
    {
      "description": "Files of the kit with a version in them: check:kit refuses a change, so they come with a kit release",
      "matchFileNames": [
        "mise.toml",
        "Dockerfile",
        "compose.yaml",
        "db/docker/Dockerfile",
        ".github/workflows/ci.yml",
        ".github/workflows/kit.yml",
        ".github/workflows/osv.yml"
      ],
      "enabled": false
    },
    {
      "description": "A newer kit release gets a PR of its own, at once. It only reports: the update itself is not a version bump",
      "matchDepNames": ["kit release"],
      "groupName": null,
      "schedule": ["at any time"],
      "minimumReleaseAge": null,
      "separateMajorMinor": false,
      "ignoreUnstable": false,
      "commitMessageTopic": "the kit release",
      "commitMessageExtra": "to {{{newValue}}}",
      "prBodyNotes": [
        "> [!IMPORTANT]\\n> This PR only reports a newer kit release. Do not land it: \`check:kit\` stays red on it, because an update is only right as a whole. Do the update with \`pnpm kit:update {{{newValue}}} --apply\` on a new branch from \`main\`. It closes itself once the update is on \`main\`. Closing it by hand hides this release."
      ]
    }
`;

/** @param {string} source the template renovate.json @returns {string} no header: JSON has no comments */
export function deriveRenovateOverlay(source) {
  return applyCuts(
    source,
    [
      ['    }\n  ],\n  "packageRules"', `    },\n${RELEASE_MANAGER}  ],\n  "packageRules"`],
      ['    }\n  ]\n}\n', `    },\n${APP_RULES}  ]\n}\n`],
    ],
    'renovate.json',
  );
}

const SECTION = '## In this repository';

/**
 * The frontmatter, shared part and own section of an agent file; throws with `file` when one of them is not there.
 * @param {string} text @param {string} file
 */
function agentParts(text, file) {
  const [frontmatter] = /^---\n[\s\S]*?\n---\n/.exec(text) ?? [];
  if (frontmatter === undefined) throw new Error(`${file}: no frontmatter`);
  const lines = text.slice(frontmatter.length).split('\n');
  let fenced = false;
  const found = lines.flatMap((line, index) => {
    if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced;
    return !fenced && line === SECTION ? [index] : [];
  });
  const [at] = found;
  if (at === undefined || found.length !== 1) {
    throw new Error(`${file}: expected the heading "${SECTION}" exactly once, found ${String(found.length)}`);
  }
  const under = lines.slice(at + 1).join('\n');
  if (under.trim() === '') throw new Error(`${file}: nothing under "${SECTION}"`);
  return { frontmatter, shared: lines.slice(0, at).join('\n').trim(), section: lines.slice(at).join('\n') };
}

/**
 * The starter file of an agent: its own frontmatter and section, with the shared part of the template between them.
 * @param {string} source the template agent file @param {string} overlay the committed starter file @param {string} name the role
 * @returns {string}
 */
export function deriveAgentOverlay(source, overlay, name) {
  const file = `.claude/agents/${name}.md`;
  const { shared } = agentParts(source, file);
  if (shared === '') throw new Error(`${file}: nothing above "${SECTION}"`);
  if (shared.includes('`docs/app-skills/')) {
    throw new Error(`${file}: the shared part already holds a reading line`);
  }
  const { frontmatter, section } = agentParts(overlay, `starter/${file}`);
  const [first = '', ...rest] = shared.split('\n\n');
  return `${frontmatter}\n${[first, ownLine(name), ...rest].join('\n\n')}\n\n${section}`;
}

// The screen rules of an app (spec component-search): each rule of the template is taken or left out by name, so that a
// new one cannot be forgotten. R-EXC-03: its exceptions are in core. R-WEB-08: the catalogue page is the kit's.
const SCREEN_RULES_TAKEN = new Set(
  [
    'R-UI-01 R-UI-02 R-UI-03 R-UI-04 R-UI-05 R-UI-06 R-UI-07 R-UI-09',
    'R-WEB-01 R-WEB-02 R-WEB-03 R-WEB-04 R-WEB-05 R-WEB-07 R-CODE-07',
  ]
    .join(' ')
    .split(' '),
);
const SCREEN_RULES_LEFT = new Set(['R-EXC-03', 'R-WEB-08']);
const SCREEN_RULES_HEAD = `---
paths:
  - "src/web/**"
---

# Rules for screens

Read before planning or editing \`src/web\`. This file is the kit's: an update replaces it. What this app adds goes in \`CLAUDE.app.md\`, "Screens and text".

`;

/** @param {string} source the template .claude/rules/web.md @returns {string} */
export function deriveScreenRulesOverlay(source) {
  const file = '.claude/rules/web.md';
  const text = applyCuts(
    source,
    [
      ['; the account module imports the base kit directly', ''],
      [' (for every app: R-UI-02)', ''],
      [
        'a base component for every app through a PR in the template',
        'something every app needs: file a lesson (`.claude/skills/deliver/lessons.md`)',
      ],
      ['node scripts/kit/facts.mjs tokens', 'node scripts/tokens.mjs'],
      ['formatting only through `lib/format.ts`', 'formatting only through `useFormat()`'],
    ],
    file,
  );
  const lines = text.split('\n');
  const head = onlyLine(lines, (line) => line.startsWith('Verbatim from '), { what: 'end of the head', file });
  const how = onlyLine(lines, (line) => line.startsWith('How '), { what: '"How" part', file });
  const between = lines.slice(head + 1, how).filter((line) => line !== '');
  const rules = between.flatMap((line) => {
    const [, id, body = ''] = /^- \*\*(R-[A-Z]+-\d+)\*\* (.*)$/.exec(line) ?? [];
    if (id === undefined) throw new Error(`${file}: a line that is no rule line in the usual form: ${line}`);
    if (SCREEN_RULES_LEFT.has(id)) return [];
    if (!SCREEN_RULES_TAKEN.has(id))
      throw new Error(`${file}: ${id} is neither taken into the screen rules of an app nor left out`);
    return [`- ${body.replace(/ \([^()]*\)$/, '')}`];
  });
  return `${SCREEN_RULES_HEAD}${rules.join('\n')}\n`;
}

const DERIVE = {
  'eslint.config.js': deriveEslintOverlay,
  'scripts/kit/cage.mjs': deriveKooiOverlay,
  'scripts/dev.mjs': deriveDevOverlay,
  'scripts/cloud-setup.sh': deriveCloudSetupOverlay,
  'scripts/kit/templates/spec.md.tmpl': deriveSpecSkeletonOverlay,
  'scripts/db-generate.sh': deriveDbGenerateOverlay,
  'scripts/check-snapshot.sh': deriveCheckSnapshotOverlay,
  'scripts/kit/measure-design.mjs': deriveMeasureOverlay,
  '.dependency-cruiser.mjs': deriveDependencyCruiserOverlay,
  'renovate.json': deriveRenovateOverlay,
  // No header: the copy has the bytes of the reader, and nobody edits it.
  'rails/hooks/lib/shell-exact.mjs': (/** @type {string} */ source) => source,
  '.claude/agents/architect.md': deriveAgentOverlay,
  '.claude/agents/developer.md': deriveAgentOverlay,
  '.claude/agents/tester.md': deriveAgentOverlay,
  '.claude/rules/web.md': deriveScreenRulesOverlay,
};

/** The derived text for each overlay: `{ overlay, text }`; an agent needs its committed starter file too. @param {string} [repo] */
export function derivedOverlays(repo = REPO) {
  /** @param {string} file */
  const read = (file) => readFileSync(path.join(repo, file), 'utf8');
  return OVERLAYS.map(({ source, overlay }) => {
    const own = source.startsWith('.claude/agents/') ? read(overlay) : '';
    return { overlay, text: DERIVE[source](read(source), own, path.basename(source, '.md')) };
  });
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv.includes('--write')) {
    console.error('usage: node scripts/kit/starter-overlays.mjs --write');
    process.exit(2);
  }
  for (const { overlay, text } of derivedOverlays()) {
    mkdirSync(path.dirname(path.join(REPO, overlay)), { recursive: true });
    writeFileSync(path.join(REPO, overlay), text);
    console.log(`wrote ${overlay}`);
  }
}
