import { readFileSync } from 'node:fs';
import path from 'node:path';

// Reads the token declarations of the three layers (primitive, component, semantic) from the CSS and resolves them, for light and
// dark (spec app-thema, baseline and AC-19). Light = every rule whose selector list contains `:root` (so also
// `:root, [data-app-theme]`); dark = light plus the rules with `[data-theme='dark']`. Order = that of index.css.
export const TOKEN_FILES = [
  'core/web/styles/primitives.css',
  'core/web/styles/components.css',
  'core/web/styles/semantic.css',
] as const;

export type Mode = 'licht' | 'donker';
export type Tokens = Readonly<Record<string, string>>;

const DARK = "[data-theme='dark']";
const MAX_DEPTH = 20;

const readSource = (file: string) => readFileSync(path.join(import.meta.dirname, '../../src', file), 'utf8');

function rules(css: string): { selectors: string[]; body: string }[] {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selectors: (match[1] ?? '').split(',').map((selector) => selector.trim().replace(/"/g, "'")),
    body: match[2] ?? '',
  }));
}

function declarations(body: string): [string, string][] {
  return [...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [
    m[1] ?? '',
    (m[2] ?? '').replace(/\s+/g, ' ').trim(),
  ]);
}

// The raw declarations per mode, in source order: `:root` and `[data-theme='dark']` have the same specificity, so
// in the cascade the later rule wins. A `:root` override in theme.css (after semantic.css) therefore also applies in dark.
export function declaredTokens(css: string, mode: Mode): Map<string, string> {
  const result = new Map<string, string>();
  for (const rule of rules(css)) {
    const applies = rule.selectors.includes(':root') || (mode === 'donker' && rule.selectors.includes(DARK));
    if (applies) for (const [name, value] of declarations(rule.body)) result.set(name, value);
  }
  return result;
}

// Simplifies `max(…)`/`min(…)` when all arguments are equal, or all a number with the same unit: so
// `max(var(--density-focus-ring), 2px)` with `--density-focus-ring: 2px` resolves equal to `2px`, just like the current
// `--focus-ring-width: 2px`. Other functions (`calc()`, mixed units) stay literal.
function simplify(value: string): string {
  let current = value;
  for (let depth = 0; depth < MAX_DEPTH; depth += 1) {
    const next = current.replace(/\b(max|min)\(([^()]*)\)/g, (whole, fn: string, args: string) => {
      const parts = args.split(',').map((part) => part.trim());
      if (parts.every((part) => part === parts[0])) return parts[0] ?? whole;
      const numbers = parts.map((part) => /^(-?[\d.]+)([a-z%]*)$/.exec(part));
      const unit = numbers[0]?.[2];
      if (numbers.some((match) => match === null || match[2] !== unit)) return whole;
      const values = numbers.map((match) => Number(match?.[1]));
      return `${String(fn === 'max' ? Math.max(...values) : Math.min(...values))}${unit ?? ''}`;
    });
    if (next === current) return current;
    current = next;
  }
  return current;
}

// Resolves every `var(--x)` (also `var(--x, terugval)`) in a value, until none is left.
export function resolveValue(values: ReadonlyMap<string, string>, value: string): string {
  let current = value;
  for (let depth = 0; depth < MAX_DEPTH; depth += 1) {
    const next = current.replace(
      /var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g,
      (_whole, name: string, fallback?: string) => {
        const found = values.get(name) ?? fallback?.trim();
        if (found === undefined) throw new Error(`token ${name} missing`);
        return found;
      },
    );
    if (next === current) return simplify(current);
    current = next;
  }
  throw new Error(`var() chain too deep or circular: ${value}`);
}

export function resolveTokens(css: string, mode: Mode): Record<string, string> {
  const declared = declaredTokens(css, mode);
  const names = [...declared.keys()].sort();
  return Object.fromEntries(names.map((name) => [name, resolveValue(declared, declared.get(name) ?? '')]));
}

// The resolved tokens from the current CSS in src/, light and dark.
export function currentTokens(): Record<Mode, Record<string, string>> {
  const css = TOKEN_FILES.map(readSource).join('\n');
  return { licht: resolveTokens(css, 'licht'), donker: resolveTokens(css, 'donker') };
}
