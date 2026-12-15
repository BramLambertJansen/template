import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// Spec leerlus (docs/template/specs/leerlus.md), ADR 0059: the issue form `leerpunt`, the CLI headings in the skill
// `opleveren` and the reviewer report keep the same fields, labels and kinds.
//
// Fixed layout of .github/ISSUE_TEMPLATE/leerpunt.yml (no YAML dependency; this test reads line by line and
// fails on every line that does not fit this form):
//
//   name: Leerpunt
//   description: <tekst>
//   title: "Leerpunt: "
//   labels: [leerpunt]
//   body:
//     - type: dropdown            # two spaces, then `- type: dropdown|textarea|input`
//       id: soort                 # four spaces
//       attributes:               # four spaces
//         label: Soort            # six spaces
//         description: <tekst>    # six spaces, optional
//         options:                # six spaces, only for dropdown
//           - Doorgeglipte fout   # eight spaces
//       validations:              # four spaces
//         required: true          # six spaces; for `eerder` `required: false` or no validations block
//
// A value is on one line, unquoted or between double quotes (without escapes); values with `: ` or `#`
// must be quoted. Empty lines and lines that start with `#` do not count. No other keys (also no
// `render:`, `placeholder:` or `value:`), no `type: markdown`.
//
// CLI text in the skill: one fenced code block in .claude/skills/opleveren/SKILL.md with the lines `### <label>`; the
// `### ` lines in that block are exactly the labels of the template, in the same order.
// Reviewer: .claude/agents/reviewer.md lists the nine kinds as backtick spans (`Doorgeglipte fout`, …), contiguous and
// in the order of the template.

const TEMPLATE = '.github/ISSUE_TEMPLATE/leerpunt.yml';
const SKILL = '.claude/skills/opleveren/SKILL.md';
const REVIEWER = '.claude/agents/reviewer.md';

const read = (file: string): string => (existsSync(file) ? readFileSync(file, 'utf8') : '');

type Field = {
  type: string;
  id: string;
  label: string;
  description: string | null;
  options: string[];
  required: boolean;
  extra: string[];
};

type Form = { top: Map<string, string>; fields: Field[]; unknown: string[] };

// CHANGED (leerlus/AC-1): AC text holds, its "Reuse and UX" moved with the form; the form's kinds are English (spec english-conversion-strings, part Z); was the nine Dutch
// kinds of the base eb57d97, in the same order (the Dutch side of the concept lessonKind in rails/hooks/lib/bilingual.mjs).
const SOORTEN = [
  'Missed error',
  'Repeated manual work',
  'Unclear instruction',
  'Missing component',
  'Friction in the workflow',
  'Pitfall without a check',
  'Code efficiency',
  'Coding agent strength',
  'Token efficiency',
];
// CHANGED (leerlus/AC-1): AC text holds, its "Reuse and UX" moved with the form; the steps are English (spec english-conversion-strings, part Z); was 'Gouden pad of generator' and 'Padregel'.
const LADDER = ['Type', 'Check', 'Golden path or generator', 'Skill', 'Path rule', 'AGENTS.md'];
// Spec leerlus-herzien AC-1 (ADR 0081): the place for removing or simplifying is before the six steps.
// CHANGED (leerlus-herzien/AC-1): the place is English (spec english-conversion-strings, part Z); was 'Schrappen of vereenvoudigen'.
const PLEKKEN = ['Remove or simplify', ...LADDER];

