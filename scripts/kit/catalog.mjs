// Framework §7: discover UI from source code, index it for reuse, require reachable examples and all finite variants.
// No exception list. The same AST index feeds facts.mjs and the visible component index (Vite plugin).
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { coverage } from './catalog-graph.ts';
import { barrelExports, hiddenKitNames, isUiFile, kitExports, relativeFile, uiSource } from './catalog-source.ts';
import { keysOf } from './code-map.mjs';
import { purposeOf, purposeReport } from './component-search.mjs';
import { screenTableErrors } from './screen-table.mjs';
import { STYLE_BOOK, styleBookErrors } from './style-book.mjs';

/** @param {string} [root] */
export function components(root = '.', source = uiSource(root)) {
  const exports = barrelExports(source);
  return source.components.map(({ name, source, isPublic, variants, symbol, top }) => ({
    name,
    source,
    isPublic,
    variants,
    purpose: purposeOf(top),
    importNames: exports.get(symbol) ?? [],
  }));
}

/** @param {string} [root] @returns {string[]} */
export function catalogueErrors(root = '.', source = uiSource(root)) {
  const shown = coverage(source);
  const barrels = { app: barrelExports(source), kit: kitExports(source), hidden: hiddenKitNames(source) };
  const errors = source.components.flatMap((component) => {
    const missing = barrelErrors(component, barrels);
    if (!shown.rendered.has(component.symbol))
      missing.push(`${component.name}: no reachable example on /design-system (${component.source})`);
    for (const [property, values] of Object.entries(component.variants)) {
      for (const value of values) {
        if (!shown.variants.get(component.symbol)?.get(property)?.has(value))
          missing.push(`${component.name}: example for ${property}="${value}" missing`);
      }
    }
    return missing;
  });
  const hidden = barrels.hidden.map(
    (name) => `${name}: src/web/ui/index.ts hides the export of src/web/ui/kit.ts, give the own one another name`,
  );
  return [...source.errors, ...hidden, ...errors, ...hookErrors(source, shown)];
}

/**
 * A core component belongs in kit.ts (when that file exists), every public component in index.ts. A hidden kit name has
 * its own message and gets no "missing" one.
 * @param {import('./catalog-source.ts').UiComponent} component
 * @param {{ app: Map<ts.Symbol, string[]>, kit: Map<ts.Symbol, string[]> | undefined, hidden: string[] }} barrels
 * @returns {string[]}
 */
function barrelErrors({ name, source, isPublic, symbol }, { app, kit, hidden }) {
  if (!isPublic || kit?.get(symbol)?.some((name) => hidden.includes(name))) return [];
  if (kit !== undefined && source.startsWith('src/core/web/ui/') && !kit.has(symbol))
    return [`${name}: missing from src/web/ui/kit.ts (${source})`];
  return app.has(symbol) ? [] : [`${name}: missing from src/web/ui/index.ts (${source})`];
}

/** @param {import('./catalog-source.ts').UiSource} source @param {import('./catalog-graph.ts').Coverage} shown */
function hookErrors(source, shown) {
  const hooks = source.files
    .filter((file) => isUiFile(relativeFile(source.root, file.fileName)))
    .flatMap((file) => file.statements.filter(ts.isFunctionDeclaration))
    .filter(
      (node) =>
        node.name !== undefined &&
        /^use[A-Z]/.test(node.name.text) &&
        node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword),
    );
  return hooks.flatMap((node) => {
    const signature = source.checker.getSignatureFromDeclaration(node);
    if (signature === undefined) return [];
    return signature
      .getReturnType()
      .getProperties()
      .flatMap((method) => {
        const own = method.declarations?.some((declaration) =>
          isUiFile(relativeFile(source.root, declaration.getSourceFile().fileName)),
        );
        const callable = source.checker.getTypeOfSymbolAtLocation(method, node).getCallSignatures().length > 0;
        return own && callable && !shown.called.has(method)
          ? [`${node.name?.text ?? ''}: reachable example for .${method.name}() missing`]
          : [];
      });
  });
}

/** @param {string} file @returns {string | null} */
const textOf = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null);

/** The table of screens against the route tree (spec screen-check); without a route tree typecheck fails already. */
function screenErrors() {
  const routeTree = textOf('src/web/routeTree.gen.ts');
  if (routeTree === null) return [];
  return screenTableErrors({
    routeTree,
    routeFile: (file) => textOf(`src/web/${file}.tsx`) ?? textOf(`src/web/${file}.ts`),
    table: textOf('e2e/screens.ts'),
    runner: existsSync('e2e/screens.spec.ts'),
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const source = uiSource();
  const purpose = purposeReport(source, keysOf);
  const book = textOf(STYLE_BOOK);
  const errors = [
    ...catalogueErrors('.', source),
    ...purpose.errors,
    ...styleBookErrors(purpose.own, book, keysOf),
    ...screenErrors(),
  ];
  if (errors.length > 0) {
    console.error(`✗ check:catalog\n${errors.map((error) => `  - ${error}`).join('\n')}`);
    process.exit(1);
  }
  console.info(
    `✓ check:catalog: ${String(components('.', source).length)} UI components with reachable examples and variants`,
  );
}
