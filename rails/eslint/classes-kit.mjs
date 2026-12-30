// Rail classes-kit (spec app-thema, part B): the kit in src/core/web/ui and src/web/ui sets shape and colour only via
// token classes from @theme and @utility. The rule reads every string in `className`, in `cn(…)` and in `cva(…)`, also in
// a constant in the same file that is read there (`variantClasses[variant]`), and reports per class an arbitrary value
// (`w-[13rem]`, also with `var()`), the form `x-(--y)`, a hex or oklch colour, `!` and `dark:`. Arbitrary variants
// (`[&_svg]:size-4`, `data-[state=open]:`) are allowed. It also reports a `style` with a fixed value; a value computed
// from props or a variable (a progress width) is allowed.

/**
 * The part of an ESTree/JSX node that this rule reads; the rest is untyped behind the index.
 * @typedef {{ type: string, parent?: AstNode | null, [field: string]: unknown }} AstNode
 */

const MESSAGE =
  'In the kit (src/core/web/ui, src/web/ui) no arbitrary value, `x-(--y)`, hex or oklch colour, `!`, `dark:` or ' +
  '`style` with a fixed value ({{what}}). A size or colour becomes a token with a class via `@theme` or `@utility` ' +
  'in src/core/web/styles/; arbitrary variants such as `data-[state=open]:` are allowed (framework §7, spec app-thema).';

const CLASS_FUNCTIONS = new Set(['cn', 'cva']);

/**
 * @param {unknown} value
 * @returns {value is AstNode}
 */
function isNode(value) {
  return typeof value === 'object' && value !== null && typeof Reflect.get(value, 'type') === 'string';
}

/**
 * @param {AstNode | null | undefined} node
 * @param {string} field
 * @returns {AstNode | null}
 */
function kind(node, field) {
  const value = node?.[field];
  return isNode(value) ? value : null;
}

/**
 * Splits a class into variants and base on `:` outside brackets: `data-[a=b]:md:w-4` → ['data-[a=b]', 'md'] and 'w-4'.
 * @param {string} className
 */
function splitVariants(className) {
  const variants = [];
  let depth = 0;
  let begin = 0;
  for (let i = 0; i < className.length; i += 1) {
    const char = className[i];
    if (char === '[' || char === '(') depth += 1;
    else if (char === ']' || char === ')') depth -= 1;
    else if (char === ':' && depth === 0) {
      variants.push(className.slice(begin, i));
      begin = i + 1;
    }
  }
  return { variants, base: className.slice(begin) };
}

/**
 * The reason why a class is not allowed in the kit, or null.
 * @param {string} className
 * @returns {string | null}
 */
