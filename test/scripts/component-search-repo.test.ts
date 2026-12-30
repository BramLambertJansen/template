import { execFile, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import ts from 'typescript';
import { describe, expect, test, vi } from 'vitest';
import { keysOf } from '../../scripts/kit/code-map.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import questions from './fixtures/component-search/questions.json' with { type: 'json' };

// The component search on this repo (docs/template/specs/component-search.md, factory only).
// Every run builds the TypeScript program of the whole app.
vi.setConfig({ testTimeout: 90_000 });
const REPO = path.join(import.meta.dirname, '../..');
const KIT = 'src/web/ui/kit.ts';
const run = (script: string, ...args: string[]) =>
  spawnSync(process.execPath, [path.join(REPO, 'scripts/kit', script), ...args], {
    cwd: REPO,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });

const parse = (file: string) => ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
const PASCAL = /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/;

/** The value exports in PascalCase of `kit.ts`, as written: read without the program of the catalogue. */
function kitNames(): { name: string; from: string }[] {
  return parse(path.join(REPO, KIT)).statements.flatMap((statement) => {
    if (!ts.isExportDeclaration(statement) || statement.isTypeOnly) return [];
    const clause = statement.exportClause;
    const spec = statement.moduleSpecifier;
    if (clause === undefined || !ts.isNamedExports(clause) || spec === undefined || !ts.isStringLiteral(spec))
      return [];
    const from = spec.text.startsWith('#core/')
      ? path.join(REPO, 'src/core', spec.text.slice('#core/'.length))
      : path.join(REPO, 'src/web/ui', spec.text);
    return clause.elements
      .filter((element) => !element.isTypeOnly && PASCAL.test(element.name.text))
      .map((element) => ({ name: element.name.text, from }));
  });
}

/** The second names among them: `export { SidebarShell as AppShell } from …` in the file that `kit.ts` points to. */
function aliases(): Map<string, string> {
  return new Map(
    kitNames().flatMap(({ name, from }) =>
      parse(from).statements.flatMap((statement) => {
        if (!ts.isExportDeclaration(statement)) return [];
        const clause = statement.exportClause;
        if (clause === undefined || !ts.isNamedExports(clause)) return [];
        return clause.elements.flatMap((element): [string, string][] =>
          element.name.text === name && element.propertyName !== undefined
            ? [[name, element.propertyName.getText()]]
            : [],
        );
      }),
    ),
  );
}

describe('component search on this repo: the framework components', () => {
  test('component-search/AC-15: exactly the names that kit.ts exports, an alias with its component', () => {
    const result = run('code-map.mjs', '--components', '--all');
    expect(result.status, result.stderr).toBe(0);
    const [, list = ''] = /^Framework components \(\d+\): (.*)$/m.exec(result.stdout) ?? [];
    const found = new Set(list.split(', '));
    const plain = new Set(kitNames().map(({ name }) => name));
    expect(plain.size).toBeGreaterThan(50);
    const second = aliases();
    expect(second.get('AppShell')).toBe('SidebarShell');
    expect([...found].filter((name) => !plain.has(name))).toStrictEqual([]);
    const missing = [...plain].filter((name) => !found.has(name) && !found.has(second.get(name) ?? ''));
    expect(missing).toStrictEqual([]);
  });
});

/** The names of the first five hits under `framework`, every import name of a hit. */
function firstFive(stdout: string): string[] {
  const lines = stdout.split('\n');
  const start = lines.findIndex((line) => /^framework \(\d+ of \d+\)$/.test(line));
  if (start === -1) return [];
  const hits: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith('- ')) break;
    hits.push(line.slice(2).split(' · ')[0] ?? '');
  }
  return hits.slice(0, 5).flatMap((hit) => hit.split(', '));
}

describe('component search on this repo: the questions', () => {
  test('component-search/AC-16: 25 questions, each for a component of the kit, at least 12 without its name', () => {
    expect(questions).toHaveLength(25);
    expect(new Set(questions.map(({ component }) => component)).size).toBe(25);
    const plain = new Set(kitNames().map(({ name }) => name));
    expect(questions.filter(({ component }) => !plain.has(component))).toStrictEqual([]);
    const without = questions.filter(({ component, question }) => {
      const asked = new Set(keysOf(question));
      return keysOf(component).every((word) => !asked.has(word));
    });
    expect(without.length).toBeGreaterThanOrEqual(12);
  });

  // Concurrent: each case is its own process. A miss is repaired in the line, never in the fixture.
  test.concurrent.for(questions)(
    'component-search/AC-16: $component is among the first five for "$question"',
    async ({ component, question }, context) => {
      const script = path.join(REPO, 'scripts/kit/code-map.mjs');
      const answer = await promisify(execFile)(process.execPath, [script, '--components', question], { cwd: REPO });
      context.expect(firstFive(answer.stdout), answer.stdout).toContain(component);
    },
  );
});

describe('component search on this repo: facts.mjs', () => {
  test('component-search/AC-25: where --components gives the answer of the standalone script', () => {
    const own = run('code-map.mjs', '--components', 'button', '--json');
    const facts = run('facts.mjs', 'where', '--components', 'button', '--json');
    expect(own.status, own.stderr).toBe(0);
    expect(facts.status, facts.stderr).toBe(0);
    const json = (text: string) => unsafeCast<{ components: unknown }>(JSON.parse(text), 'the --json answer');
    expect(json(own.stdout).components).toBeDefined();
    expect(json(facts.stdout)).toStrictEqual(json(own.stdout));
  });

  test('component-search/AC-25: the heading of facts components names the search', () => {
    const result = run('facts.mjs', 'components');
    expect(result.status, result.stderr).toBe(0);
    const [heading = ''] = result.stdout.split('\n').filter((line) => line.startsWith('## components'));
    expect(heading).toMatch(/; search on purpose: node scripts\/kit\/code-map\.mjs --components <words>\)?$/);
  });
});
