import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// The two workflows of the learning loop with evidence (ADR 0078, spec leerlus-bewijs AC-3 and AC-7): minimal
// permissions, no token near the PR code, nothing that closes, reopens or edits issues, and no event text in a shell
// line.
const CHECK = readFileSync('.github/workflows/leerpunt.yml', 'utf8');
const BEWIJS = readFileSync('.github/workflows/leerpunt-bewijs.yml', 'utf8');

/** The block under a key at a given indentation, up to the next line with that or less indentation. */
function blok(tekst: string, sleutel: string, inspring: number): string {
  const regels = tekst.split('\n');
  const start = regels.findIndex((r) => r === `${' '.repeat(inspring)}${sleutel}:`);
  if (start === -1) return '';
  const rest = regels.slice(start + 1);
  const einde = rest.findIndex((r) => r.trim() !== '' && r.length - r.trimStart().length <= inspring);
  return (einde === -1 ? rest : rest.slice(0, einde)).join('\n');
}

const rechten = (tekst: string) =>
  blok(tekst, 'permissions', 0)
    .split('\n')
    .map((r) => r.trim())
    .filter((r) => r !== '');

/** The steps of the only job, each as a text block. */
function stappen(tekst: string): string[] {
  return tekst.split(/\n(?= {6}- )/).slice(1);
}
const stap = (tekst: string, naam: string) => stappen(tekst).find((s) => s.includes(`name: ${naam}\n`)) ?? '';

describe('leerlus-bewijs/AC-7 permissions', () => {
  test('leerlus-bewijs/AC-7: issue-check: issues write, plus pull-requests read for closedByPullRequestsReferences', () => {
    expect(rechten(CHECK)).toEqual(['issues: write', 'pull-requests: read']);
  });

  test('leerlus-bewijs/AC-7: evidence job: read only', () => {
    expect(rechten(BEWIJS)).toEqual(['contents: read', 'pull-requests: read', 'issues: read']);
  });

  test.each([
    ['leerpunt.yml', CHECK],
    ['leerpunt-bewijs.yml', BEWIJS],
  ])('leerlus-bewijs/AC-7: %s: no permissions per job', (_naam, tekst) => {
    expectAbsent(tekst, /^ +permissions:/m, {
      recognizes: ['    permissions:', '  permissions:'],
      allows: ['permissions:'],
    });
  });

  test('leerlus-bewijs/AC-7: triggers', () => {
    expect(CHECK).toMatch(/issues:\n\s+types: \[opened, edited, labeled, reopened, closed\]/);
    expect(CHECK).toMatch(/issue_comment:\n\s+types: \[created\]/);
    expect(BEWIJS).toMatch(/pull_request:\n\s+types: \[opened, synchronize, reopened, edited\]/);
    expectAbsent(BEWIJS, /^ *pull_request_target:/m, {
      recognizes: ['  pull_request_target:', 'pull_request_target:'],
      allows: ['# not `pull_request_target`'],
    });
  });
});

