// check:new-resource (ADR 0047 point 9, ADR 0073, ADR 0133): code from `pnpm new:resource` passes the fast checks of the
// starter. One temporary copy that is the assembled starter (draaiProef in draai-proef.mjs): both phases of the generator
// with a fixed name and the gate changes as the main session makes them with Edit, then the fast checks once.
// A next generator joins here, without its own job (ADR 0073 point 4). Takes minutes: own job in CI, not in gate:fast.
// The database and browser checks are left out on purpose: check-policies fails until the tester writes the pgTAP tests.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { conceptOf, dutchFlags, escape } from '../../rails/hooks/lib/bilingual.mjs';
import { PARTS, part, partFromArgs } from './gate-fast.mjs';
import { applyIt, plan, write } from './new-resource.mjs';
import { runTrial } from './draai-proef.mjs';
import { start } from './proef-kopie.mjs';

// With a hyphen, so the derivation of table, camel and PascalCase names goes through the checks too.
const NAME = 'time-entries';
// The checks of job `fast` in starter/github/workflows/ci.yml; a test holds the two lists equal.
const STARTER_CHECKS = [
  'format:check',
  'lint',
  'typecheck',
  'build',
  'test:unit',
  'check:secdef',
  'check:catalogus',
  'check:migrations',
  'check:layers',
];
const ROLES = ['user', 'admin'];

/** @param {string} cwd @param {string} command @param {readonly string[]} args */
async function run(cwd, command, args) {
  if ((await start(cwd, command, args)) !== 0) throw new Error(`${command} ${args.join(' ')} faalde`);
}

// The proposed status in Dutch or English (spec english-conversion-expand/AC-8); the written status stays Dutch (D2).
const PROPOSAL = new RegExp(
  `^status: (?:${conceptOf('specStatus')
    .pairs.filter(([dutch]) => dutch === 'voorstel')
    .flat()
    .map(escape)
    .join('|')})\\b`,
  'm',
);

/**
 * The spec skeleton as the owner approves it: a status line `voorstel` or `proposed` becomes `status: goedgekeurd`, and
 * OV-1 goes to besloten, as the owner does after answering.
 * @param {string} text @returns {string}
 */
export function approveSkeleton(text) {
  return text.replace(PROPOSAL, 'status: goedgekeurd').replace('**OV-1 ⚠ open**', '**OV-1 ✅ besloten**');
}

/** @param {string} root */
export async function generate(root) {
  // Phase 1 through the command line: the spec skeleton. The architect sets it to status goedgekeurd, the owner merge is
  // the decision; here the check does it.
  await run(root, 'node', ['scripts/kit/new-resource.mjs', NAME]);
  const spec = path.join(root, 'docs/specs', `${NAME}.md`);
  writeFileSync(spec, approveSkeleton(readFileSync(spec, 'utf8')));
  await run(root, 'node', ['scripts/kit/new-resource.mjs', NAME, '--rollen', ROLES.join(','), '--dry-run']);
  // Phase 2 with the plan itself, so the check can apply the printed gate changes.
  const p = await plan(root, NAME, { roles: ROLES });
  await write(root, p);
  for (const change of p.gates) {
    const filePath = path.join(root, change.filePath);
    writeFileSync(filePath, applyIt(readFileSync(filePath, 'utf8'), change));
  }
}

/**
 * The arguments with the English flags in their Dutch form (AC-19); both names of one flag stops with exit code 1 (AC-35).
 * @param {readonly string[]} args
 * @returns {string[]}
 */
function dutchArgs(args) {
  try {
    return dutchFlags('check-new-resource.mjs', args, ['checkNewResourceFlags']);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

/**
 * Whether the run keeps its copy: `--bewaar`, or `--keep` through the shared table (AC-19). Both names of a value flag
 * throw (AC-35).
 * @param {readonly string[]} args
 */
export function keepsCopy(args) {
  return dutchFlags('check-new-resource.mjs', args, ['checkNewResourceFlags']).includes('--bewaar');
}

if (import.meta.main) {
  // `--deel` (ADR 0076): every shard makes its own copy with the generator, and runs its part of the checks.
  const argv = dutchArgs(process.argv.slice(2));
  const choice = partFromArgs(argv, 'check-new-resource.mjs');
  if (choice !== null && choice.part === null) {
    console.error(
      `✗ check:new-resource: unknown shard ${choice.name}; pick ${PARTS.join(', ').replace(/, (?=[^,]*$)/, ' or ')}`,
    );
    process.exit(1);
  }
  const shard = choice === null ? null : part(choice.name, STARTER_CHECKS);
  process.exitCode = await runTrial(process.cwd(), shard?.scripts ?? STARTER_CHECKS, {
    keep: keepsCopy(argv),
    generate,
    name: choice === null ? 'check:new-resource' : `check:new-resource (${choice.name})`,
    subject: NAME,
    ...(choice === null || shard === null ? {} : { part: choice.name, args: shard.args }),
  });
}
