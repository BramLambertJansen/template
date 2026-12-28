// Rail file-system-race (spec file-system-race): a check of a path followed by a read or write of it in the same
// function, the form that CodeQL reports as `js/file-system-race`. Only ES imports of `fs` and `node:fs` count, and only
// a name or a fixed string as the path; CodeQL stays the backstop for the rest.

/**
 * The node types through `eslint`; `estree` is no dependency of this repository.
 * @typedef {Extract<import('eslint').Rule.Node, { type: 'CallExpression' }>} Call
 * @typedef {Extract<Parameters<import('eslint').SourceCode['getScope']>[0], { type: 'Identifier' }>} Id
 */

/**
 * A call of a check or a use in `fs`: its name there, what its path stands for, and the nearest function (or null).
 * @typedef {{ node: Call, name: string, path: unknown, fn: import('eslint').Rule.Node | null }} FsCall
 */

const MESSAGE =
  '{{use}} after {{check}} on the same path: the file can change in between (CodeQL js/file-system-race). ' +
  'Read directly and handle ENOENT; write a new file with the flag wx and handle EEXIST; or keep one file open: ' +
  'openSync, fstatSync, readFileSync(fd). If the check refused a symlink, open with O_NOFOLLOW.';

const CHECKS = new Set(['existsSync', 'statSync', 'lstatSync']);
const USES = new Set(['readFileSync', 'writeFileSync', 'appendFileSync', 'openSync']);
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);

/** @param {import('eslint').Rule.Node} node */
function nearestFunction(node) {
  let parent = node.parent;
  while (parent && !FUNCTIONS.has(parent.type)) parent = parent.parent;
  return parent ?? null;
}

/**
 * CodeQL leaves a read after an exists check out.
 * @param {FsCall} check
 * @param {FsCall} use
 */
function counts(check, use) {
  if (check.name === 'existsSync' && use.name === 'readFileSync') return false;
  return check.path === use.path && check.fn === use.fn && (check.node.range?.[0] ?? 0) < (use.node.range?.[0] ?? 0);
}

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
  meta: {
    type: 'problem',
    docs: { description: 'No check of a path followed by a read or write of it (spec file-system-race).' },
    schema: [],
    messages: { race: MESSAGE },
  },
  create(context) {
    /** @type {FsCall[]} */
    const calls = [];

    /** @param {Id} id */
    function variableOf(id) {
      /** @type {import('eslint').Scope.Scope | null} */
      let scope = context.sourceCode.getScope(id);
      while (scope !== null && !scope.set.has(id.name)) scope = scope.upper;
      return scope?.set.get(id.name);
    }

    /**
     * The name in `fs` behind an imported identifier, `*` for the module itself, or null.
     * @param {Id} id
     */
    function importedName(id) {
      const def = variableOf(id)?.defs[0];
      if (def?.type !== 'ImportBinding') return null;
      const source = def.parent?.type === 'ImportDeclaration' ? def.parent.source.value : null;
      if (source !== 'fs' && source !== 'node:fs') return null;
      if (def.node.type !== 'ImportSpecifier') return '*';
      return def.node.imported.type === 'Identifier' ? def.node.imported.name : null;
    }

    /** @param {Call['callee']} callee */
    function nameInFs(callee) {
      if (callee.type === 'Identifier') return importedName(callee);
      if (callee.type !== 'MemberExpression' || callee.computed) return null;
      const { object, property } = callee;
      if (object.type !== 'Identifier' || property.type !== 'Identifier') return null;
      return importedName(object) === '*' ? property.name : null;
    }

    /**
     * The same value for the same path: the variable behind a name (a global by its name) or a fixed string; else null.
     * @param {Call['arguments'][number] | undefined} argument
     */
    function pathOf(argument) {
      if (argument?.type === 'Identifier') return variableOf(argument) ?? `name:${argument.name}`;
      if (argument?.type === 'Literal') return typeof argument.value === 'string' ? `text:${argument.value}` : null;
      if (argument?.type !== 'TemplateLiteral' || argument.expressions.length > 0) return null;
      return `text:${argument.quasis[0]?.value.cooked}`;
    }

    return {
      CallExpression(node) {
        const name = nameInFs(node.callee);
        if (name === null || (!CHECKS.has(name) && !USES.has(name))) return;
        const path = pathOf(node.arguments[0]);
        if (path !== null) calls.push({ node, name, path, fn: nearestFunction(node) });
      },
      'Program:exit'() {
        // The calls stand in the order of the source, so the last check found is the last one before the use.
        const checks = calls.filter((call) => CHECKS.has(call.name));
        for (const use of calls.filter((call) => USES.has(call.name))) {
          const check = checks.filter((candidate) => counts(candidate, use)).at(-1);
          if (check !== undefined)
            context.report({ node: use.node, messageId: 'race', data: { use: use.name, check: check.name } });
        }
      },
    };
  },
};

export default rule;