export function forbiddenClass(className) {
  const { variants, base } = splitVariants(className);
  if (variants.includes('dark')) return 'dark';
  if (base.startsWith('!') || base.endsWith('!')) return 'important';
  if (base.includes('[')) return 'arbitrary';
  if (/(^|-)\(/.test(base)) return 'css-variabele';
  if (/#[0-9a-f]{3,8}\b|oklch\(/i.test(base)) return 'kleur';
  return null;
}

/** @param {AstNode} value */
function isFixed(value) {
  if (value.type === 'Literal') return true;
  if (value.type === 'TemplateLiteral') return Array.isArray(value['expressions']) && value['expressions'].length === 0;
  return value.type === 'UnaryExpression' && kind(value, 'argument')?.type === 'Literal';
}

/** @param {AstNode} node */
function isKey(node) {
  const parent = node.parent;
  return parent?.type === 'Property' && parent['key'] === node && parent['computed'] !== true;
}

/**
 * @param {AstNode} node
 * @returns {string | null}
 */
function textOf(node) {
  if (node.type === 'Literal' && typeof node['value'] === 'string') return node['value'];
  if (node.type !== 'TemplateElement') return null;
  const cooked = Reflect.get(Object(node['value']), 'cooked');
  return typeof cooked === 'string' ? cooked : '';
}

/** @param {AstNode} node */
function isName(node) {
  if (node.type !== 'Identifier' || isKey(node)) return false;
  const parent = node.parent;
  return !(parent?.type === 'MemberExpression' && parent['property'] === node && parent['computed'] !== true);
}

/**
 * All string and template parts under a node, except keys of an object (cva: `variants: { size: … }`), and the names
 * that are read in them.
 * @param {unknown} node
 * @param {{ strings: AstNode[], names: AstNode[] }} out
 */
function collect(node, out) {
  if (Array.isArray(node)) {
    for (const element of node) collect(element, out);
    return;
  }
  if (!isNode(node)) return;
  if (textOf(node) !== null && !isKey(node)) out.strings.push(node);
  if (isName(node)) out.names.push(node);
  for (const [field, value] of Object.entries(node)) {
    if (field !== 'parent' && typeof value === 'object' && value !== null) collect(value, out);
  }
}

/** @type {import('eslint').Rule.RuleModule} */
const line = {
  meta: {
    type: 'problem',
    docs: { description: 'Only token classes in the UI kit (spec app-thema, part B).' },
    schema: [],
    messages: { forbidden: MESSAGE },
  },
  create(context) {
    // Two sets: a followed initial value can itself be a string (`const k = 'w-[13rem]'`), which then still has to be reported.
    /** @type {WeakSet<object>} */
    const reported = new WeakSet();
    /** @type {WeakSet<object>} */
    const followed = new WeakSet();
    // Every read name with its reference, built once per file (linear; searching all scopes per name was quadratic in
    // the file size).
    /** @type {Map<unknown, import('eslint').Scope.Reference> | null} */
    let index = null;

    function references() {
      if (index === null) {
        const scopes = context.sourceCode.scopeManager?.scopes ?? [];
        index = new Map(scopes.flatMap((scope) => scope.references.map((ref) => [ref.identifier, ref])));
      }
      return index;
    }

    /**
     * The initial value of the variable behind a read name in this file, or null (parameter, import).
     * @param {AstNode} name
     * @returns {AstNode | null}
     */
    function valueFor(name) {
      const def = /** @type {unknown} */ (references().get(name)?.resolved?.defs[0]?.node);
      return isNode(def) && def.type === 'VariableDeclarator' ? kind(def, 'init') : null;
    }

    /** @param {AstNode} node */
    function report(node) {
      for (const className of (textOf(node) ?? '').split(/\s+/)) {
        if (className !== '' && forbiddenClass(className) !== null)
          context.report({ node, messageId: 'forbidden', data: { what: `\`${className}\`` } });
      }
    }

    /** @param {unknown} root */
    function check(root) {
      /** @type {{ strings: AstNode[], names: AstNode[] }} */
      const found = { strings: [], names: [] };
      collect(root, found);
      for (const value of found.names.map(valueFor)) {
        if (value !== null && !followed.has(value)) {
          followed.add(value);
          check(value);
        }
      }
      for (const node of found.strings.filter((s) => !reported.has(s))) {
        reported.add(node);
        report(node);
      }
    }

    /** @param {AstNode} attribute */
    function checkStyle(attribute) {
      const expression = kind(kind(attribute, 'value'), 'expression');
      const properties = expression?.type === 'ObjectExpression' ? expression['properties'] : [];
      const fixed = (Array.isArray(properties) ? properties : [])
        .filter(isNode)
        .find((p) => p.type === 'Property' && isNode(p['value']) && isFixed(p['value']));
      if (fixed !== undefined) context.report({ node: fixed, messageId: 'forbidden', data: { what: 'fixed `style`' } });
    }

    return {
      /** @param {unknown} node */
      JSXAttribute(node) {
        if (!isNode(node)) return;
        const name = kind(node, 'name')?.['name'];
        if (name === 'className') check(node['value']);
        if (name === 'style') checkStyle(node);
      },
      CallExpression(node) {
        if (node.callee.type === 'Identifier' && CLASS_FUNCTIONS.has(node.callee.name)) check(node.arguments);
      },
    };
  },
};

export default line;
