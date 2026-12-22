import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// Spec signal-answers AC-18 (ADR 0123): the docs name the third answer. Markdown text checks only; line breaks are free.
const root = path.join(import.meta.dirname, '../..');
const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

const CHECKLIST =
  'A line with exactly the value `unknown (no measurement data)` gets `<label>: not measured`, never `Omzeiling: geen` without evidence; `pnpm pr:merge` accepts that only on a docs-only PR (ADR 0123).';
const DOORLOOP =
  'Where the project hooks do not run, as in a cloud thread of a Project, "refused then retried" is `unknown (no measurement data)` and the answer is `refused then retried: not measured`: `pnpm pr:merge` accepts it only on a docs-only PR, otherwise the owner lands it (ADR 0123).';

/** The bullet of "Way of working" that names the Signals block, with its continuation lines. */
function signalsBullet(markdown: string): string {
  const lines = markdown.split('\n');
  const from = lines.indexOf('## Way of working') + 1;
  const rest = lines.slice(from);
  const end = rest.findIndex((line) => line.startsWith('## '));
  const bullets = rest
    .slice(0, end === -1 ? rest.length : end)
    .join('\n')
    .split('\n- ');
  return oneLine(bullets.find((bullet) => bullet.includes('`## Signals`')) ?? '');
}

describe('signal-answers/AC-18: the docs name the third answer', () => {
  test('signal-answers/AC-18: the signals line of review-checklists gains the not-measured sentence', () => {
    expect(signalsBullet(read('docs/operations/review-checklists.md'))).toContain(CHECKLIST);
  });

  test('signal-answers/AC-18: the review package paragraph of agent-doorloop gains the cloud sentence', () => {
    const paragraph =
      read('docs/operations/agent-doorloop.md')
        .split('\n\n')
        .map(oneLine)
        .find((block) =>
          block.includes('Before every review the main session runs `node scripts/kit/reviewpakket.mjs`'),
        ) ?? '';

    expect(paragraph).toContain(DOORLOOP);
  });
});
