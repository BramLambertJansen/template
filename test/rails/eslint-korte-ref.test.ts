import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, test } from 'vitest';

// Rail rails/korte-ref (lesson #934, #927, #932): `origin/main` as a git argument resolves `refs/heads/origin/main`
// first, so a local branch can hide it. Use the full name `refs/remotes/origin/main`.
// Without type information: the rails are purely syntactic.
const eslint = new ESLint({
  cwd: process.cwd(),
  overrideConfig: [tseslint.configs.disableTypeChecked],
});

async function railsIn(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  const ruleIds = result?.messages.map((message) => message.ruleId ?? 'parse-error') ?? [];
  return ruleIds.filter((id) => id.startsWith('rails/') || id === 'parse-error');
}

const bestanden = ['scripts/kit/x.mjs', 'rails/hooks/lib/x.mjs'];

const fout = [
  "export const a = ['rev-parse', 'origin/main'];",
  "export const a = ['merge-base', \"origin/main\", 'HEAD'];",
  "export const a = 'origin/main^{commit}';",
  "export const a = `origin/main:${'x'}`;",
  "export const a = 'origin/main...HEAD';",
  "export const a = 'HEAD..origin/main';",
  "export const a = 'origin/main~1';",
  "export const a = '^origin/main';",
  "export const a = '--fork-point=origin/main';",
  "export const a = 'origin/main@{1}';",
  "export const a = `${'x'}..origin/main`;",
  "export const BASE = 'origin/main';",
];

const goed = [
  "export const a = 'refs/remotes/origin/main';",
  "export const a = 'refs/remotes/origin/main^{commit}';",
  "export const a = '+refs/heads/main:refs/remotes/origin/main';",
  "export const a = 'HEAD..refs/remotes/origin/main';",
  "export const a = 'no merge-base with origin/main; tests nothing';",
  'export const a = `haal ze binnen met \\`git merge origin/main\\``;',
  '// git rev-parse origin/main\nexport const a = 1;',
  "export const a = 'origin/mainline';",
];

describe('rails/korte-ref', () => {
  for (const file of bestanden) {
    describe(file, () => {
      test.each(fout)('reports %s', async (code) => {
        expect(await railsIn(file, code)).toEqual(['rails/korte-ref']);
      });

      test.each(goed)('stays silent on %s', async (code) => {
        expect(await railsIn(file, code)).toEqual([]);
      });
    });
  }

  describe('out of scope', () => {
    test.each(['src/api/x.ts', 'test/x.test.ts', 'scripts/x.mjs'])('stays silent in %s', async (file) => {
      expect(await railsIn(file, "export const a = 'origin/main';")).toEqual([]);
    });
  });

  test('verse-main.mjs is excepted (recognizes command text, no git argument)', async () => {
    expect(await railsIn('rails/hooks/lib/verse-main.mjs', "export const a = new Set(['origin/main']);")).toEqual([]);
  });

  test('the message names the full ref name refs/remotes/origin/main', async () => {
    const [result] = await eslint.lintText("export const a = 'origin/main';", { filePath: 'scripts/kit/x.mjs' });
    const melding = result?.messages.find((message) => message.ruleId === 'rails/korte-ref');
    expect(melding).toBeDefined();
    expect(melding?.message).toContain('refs/remotes/origin/main');
  });
});
