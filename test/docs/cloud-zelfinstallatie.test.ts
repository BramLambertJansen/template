import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { type AbsenceExamples, expectAbsent } from '../support/absence.ts';

// Spec cloud-zelfinstallatie, AC-7: the documentation of the cloud environment says what was measured (F1, F5) and names the
// environment file as the content of the field "Setup script".
const lees = (pad: string) => readFileSync(new URL(`../../${pad}`, import.meta.url), 'utf8');
const environment = lees('docs/ENVIRONMENT.md');
const readme = lees('README.md');
const setup = lees('scripts/cloud-setup.sh');

// The text of a ## section up to the next ## heading.
function sectie(tekst: string, kop: string): string {
  const deel = tekst.split(new RegExp(`^## ${kop}$`, 'm'))[1];
  if (deel === undefined) throw new Error(`section "## ${kop}" is missing`);
  return deel.split(/^## /m)[0] ?? '';
}

// `bash scripts/cloud-setup.sh` as text for the field; running it by hand in a session remains a valid repair.
const VELD_OUD = /bash scripts\/cloud-setup\.sh/;
const VELD_VOORBEELDEN: AbsenceExamples = {
  recognizes: ['bash scripts/cloud-setup.sh'],
  allows: ['scripts/cloud-omgeving.sh'],
};

describe('docs of the cloud environment (spec cloud-zelfinstallatie)', () => {
  test('cloud-zelfinstallatie/AC-7: Opzetten names scripts/cloud-omgeving.sh and one environment for all repos', () => {
    const opzetten = sectie(environment, 'Opzetten');

    expect(opzetten).toContain('scripts/cloud-omgeving.sh');
    // CHANGED (english-conversion-docs/AC-23): ENVIRONMENT.md is English; the opening sentence reads in English
    expect(opzetten).toMatch(/One environment for all repos from the template/);
    expectAbsent(opzetten, VELD_OUD, VELD_VOORBEELDEN);
  });

  test('cloud-zelfinstallatie/AC-7: the table "What the script does" names the three routes to PATH', () => {
    // CHANGED (english-conversion-docs/AC-23): the heading "Wat het script doet" became "What the script does"
    const tabel = sectie(environment, 'What the script does');

    expect(tabel).toContain('`~/.local/bin/node`');
    expect(tabel).toContain('`CLAUDE_ENV_FILE`');
    expect(tabel).toContain('`~/.bashrc`');
    expect(tabel).toContain('mise which');
  });

  test('cloud-zelfinstallatie/AC-7: no "Sandbox required but unavailable" anymore; the startup message from F5 instead', () => {
    const oud = /Sandbox required but unavailable/i;
    const voorbeelden: AbsenceExamples = { recognizes: ['Sandbox required but unavailable'] };

    expectAbsent(environment, oud, voorbeelden);
    expectAbsent(setup, oud, voorbeelden);
    expect(environment).toContain(
      "sandbox.failIfUnavailable is set, but this session runs in Anthropic's cloud container, which has no command sandbox",
    );
  });

  test('cloud-zelfinstallatie/AC-7: Problemen names exit 127 with the cause: the script starts in the directory above the clone', () => {
    const problemen = sectie(environment, 'Problemen');

    expect(problemen).toContain('exit 127');
    expect(problemen).toContain('No such file or directory');
    // CHANGED (english-conversion-docs/AC-23): "map boven de clone" became "directory above the clone"
    expect(problemen).toMatch(/directory above the clone/);
  });

  test('cloud-zelfinstallatie/AC-7: README (Cloud) and the header comment of scripts/cloud-setup.sh say the same', () => {
    const cloud = sectie(readme, 'Cloud');
    const kop = setup.split(/^set -euo pipefail$/m)[0] ?? '';

    expect(cloud).toContain('scripts/cloud-omgeving.sh');
    // CHANGED (english-conversion-docs/AC-24): README.md is English; the matcher was the Dutch form of this phrase.
    expect(cloud).toMatch(/[Oo]ne environment for all repos from the template/);
    expectAbsent(cloud, VELD_OUD, VELD_VOORBEELDEN);
    expect(kop).toContain('scripts/cloud-omgeving.sh');
    expect(kop).toContain('~/.local/bin');
  });

  // ADR 0110: without XDG_RUNTIME_DIR, pnpm 12 puts its store lock in /tmp, which the sandbox may not write.
  // pnpm-sandbox: one install path; the module sets XDG_RUNTIME_DIR (test/scripts/pnpm-installeer.test.ts), the script calls it.
  test('ADR 0110: cloud-setup.sh installs via scripts/kit/pnpm-installeer.mjs and no longer sets XDG_RUNTIME_DIR itself', () => {
    expect(setup).toMatch(/^\s*mise exec -- node scripts\/kit\/pnpm-installeer\.mjs --modus setup --cloud$/m);
    expectAbsent(setup, /^\s*(?:export\s+)?XDG_RUNTIME_DIR\b/m, {
      recognizes: ['XDG_RUNTIME_DIR="$(mktemp -d)"', 'export XDG_RUNTIME_DIR', 'export XDG_RUNTIME_DIR=/x'],
      allows: ['tmp="$(mktemp -d)"', '# on install pnpm 12 takes a store lock in $XDG_RUNTIME_DIR'],
    });
  });
});
