// Runs dependency-cruiser with .dependency-cruiser.mjs and returns the violations as stable keys.
// Used by the ratchet (scripts/kit/ratchet.mjs) and the fixtures (test/rails/depcruise.test.ts).
import { cruise } from 'dependency-cruiser';
import config from '../../.dependency-cruiser.mjs';

/** @param {string} baseDir */
export async function dependencyViolations(baseDir) {
  const { output } = await cruise(['src'], {
    ...config.options,
    baseDir,
    ruleSet: { forbidden: config.forbidden },
    validate: true,
  });
  if (typeof output === 'string') throw new Error('dependency-cruiser gaf geen resultaatobject');
  const comments = new Map(config.forbidden.map((rule) => [rule.name, rule.comment]));
  return output.summary.violations.map((violation) => ({
    key: `${violation.rule.name} ${violation.from} → ${violation.to}`,
    rule: violation.rule.name,
    from: violation.from,
    message: comments.get(violation.rule.name) ?? violation.rule.name,
  }));
}

// Run on its own, this file would report nothing and exit with 0, while only the ratchet compares with
// .kit/baseline.json (lesson #752). So no silent green: point to the gate, as check-docs.mjs does.
if (import.meta.main) {
  console.error(
    '✗ depcruise draait alleen via de ratchet (vergelijking met .kit/baseline.json): gebruik `pnpm ratchet`.',
  );
  process.exitCode = 1;
}
