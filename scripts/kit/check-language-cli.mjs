// `pnpm check:language` (spec english-conversion-tools, deel B; ADR 0116, criterion D1): counts the Dutch text units of
// every tracked file per directory at the merge-base and at HEAD, and names each directory whose count rose. Exit 1 when
// one rose, 0 otherwise; without a merge-base it names the base it needs and exits 2. The shadow runner in
// `pnpm ratchet` (check-language.mjs) reads only the changed files.
import { vergelijkingsbasis } from './basis.mjs';
import { perDirectory } from './check-language.mjs';

const root = process.cwd();
const { basis } = vergelijkingsbasis(root);
if (basis === null) {
  console.error('check:language: no base, run against origin/main');
  process.exitCode = 2;
} else {
  const before = perDirectory(root, { ref: basis, base: basis });
  const after = perDirectory(root, { ref: 'HEAD', base: basis });
  const rose = Object.keys(after)
    .filter((dir) => (after[dir] ?? 0) > (before[dir] ?? 0))
    .sort();
  for (const dir of rose)
    console.error(`${dir}: ${String(before[dir] ?? 0)} -> ${String(after[dir] ?? 0)} (Dutch units)`);
  const total = (/** @type {Record<string, number>} */ counts) => Object.values(counts).reduce((sum, n) => sum + n, 0);
  if (rose.length > 0) process.exitCode = 1;
  else
    console.info(
      `✓ check:language: no directory rose (${String(total(before))} Dutch units at the base, ${String(total(after))} at HEAD)`,
    );
}
