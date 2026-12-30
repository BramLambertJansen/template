// The word table of the English conversion as it stood before phase 9, frozen by hand from
// `rails/hooks/lib/bilingual.mjs` at 9f6399844 (english-conversion-contract/AC-4 and AC-7). Data only: never derive
// it from a module that the build changes. The word pairs stand in a fixture of `check:language`, per concept the Dutch
// and the English word.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

export type Pair = readonly [concept: string, dutch: string, english: string];

const TABLE = z.record(z.string(), z.array(z.tuple([z.string(), z.string()])));

/** Words that a reader reads in a document, a configuration file, GitHub text or the environment. */
export const WORD_PAIRS: readonly Pair[] = Object.entries(
  TABLE.parse(
    JSON.parse(readFileSync(path.join(import.meta.dirname, '../scripts/fixtures/language/retired-words.json'), 'utf8')),
  ),
).flatMap(([concept, pairs]) => pairs.map(([dutch, english]): Pair => [concept, dutch, english]));

/** Extra English spellings a reader accepts beside the word of a pair. */
export const VARIANTS: readonly (readonly [concept: string, word: string])[] = [
  ['triggerMetric', 'metric'],
  // The options of the lesson form that were English already.
  ['lessonPlace', 'Type'],
  ['lessonPlace', 'Check'],
  ['lessonPlace', 'Skill'],
  ['lessonPlace', 'AGENTS.md'],
];

export interface FlagRow {
  /** The script, from the repo root. */
  readonly script: string;
  readonly old: string;
  readonly english: string;
  readonly kind: 'flag' | 'boolean' | 'subcommand' | 'value';
}

const flags = (script: string, kind: FlagRow['kind'], pairs: readonly (readonly [string, string])[]): FlagRow[] =>
  pairs.map(([old, english]) => ({ script: `scripts/${script}`, old, english, kind }));

/** Every old flag, subcommand and value of a CLI, with the script that reads it. */
export const CLI_WORDS: readonly FlagRow[] = [
  ...flags('runner.sh', 'boolean', [['--sta-wijzigingen-toe', '--allow-changes']]),
  ...flags('kit/facts.mjs', 'boolean', [['--alle', '--all']]),
  ...flags('kit/facts.mjs', 'subcommand', [
    ['pad', 'path'],
    ['hoofdstuk', 'chapter'],
    ['migraties', 'migrations'],
    ['permissies', 'permissions'],
    ['foutcodes', 'error-codes'],
    ['koppelingen', 'integrations'],
    ['componenten', 'components'],
    ['fase', 'phase'],
    ['recepten', 'recipes'],
  ]),
  ...flags('kit/metrics.mjs', 'flag', [['--sessie', '--session']]),
  ...flags('kit/metrics.mjs', 'boolean', [['--pr-tabel', '--pr-table']]),
  ...flags('kit/reading-path.mjs', 'flag', [['--basis', '--base']]),
  ...flags('kit/review-package.mjs', 'flag', [
    ['--basis', '--base'],
    ['--sinds', '--since'],
  ]),
  ...flags('kit/codeowners.mjs', 'boolean', [['--schrijf', '--write']]),
  ...flags('kit/gate-fast.mjs', 'flag', [['--deel', '--shard']]),
  ...flags('kit/check-new-resource.mjs', 'flag', [['--deel', '--shard']]),
  ...flags('kit/check-new-resource.mjs', 'boolean', [['--bewaar', '--keep']]),
  ...flags('kit/new-resource.mjs', 'flag', [['--rollen', '--roles']]),
  ...flags('kit/pr-verify.mjs', 'boolean', [['--zonder-werkmap', '--without-worktree']]),
  ...flags('kit/new-app.mjs', 'subcommand', [
    ['koppel', 'connect'],
    ['poorten', 'ports'],
    ['db-bewijs', 'db-proof'],
    ['repo-instellingen', 'repo-settings'],
  ]),
  ...flags('kit/new-app.mjs', 'flag', [
    ['--zichtbaarheid', '--visibility'],
    ['--beschrijving', '--description'],
  ]),
  ...flags('kit/new-app.mjs', 'boolean', [['--controleer', '--check']]),
  ...flags('kit/measure-design.mjs', 'flag', [
    ['--naam', '--name'],
    ['--uit', '--out'],
  ]),
  ...flags('kit/sync.mjs', 'subcommand', [
    ['volg', 'follow'],
    ['terug', 'back'],
  ]),
  ...flags('kit/pnpm-install.mjs', 'flag', [['--modus', '--mode']]),
  ...flags('kit/pnpm-install.mjs', 'value', [['werkmap', 'worktree']]),
  ...flags('runner.sh', 'subcommand', [['gen-volgorde', 'gen-order']]),
  ...flags('db-generate.sh', 'boolean', [['--van-pr', '--from-pr']]),
  ...flags('github-ruleset.sh', 'boolean', [['--zonder-codeql', '--without-codeql']]),
  ...flags('kit/template-release.mjs', 'flag', [['--datum', '--date']]),
  ...flags('kit/cage.mjs', 'flag', [['--werkmap', '--worktree']]),
  ...flags('kit/cage.mjs', 'boolean', [
    ['--streng', '--strict'],
    ['--proef', '--trial'],
  ]),
];
