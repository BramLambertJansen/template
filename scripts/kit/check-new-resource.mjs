// check:new-resource (ADR 0047 point 9, ADR 0073, ADR 0133): code from `pnpm new:resource` passes the fast checks of the
// starter. One temporary copy that is the assembled starter (draaiProef in draai-proef.mjs): both phases of the generator
// with a fixed name and the gate changes as the main session makes them with Edit, then the fast checks once.
// A next generator joins here, without its own job (ADR 0073 point 4). Takes minutes: own job in CI, not in gate:fast.
// The database and browser checks are left out on purpose: check-policies fails until the tester writes the pgTAP tests.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { conceptOf, dutchFlags, escape } from '../../rails/hooks/lib/bilingual.mjs';
import { DELEN, deel, deelUitArgs } from './gate-fast.mjs';
import { pasToe, plan, schrijf } from './new-resource.mjs';
import { draaiProef } from './draai-proef.mjs';
import { start } from './proef-kopie.mjs';

// With a hyphen, so the derivation of table, camel and PascalCase names goes through the checks too.
const NAAM = 'time-entries';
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
const ROLLEN = ['user', 'admin'];

/** @param {string} cwd @param {string} commando @param {readonly string[]} args */
async function draai(cwd, commando, args) {
  if ((await start(cwd, commando, args)) !== 0) throw new Error(`${commando} ${args.join(' ')} faalde`);
}

// The proposed status in Dutch or English (spec english-conversion-expand/AC-8); the written status stays Dutch (D2).
const VOORSTEL = new RegExp(
  `^status: (?:${conceptOf('specStatus')
    .pairs.filter(([dutch]) => dutch === 'voorstel')
    .flat()
    .map(escape)
    .join('|')})\\b`,
  'm',
);

/**
 * The spec skeleton as the owner approves it: a status line `voorstel` or `proposed` becomes `status: goedgekeurd`, and
 * OV-1 goes to besloten (otherwise check-docs refuses the approved spec).
 * @param {string} text @returns {string}
 */
export function approveSkeleton(text) {
  return text.replace(VOORSTEL, 'status: goedgekeurd').replace('**OV-1 ⚠ open**', '**OV-1 ✅ besloten**');
}

/** @param {string} root */
export async function genereer(root) {
  // Phase 1 through the command line: the spec skeleton. The architect sets it to status goedgekeurd, the owner merge is
  // the decision; here the check does it.
  await draai(root, 'node', ['scripts/kit/new-resource.mjs', NAAM]);
  const spec = path.join(root, 'docs/specs', `${NAAM}.md`);
  // OV-1 goes to besloten too, as the owner does after answering (otherwise check-docs refuses the approved spec).
  writeFileSync(spec, approveSkeleton(readFileSync(spec, 'utf8')));
  await draai(root, 'node', ['scripts/kit/new-resource.mjs', NAAM, '--rollen', ROLLEN.join(','), '--dry-run']);
  // Phase 2 with the plan itself, so the check can apply the printed gate changes.
  const p = await plan(root, NAAM, { rollen: ROLLEN });
  await schrijf(root, p);
  for (const wijziging of p.gates) {
    const pad = path.join(root, wijziging.pad);
    writeFileSync(pad, pasToe(readFileSync(pad, 'utf8'), wijziging));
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
  const keuze = deelUitArgs(argv, 'check-new-resource.mjs');
  if (keuze !== null && keuze.deel === null) {
    console.error(
      `✗ check:new-resource: unknown shard ${keuze.naam}; pick ${DELEN.join(', ').replace(/, (?=[^,]*$)/, ' or ')}`,
    );
    process.exit(1);
  }
  const part = keuze === null ? null : deel(keuze.naam, STARTER_CHECKS);
  process.exitCode = await draaiProef(process.cwd(), part?.scripts ?? STARTER_CHECKS, {
    bewaar: keepsCopy(argv),
    genereer,
    naam: keuze === null ? 'check:new-resource' : `check:new-resource (${keuze.naam})`,
    onderwerp: NAAM,
    ...(keuze === null || part === null ? {} : { deel: keuze.naam, args: part.args }),
  });
}
