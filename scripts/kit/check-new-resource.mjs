// check:new-resource (ADR 0047 point 9, ADR 0073, ADR 0133): code from `pnpm new:resource` passes the fast checks of the
// starter. One temporary copy that is the assembled starter (draaiProef in run-trial.mjs): both phases of the generator
// with a fixed name and the gate changes as the main session makes them with Edit, then the fast checks once.
// A next generator joins here, without its own job (ADR 0073 point 4). Takes minutes: own job in CI, not in gate:fast.
// The database and browser checks are left out on purpose: check-policies fails until the tester writes the pgTAP tests.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { knownFlags } from './flags.mjs';
import { PARTS, part, partFromArgs } from './gate-fast.mjs';
import { applyIt, plan, write } from './new-resource.mjs';
import { runTrial } from './run-trial.mjs';
import { start } from './trial-copy-core.mjs';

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
  'check:catalog',
  'check:migrations',
  'check:layers',
];
const ROLES = ['user', 'admin'];

/** @param {string} cwd @param {string} command @param {readonly string[]} args */
async function run(cwd, command, args) {
  if ((await start(cwd, command, args)) !== 0) throw new Error(`${command} ${args.join(' ')} failed`);
}

/**
 * The spec skeleton as the owner approves it: the status line `proposed` becomes `status: approved`, and
 * OV-1 goes to decided, as the owner does after answering.
 * @param {string} text @returns {string}
 */
export function approveSkeleton(text) {
  return text.replace(/^status: proposed\b/m, 'status: approved').replace('**OV-1 ⚠ open**', '**OV-1 ✅ decided**');
}

/** @param {string} root */
export async function generate(root) {
  // Phase 1 through the command line: the spec skeleton. The architect sets it to status approved, the owner merge is
  // the decision; here the check does it.
  await run(root, 'node', ['scripts/kit/new-resource.mjs', NAME]);
  const spec = path.join(root, 'docs/specs', `${NAME}.md`);
  writeFileSync(spec, approveSkeleton(readFileSync(spec, 'utf8')));
  await run(root, 'node', ['scripts/kit/new-resource.mjs', NAME, '--roles', ROLES.join(','), '--dry-run']);
  // Phase 2 with the plan itself, so the check can apply the printed gate changes.
  const p = await plan(root, NAME, { roles: ROLES });
  await write(root, p);
  for (const change of p.gates) {
    const filePath = path.join(root, change.filePath);
    writeFileSync(filePath, applyIt(readFileSync(filePath, 'utf8'), change));
  }
}

const FLAGS = ['--shard', '--keep'];

/** The checked arguments; an unknown flag stops with exit code 1. @param {readonly string[]} args @returns {string[]} */
function checkedArgs(args) {
  try {
    return knownFlags('check-new-resource.mjs', args, FLAGS);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

/** Whether the run keeps its copy: `--keep`. @param {readonly string[]} args */
export function keepsCopy(args) {
  return args.includes('--keep');
}

if (import.meta.main) {
  // `--shard` (ADR 0076): every shard makes its own copy with the generator, and runs its part of the checks.
  const argv = checkedArgs(process.argv.slice(2));
  const choice = partFromArgs(argv);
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
