import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

// check-docs rule 12 (lesson #393): under "Hoe (geen norm)" in `.claude/rules/*.md` there is no norm word. A norm
// belongs with an R-id in the rulebook (R-DOC-03); under a heading that calls itself non-binding, no check sees it.

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-hoe-'));
  for (const [file, content] of Object.entries({ 'package.json': '{}', ...files })) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function hoeNorm(rules: string, file = '.claude/rules/api.md'): Promise<string[]> {
  const violations = await docsViolations(repo({ [file]: rules }));
  return violations.filter(({ key }) => key.includes(':hoe-norm:')).map(({ key }) => key);
}

const regel = (hoe: string, na = '## Besloten, nog niet gebouwd\n\n- Moet nog: x.\n') =>
  `# Regels\n\n- Altijd \`x\`; nooit \`y\`; alleen via \`z\`.\n\nHoe (geen norm):\n\n${hoe}\n\n${na}`;

describe('positive control: every norm word under "Hoe (geen norm)" stands out', () => {
  // The table proves that the recognition is broad enough (lesson from #402): every inflection and capital, Dutch and
  // English.
  test.each([
    ['nooit', '- Roep `x` nooit aan.'],
    ['nooit', '- Nooit `x` aanroepen.'],
    ['alleen', '- Alleen via `src/api/app.ts`.'],
    ['moet', '- De handler moet dun zijn.'],
    ['moeten', '- Handlers moeten dun zijn.'],
    ['verboden', '- `cors()` is verboden.'],
    ['verplicht', '- Een racetest is verplicht.'],
    ['verplichte', '- De verplichte racetest.'],
    ['must', '- Handlers must be thin.'],
    ['never', '- Never call `x`.'],
    ['only', '- Only via `src/api/app.ts`.'],
    ['forbidden', '- `cors()` is forbidden.'],
    ['uitsluitend', '- Uitsluitend via `x`.'],
    ['altijd', '- Altijd via `x`.'],
    ['always', '- Always via `x`.'],
    ['should', '- Handlers should be thin.'],
    ['shall', '- Handlers shall be thin.'],
    ['mag-niet', '- Een handler mag niet zelf zoeken.'],
    ['mogen-niet', '- Handlers mogen  niet zelf zoeken.'],
    ['verplichten', '- De verplichten.'],
    ['mandatory', '- A race test is mandatory.'],
  ])('%s in "%s"', async (woord, zin) => {
    expect(await hoeNorm(regel(zin))).toStrictEqual([`docs:.claude/rules/api.md:hoe-norm:${woord}`]);
  });

  test('in every file under .claude/rules/, also with a second "Hoe" section', async () => {
    const tekst = `${regel('- Rate limit standaard.')}\nHoe (geen norm):\n\n- Nooit zonder test.\n`;

    expect(await hoeNorm(tekst, '.claude/rules/web.md')).toStrictEqual(['docs:.claude/rules/web.md:hoe-norm:nooit']);
  });

  test.each([
    ['without a colon', 'Hoe (geen norm)'],
    ['as a Markdown heading', '### Hoe (geen norm)'],
    ['bold', '**Hoe (geen norm):**'],
  ])('the heading %s', async (_naam, kop) => {
    const tekst = `# Regels\n\n${kop}\n\n- Nooit \`x\`.\n`;

    expect(await hoeNorm(tekst)).toStrictEqual(['docs:.claude/rules/api.md:hoe-norm:nooit']);
  });

  test('text on the line of the heading itself', async () => {
    expect(await hoeNorm('# Regels\n\nHoe (geen norm): alleen via `x`.\n')).toStrictEqual([
      'docs:.claude/rules/api.md:hoe-norm:alleen',
    ]);
  });

  test('a # in a code block does not close the section', async () => {
    expect(await hoeNorm(regel('```bash\n# commentaar\n```\n\n- Nooit `x`.'))).toStrictEqual([
      'docs:.claude/rules/api.md:hoe-norm:nooit',
    ]);
  });

  test('a phrase across a line break, not across a blank line', async () => {
    expect(await hoeNorm(regel('- De handler mag\n  niet zelf zoeken.'))).toStrictEqual([
      'docs:.claude/rules/api.md:hoe-norm:mag-niet',
    ]);
    expect(await hoeNorm(regel('- De handler mag.\n\nniet-gerelateerd.'))).toStrictEqual([]);
  });

  test('a ~~~ block with a ``` line in it closes at ~~~', async () => {
    expect(await hoeNorm(regel('~~~markdown\n```\n~~~\n\n- Nooit zelf zoeken.'))).toStrictEqual([
      'docs:.claude/rules/api.md:hoe-norm:nooit',
    ]);
  });

  test('the report names file, line and word, and points to an R-id', async () => {
    const violations = await docsViolations(repo({ '.claude/rules/api.md': regel('- Racetest.\n- Moet dun.') }));
    const melding = violations.find(({ key }) => key.includes(':hoe-norm:'))?.message ?? '';

    expect(melding).toMatch(/^\.claude\/rules\/api\.md:8: "Moet"/);
    expect(melding).toContain('R-id');
  });
});

describe('allowed: outside the section or not a whole word', () => {
  test.each([
    ['a norm word in the rules above "Hoe"', regel('- Rate limit standaard GET `lezen`.')],
    ['a norm word after the next ## heading', regel('- Racetest: precies één slaagt.')],
    ['a part of a word', regel('- Een alleenstaande handler; nooitgedacht; mustard; onlyness.')],
    ['a norm word in a code span', regel('- Draai `pnpm test --only x` of `git log --never`.')],
    ['a double-backtick code span with a backtick in it', regel('- Draai ``pnpm test --only `x` `` lokaal.')],
    ['a norm word in a code block', regel('```bash\npnpm test --only x # moet\n```')],
    ['a descriptive word', regel('- De check eist een test en dient als vangnet; Vitest vereist dat.')],
    ['a section without "Hoe (geen norm)"', '# Regels\n\n- Nooit `x`.\n\n## Besloten\n\n- Alleen y.\n'],
  ])('%s', async (_naam, tekst) => {
    expect(await hoeNorm(tekst)).toStrictEqual([]);
  });

  test('outside .claude/rules/ the heading does not count', async () => {
    expect(await hoeNorm(regel('- Nooit `x`.'), 'docs/notities.md')).toStrictEqual([]);
  });
});

test('the real .claude/rules/* have no norm word under "Hoe (geen norm)"', async () => {
  const violations = await docsViolations(path.resolve(import.meta.dirname, '../..'));

  expect(violations.filter(({ key }) => key.includes(':hoe-norm:'))).toStrictEqual([]);
});
