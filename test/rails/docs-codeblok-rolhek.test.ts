import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { HEK, sluitHek } from '../../scripts/kit/markdown.mjs';

// Spec cloud-netwerkvorm/AC-17 (follow-up to the review of #890, B-3): a corpus test on the code blocks in `docs/**`
// and `.claude/skills/**`. A code block line that reads as a command (as in spec agent-recepten: starts with `git `,
// `gh `, `pnpm ` or `node `; no `*`, `…` or `...`; no line broken with `\`; `<…>` becomes `1`) passes the role
// gate for the main session. A block for the owner's terminal sits directly below the line
// `<!-- terminal: eigenaar -->`.

const ROOT = path.resolve(import.meta.dirname, '../..');
const MARKERING = '<!-- terminal: eigenaar -->';
const PROGRAMMA = /^(?:git|gh|pnpm|node) /;
const AFGEKORT = /[*…]|\.\.\./;

function kind(waarde: unknown, sleutel: string): unknown {
  if (typeof waarde !== 'object' || waarde === null) return undefined;
  return Object.entries(waarde).find(([naam]) => naam === sleutel)?.[1];
}

function netwerkvormen(): string[] {
  const settings: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8'));
  const lijst = kind(kind(settings, 'sandbox'), 'excludedCommands');
  return Array.isArray(lijst) ? lijst.filter((regel): regel is string => typeof regel === 'string') : [];
}

const ctx = {
  root: '/repo',
  cwd: '/repo',
  // In an app also `.claude/gates.app.json`, like the real role gate (spec agent-recepten,
  // "3. The check: `docs:recept-rolhek`" point 5).
  config: loadConfig(
    readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'),
    existsSync(path.join(ROOT, '.claude/gates.app.json'))
      ? readFileSync(path.join(ROOT, '.claude/gates.app.json'), 'utf8')
      : null,
  ),
  read: () => null,
  committed: () => false,
  isDir: () => false,
  branch: 'feat/x',
  netwerkvormen: netwerkvormen(),
  mergeTrusted: true,
  kitTrusted: true,
  runnerTrusted: true,
};

interface Regel {
  readonly regel: number;
  readonly commando: string;
}

/** The command lines from code blocks, except from a block directly below the marker. */
function blokCommandos(tekst: string): Regel[] {
  const gevonden: Regel[] = [];
  let open: string | null = null;
  let eigenaar = false;
  let vorige = '';
  tekst.split('\n').forEach((ruw, index) => {
    if (open === null) {
      open = HEK.exec(ruw)?.[1] ?? null;
      if (open !== null) eigenaar = vorige === MARKERING;
      if (ruw.trim() !== '') vorige = ruw.trim();
      return;
    }
    if (sluitHek(ruw, open)) {
      open = null;
      vorige = '';
      return;
    }
    const commando = ruw.trim();
    if (eigenaar || !PROGRAMMA.test(commando) || AFGEKORT.test(commando) || commando.endsWith('\\')) return;
    gevonden.push({ regel: index + 1, commando });
  });
  return gevonden;
}

/** The refusals of the role gate, as `<bestand>:<regel>: <commando> → <reden>`. */
function meldingen(bestand: string, tekst: string): string[] {
  return blokCommandos(tekst).flatMap(({ regel, commando }) => {
    const ingevuld = commando.replace(/<[^>]+>/g, '1');
    const reden = decide({ tool_name: 'Bash', tool_input: { command: ingevuld } }, ctx).deny[0];
    return reden === undefined ? [] : [`${bestand}:${String(regel)}: ${commando} → ${reden}`];
  });
}

const corpus = execFileSync('git', ['ls-files', '--', 'docs/**.md', '.claude/skills/**.md', '.claude/repo.md'], {
  cwd: ROOT,
  encoding: 'utf8',
})
  .split('\n')
  .filter((bestand) => bestand !== '');

describe('cloud-netwerkvorm/AC-17 corpus test: code blocks in docs/** and .claude/skills/** against the role gate', () => {
  test('cloud-netwerkvorm/AC-17 the corpus is not empty and holds skills and docs', () => {
    expect(corpus.some((bestand) => bestand.startsWith('.claude/skills/'))).toBe(true);
    expect(corpus.some((bestand) => bestand.startsWith('docs/operations/'))).toBe(true);
  });

  test('cloud-netwerkvorm/AC-17 no code block prescribes a form that the role gate refuses', () => {
    const fouten = corpus.flatMap((bestand) => meldingen(bestand, readFileSync(path.join(ROOT, bestand), 'utf8')));
    expect(fouten).toStrictEqual([]);
  });

  test('cloud-netwerkvorm/AC-17 the test catches a refused form, a comment and a pipe', () => {
    const tekst = [
      '```bash',
      'git push -u origin HEAD',
      'gh api user --jq .x    # explanation',
      'pnpm test:db | tail',
      '```',
    ].join('\n');
    expect(meldingen('x.md', tekst).map((melding) => melding.split(' → ')[0])).toStrictEqual([
      'x.md:2: git push -u origin HEAD',
      'x.md:3: gh api user --jq .x    # explanation',
      'x.md:4: pnpm test:db | tail',
    ]);
  });

  test('cloud-netwerkvorm/AC-17 a block directly below the marker does not count, the next block does', () => {
    const tekst = [
      MARKERING,
      '',
      '```bash',
      'git push -u origin HEAD',
      '```',
      '',
      '```bash',
      'git push -u origin HEAD',
      '```',
    ].join('\n');
    expect(meldingen('x.md', tekst).map((melding) => melding.split(' → ')[0])).toStrictEqual([
      'x.md:8: git push -u origin HEAD',
    ]);
  });

  test('cloud-netwerkvorm/AC-17 marker with text in between does not count; a ~~~ block below the marker does', () => {
    const tekst = [
      MARKERING,
      'Explanation.',
      '```bash',
      'git push -u origin HEAD',
      '```',
      MARKERING,
      '~~~bash',
      'git push -u origin HEAD',
      '~~~',
    ].join('\n');
    expect(meldingen('x.md', tekst).map((melding) => melding.split(' → ')[0])).toStrictEqual([
      'x.md:4: git push -u origin HEAD',
    ]);
  });

  test('cloud-netwerkvorm/AC-17 allowed forms and abbreviations give no report', () => {
    const tekst = ['```bash', 'git push origin HEAD', 'git commit -F <file>', 'gh pr …', 'git push \\', '```'].join(
      '\n',
    );
    expect(meldingen('x.md', tekst)).toStrictEqual([]);
  });
});
