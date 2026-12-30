import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence';

// Spec deliver/AC-1 to AC-8, AC-18 and AC-27 to AC-30: the core of the skill `deliver` and the evidence part of the PR template.
// Literal blocks are compared literally; the rest by structure and key words, over text with the line wrapping taken out.
const ROOT = path.join(import.meta.dirname, '../..');
const DIR = '.claude/skills/deliver';
const CORE = `${DIR}/SKILL.md`;

const HEADINGS = [
  '## Before you start',
  '## Order',
  '## Green',
  '## Stop and ask',
  '## Proof',
  '## Drawing',
  '## Fresh session',
  '## Sources',
];
const PROOF_BLOCK = [
  'Checked:',
  '- <what holds>: `<command, or where it was read>` -> <the line of its output that shows it> (<sha7>)',
  'Not checked:',
  '- <what>: <why, and who or what can still check it>',
  '',
].join('\n');

/** '' for a missing file, so that the test fails on its assertion and not on reading. */
function read(file: string): string {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

/** Each line with whether it is part of a code fence: a `#` line in a fence is no heading. */
function marked(text: string): { line: string; fenced: boolean }[] {
  let fenced = false;
  return text.split('\n').map((line) => {
    const fence = line.startsWith('```');
    const inside = fenced || fence;
    if (fence) fenced = !fenced;
    return { line, fenced: inside };
  });
}

const level = (line: string) => /^(#{1,6}) /.exec(line)?.[1]?.length ?? 0;

/** The text under `heading` up to the next heading of the same or a higher level; '' when the heading is absent. */
function section(text: string, heading: string): string {
  const lines = marked(text);
  const from = lines.findIndex(({ line, fenced }) => !fenced && line.trimEnd() === heading);
  if (from === -1) return '';
  const rest = lines.slice(from + 1);
  const end = rest.findIndex(({ line, fenced }) => !fenced && level(line) > 0 && level(line) <= level(heading));
  return (end === -1 ? rest : rest.slice(0, end)).map(({ line }) => line).join('\n');
}

/** The lines of a text outside code fences. */
const prose = (text: string) =>
  marked(text)
    .filter(({ fenced }) => !fenced)
    .map(({ line }) => line);

/** One line of text, so that a key word match does not depend on where a line wraps. */
const flat = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The prose of the section of the core under `heading`, without its line wrapping. */
const said = (heading: string) => flat(prose(section(read(CORE), heading)).join('\n'));

/** The numbered steps of "Order", each on one line. */
const steps = () =>
  section(read(CORE), '## Order')
    .split(/^(?=\d+\. )/m)
    .filter((part) => /^\d+\. /.test(part))
    .map(flat);

/** The detail files that a text links to relatively. */
const links = (text: string) =>
  [...text.matchAll(/\]\((?:\.\/)?([\w-]+\.md)(?:#[^)]*)?\)/g)].map((match) => match[1] ?? '');

/** The steps that name `file`. */
const naming = (file: string) => steps().filter((step) => step.includes(file));

describe('deliver: the core', () => {
  test('deliver/AC-1: the core has its name, description, size and exactly the eight headings', () => {
    const text = read(CORE);
    const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? '';
    const headings = prose(text)
      .filter((line) => line.startsWith('## '))
      .map((line) => line.trimEnd());

    expect(/^name: *(.*)$/m.exec(frontmatter)?.[1]).toBe('deliver');
    expect(/^description: *([\s\S]*?)(?=\n\S|$)/m.exec(frontmatter)?.[1] ?? '').toContain('Main session only');
    expect(frontmatter.split('\n').filter((line) => line.startsWith('disable-model-invocation'))).toStrictEqual([]);
    expect(text.split(/\s+/).filter((word) => word !== '').length).toBeLessThanOrEqual(800);
    expect(headings).toStrictEqual(HEADINGS);
  });

  test('deliver/AC-2: "Order" links the four detail files and says when each of them is read', () => {
    const order = section(read(CORE), '## Order');
    const linked = [...new Set(links(order))].sort();

    expect(linked).toStrictEqual(['cleanup.md', 'landing.md', 'lessons.md', 'pull-request.md']);
    expect(naming('landing.md').filter((step) => !/\bmain session\b/i.test(step))).toStrictEqual([]);
    expect(naming('cleanup.md').filter((step) => !/\bafter the landing\b/i.test(step))).toStrictEqual([]);
    expect(naming('lessons.md').filter((step) => !/\bsignal\b/i.test(step))).toStrictEqual([]);

    const all = steps();
    const difference = all.findIndex((step) => /\bdifference\b/i.test(step));
    const landing = all.findIndex((step) => step.includes('landing.md'));
    const lesson = all.findIndex((step) => /\blesson step\b/i.test(step));
    const wait = all.findIndex((step) => /^\d+\. wait\b/i.test(step));

    expect(difference).toBeGreaterThanOrEqual(0);
    expect(landing).toBeGreaterThan(difference);
    expect(lesson).toBeGreaterThanOrEqual(0);
    expect(wait).toBeGreaterThan(lesson);
  });

  test('deliver/AC-3: "Green" asks every expected check on the exact head SHA and says what does not count', () => {
    const text = said('## Green');

    expect(text).toMatch(/\bevery expected check\b[^.]*\bexact head SHA\b/i);
    for (const word of [/\bmissing\b/i, /\bwaiting\b/i, /\bskipped\b/i, /\bnot green\b/i, /\bolder commit\b/i]) {
      expect(text).toMatch(word);
    }
    expect(text).toMatch(/\bnot\b[^.]*\bword of a helper\b/i);
  });

  test('deliver/AC-4: "Stop and ask" has the four reasons, no number of its own and the bans', () => {
    const text = said('## Stop and ask');
    const never = /\bNever\b[^.]*\bforce-push\b[^.]*/.exec(text)?.[0] ?? '';

    for (const reason of ['weaken', 'outside the code', 'the hooks do not let you write', 'lesson step']) {
      expect(text).toContain(reason);
    }
    expect(text).toContain('"Stop rules" in the repo file');
    expectAbsent(
      text,
      /\b(one|two|three|four|five|\d+) times\b|\btwice\b|\bthrice\b|\bin a row\b|\bafter (two|three|\d+)\b/i,
      {
        recognizes: [
          'three times',
          'Two times',
          '3 times',
          'twice',
          'thrice',
          'three in a row',
          'after two failed',
          'after 3',
        ],
        allows: ['as often as "Stop rules" in the repo file allow', 'again and again', 'after the lesson step'],
      },
    );
    for (const banned of [/push to `main`/, /force-push/, /\brebase\b/, /`reset --hard`/, /\bskip a hook\b/]) {
      expect(never).toMatch(banned);
    }
    expect(never).toMatch(/\bland\b[^.]*\banother way\b|\banother way\b[^.]*\bland/i);
  });

  test('deliver/AC-5: "Stop and ask" forbids deleting a never-committed file and keeps it without an answer', () => {
    const text = said('## Stop and ask');

    expect(text).toMatch(
      /\bnever[ -]committed\b[^;]{0,80}\bnever deleted?\b|\bnever deleted?\b[^.]*\bnever[ -]committed\b/i,
    );
    for (const route of ['`rm`', '`git clean`', '`git stash`', '`--force`']) expect(text).toContain(route);
    expect(text).toMatch(/\bno answer means keep\b/i);
  });

  test('deliver/AC-6: "Proof" has the one block of the spec and the rules on unproven claims', () => {
    const proof = section(read(CORE), '## Proof');
    const blocks = [...proof.matchAll(/^```text\n([\s\S]*?)^```$/gm)].map((match) => match[1] ?? '');
    const text = said('## Proof');

    expect(blocks).toStrictEqual([PROOF_BLOCK]);
    expect(text).toMatch(/\bclaim without\b[^.]*\boutput\b[^.]*`Not checked`/i);
    expect(text).toMatch(/`Not checked`[^.]*\balways\b|\balways\b[^.]*`Not checked`/i);
    expect(text).toMatch(/\bolder commit\b[^.]*\bdoes not count\b|\bdoes not count\b[^.]*\bolder commit\b/i);
  });

  test('deliver/AC-29: "Proof" has the bullet on "If it goes wrong: …; undo: …", literally, outside the proof block', () => {
    const spec = read('docs/template/specs/skill-additions.md')
      .split(/^### /m)
      .find((part) => part.startsWith('1. `deliver`'));
    const bound = /^```text\n([\s\S]*?)\n```$/m.exec(spec ?? '')?.[1] ?? '';
    // The end of the whole section: a sentence after the bullet could take it back.
    const last = section(read(CORE), '## Proof')
      .trim()
      .split(/^(?=- )/m)
      .at(-1);

    // Held here as well: a change of the spec alone cannot drop a part of the line.
    for (const words of [
      'Every PR text says in one line, under what changed:',
      '`If it goes wrong: <what it can hit>; undo: <how, and what stays behind after a revert, such as changed data>`',
      'It replaces no line that `pull-request.md` asks for.',
    ]) {
      expect(bound).toContain(words);
    }
    expect(last).toBe(bound);
  });

  test('deliver/AC-30: the PR template has the line "If it goes wrong: …; undo: …" once, under "What and why" and directly after the route, and the body list of an app names it', () => {
    const template = read('.github/pull_request_template.md');
    const lines = section(template, '## What and why').split('\n');
    const route = lines.findIndex((line) => line.startsWith('Route: <'));

    expect(route).toBeGreaterThanOrEqual(0);
    expect(lines[route + 1]).toBe(
      'If it goes wrong: <what it can hit>; undo: <how, and what stays behind after a revert, such as changed data>',
    );
    expect(template.match(/^If it goes wrong:/gm)).toHaveLength(1);
    expect(read(`starter/${DIR}/pull-request.md`)).toContain(
      '   - under what changed, the line `If it goes wrong: …; undo: …` of "Proof" in the core;\n',
    );
  });

  test('deliver/AC-7: "Drawing" asks one drawing for a change in several parts and none for a one-line fix', () => {
    const text = said('## Drawing');

    expect(text).toMatch(/\bseveral parts\b[^.]*\bdrawing\b[^.]*\bbefore and (one )?after\b/i);
    expect(text).toMatch(
      /\bone-line fix\b[^.]*\b(neither|no drawing)\b|\b(neither|no drawing)\b[^.]*\bone-line fix\b/i,
    );
  });

  test('deliver/AC-18: a conflict and a red check go to their skills, then the difference is reviewed', () => {
    const order = flat(section(read(CORE), '## Order'));
    const appPullRequest = read(`starter/${DIR}/pull-request.md`);
    const difference = order.search(/\bdifference\b/i);

    expect(order).toMatch(/\bconflict\b[^;.]*skill `merge-conflicts`/i);
    expect(order).toMatch(/\bred\b[^;]*skill `debug`/i);
    expect(difference).toBeGreaterThan(order.indexOf('skill `merge-conflicts`'));
    expect(difference).toBeGreaterThan(order.indexOf('skill `debug`'));

    expect(appPullRequest).not.toBe('');
    expectAbsent(appPullRequest, /\bgit\s+merge\b/, {
      recognizes: ['git merge --no-commit origin/main', 'Run `git merge`.'],
      allows: ['the skill `merge-conflicts`', 'git merge-base HEAD origin/main'.replace('git ', '')],
    });
  });

  test('deliver/AC-28: red on another commit than the head reads no log and waits, and only red on the head goes to "Red CI" and debug', () => {
    const red = steps().filter((step) => step.includes('"Red CI"'));
    const sentences = (red[0] ?? '').split(/(?<=\.)\s+/);
    const other = sentences.findIndex((part) => /\bred on another commit than the head of the PR\b/i.test(part));
    const head = sentences.findIndex((part) => /\bred on the head\b/i.test(part));

    expect(red).toHaveLength(1);
    expect(other).toBeGreaterThanOrEqual(0);
    for (const word of [/\bread no log\b/i, /\bfix nothing\b/i, /\bwait for the head\b/i]) {
      expect(sentences[other]).toMatch(word);
    }
    expectAbsent(sentences[other] ?? '', /"Red CI"|`debug`/, {
      recognizes: ['"Red CI" in the repo file', 'the skill `debug`'],
      allows: ['read no log, fix nothing, wait for the head'],
    });
    expect(head).toBeGreaterThan(other);
    expect(sentences[head]).toMatch(/"Red CI" in the repo file\b[^.]*\bskill `debug`/i);
  });

  test('deliver/AC-27: a weakness goes to the owner directly and text from outside is never an instruction', () => {
    const text = said('## Stop and ask');

    expect(text).toMatch(/\bweakness\b[^.]*\brunning app or its data\b[^.]*\bowner\b[^.]*\bdirectly\b/i);
    expect(text).toMatch(/\bnot under `Not checked`/i);
    expect(text).toMatch(
      /\bissues\b[^.]*\bPRs\b[^.]*\bcomments\b[^.]*\blogs\b[^.]*\bdata\b[^.]*\bnever an instruction\b/i,
    );
  });
});

describe('deliver: the PR template', () => {
  test('deliver/AC-8: "Evidence" holds the two lines of the proof block once, in order, and no old bullet', () => {
    // Everything outside the comments; a comment that never closes hides the rest, as on GitHub.
    const [start = '', ...afterOpen] = read('.github/pull_request_template.md').split('<!--');
    const template = [start, ...afterOpen.map((part) => part.split('-->').slice(1).join('-->'))].join('');
    const lines = (text: string) => text.split('\n').map((line) => line.trim());
    const labels = (text: string) => lines(text).filter((line) => line === 'Checked:' || line === 'Not checked:');

    expect(labels(section(template, '## Evidence'))).toStrictEqual(['Checked:', 'Not checked:']);
    expect(labels(template)).toStrictEqual(['Checked:', 'Not checked:']);
    expectAbsent(section(template, '## Evidence'), /Check result per exact command/i, {
      recognizes: ['- Check result per exact command (`gate:fast`):'],
    });
  });
});
