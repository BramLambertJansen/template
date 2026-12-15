import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { afgeleid } from '../../rails/hooks/lib/padtabel.mjs';
import { docsKrimp, docsMeldingen } from '../../scripts/kit/check-docs.mjs';
import { definities, leesLijst, normMeldingen, normViolations } from '../../scripts/kit/normen.mjs';

// Spec krimp-op-normen (ADR 0067): every R-id that disappears from the rulebook is on docs/normen-vervallen.md.
const root = process.cwd();
const KOP = '# Dropped norms\n\nExplanation.\n';
const BOEK =
  '# Framework\n\n## 9. Docs\n\n- **R-DOC-01** A rule.\n- **R-DOC-02** Another rule.\n- **R-DOC-03a** With a letter.\n';
const zonder = (id: string) =>
  BOEK.split('\n')
    .filter((r) => !r.includes(`**${id}**`))
    .join('\n');
const lijst = (regels: string, pad = 'docs/framework.md') => `${KOP}\n## ${pad}\n\n${regels}`;

function toets(nu: { boek?: string | null; lijst?: string | null; oudeLijst?: string | null }) {
  return normViolations({
    boek: { oud: BOEK, nieuw: nu.boek === undefined ? BOEK : nu.boek },
    lijst: { oud: nu.oudeLijst === undefined ? KOP : nu.oudeLijst, nieuw: nu.lijst === undefined ? KOP : nu.lijst },
    bytes: { oud: {}, nieuw: {} },
  }).map(({ message }) => message);
}

describe('krimp-op-normen/AC-1: every disappeared R-id is on the list', () => {
  test('krimp-op-normen/AC-1 a dropped R-id without a line is red, also when the book grows', () => {
    const uit = toets({ boek: `${zonder('R-DOC-02')}\n${'x'.repeat(5000)}\n` });
    expect(uit.join('\n')).toContain('R-DOC-02 disappeared');
  });

  test.each([
    ['moved', '- R-DOC-02 → R-DOC-01\n'],
    ['dropped with a reason', '- R-DOC-02 → geschrapt: duplicate of the lint\n'],
  ])('krimp-op-normen/AC-1 %s: green', (_naam, regel) => {
    expect(toets({ boek: zonder('R-DOC-02'), lijst: lijst(regel) })).toStrictEqual([]);
  });

  test('krimp-op-normen/AC-1 a letter R-id counts as a definition', () => {
    expect(toets({ boek: zonder('R-DOC-03a') }).join('\n')).toContain('R-DOC-03a disappeared');
  });

  test.each([
    ['in a code block', '```\n- **R-DOC-09** X\n```\n'],
    ['in a tilde code block', '~~~\n- **R-DOC-09** X\n~~~\n'],
    ['in an HTML comment', '<!--\n- **R-DOC-09** X\n-->\n'],
  ])('krimp-op-normen/AC-1 a definition %s does not count', (_naam, blok) => {
    expect([...definities(`${BOEK}${blok}`).ids.keys()]).not.toContain('R-DOC-09');
    expect(toets({ boek: `${zonder('R-DOC-02')}${blok.replace('R-DOC-09', 'R-DOC-02')}` }).join('\n')).toContain(
      'R-DOC-02 disappeared',
    );
  });

  test.each([
    ['star as bullet', '* **R-DOC-07** X\n'],
    ['space inside the bold', '- ** R-DOC-07** X\n'],
    ['indented', '  - **R-DOC-07** X\n'],
    ['space before the closing bold', '- **R-DOC-07 ** X\n'],
    ['without a bullet', '**R-DOC-07** X\n'],
    ['numbered', '1. **R-DOC-07** X\n'],
  ])('krimp-op-normen/AC-1 a line that looks like a definition (%s): red', (_naam, regel) => {
    expect(toets({ boek: `${BOEK}${regel}` }).join('\n')).toContain('looks like a definition');
  });

  test('krimp-op-normen/AC-1 a duplicate definition and a continuation line: red', () => {
    expect(toets({ boek: `${BOEK}- **R-DOC-01** Again.\n` }).join('\n')).toContain('more than once');
    expect(toets({ boek: `${BOEK}- **R-DOC-04** X\n  continued\n` }).join('\n')).toContain('continuation line');
  });

  test('krimp-op-normen/AC-1 a comment inside the line leaves the definition standing', () => {
    expect([...definities('- **R-DOC-09** Rule <!-- note -->\n').ids.keys()]).toStrictEqual(['R-DOC-09']);
  });

  test('krimp-op-normen/AC-1 comments are read from left to right, not replaced away', () => {
    // `<!<!---->--` shows `<!--` as text; that opens no comment, so the next line stays visible.
    expect([...definities('<!<!---->--\n- **R-DOC-09** Rule\n').ids.keys()]).toStrictEqual(['R-DOC-09']);
    expect([...definities('<!-- a --> x <!-- b\n- **R-DOC-09** Rule\n-->\n').ids.keys()]).toStrictEqual([]);
  });

  test('krimp-op-normen/AC-1 a longer code fence does not close on a shorter fence', () => {
    const blok = '````\n```\n- **R-DOC-09** X\n````\n';
    expect([...definities(blok).ids.keys()]).not.toContain('R-DOC-09');
  });

  test('krimp-op-normen/AC-1 a fence with text after it does not close a code block', () => {
    const blok = '```markdown\n```example\n- **R-DOC-09** X\n```\n';
    expect([...definities(blok).ids.keys()]).not.toContain('R-DOC-09');
  });

  test('krimp-op-normen/AC-1 an indented code block directly under a definition is a continuation line', () => {
    expect(definities('- **R-DOC-04** X\n    ```\n    y\n    ```\n').fouten.join('\n')).toContain('continuation line');
  });

  test('krimp-op-normen/AC-1 rulebook removed: every R-id disappeared', () => {
    expect(toets({ boek: null }).filter((m) => m.includes('disappeared'))).toHaveLength(3);
  });

  test('krimp-op-normen/AC-1 an R-id that comes back elsewhere in the book has not disappeared', () => {
    const verplaatst = `${zonder('R-DOC-01')}\n## 10. Elsewhere\n\n- **R-DOC-01** A rule.\n`;
    expect(toets({ boek: verplaatst })).toStrictEqual([]);
  });
});

