import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence';

// Spec intake/AC-9 to AC-11: the texts around the skill `intake`.
const ROOT = path.join(import.meta.dirname, '../..');

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
function read(file: string): string {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

/** The text under the `## ` heading `title`, up to the next one; '' when it is absent. */
function section(file: string, title: string): string {
  const [, ...parts] = `\n${read(file)}`.split(/^## /m);
  const found = parts.find((text) => text.split('\n')[0]?.trimEnd() === title) ?? '';
  return found.slice(found.indexOf('\n') + 1);
}

/** The lines that name the skill, the main session and that a subagent skips it. */
const skipLines = (text: string) =>
  text
    .split('\n')
    .filter((line) => [/\bintake\b/, /\bmain session\b/i, /\bsubagent/i, /\bskips?\b/i].every((w) => w.test(line)));

/** The line of the rulebook that defines `id`; '' when there is none. */
const rule = (id: string) =>
  read('docs/framework.md')
    .split('\n')
    .find((line) => line.startsWith(`- **${id}**`)) ?? '';

const clauses = (text: string) => text.split(';');

describe('intake/AC-9: who loads intake and who skips it', () => {
  test.each(['AGENTS.md', 'starter/AGENTS.md'])('intake/AC-9: "Working agreements" of %s has the line', (file) => {
    expect(skipLines(section(file, 'Working agreements'))).not.toHaveLength(0);
  });

  test.each(['.claude/skills/spec/SKILL.md', 'starter/.claude/skills/spec/SKILL.md'])(
    'intake/AC-9: %s has the line before its first section',
    (file) => {
      const [top = ''] = read(file).split(/^## /m);

      expect(skipLines(top)).not.toHaveLength(0);
    },
  );

  test.each(['.claude/skills/spec/SKILL.md', 'starter/.claude/skills/spec/SKILL.md'])(
    'intake/AC-9: %s sends the main session back without a yes or a sent card, before its first section',
    (file) => {
      const BACK = [
        /\bmain session\b/i,
        /\bafter the yes\b/i,
        /\bfull only\b.*\bready ticket\b.*\bmessage tool\b/i,
        /\bneither\b.*\bback\b/i,
      ];
      const asks = (text: string) => text.split('\n').filter((line) => BACK.every((word) => word.test(line)));
      const sample =
        'Main session: after the yes or, full only, a ready ticket whose card a message tool sent. Neither: back.';
      expect(asks(sample)).toHaveLength(1);
      expect(asks(sample.replace('full only, ', ''))).toHaveLength(0);
      expect(asks(sample.replace('Neither: back.', ''))).toHaveLength(0);
      expect(asks(sample.replace('a message tool sent', 'you wrote'))).toHaveLength(0);

      expect(asks(read(file).split(/^## /m)[0] ?? '')).not.toHaveLength(0);
    },
  );

  test('intake/AC-9: starter/CLAUDE.kit.md lists the skill', () => {
    expect(section('starter/CLAUDE.kit.md', 'Skills (`.claude/skills/`)')).toMatch(/`intake`/);
  });
});

describe('intake/AC-10: the rules on confirmation and on the route', () => {
  test.each([
    ['R-WORK-21', () => rule('R-WORK-21')],
    [
      'the AGENTS.md line that cites R-WORK-21',
      () =>
        read('AGENTS.md')
          .split('\n')
          .filter((line) => line.includes('R-WORK-21') && /no confirmation/i.test(line))
          .join('\n'),
    ],
  ])('intake/AC-10: the "no confirmation" clause of %s names the plan card', (_name, source) => {
    const found = clauses(source()).filter((clause) => /no confirmation/i.test(clause));

    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/\bplan card\b/i);
  });

  test('intake/AC-10: R-WORK-02 names intake and that the user may raise above the minimum', () => {
    const text = rule('R-WORK-02');
    const raising = clauses(text).filter((clause) =>
      [/\buser\b/i, /\braises?\b/i, /\bminimum\b/i].every((word) => word.test(clause)),
    );

    expect(text).toMatch(/\bintake\b/);
    expect(raising).not.toHaveLength(0);
  });
});

const OLD = /until the plan card/i;
// The plans, the changelog, the spec itself and this test may name the old wording.
const EXEMPT = [
  'docs/plans',
  'CHANGELOG.md',
  'docs/template-changelog.md',
  'docs/template-changelog.d',
  'docs/template/specs/intake.md',
  'test/rails/intake-docs.test.ts',
];

describe('intake/AC-11: the plan card exists', () => {
  test('intake/AC-11: no tracked file still says that the plan card is to come', () => {
    const found = spawnSync(
      'git',
      ['grep', '-n', '-I', '-i', '-F', '-e', 'until the plan card', '--', '.', ...EXEMPT.map((p) => `:(exclude)${p}`)],
      { cwd: ROOT, encoding: 'utf8' },
    );
    // git grep: 0 is a hit, 1 is none; anything else means that nothing was searched.
    expect([0, 1], found.stderr).toContain(found.status);
    // Only file and line, so that the failure names every place.
    const hits = found.stdout.split('\n').filter((line) => line !== '');

    expect(hits.map((line) => line.split(':', 2).join(':'))).toStrictEqual([]);
    expectAbsent(found.stdout, OLD, {
      recognizes: ['(until the plan card, ADR 0128)', 'Until the plan card exists the owner merges'],
    });
  }, 60_000);

  test('intake/AC-11: "Routes" of how-it-works.md no longer calls the card decided and not built', () => {
    const routes = section('docs/how-it-works.md', 'Routes');

    expect(routes).toContain('**lite**');
    expectAbsent(routes, /Decided, not built/i, { recognizes: ['**Decided, not built** (stage F'] });
  });

  test('intake/AC-11: step 1 of "How one piece of work runs" names the plan card', () => {
    const runs = section('docs/how-it-works.md', 'How one piece of work runs');
    const step = /^1\. [\s\S]*?(?=^2\. )/m.exec(runs)?.[0] ?? '';

    expect(step).toMatch(/\bplan card\b/i);
  });
});

describe('intake/AC-13: the exception in the rules', () => {
  const agentsLine = (file: string) =>
    section(file, 'Working agreements')
      .split('\n')
      .filter((line) => /`intake`/.test(line))
      .join('\n');
  const naming = (text: string, words: RegExp[]) => clauses(text).filter((c) => words.every((w) => w.test(c)));
  const EXCEPTION = [/\bfull\b/i, /\bticket or issue\b/i, /\bchoose\b/i];
  const exception = (text: string) => naming(text, EXCEPTION).filter((c) => !/\bultra\b/i.test(c));

  test.each([
    ['the intake line of AGENTS.md', () => agentsLine('AGENTS.md')],
    ['the intake line of starter/AGENTS.md', () => agentsLine('starter/AGENTS.md')],
    ['R-WORK-02', () => rule('R-WORK-02')],
  ])('intake/AC-13: %s names the exception in one clause, and that ultra waits', (_name, source) => {
    // The match itself: conditions spread over clauses, or one left out, are not enough.
    expect(exception('full ticket or issue choose')).toHaveLength(1);
    for (const lacking of [
      'full; ticket or issue choose',
      'full ticket or issue',
      'ticket or issue choose',
      "on full and ultra also the user's request for a ready ticket or issue, nothing left to choose",
    ]) {
      expect(exception(lacking), lacking).toHaveLength(0);
    }

    expect(exception(source())).not.toHaveLength(0);
    expect(naming(source(), [/\bultra\b/i, /\bwait/i])).not.toHaveLength(0);
  });

  test('intake/AC-13: R-WORK-02 ties the exception to a message tool', () => {
    const tied = (text: string) => exception(text).filter((clause) => /\bmessage tool\b/i.test(clause));
    expect(tied('full ticket or issue choose message tool')).toHaveLength(1);
    expect(tied('full ticket or issue choose; message tool')).toHaveLength(0);

    expect(tied(rule('R-WORK-02'))).not.toHaveLength(0);
  });
});
