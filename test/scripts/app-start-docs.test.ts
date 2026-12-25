import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { STANDAARD_POORTEN } from '../../scripts/kit/nieuwe-app.mjs';

const document = readFileSync(new URL('../../docs/nieuwe-app.md', import.meta.url), 'utf8');
// CHANGED (english-conversion-docs/AC-24): the heading was '### 7.1 Poorten en `.env.local`'.
const portsSection = document.split('### 7.1 Ports and `.env.local`')[1]?.split('### 7.2')[0] ?? '';

// Since spec nieuwe-app-script (AC-15) the setup script does the port check and no longer a grep in the playbook: the
// playbook refers to `poorten`, and the script guards database, mail (two ports), API and web.
test('the port preflight checks database, mail, API and web before a second app starts', () => {
  // CHANGED (plan §9 candidate 14): the playbook follows the starter; the app does not hold the script.
  expect(portsSection).toContain('~/setup/nieuwe-app.mjs poorten');
  expect(Object.values(STANDAARD_POORTEN).toSorted((a, b) => a - b)).toStrictEqual([5173, 8787, 54322, 54324, 54325]);
});
