import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

// Spec agent-recepten (lesson #893): a command that an agent instruction or the recipe card prescribes passes the role
// gate and permissions.deny. Evidence test of #893: only check-docs.mjs is imported, which also exists at the base.
const REPO = path.resolve(import.meta.dirname, '../..');
const GATES = readFileSync(path.join(REPO, '.claude/gates.json'), 'utf8');
const SETTINGS = readFileSync(path.join(REPO, '.claude/settings.json'), 'utf8');
const ROOTS: string[] = [];

afterEach(() => {
  for (const root of ROOTS.splice(0)) rmSync(root, { recursive: true, force: true });
});

function repo(bestanden: Record<string, string | null>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-recept-rolhek-'));
  ROOTS.push(root);
  const basis: Record<string, string | null> = {
    'package.json': JSON.stringify({ scripts: {} }),
    '.claude/gates.json': GATES,
    '.claude/settings.json': SETTINGS,
  };
  for (const [file, content] of Object.entries({ ...basis, ...bestanden })) {
    if (content === null) continue;
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function found(bestanden: Record<string, string | null>) {
  return (await docsViolations(repo(bestanden))).filter((v) => v.key.startsWith('docs:recept-rolhek'));
}

const kaart = (cloud: string): string =>
  [
    '# Recepten',
    '',
    '| Taak | Lokaal | Cloud |',
    '|---|---|---|',
    `| Something | \`git status\` | ${cloud} |`,
    '',
  ].join('\n');

describe('agent-recepten: the template itself', () => {
  test('agent-recepten/AC-1: no report on its own files, and the card has the core tasks', async () => {
    expect((await docsViolations(REPO)).filter((v) => v.key.startsWith('docs:recept-rolhek'))).toStrictEqual([]);
    // First an assertion on the card: at the base (lesson evidence) the test thus fails red, not on a read error.
    expect(existsSync(path.join(REPO, 'docs/operations/recepten.md'))).toBe(true);
    const { receptRijen } = await import('../../scripts/kit/recepten.mjs');
    const taken = receptRijen(readFileSync(path.join(REPO, 'docs/operations/recepten.md'), 'utf8')).map(
      (rij) => rij.taak,
    );
    // CHANGED (english-conversion-docs/AC-16): the card is English, so are its task cells (D9).
    // CHANGED (github-route/AC-21): a task cell can name its roles and what it prints; `merged_at` in the row "State and head
    // of a PR" now tells whether the PR landed, and the paginated events read is a row of its own.
    const heeft = (taak: string) => (cel: string) => cel === taak || cel.startsWith(`${taak} (`);
    expect(taken.some((cel) => cel.startsWith('State and head of a PR, also whether it landed'))).toBe(true);
    // CHANGED (issue-leerpunt/AC-9, R-TEST-02): filing a lesson is the row "Create a lesson".
    for (const taak of ['Commit', 'Push', 'Open a PR', 'Log of a job', 'Events of a PR', 'Create a lesson'])
      expect(taken.filter(heeft(taak)), taak).toHaveLength(1);
    const rijen = receptRijen(readFileSync(path.join(REPO, 'docs/operations/recepten.md'), 'utf8'));
    // CHANGED (english-conversion-docs/AC-16): the same three rows under their English task cells.
    for (const taak of ['Events of a PR', 'Review comments', 'Open PRs'])
      expect(rijen.find((rij) => heeft(taak)(rij.taak))?.lokaal).toContain('--paginate');
  });
});

describe('agent-recepten: agent instructions', () => {
  test('agent-recepten/AC-2: a refused form in a skill and in a code block of an agent gives a report', async () => {
    const fout = await found({
      '.claude/skills/x/SKILL.md': 'Push with `git push -u origin HEAD`.\n',
      '.claude/agents/y.md': '# Y\n\n```bash\ngit push -u origin HEAD\n```\n',
    });
    expect(fout.map((v) => v.key).sort()).toStrictEqual([
      'docs:recept-rolhek:.claude/agents/y.md:git push -u origin HEAD',
      'docs:recept-rolhek:.claude/skills/x/SKILL.md:git push -u origin HEAD',
    ]);
    expect(fout[0]?.message).toContain('the role gate refuses it: Network form');
    expect(fout.find((v) => v.key.includes('SKILL.md'))?.message).toContain('.claude/skills/x/SKILL.md:1:');
    expect(await found({ '.claude/skills/x/SKILL.md': 'Push with `git push origin HEAD`.\n' })).toStrictEqual([]);
  });

  test.each([
    'Nooit `gh pr merge 1`.',
    '`git push -u origin HEAD` weigert het rolhek.',
    'Rule `gh api *`.',
    'See `gh pr …`.',
    'Merge through `pnpm pr:merge`.',
    'Dit is verboden:\n`git push -u origin HEAD`, ook in een branch.',
  ])('agent-recepten/AC-3: no report for %j', async (zin) => {
    expect(await found({ '.claude/skills/x/SKILL.md': `${zin}\n` })).toStrictEqual([]);
  });

  test('agent-recepten/AC-3: outside the agent instructions no report; a code block has no exception', async () => {
    expect(await found({ 'docs/operations/andere.md': 'Push with `git push -u origin HEAD`.\n' })).toStrictEqual([]);
    const fout = await found({ '.claude/skills/x/SKILL.md': 'Nooit dit:\n\n```bash\ngh pr merge 1\n```\n' });
    expect(fout.map((v) => v.key)).toStrictEqual(['docs:recept-rolhek:.claude/skills/x/SKILL.md:gh pr merge 1']);
  });

  test.each([
    'Push met `git push -u origin HEAD` als de branch nog geen upstream heeft.\n',
    '| Taak | Vorm |\n|---|---|\n| Push | `git push -u origin HEAD` |\n| Force | nooit |\n',
    '- Push met `git push -u origin HEAD`\n- Force nooit\n',
  ])('agent-recepten/AC-3: a report indeed for %j', async (tekst) => {
    const fout = await found({ '.claude/skills/x/SKILL.md': tekst });
    expect(fout.map((v) => v.key)).toStrictEqual([
      'docs:recept-rolhek:.claude/skills/x/SKILL.md:git push -u origin HEAD',
    ]);
  });

  test('agent-recepten/AC-2: a code span across two lines counts as one command; one report per key', async () => {
    const fout = await found({
      '.claude/skills/x/SKILL.md': 'Push with `git push -u\norigin HEAD`.\n\nOnce more: `git push -u origin HEAD`.\n',
    });
    expect(fout.map((v) => v.key)).toStrictEqual([
      'docs:recept-rolhek:.claude/skills/x/SKILL.md:git push -u origin HEAD',
    ]);
    expect(await found({ '.claude/skills/x/SKILL.md': 'Commit with `git commit\n-F <bestand>`.\n' })).toStrictEqual([]);
  });

  test('agent-recepten/AC-3: a bare pnpm reference in a code block has no exception', async () => {
    const fout = await found({ '.claude/skills/x/SKILL.md': '```bash\npnpm pr:merge\n```\n' });
    expect(fout.map((v) => v.key)).toStrictEqual(['docs:recept-rolhek:.claude/skills/x/SKILL.md:pnpm pr:merge']);
  });

  test('agent-recepten/AC-6: placeholders become 1, in a trusted ctx', async () => {
    expect(await found({ '.claude/skills/x/SKILL.md': 'Merge with `pnpm pr:merge <nr>`.\n' })).toStrictEqual([]);
  });

  test('agent-recepten/AC-6: without gates.json no report; invalid settings.json one report', async () => {
    const skill = { '.claude/skills/x/SKILL.md': 'Push with `git push -u origin HEAD`.\n' };
    expect(await found({ ...skill, '.claude/gates.json': null })).toStrictEqual([]);
    const fout = await found({ ...skill, '.claude/settings.json': '{ broken' });
    expect(fout.map((v) => v.key)).toStrictEqual(['docs:recept-rolhek:config']);
    expect(fout[0]?.message).toBe('.claude/settings.json: no valid JSON');
    const zonderTestpaden = GATES.replace('"testpaden":', '"testpadenWeg":');
    expect(await found({ ...skill, '.claude/gates.json': zonderTestpaden })).toStrictEqual([]);
  });
});

describe('agent-recepten: the card', () => {
  test('agent-recepten/AC-4: the card has no exception for a rejecting sentence', async () => {
    const fout = await found({ 'docs/operations/recepten.md': kaart('nooit `git push -u origin HEAD`') });
    expect(fout.map((v) => v.key)).toStrictEqual([
      'docs:recept-rolhek:docs/operations/recepten.md:git push -u origin HEAD',
    ]);
    expect(fout[0]?.message).toContain('docs/operations/recepten.md:5:');
  });

  test('agent-recepten/AC-4: a form that permissions.deny covers gives a report', async () => {
    // CHANGED (owner decision 2026-12-18, R-TEST-02): reads of check-runs are no longer denied; statuses still are.
    const cmd = 'gh api "repos/{owner}/{repo}/commits/<sha>/statuses" --jq length';
    const fout = await found({ 'docs/operations/recepten.md': kaart(`\`${cmd}\``) });
    expect(fout.map((v) => v.message)).toStrictEqual([
      `docs/operations/recepten.md:5: \`${cmd}\` is in permissions.deny of .claude/settings.json`,
    ]);
  });

  test('agent-recepten/AC-5: an endpoint with {owner} without quotes gives a report', async () => {
    const kaal = "gh api repos/{owner}/{repo}/pulls/<nr>/comments --jq '.[].id'";
    const fout = await found({ 'docs/operations/recepten.md': kaart(`\`${kaal}\``) });
    expect(fout.map((v) => v.message)).toStrictEqual([
      `docs/operations/recepten.md:5: \`${kaal}\`: put an endpoint with {owner} or {repo} in quotes, otherwise gh api runs in the sandbox and returns 401`,
    ]);
    for (const aangehaald of [
      'gh api "repos/{owner}/{repo}/pulls/<nr>/comments" --jq \'.[].id\'',
      "gh api 'repos/{owner}/{repo}/pulls/<nr>/comments' --jq '.[].id'",
    ])
      expect(await found({ 'docs/operations/recepten.md': kaart(`\`${aangehaald}\``) })).toStrictEqual([]);
    expect((await found({ '.claude/skills/x/SKILL.md': `Read \`${kaal}\`.\n` })).map((v) => v.message)).toStrictEqual([
      `.claude/skills/x/SKILL.md:1: \`${kaal}\`: put an endpoint with {owner} or {repo} in quotes, otherwise gh api runs in the sandbox and returns 401`,
    ]);
  });
});
