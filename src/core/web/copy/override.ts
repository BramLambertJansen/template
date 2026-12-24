import { unsafeCast } from '../../shared/unsafe-cast.ts';

type TextFunction = (...args: never[]) => string;

// The shape of T: a text is `string`, a function keeps its parameters and returns `string`.
export type TextsOf<T> = {
  readonly [K in keyof T]: T[K] extends string
    ? string
    : T[K] extends (...args: infer Args) => string
      ? (...args: Args) => string
      : TextsOf<T[K]>;
};

// The same shape, with every key optional at every depth.
export type TextOverrides<T> = {
  readonly [K in keyof T]?: T[K] extends string
    ? string
    : T[K] extends TextFunction
      ? TextsOf<T>[K]
      : TextOverrides<T[K]>;
};

const isGroup = (value: unknown): value is object => typeof value === 'object' && value !== null;

function kind(value: unknown): 'text' | 'function' | 'group' | 'other' {
  if (typeof value === 'string') return 'text';
  if (typeof value === 'function') return 'function';
  return isGroup(value) ? 'group' : 'other';
}

function merge(kit: object, own: object, path: string): object {
  const texts = new Map<string, unknown>(Object.entries(kit));
  for (const [key, value] of Object.entries(own)) {
    const at = path === '' ? key : `${path}.${key}`;
    if (!texts.has(key)) throw new Error(`overrideTexts: unknown key '${at}'`);
    const base = texts.get(key);
    if (kind(value) !== kind(base)) {
      throw new Error(`overrideTexts: '${at}' is a ${kind(base)} in the kit, not a ${kind(value)}`);
    }
    texts.set(key, isGroup(base) && isGroup(value) ? merge(base, value, at) : value);
  }
  return Object.fromEntries(texts);
}

// The kit texts with the own texts of an app over them, at every depth. An unknown key and another kind (text, function,
// group) throw with the path of the key. Neither argument changes.
export function overrideTexts<const T extends object>(kit: T, own: TextOverrides<T>): TextsOf<T> {
  return unsafeCast<TextsOf<T>>(
    merge(kit, own, ''),
    'merge keeps the keys and kinds of the kit texts, checked at run time',
  );
}
