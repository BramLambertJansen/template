// Spec workflow-shared-steps: no YAML package is a dependency, so this reads lines and knows four forms only:
// `- &name` above its step, `- *name`, `run: &name |` and `run: *name`. It throws on the other usual forms, not on every form YAML knows; AC-6 and AC-7 cover the rest.

/** A named step or script; `column` is that of the dash (step) or of the key `run` (script). */
type Anchor = { kind: 'step' | 'script'; column: number; line: number; body: string[] };

type State = {
  out: string[];
  anchors: Map<string, Anchor>;
  /** The open block scalar: deeper lines are text, not YAML. */
  block: { column: number; script?: Anchor | undefined } | null;
  /** The anchored step that is being read. */
  step: Anchor | null;
};

type Line = { text: string; number: number };

const STEP_FORM = /^( *)- ([&*])([\w-]+)$/;
const SCRIPT_ANCHOR = /^( *(?:- )?)run: &([\w-]+) \|$/;
const SCRIPT_ALIAS = /^( *(?:- )?)run: \*([\w-]+)$/;
const KEY = /^(?:"[^"]*"|'[^']*'|[^\s&*[{"'|>][^:]*): +/;
const BLOCK_SCALAR = /^(?:&[\w-]+ +)?[|>][+-]?[1-9]?[+-]?$/;

const fail = (line: number, message: string): never => {
  throw new Error(`workflow, line ${String(line)}: ${message}`);
};

function emit(state: State, text: string): void {
  state.out.push(text);
  state.step?.body.push(text);
}

function define(state: State, name: string, anchor: Anchor): Anchor {
  if (state.step !== null) fail(anchor.line, `anchor &${name} inside an anchored step`);
  if (state.anchors.has(name)) fail(anchor.line, `anchor &${name} is defined twice`);
  state.anchors.set(name, anchor);
  return anchor;
}

/** The text of the anchor that `*name` stands for; blank lines after it belong to the place of the anchor. */
function written(state: State, name: string, use: Omit<Anchor, 'body'>): string[] {
  const anchor = state.anchors.get(name);
  if (anchor?.kind !== use.kind) return fail(use.line, `alias *${name} has no ${use.kind} anchor above it`);
  if (anchor.column !== use.column) fail(use.line, `alias *${name} stands in another column than its anchor`);
  return anchor.body.slice(0, anchor.body.findLastIndex((text) => text.trim() !== '') + 1);
}

/** Writes out the line when it has one of the four forms; false for every other line. */
function form(state: State, { text, number }: Line): boolean {
  const [, indent = '', sign, stepName = ''] = STEP_FORM.exec(text) ?? [];
  if (sign !== undefined) {
    const use = { kind: 'step' as const, column: indent.length, line: number };
    if (sign === '&') state.step = define(state, stepName, { ...use, body: [] });
    else for (const body of written(state, stepName, use)) emit(state, body);
    return true;
  }
  const [, anchored, name = ''] = SCRIPT_ANCHOR.exec(text) ?? [];
  if (anchored !== undefined) {
    const column = anchored.length;
    const script = define(state, name, { kind: 'script', column, line: number, body: [] });
    emit(state, `${anchored}run: |`);
    state.block = { column, script };
    return true;
  }
  const [, aliased, used = ''] = SCRIPT_ALIAS.exec(text) ?? [];
  if (aliased === undefined) return false;
  const body = written(state, used, { kind: 'script', column: aliased.length, line: number });
  emit(state, `${aliased}run: |`);
  for (const script of body) emit(state, script);
  return true;
}

/** A line without one of the four forms: refused when a node on it starts with `&` or `*`, or it merges. */
function plain(state: State, { text, number }: Line, bare: string): void {
  const prefix = /^ *(?:- +)*/.exec(bare)?.[0] ?? '';
  const rest = bare.slice(prefix.length);
  const value = rest.replace(KEY, '');
  const flow = /^[[{]/.test(value) && /[[{,:] *[&*][\w-]/.test(value);
  if (/^[&*]/.test(rest) || /^[&*]/.test(value) || /^(["']?)<<\1:/.test(rest) || flow) {
    fail(number, `unknown form of anchor, alias or merge key: ${bare.trim()}`);
  }
  if (BLOCK_SCALAR.test(value)) state.block = { column: prefix.length };
  emit(state, text);
}

function read(state: State, line: Line): void {
  const indent = line.text.search(/\S/);
  if (state.block !== null && (indent === -1 || indent > state.block.column)) {
    emit(state, line.text);
    state.block.script?.body.push(line.text);
    return;
  }
  state.block = null;
  // Comments and blank lines stay where they stand; an alias does not repeat them.
  if (indent === -1 || line.text[indent] === '#') {
    state.out.push(line.text);
    return;
  }
  let { text } = line;
  if (state.step?.body.length === 0) {
    // The dash of `- &name` goes onto the first key of the step.
    if (indent !== state.step.column + 2) fail(line.number, 'the step of an anchor starts two columns further');
    text = `${' '.repeat(state.step.column)}- ${text.slice(indent)}`;
  } else if (state.step !== null && indent <= state.step.column) {
    state.step = null;
  }
  const bare = text.replace(/\s+#.*$/, '').trimEnd();
  if (!form(state, { text: bare, number: line.number })) plain(state, { text, number: line.number }, bare);
}

/** The text of a workflow with every YAML alias written out and the anchors removed (spec workflow-shared-steps). */
export function expandAliases(text: string): string {
  const state: State = { out: [], anchors: new Map(), block: null, step: null };
  for (const [index, line] of text.split('\n').entries()) read(state, { text: line, number: index + 1 });
  if (state.step?.body.length === 0) fail(state.step.line, 'an anchor without a step below it');
  return state.out.join('\n');
}
