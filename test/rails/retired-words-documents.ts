// Probes of english-conversion-contract/AC-4 for the words of documents and of the instruction checks. Each probe puts
// one word in the place where its reader reads it and returns what the reader makes of it.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { lapsedAcs } from '../../rails/hooks/lib/ac-coverage.mjs';
import { BARE_NOT_APPLICABLE, templateValue } from '../../rails/hooks/lib/document-words.mjs';
import { acIds, decideTransition, documentInfo } from '../../rails/hooks/lib/document-state.mjs';
import { checkPathViolations, validCheck } from '../../scripts/kit/ac-check.mjs';
import { acTextViolations } from '../../scripts/kit/ac-text.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { recipeErrors } from '../../scripts/kit/check-shells.mjs';
import { factsCalls } from '../../scripts/kit/reading-path-facts.mjs';
import { recipeRoleGateViolations } from '../../scripts/kit/recipe-role-gate.mjs';
import { cardRows } from '../../scripts/kit/recipes.mjs';
import { specHeadingsViolations } from '../../scripts/kit/spec-headings.mjs';
import { fragmentError } from '../../scripts/kit/template-release.mjs';
import { withoutPromptViolations } from '../../scripts/kit/without-prompt.mjs';

export interface Probe {
  /** What the reader makes of the word in its place. */
  readonly read: (word: string) => unknown;
  /** The result for the English word, written by hand. */
  readonly expected: unknown;
}

const probe = (read: (word: string) => unknown, expected: unknown): Probe => ({ read, expected });

const SPEC = 'docs/template/specs/demo.md';
const ADR = 'docs/adr/0027-demo.md';
const spec = (status: string, body = ''): string => `---\nstatus: ${status}\nnamespace: demo\n---\n\n# Demo\n\n${body}`;
const adr = (status: string, body = 'Exact.', after = ''): string =>
  `# 0027 — Demo\n\nStatus: ${status}\n\n## Decision\n\n${body}\n${after}`;

const specStatus = (word: string): unknown => documentInfo(SPEC, spec(word))?.status ?? 'none';
const adrStatus = (word: string): unknown => documentInfo(ADR, adr(word))?.status ?? 'none';

/** Which `## ` headings the check misses in a full spec where one heading is replaced by `word`. */
const HEADINGS = [
  'Goal',
  'Roles and who sees what',
  'Data changes (with grants)',
  'Routes and error codes',
  'Integration',
  'Copy the shape of',
  'Reuse and UX',
  'Acceptance criteria',
  'Edge cases',
  'Also affects',
  'Out of scope',
  'Test plan',
  'Open questions',
];
function heading(english: string): Probe {
  const read = (word: string): unknown => {
    const body = HEADINGS.map((name) => `## ${name === english ? word : name}\n\nText.\n`).join('\n');
    return specHeadingsViolations({ file: SPEC, text: spec('proposed', body), old: null }).length;
  };
  return probe(read, 0);
}

const reasonless = (word: string): unknown => {
  const body = HEADINGS.map((name) => `## ${name}\n\n${name === 'Goal' ? word : 'Text.'}\n`).join('\n');
  const found = specHeadingsViolations({ file: SPEC, text: spec('proposed', body), old: null });
  return found.length > 0 && BARE_NOT_APPLICABLE.test(word);
};

function marker(word: string): unknown {
  const now = spec('approved', `- **demo/AC-1** — x. Test: \`test/x.test.ts\` ${word}\n`);
  const found = checkPathViolations(
    { file: SPEC, now, previous: null },
    { builtNow: new Set(['AC-1']), builtThen: new Set(), read: () => null },
  );
  if (found.length === 0) return 'skipped';
  return found.some(({ message }) => message.includes('still marked')) ? 'new' : 'checked';
}

const notBuilt = (word: string): unknown => acIds(`- **demo/AC-1** ${word} — x.\n`).marked.size;

const revised = (word: string): unknown => {
  const before = adr('accepted');
  const result = (after: string): string => decideTransition(ADR, before, adr('accepted', 'Other.', after)).result;
  return result(`\n${word} 2026-01-01: changed.\n`) !== result('');
};

const withdrawal = (word: string): unknown => {
  const text = `- **demo/AC-1** — ${word} 0027 — gone. Was: x.\n`;
  const read = (): string => adr('accepted');
  return lapsedAcs({ file: 'docs/specs/demo.md', text, own: new Set(['demo']) }, [ADR], read).size;
};

function tree(files: Record<string, string>): { files: string[]; read: (file: string) => string | null } {
  return { files: Object.keys(files), read: (file) => files[file] ?? null };
}
const AC_SPEC = spec('approved', '## Acceptance criteria\n\n- **demo/AC-1** — Only create.\n');
const acTest = (comment: string): string => `${comment}\ntest('demo/AC-1: x', () => {});\n`;
function acText(comment: string): number {
  const base = tree({ [SPEC]: AC_SPEC, 'test/x.test.ts': acTest('') });
  const now = tree({ [SPEC]: AC_SPEC, 'test/x.test.ts': acTest(comment) });
  return acTextViolations({ base, now, renamed: {} }).length;
}

function gitRepo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'retired-words-'));
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

const normHeading = async (word: string): Promise<unknown> => {
  const root = gitRepo({ 'package.json': '{}', '.claude/rules/api.md': `# R\n\n${word}:\n\n- Never do x.\n` });
  return (await docsViolations(root)).some(({ key }) => key.includes(':how-norm:'));
};

