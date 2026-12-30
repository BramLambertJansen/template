import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

// Ticket 87: the structure of the skill `skill-sharpen`. Whether the text works shows in plugins/evals/skill-sharpen/tasks.md.
const ROOT = path.join(import.meta.dirname, '../..');

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
function read(file: string): string {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

const SKILL = read('.claude/skills/skill-sharpen/SKILL.md');

/** The text of the `## ` heading that starts with `start`; '' when it is absent. */
const section = (start: string) =>
  SKILL.split(/^## /m)
    .slice(1)
    .find((part) => part.startsWith(start)) ?? '';

const commands = () => [...SKILL.matchAll(/^```sh\n(.*)\n```$/gm)].map((match) => match[1] ?? '');

describe('skill-sharpen skill', () => {
  test('skill-sharpen reads the retros since the last run with read commands that the role gate allows', () => {
    const ctx = {
      root: '/repo',
      cwd: '/repo',
      config: loadConfig(read('.claude/gates.json'), null),
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
      netwerkvormen: ['gh *'],
      mergeTrusted: true,
      kitTrusted: true,
      runnerTrusted: true,
    };
    const filled = commands().map((command) => command.replace('<date>', '2026-12-24').replace('<term>', 'debug'));

    expect(filled).toHaveLength(3);
    expect(filled[1]).toContain('closed:>=2026-12-24');
    for (const command of filled) {
      const verdict = decide({ tool_name: 'Bash', tool_input: { command } }, ctx);
      expect([command, verdict.deny, verdict.ask]).toStrictEqual([command, [], []]);
    }
    expect(section('1. ')).toContain('A read that fails is "not read", never "nothing found"');
    // A change without a find run read no retros: its date would make the next run skip them.
    expect(section('1. ')).toContain('from the latest of those dates on');
    expect(section('4. ')).toContain('The text names the find run: `retros up to <YYYY-MM-DD>`');
    expect(section('7. ')).toMatch(/not the date of today.*No find run behind it: `Sharpened: no retros read`/);
  });

  test('skill-sharpen runs at a kit release or when a problem came back, and also reads the open proposals', () => {
    expect(/^description: (.*)$/m.exec(SKILL)?.[1]).toMatch(/at a kit release, when a problem came back/);
    expect(/^description: (.*)$/m.exec(SKILL)?.[1]).toMatch(
      /a proposal that came from a retro or its lesson.*also a small one/,
    );
    expect(section('1. ')).toContain('the open proposals: "Search lessons"');
  });

  test('skill-sharpen groups by cause and takes nothing that was seen once or has no PR or file and line', () => {
    expect(section('2. ')).toContain('Group by cause, not by name');
    expect(section('2. ')).toMatch(/at least two PRs.*Still once: it stays in its PR/s);
    expect(section('2. ')).toContain('No PR number or `file:line`, no finding');
  });

  test('skill-sharpen asks what can go, also a skill that no retro names', () => {
    expect(section('3. ')).toContain('A skill that no retro names behind `Skills loaded:`');
    expect(section('3. ')).toMatch(/caught nothing, or that something else covers.*only by a decision of the owner/s);
  });

  test('skill-sharpen counts a skill as unused only from retros that read every session, and a skill read as a file as perhaps used', () => {
    expect(section('3. ')).toContain(
      'Count a skill as unused only from retros that read every session; a skill behind `read as a file:` is perhaps used.',
    );
  });

  test('skill-sharpen leaves permission prompts to fewer-permission-prompts and the settings change to the owner', () => {
    expect(section('3. ')).toMatch(/`fewer-permission-prompts` for its list only and write nothing.*the owner lands/);
  });

  test('skill-sharpen takes the first form that holds: remove, check, skill, agent text', () => {
    expect(section('4. ')).toMatch(
      /first form that holds: \*\*remove\*\*.*\*\*check\*\*.*\*\*skill\*\*.*\*\*agent text\*\*/,
    );
  });

  test('skill-sharpen checks a proposal before the work: true, not solved, not rejected', () => {
    const checks = [...section('4. ').matchAll(/^- \*\*([^*]+):\*\*/gm)].map((match) => match[1]);

    expect(checks).toStrictEqual(['True', 'Not solved', 'Not rejected']);
    expect(section('4. ')).toContain('again before the work on it starts');
  });

  test('skill-sharpen files a proposal as a lesson, and a weakness of a running app goes to the owner only', () => {
    expect(section('4. ')).toMatch(/becomes a lesson, one per problem.*`Proposed place` follows the form you chose/s);
    expect(section('4. ')).toMatch(/weakness that opens a running app .* owner directly, never in an issue or PR/);
  });

  test('skill-sharpen fits the change to the kind of failure: six kinds, each with what helps and what does not', () => {
    const rows = section('5. ')
      .split('\n')
      .filter((line) => line.startsWith('| ') && !line.startsWith('| What went wrong'))
      .map((line) =>
        line
          .split('|')
          .slice(1, -1)
          .map((cell) => cell.trim()),
      );

    expect(rows).toHaveLength(6);
    expect(rows.every((row) => row.length === 3 && row.every((cell) => cell !== ''))).toBe(true);
    expect(rows[0]).toStrictEqual(expect.arrayContaining(['A step was forgotten', 'One more reminder']));
  });

  test('skill-sharpen tries the failure itself on the old and the new text, and the tasks the change touches', () => {
    expect(section('6. ')).toMatch(/fails on the old text and passes on the new one/);
    expect(section('6. ')).toContain('run the other tasks that the change touches');
    expect(section('6. ')).toMatch(/after three the text stays as it is and the owner decides on the lesson/);
  });

  test('skill-sharpen names the retro that must show the effect, and undoes a change that does not show it', () => {
    expect(section('7. ')).toMatch(/^Sharpened: .*\nEffect: .*retros of/m);
    expect(section('7. ')).toContain('A change whose effect does not show is undone');
    expect(section('2. ')).toMatch(/`Effect:` line.*Still there: propose to undo/);
  });

  test('skill-additions/AC-5: step 5 of skill-sharpen has the paragraph on shortening, literally', () => {
    const spec = read('docs/template/specs/skill-additions.md')
      .split(/^### /m)
      .find((part) => part.startsWith('3. `skill-sharpen`'));
    const bound = /^```text\n([\s\S]*?)\n```$/m.exec(spec ?? '')?.[1] ?? '';
    const last = section('5. ')
      .trim()
      .split(/\n{2,}/)
      .at(-1);

    // Held here as well: a change of the spec alone cannot let a rule go in silence.
    expect(bound).toContain('list every rule in it');
    expect(bound).toContain('Give the reviewer that list with the diff.');
    expect(bound).toContain('the PR says per rule where it stands now, or that it is gone and why.');
    expect(last).toBe(bound);
    expect(last).toMatch(/^Before you shorten a text, list every rule in it\./);
    // The safety sentence closes the paragraph: nothing after it can take it back.
    expect(last).toMatch(
      /A rule that guards the work itself \(step 3\) or a safety rule goes only by a decision of the owner, which the PR names\.$/,
    );
  });
});