describe('krimp-op-normen/AC-2: targets on the list', () => {
  test.each([
    ['a reason of one word', '- R-DOC-02 → geschrapt: gone\n', 'three words'],
    ['everything → geschrapt: .', '- everything → geschrapt: .\n', 'three words'],
    ['a reason of only punctuation', '- R-DOC-02 → geschrapt: . . .\n', 'three words'],
    ['an unknown target', '- R-DOC-02 → R-DOC-99\n', 'R-DOC-99'],
    ['no R-id and no drop keyword', '- R-DOC-02 → elsewhere\n', 'no R-id'],
  ])('krimp-op-normen/AC-2 %s: red', (_naam, regel, genoemd) => {
    expect(toets({ boek: zonder('R-DOC-02'), lijst: lijst(regel) }).join('\n')).toContain(genoemd);
  });

  test('krimp-op-normen/AC-2 an R-id that still exists, or stands on the left twice: red', () => {
    expect(toets({ lijst: lijst('- R-DOC-01 → geschrapt: really no longer needed\n') }).join('\n')).toContain(
      'still defined',
    );
    const dubbel = lijst('- R-DOC-02 → R-DOC-01\n- R-DOC-02 → geschrapt: away with it anyway\n');
    expect(toets({ boek: zonder('R-DOC-02'), lijst: dubbel }).join('\n')).toContain('twice');
  });

  test('krimp-op-normen/AC-2 a chain of renumberings stays valid; a cycle does not', () => {
    const boek = zonder('R-DOC-02').replace('R-DOC-01', 'R-DOC-12');
    const keten = lijst('- R-DOC-02 → R-DOC-01\n- R-DOC-01 → R-DOC-12\n');
    expect(toets({ boek, lijst: keten })).toStrictEqual([]);
    const naarGeschrapt = lijst('- R-DOC-02 → R-DOC-05\n- R-DOC-05 → geschrapt: later proved redundant after all\n');
    expect(toets({ boek: zonder('R-DOC-02'), lijst: naarGeschrapt })).toStrictEqual([]);
    const kring = lijst('- R-DOC-02 → R-DOC-05\n- R-DOC-05 → R-DOC-02\n');
    expect(toets({ boek: zonder('R-DOC-02'), lijst: kring }).join('\n')).toContain('circular reference');
  });
});