const recipe = (head: string, cloud: string): unknown =>
  cardRows(`| ${head} | Cloud |\n|---|---|---|\n| a | run | ${cloud} |\n`).map((row) => row.cloud);

const GATES = '.claude/gates.json';
const SETTINGS = '.claude/settings.json';
const refusal = (word: string): unknown => {
  const files = [GATES, SETTINGS, 'AGENTS.md'];
  const read = (file: string): string =>
    file === 'AGENTS.md' ? `# Doc\n\nThe gate ${word} \`git push origin main\` here.\n` : readFileSync(file, 'utf8');
  return recipeRoleGateViolations(files, read).length;
};

/** The number of claimed commands that `.claude/settings.json` does not allow. */
const claims = (sentence: string): number => {
  const read = (file: string): string => (file === SETTINGS ? '{}' : `# Doc\n\n${sentence}\n`);
  return withoutPromptViolations([SETTINGS, 'AGENTS.md'], read).length;
};

const shell = (word: string): unknown => {
  const root = gitRepo({ 'docs/golden-path.md': `# G\n\n## ${word}\n\nText.\n` });
  return recipeErrors(root).some((error) => error.includes('is missing'));
};

const fragment = (key: string, kind: string, under = ''): unknown =>
  fragmentError('demo.md', `---\n${key} ${kind}\n---\n\n- A change.\n${under}`) === null;

const facts = (line: string): unknown => factsCalls(`${line}: \`node scripts/kit/facts.mjs specs\`\n`).calls.length;

/** Keyed by `<concept>/<English word>`. */
export const DOCUMENT_PROBES: ReadonlyMap<string, Probe> = new Map<string, Probe>([
  ...['proposed', 'approved', 'withdrawn'].map((word) => [`specStatus/${word}`, probe(specStatus, word)] as const),
  ...['proposed', 'accepted', 'withdrawn'].map((word) => [`adrStatus/${word}`, probe(adrStatus, word)] as const),
  ['adrStatus/superseded by', probe((w) => adrStatus(`${w} 0001`), 'superseded by 0001')],
  ...HEADINGS.map((word) => [`specHeading/${word}`, heading(word)] as const),
  [
    'specFrontKey/template',
    probe((w) => templateValue(spec('proposed').replace('namespace: demo', `${w}: mini`)), 'mini'),
  ],
  ['testField/Test:', probe((w) => validCheck(`${w} \`test/x.test.ts\``), true)],
  ['pathMarker/(new)', probe(marker, 'new')],
  ['pathMarker/(example)', probe(marker, 'skipped')],
  ['pathMarker/(withdrawn)', probe(marker, 'skipped')],
  ['pathMarker/(not yet built)', probe(notBuilt, 1)],
  ['notApplicable/n/a', probe(reasonless, true)],
  ['revisionLabel/Revised:', probe(revised, true)],
  ['acWithdrawal/Withdrawn by ADR', probe(withdrawal, 1)],
  ['normHeading/How (not a norm)', probe(normHeading, true)],
  ['testChangeMarker/CHANGED', probe((w) => acText(`// ${w} (demo/AC-1): other.`), 1)],
  ['acTextHolds/AC text holds', probe((w) => acText(`// CHANGED (demo/AC-1): name only; ${w}.`), 0)],
  ['fragmentKind/added', probe((w) => fragment('kind:', w), true)],
  ['fragmentKind/changed', probe((w) => fragment('kind:', w), true)],
  ['fragmentKind/fixed', probe((w) => fragment('kind:', w), true)],
  ['fragmentKind/removed', probe((w) => fragment('kind:', w), true)],
  ['fragmentKind/documentation', probe((w) => fragment('kind:', w), true)],
  ['fragmentKey/kind:', probe((w) => fragment(w, 'added'), true)],
  ['updateHeading/When updating', probe((w) => fragment('kind:', 'added', `\n### ${w}\n\n- Do x.\n`), true)],
  ['recipeTable/Task', probe((w) => recipe(`${w} | Local`, 'other'), ['other'])],
  ['recipeTable/Local', probe((w) => recipe(`Task | ${w}`, 'other'), ['other'])],
  ['recipeTable/same', probe((w) => recipe('Task | Local', w), ['run'])],
  ...['never', 'refuses', 'refuse', 'forbidden', 'closed'].map((w) => [`refusalWord/${w}`, probe(refusal, 0)] as const),
  ['noPrompt/without a prompt', probe((w) => claims(`\`pnpm foo x\` ${w}.`), 1)],
  ['noPrompt/role gate', probe((w) => claims(`Past the ${w}: \`pnpm foo x\` without a prompt.`), 0)],
  ['noPrompt/and', probe((w) => claims(`\`pnpm a x\` ${w} \`pnpm b x\` without a prompt.`), 2)],
  ['noPrompt/or', probe((w) => claims(`\`pnpm a x\` ${w} \`pnpm b x\` without a prompt.`), 2)],
  ['shellHeading/A second shell', probe(shell, false)],
  ['factsStart/Start with the facts', probe((w) => facts(`1. ${w}`), 1)],
  ['factsStart/Start with task-relevant facts', probe((w) => facts(`- ${w}`), 1)],
]);