// Order, type, label and explanation literally from "Reuse and UX" of the spec.
// CHANGED (leerlus/AC-1): AC text holds, its "Reuse and UX" moved with the form; labels and explanations are English (spec english-conversion-strings, part Z); was the eight
// Dutch labels (the Dutch side of the concept issueFormHeading in rails/hooks/lib/bilingual.mjs) and the Dutch
// explanations of the base eb57d97, each translated as a whole sentence.
const VELDEN = [
  { id: 'soort', type: 'dropdown', label: 'Kind', description: null, required: true },
  {
    id: 'bron',
    type: 'textarea',
    label: 'Source',
    description:
      'App PR number, check name or signal moment (closing question, third CI round, owner correction, review finding, second correction attempt). No app data, logs or screenshots.',
    required: true,
  },
  {
    id: 'kosten',
    type: 'textarea',
    label: 'Cost',
    description: 'Only counts from pnpm meting or the PR: CI rounds, turns, prompts, minutes. Unknown is unknown.',
    required: true,
  },
  {
    id: 'reproductie',
    type: 'textarea',
    label: 'Generic reproduction',
    description: 'Steps on a fresh copy of the template, without app code or app data. No reproduction, no lesson.',
    required: true,
  },
  { id: 'ladder', type: 'dropdown', label: 'Proposed place', description: null, required: true },
  {
    id: 'onderbouwing',
    type: 'textarea',
    label: 'Rationale',
    description:
      'Only with Remove or simplify, and then mandatory. Three lines - Metrics: now and expected, each a number or unknown with a reason, and the source. Takeover: which risk the piece covers and what covers it afterwards, or why it is gone. Fallback: the signal that it was wrong and how to go back. No app code, app data or secrets.',
    required: false,
  },
  {
    id: 'template_sha',
    type: 'input',
    label: 'Template SHA of the app',
    description: 'Output of git merge-base HEAD template/main (40 characters); in the template itself: HEAD.',
    required: true,
  },
  {
    id: 'eerder',
    type: 'input',
    label: 'Earlier',
    description: 'For a recurring error: earlier: #nnn. Otherwise empty.',
    required: false,
  },
];

// CHANGED (leerlus/AC-2): AC text holds, its "Reuse and UX" moved with the form; the form description is English (spec english-conversion-strings, part Z); was the Dutch
// description of the base eb57d97, translated as a whole sentence.
const BESCHRIJVING =
  'A lesson from building an app that can improve the template. Only in the template repo; no app code, app data or secrets.';

function unquote(value: string): string {
  const trimmed = value.trim();
  return trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed.slice(1, -1) : trimmed;
}

type State = { form: Form; field: Field | null; section: 'attributes' | 'validations' | 'options' | null };

function attributeLine(line: string, state: State): boolean {
  const field = state.field;
  const match = /^ {6}(\w+):(?: (.*))?$/.exec(line);
  if (field === null || match === null || state.section === null) return false;
  const [, key = '', value = ''] = match;
  if (state.section === 'validations') {
    if (key !== 'required' || !['true', 'false'].includes(value)) return false;
    field.required = value === 'true';
    return true;
  }
  if (key === 'label') field.label = unquote(value);
  else if (key === 'description') field.description = unquote(value);
  else if (key === 'options' && value === '') state.section = 'options';
  else field.extra.push(key);
  return true;
}

function fieldLine(line: string, state: State): boolean {
  const entry = /^ {2}- type: (\S+)$/.exec(line);
  if (entry !== null) {
    state.field = {
      type: entry[1] ?? '',
      id: '',
      label: '',
      description: null,
      options: [],
      required: false,
      extra: [],
    };
    state.form.fields.push(state.field);
    state.section = null;
    return true;
  }
  const prop = /^ {4}(\w+):(?: (.*))?$/.exec(line);
  if (state.field === null || prop === null) return false;
  const [, key = '', value = ''] = prop;
  if (key === 'id') state.field.id = unquote(value);
  else if ((key === 'attributes' || key === 'validations') && value === '') state.section = key;
  else state.field.extra.push(key);
  return true;
}

function parseLine(line: string, state: State): boolean {
  const option = /^ {8}- (.+)$/.exec(line);
  if (option !== null && state.section === 'options' && state.field !== null) {
    state.field.options.push(unquote(option[1] ?? ''));
    return true;
  }
  if (/^ {6}\S/.test(line) && state.section === 'options') state.section = 'attributes';
  if (/^ {6}\S/.test(line)) return attributeLine(line, state);
  if (/^ {2}\S|^ {4}\S/.test(line)) return fieldLine(line, state);
  const top = /^(\w+):(?: (.*))?$/.exec(line);
  if (top === null) return false;
  state.form.top.set(top[1] ?? '', unquote(top[2] ?? ''));
  state.field = null;
  return true;
}