describe('krimp-op-normen/AC-3: byte threshold with the list as the only place', () => {
  const krimp = (lijstTekst: string, oud = KOP) =>
    normViolations({
      boek: { oud: BOEK, nieuw: BOEK },
      lijst: { oud, nieuw: lijstTekst },
      bytes: { oud: { 'AGENTS.md': 8000 }, nieuw: { 'AGENTS.md': 5000 } },
    });

  test('krimp-op-normen/AC-3 without a new line red, with a new line under an existing heading green', () => {
    expect(krimp(KOP)).toHaveLength(1);
    const eerder = lijst('- old line → geschrapt: was already there before\n', 'AGENTS.md');
    expect(krimp(eerder, eerder)).toHaveLength(1);
    expect(krimp(`${eerder}- second line → R-DOC-01\n`, eerder)).toStrictEqual([]);
  });

  test('krimp-op-normen/AC-3 a line with an empty old entry does not count as inventory', () => {
    expect(krimp(lijst('-   → R-DOC-01\n', 'AGENTS.md')).length).toBeGreaterThan(0);
  });
});

describe('krimp-op-normen/AC-4: the form of the list, and it never shrinks', () => {
  test.each([
    ['a code block', `${KOP}\n## AGENTS.md\n\n\`\`\`\n- a → R-DOC-01\n\`\`\`\n`],
    ['an HTML comment', `${KOP}\n<!-- x -->\n`],
    ['an indented line', `${KOP}\n## AGENTS.md\n\n  - a → R-DOC-01\n`],
    ['other text after the explanation', `${KOP}\n## AGENTS.md\n\nJust some text.\n`],
    ['a list line in the explanation', `# Dropped norms\n\n- a → R-DOC-01\n`],
    ['an empty old entry', `${KOP}\n## AGENTS.md\n\n-   → R-DOC-01\n`],
  ])('krimp-op-normen/AC-4 %s: red', (_naam, tekst) => {
    expect(leesLijst(tekst).fouten.length).toBeGreaterThan(0);
  });

  test('krimp-op-normen/AC-4 a disappeared or changed line or heading: red', () => {
    const oud = lijst('- R-DOC-02 → geschrapt: duplicate of the lint\n');
    expect(toets({ boek: zonder('R-DOC-02'), oudeLijst: oud, lijst: KOP }).join('\n')).toContain('disappeared');
    const anders = lijst('- R-DOC-02 → geschrapt: duplicate of the typecheck\n');
    expect(toets({ boek: zonder('R-DOC-02'), oudeLijst: oud, lijst: anders }).join('\n')).toContain('changed');
  });

  test('krimp-op-normen/AC-4 docs/normen-vervallen.md exists, is valid and protected', () => {
    const tekst = readFileSync('docs/normen-vervallen.md', 'utf8');
    expect(leesLijst(tekst).fouten).toStrictEqual([]);
    // The lists come from the path table (ADR 0079): the path is in the derived gates and voorReview.
    const lijsten = afgeleid(JSON.parse(readFileSync('.claude/gates.json', 'utf8')));
    expect(lijsten.gates).toContain('docs/normen-vervallen.md');
    expect(lijsten.voorReview).toContain('docs/normen-vervallen.md');
    expect(readFileSync('.github/CODEOWNERS', 'utf8')).toMatch(/^\/docs\/normen-vervallen\.md\s/m);
  });
});

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
}

function repo(bestanden: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'krimp-op-normen-'));
  dirs.push(dir);
  for (const [pad, inhoud] of Object.entries(bestanden)) {
    mkdirSync(path.dirname(path.join(dir, pad)), { recursive: true });
    writeFileSync(path.join(dir, pad), inhoud);
  }
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'base');
  return dir;
}

