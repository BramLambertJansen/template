import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence';

// kooi/AC-7 (ADR 0072), the CI and docs part: the job gate:fast always installs bubblewrap and loads an AppArmor
// profile that gives only /usr/bin/bwrap a user namespace, before `pnpm gate:fast`; docs/ENVIRONMENT.md names
// bubblewrap as a requirement for gate:fast. The doctor part is in test/scripts/doctor.test.ts. Read statically, like
// test/rails/leerpunt-workflow.test.ts.
const ROOT = path.resolve(import.meta.dirname, '../..');
const CI = readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
const ENVIRONMENT = readFileSync(path.join(ROOT, 'docs/ENVIRONMENT.md'), 'utf8');
const INSTALL = 'sudo apt-get install -y -q bubblewrap';

/** The block of a job: from `  <id>:` up to the next job at the same indentation. */
function job(id: string): string {
  const begin = CI.indexOf(`\n  ${id}:\n`);
  expect(begin, `job ${id} in ci.yml`).toBeGreaterThan(-1);
  const rest = CI.slice(begin + 1);
  const volgende = rest.slice(1).search(/\n {2}[a-z][\w-]*:\n/);
  return volgende === -1 ? rest : rest.slice(0, volgende + 1);
}

/** The steps of a job, each from its `      - ` line; a comment before a step belongs to the step before it. */
function stappen(blok: string): string[] {
  return blok.split(/\n(?= {6}- )/).slice(1);
}

describe('kooi/AC-7: the cage in the job gate:fast', () => {
  const blok = job('gate-fast-part');
  const alle = stappen(blok);
  const kooi = alle.find((stap) => stap.includes(INSTALL)) ?? '';

  test('kooi/AC-7: gate-fast-part runs under the name gate:fast', () => {
    expect(blok).toMatch(/^ {4}name: gate:fast \(/m);
  });

  test('kooi/AC-7: one step installs bubblewrap, always (without if:)', () => {
    expect(kooi).toContain(INSTALL);
    expectAbsent(kooi, /^ {6}- if:|^ {8}if:/m, {
      recognizes: ["      - if: matrix.deel == 'checks'", "        if: github.event_name == 'push'"],
      allows: ['      - run: |', `          ${INSTALL}`],
    });
  });

  test('kooi/AC-7: the AppArmor profile gives only /usr/bin/bwrap a user namespace and is loaded', () => {
    expect(kooi).toContain('profile bwrap /usr/bin/bwrap flags=(unconfined)');
    expect(kooi).toContain('userns,');
    expect(kooi).toContain('sudo apparmor_parser -r /etc/apparmor.d/bwrap');
  });

  test('kooi/AC-7: the cage step comes before pnpm gate:fast', () => {
    const kooiIndex = alle.indexOf(kooi);
    const gateIndex = alle.findIndex((stap) => stap.includes('run: pnpm gate:fast'));
    expect(kooiIndex).toBeGreaterThan(-1);
    expect(gateIndex).toBeGreaterThan(kooiIndex);
  });
});

test('kooi/AC-7: docs/ENVIRONMENT.md names bubblewrap as a requirement for gate:fast', () => {
  const regels = ENVIRONMENT.split('\n').filter((regel) => regel.includes('bubblewrap') && regel.includes('gate:fast'));
  expect(regels.length).toBeGreaterThan(0);
});