function parseForm(text: string): Form {
  const state: State = { form: { top: new Map(), fields: [], unknown: [] }, field: null, section: null };
  for (const line of text.split('\n')) {
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    if (!parseLine(line, state)) state.form.unknown.push(line);
  }
  return state.form;
}

const formText = read(TEMPLATE);
const form = parseForm(formText);
const byId = (id: string): Field | undefined => form.fields.find((field) => field.id === id);

describe('leerpunt-sjabloon: fields and layout', () => {
  test('leerlus/AC-1: the template exists and follows the fixed layout (no unreadable lines)', () => {
    expect(existsSync(TEMPLATE), `${TEMPLATE} missing`).toBe(true);
    expect(form.unknown).toStrictEqual([]);
    expect(form.fields.map((field) => field.extra)).toStrictEqual(form.fields.map(() => []));
  });

  test('leerlus/AC-1: name, title and labels [leerpunt]', () => {
    expect([...form.top.keys()].sort()).toStrictEqual(['body', 'description', 'labels', 'name', 'title']);
    // CHANGED (leerlus/AC-1): AC text holds, its "Reuse and UX" moved with the form; name and title prefix are English (spec english-conversion-strings, part Z); was 'Leerpunt' and 'Leerpunt: '.
    expect(form.top.get('name')).toBe('Lesson');
    expect(form.top.get('title')).toBe('Lesson: ');
    expect(form.top.get('labels')).toBe('[leerpunt]');
  });

  test('leerlus/AC-1: exactly the eight fields (leerlus-herzien/AC-1), in order, with type, label and requirement', () => {
    expect(form.fields.map(({ id, type, label, required }) => ({ id, type, label, required }))).toStrictEqual(
      VELDEN.map(({ id, type, label, required }) => ({ id, type, label, required })),
    );
  });

  test('leerlus/AC-1: soort has exactly the nine options and ladder the place plus the six steps, in order', () => {
    expect(byId('soort')?.options).toStrictEqual(SOORTEN);
    expect(byId('ladder')?.options).toStrictEqual(PLEKKEN);
    const zonderOpties = form.fields.filter((field) => field.type !== 'dropdown').map((field) => field.options);
    expect(zonderOpties.every((options) => options.length === 0)).toBe(true);
  });

  test('leerlus/AC-1: the explanation per field is there literally', () => {
    expect(form.fields.map(({ id, description }) => ({ id, description }))).toStrictEqual(
      VELDEN.map(({ id, description }) => ({ id, description })),
    );
  });
});

describe('leerpunt-sjabloon: no app data', () => {
  test('leerlus/AC-2: outside the eight field ids no input field, no attachment or log type', () => {
    expect(existsSync(TEMPLATE), `${TEMPLATE} missing`).toBe(true);
    const ids = form.fields.map((field) => field.id);
    expect(ids.filter((id) => !VELDEN.some((veld) => veld.id === id))).toStrictEqual([]);
    expect(ids).toHaveLength(VELDEN.length);
    expect(form.fields.filter((field) => !['dropdown', 'textarea', 'input'].includes(field.type))).toStrictEqual([]);
    // `render:` turns a textarea into a log or code block; `extra` catches every key outside the fixed layout.
    expect(formText).not.toMatch(/^\s*render:/m);
    expect(form.fields.flatMap((field) => field.extra)).toStrictEqual([]);
  });

  test('leerlus/AC-2: description, source and reproduction exclude app code, app data or secrets', () => {
    expect(form.top.get('description')).toBe(BESCHRIJVING);
    // CHANGED (leerlus/AC-2): AC text holds, its "Reuse and UX" moved with the form; the same fragments in English (spec english-conversion-strings, part Z); was the four Dutch
    // fragments of the base eb57d97, each the translated form of the same span (two whole sentences, two fragments).
    expect(form.top.get('description')).toContain('no app code, app data or secrets');
    expect(byId('bron')?.description).toContain('No app data, logs or screenshots.');
    expect(byId('reproductie')?.description).toContain('without app code or app data');
    expect(byId('onderbouwing')?.description).toContain('No app code, app data or secrets.');
  });
});