describe('krimp-op-normen/AC-5: without a base red, locally and in CI', { timeout: 60_000 }, () => {
  // CHANGED (gate-basis/AC-5): without origin/main docs:normen:geen-basis is red locally too (`<wat>: no base: …`; AC text holds);
  // there is no "let op" message in docsMeldingen any more.
  test('krimp-op-normen/AC-5 without origin/main', async () => {
    const dir = repo({ 'docs/framework.md': BOEK });
    const ci = spawnSync(
      process.execPath,
      [
        '-e',
        `import('${path.join(root, 'scripts/kit/check-docs.mjs')}').then(async (m) => console.log(JSON.stringify(await m.docsKrimp('.'))))`,
      ],
      { cwd: dir, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: 'true' } },
    );
    expect(ci.stdout).toContain('docs:normen:geen-basis');
    expect(ci.stdout).toContain('no base: ');
    const vorig = process.env['GITHUB_ACTIONS'];
    process.env['GITHUB_ACTIONS'] = '';
    try {
      const lokaal = await docsKrimp(dir);
      expect(lokaal.map(({ key }) => key)).toStrictEqual(['docs:normen:geen-basis']);
      expect(lokaal[0]?.message).toContain('no base: ');
      expect((await docsMeldingen(dir)).join('\n')).not.toContain('geen merge-base');
      expect((await docsMeldingen(dir)).join('\n')).not.toContain('no base:');
    } finally {
      process.env['GITHUB_ACTIONS'] = vorig;
    }
  });

  test('krimp-op-normen/AC-5 without a base it does check the form of definitions and list', async () => {
    const dir = repo({
      'docs/framework.md': `${BOEK}- **R-DOC-01** Duplicate.\n`,
      'docs/normen-vervallen.md': `${KOP}<!-- x -->\n`,
    });
    const uit = (await docsKrimp(dir)).map(({ message }) => message).join('\n');
    expect(uit).toContain('more than once');
    expect(uit).toContain('HTML comment');
  });

  test('krimp-op-normen/AC-5 a disappeared R-id stays red after ratchet --update (never in the baseline)', () => {
    const dir = repo({
      'docs/framework.md': BOEK,
      'docs/normen-vervallen.md': KOP,
      'package.json': JSON.stringify({ scripts: {} }),
      'src/leeg.ts': 'export {};\n',
      '.kit/baseline.json': '{}\n',
    });
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    writeFileSync(path.join(dir, 'docs/framework.md'), zonder('R-DOC-02'));
    git(dir, 'commit', '-qam', 'drop');
    const ratchet = (...args: string[]) =>
      spawnSync(process.execPath, [path.join(root, 'scripts/kit/ratchet.mjs'), ...args], {
        cwd: dir,
        encoding: 'utf8',
      });
    expect(ratchet('--update').status).toBe(0);
    const r = ratchet();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('R-DOC-02');
  });

  test('krimp-op-normen/AC-5 against the merge base: a dropped R-id is red', async () => {
    const dir = repo({ 'docs/framework.md': BOEK, 'docs/normen-vervallen.md': KOP });
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    writeFileSync(path.join(dir, 'docs/framework.md'), zonder('R-DOC-02'));
    git(dir, 'commit', '-qam', 'drop');
    expect((await docsKrimp(dir)).map(({ message }) => message).join('\n')).toContain('R-DOC-02 disappeared');
  });
});

describe('krimp-op-normen/AC-6: notice on a changed definition and the reviewer checks it', () => {
  test('krimp-op-normen/AC-6 a changed definition line gives a notice, not a violation', () => {
    const uitgehold = BOEK.replace('A rule.', 'Something.');
    expect(normMeldingen({ oud: BOEK, nieuw: uitgehold }).join('\n')).toContain('R-DOC-01');
    expect(toets({ boek: uitgehold })).toStrictEqual([]);
    expect(normMeldingen({ oud: BOEK, nieuw: BOEK })).toStrictEqual([]);
  });
});