describe('leerlus-bewijs/AC-7 nothing closes, reopens or edits', () => {
  const script = readFileSync('scripts/kit/leerpunt-check.mjs', 'utf8');

  test('leerlus-bewijs/AC-7: the issue-check sets only labels and one comment', () => {
    expectAbsent(script, /\bstate['"]?\s*:/, { recognizes: ['state: ', "'state':", 'state:'], allows: ['statement:'] });
    expectAbsent(script, /method: '(PUT|PATCH)', body: \{ (title|state|labels)/, {
      recognizes: ["method: 'PATCH', body: { state", "method: 'PUT', body: { labels", "method: 'PATCH', body: { title"],
    });
    const schrijf = [...script.matchAll(/api\(\s*(`[^`]*`|'[^']*'),\s*\{\s*method: '(POST|PATCH|PUT|DELETE)'/g)].map(
      (m) => `${m[2] ?? ''} ${m[1] ?? ''}`,
    );
    expect(schrijf).toEqual([
      "POST 'graphql'",
      'POST `${issue}/labels`',
      'DELETE `${issue}/labels/${encodeURIComponent(stap.label)}`',
      'POST `${issue}/comments`',
      "PATCH `repos/${repo}/issues/comments/${String(veld(bestaand, 'id'))}`",
    ]);
    expectAbsent(CHECK, /gh issue (close|reopen|edit)/, {
      recognizes: ['gh issue close 9', 'gh issue reopen', 'gh issue edit'],
    });
  });
});

describe('leerlus-bewijs/AC-3 and AC-7 no token near the PR code', () => {
  test('leerlus-bewijs/AC-3: no env at workflow or job level', () => {
    for (const tekst of [BEWIJS, CHECK])
      expectAbsent(tekst, /^( {4})?env:/m, { recognizes: ['env:', '    env:'], allows: ['        env:'] });
  });

  test('leerlus-bewijs/AC-3: only the step voorbereiden has a token', () => {
    const metToken = stappen(BEWIJS).filter((s) => /TOKEN|secrets\./.test(s));
    expect(metToken).toHaveLength(1);
    expect(metToken[0]).toContain('name: voorbereiden\n');
    for (const naam of ['plan', 'basis', 'install', 'draai']) expect(stap(BEWIJS, naam)).not.toBe('');
  });

  test.each([
    ['leerpunt.yml', CHECK],
    ['leerpunt-bewijs.yml', BEWIJS],
  ])('leerlus-bewijs/AC-3: %s: checkout without a token and with persist-credentials false', (_naam, tekst) => {
    const checkouts = stappen(tekst).filter((s) => s.includes('actions/checkout@'));
    expect(checkouts.length).toBeGreaterThan(0);
    for (const s of checkouts) {
      expect(s).toContain('persist-credentials: false');
      expectAbsent(s, /token:/, { recognizes: ['token:', '          token: ${{ secrets.X }}'] });
    }
  });

  test('leerlus-bewijs/AC-3: install from its own lockfile without scripts', () => {
    const install = stap(BEWIJS, 'install');
    expect(install.match(/pnpm install --frozen-lockfile --ignore-scripts/g)).toHaveLength(2);
    expect(install).toContain('cd head');
    expect(install).toContain('cd "$RUNNER_TEMP/basis"');
  });

  test('leerlus-bewijs/AC-3: the script comes from the base', () => {
    expect(BEWIJS).toContain('ref: ${{ github.event.pull_request.base.sha }}\n          path: kit');
    for (const s of stappen(BEWIJS).filter((x) => x.includes('run: node')))
      expect(s).toContain('node kit/scripts/kit/');
  });
});

describe('leerlus-bewijs/AC-3 cage before the evidence runs', () => {
  // The test setup refuses in CI without a cage (ADR 0088); without this step every evidence run fails (PR #742).
  test('leerlus-bewijs/AC-3: step kooi installs bubblewrap, checks with the trial of the base and comes before draai', () => {
    const kooi = stap(BEWIJS, 'kooi');
    expect(kooi).toContain("if: steps.basis.outputs.runs == 'true'");
    expect(kooi).toContain('sudo apt-get install -y -q bubblewrap');
    expect(kooi).toContain('sudo apparmor_parser -r /etc/apparmor.d/bwrap');
    expect(kooi).toContain('node kit/scripts/kit/kooi.mjs --proef');
    const namen = stappen(BEWIJS).map((s) => /name: (\S+)\n/.exec(s)?.[1] ?? '');
    expect(namen.indexOf('kooi')).toBeGreaterThan(namen.indexOf('install'));
    expect(namen.indexOf('kooi')).toBeLessThan(namen.indexOf('draai'));
  });
});

describe('leerlus-bewijs/AC-7 no event text in a shell line', () => {
  test.each([
    ['leerpunt.yml', CHECK],
    ['leerpunt-bewijs.yml', BEWIJS],
  ])('leerlus-bewijs/AC-7: %s', (_naam, tekst) => {
    const shell = stappen(tekst)
      .map((s) => s.split(/\n {8}run: /)[1] ?? '')
      .filter((r) => r !== '');
    expect(shell.length).toBeGreaterThan(0);
    for (const regel of shell)
      expectAbsent(regel, /\$\{\{/, {
        recognizes: ['${{ github.event.issue.body }}', 'echo "${{ x }}"'],
        allows: ['"$RUNNER_TEMP"'],
      });
  });
});

describe('leerlus-bewijs/AC-1 the build PR without a script on the base', () => {
  test('leerlus-bewijs/AC-1: without a script on the base the job succeeds with a notice; otherwise every step runs', () => {
    const kit = stap(BEWIJS, 'kit');
    expect(kit).toContain('if [ -f kit/scripts/kit/leerpunt-bewijs.mjs ]');
    for (const naam of ['voorbereiden', 'plan', 'basis'])
      expect(stap(BEWIJS, naam)).toContain("if: steps.kit.outputs.aanwezig == 'true'");
    for (const naam of ['install', 'draai']) expect(stap(BEWIJS, naam)).toContain("steps.basis.outputs.runs == 'true'");
  });
});