/** The `### ` lines from the fenced code block in the skill that contains `### Kind`. */
function skillHeadings(text: string): string[] {
  const blocks = [...text.matchAll(/^\s*```[^\n]*\n([\s\S]*?)^\s*```\s*$/gm)].map((match) => match[1] ?? '');
  // CHANGED (leerlus/AC-3): AC text holds, its "Reuse and UX" moved with the form; the CLI block of the skill is English (spec english-conversion-strings, part Z); was /^\s*### Soort\s*$/m.
  const block = blocks.find((body) => /^\s*### Kind\s*$/m.test(body)) ?? '';
  return [...block.matchAll(/^\s*### (.+?)\s*$/gm)].map((match) => match[1] ?? '');
}

describe('leerpunt-sjabloon: equal to skill and reviewer', () => {
  test('leerlus/AC-3: the headings of the CLI text in opleveren are the labels of the template, in order', () => {
    const labels = form.fields.map((field) => field.label);
    expect(labels).toStrictEqual(VELDEN.map((veld) => veld.label));
    expect(skillHeadings(read(SKILL))).toStrictEqual(labels);
  });

  test('leerlus/AC-4: reviewer names the same list of kinds as the template', () => {
    const opties = byId('soort')?.options ?? [];
    expect(opties).toStrictEqual(SOORTEN);
    const spans = [...read(REVIEWER).matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? '');
    const start = spans.indexOf(opties[0] ?? '');
    expect(start, 'reviewer.md does not name the first kind as a backtick span').toBeGreaterThanOrEqual(0);
    expect(spans.slice(start, start + opties.length)).toStrictEqual(opties);
  });
});

describe('leerlus-bewijs/AC-9 and AC-10 presorting, metrics and status', () => {
  const VOORSORTEREN = 'docs/operations/leerpunten-voorsorteren.md';

  test('leerlus-bewijs/AC-9: the presorting is in the repo, without an expansion stop, with the two labels as their own bin', () => {
    const tekst = read(VOORSORTEREN);
    expect(tekst).toMatch(/^## Prompt$/m);
    expectAbsent(tekst, /uitbreiding(s)?stop/i, {
      recognizes: ['uitbreidingsstop', 'Uitbreidingstop', 'UITBREIDINGSSTOP'],
    });
    // CHANGED (english-conversion-docs/AC-17): English equivalent of the absence assertion above.
    expectAbsent(tekst, /\b(?:expansion|extension) (?:stop|freeze)\b/i, {
      recognizes: ['expansion stop', 'Extension freeze', 'EXPANSION FREEZE'],
      allows: ['expansion of the template', 'stop the extension work'],
    });
    // CHANGED (english-conversion-docs/AC-17): the bin name is English; was '**Sjabloon of bewijs ontbreekt**'.
    const bak = tekst.split('\n').find((regel) => regel.includes('**Template or evidence missing**')) ?? '';
    expect(bak).toContain('`leerpunt-onvolledig`');
    expect(tekst).toContain('`leerpunt-zonder-bewijs`');
  });

  // CHANGED (gebouwd-zonder-nummer/AC-27, ADR 0104): `status: gebouwd` is converted to `goedgekeurd`; the comment
  // # #538 stays.
  test('leerlus-bewijs/AC-10: spec leerlus is approved and the protocol counts picked up with closing evidence or outdated', () => {
    // The spec names #312; document-status demands the number of the build PR (ADR 0062), so #538.
    // CHANGED (english-conversion-docs/AC-11): spec leerlus is English, its status word is `approved` (D9); the legacy
    // comment # #538 stays. Was /^status: goedgekeurd # #538$/m.
    expect(read('docs/template/specs/leerlus.md')).toMatch(/^status: approved # #538$/m);
    const protocol = read('docs/operations/st-09-praktijkproef.md').replace(/\s+/g, ' ');
    // CHANGED (english-conversion-docs/AC-17): English key words; was /opgepakte leerpunten \(gesloten met sluitbewijs of als achterhaald/.
    expect(protocol).toMatch(/lessons picked up \(closed with closing evidence or as outdated/);
  });
});
