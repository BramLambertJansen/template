// TEMPORARY, spec kit-and-app-parts, test plan: shows that AC-43 can fail. Changes the text of the skip link in the
// shell; the half of CI that holds e2e/kit-shell.spec.ts (2/2) then has to be red: read its log. It never fails itself.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const file = 'src/core/web/ui/shell-frame.tsx';
const text = readFileSync(file, 'utf8');
const changed = text.replace('{uiTexts.skipToContent}', 'Elsewhere');
if (changed === text) throw new Error(`${file}: no skip link text`);
writeFileSync(file, changed);
const run = spawnSync('scripts/runner.sh', ['ui'], { stdio: 'inherit' });
console.log(`skip-link-proof: runner exit ${String(run.status)}`);
