import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { PADCORPUS, type Rij, type Uitkomst } from './rolhek-padcorpus.ts';

// Spec rolhek-vooraf AC-1 (ADR 0071): every path decision of the role gate on a Bash command is in one corpus
// (`rolhek-padcorpus.ts`). Beforehand: the check (`decide`, PreToolUse) still gives the recorded outcome. The check
// afterwards (from the withdrawn shrink plan) was withdrawn with the effect check (ADR 0091); the fields `achteraf`,
// `reden` and `alsVeranderd` of the corpus do not count here.
const config = loadConfig(readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));
const ROOT = '/repo';

function voorafCtx(rij: Rij) {
  const bestanden = rij.bestanden;
  const lijsten = rij.lijsten;
  const gevolgd = rij.gevolgd;
  return {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => bestanden[rel] ?? null,
    committed: (rel: string) => rij.gecommit?.includes(rel) ?? false,
    isDir: (rel: string) => rij.mappen?.includes(rel) ?? false,
    ...(lijsten === undefined ? {} : { files: (rel: string) => [...(lijsten[rel] ?? [])] }),
    // Like the test kit of rolhek-lezen: a Set with the passed paths that git tracks (the spec does not name the form).
    ...(gevolgd === undefined
      ? {}
      : {
          gevolgd: (paden: readonly string[]) =>
            new Set(paden.filter((pad) => gevolgd.includes(pad.replace(/^\/repo\//, '')))),
        }),
    branch: rij.branch ?? 'feat/x',
    ...(rij.onderhoud === true ? { onderhoud: true } : {}),
  };
}

function vooraf(rij: Rij): Uitkomst {
  const payload = {
    tool_name: 'Bash',
    tool_input: { command: rij.commando },
    ...(rij.rol === '' ? {} : { agent_type: rij.rol }),
  };
  const d = decide(payload, voorafCtx(rij));
  if (d.deny.length > 0) return 'deny';
  if (d.ask.length > 0) return 'ask';
  return d.context.length > 0 ? 'melding' : 'door';
}

const naam = (rij: Rij) => `${rij.rol || 'main session'}:${rij.commando.slice(0, 100)} (${rij.bron})`;

describe('rolhek-vooraf/AC-1: the corpus gives the recorded outcome beforehand', () => {
  test.each(PADCORPUS.map((rij) => [naam(rij), rij] as const))('%s', (_naam, rij) => {
    expect(vooraf(rij)).toBe(rij.uitkomst);
  });
});
