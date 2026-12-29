import path from 'node:path';
import type { Reporter, TestModule } from 'vitest/node';
import { isCi } from './capability.ts';

// Spec tests-naar-vermogen AC-5 and AC-6 (ADR 0088): after every run, counts the skipped and todo tests in the projects unit
// and web. Locally one warning; in CI every skipped test is red, by name. Listed in vitest.config.ts next to the default
// reporter. Tested in test/rails/capability-reporter.test.ts.
const PROJECTS = new Set(['unit', 'web']);

function skipped(modules: readonly TestModule[]): string[] {
  const names: string[] = [];
  for (const module of modules) {
    if (!PROJECTS.has(module.project.name)) continue;
    const file = path.relative(module.project.config.root, module.moduleId);
    for (const test of module.children.allTests())
      if (test.result().state === 'skipped') names.push(`${file} > ${test.fullName}`);
  }
  return names;
}

function reasonCage(modules: readonly TestModule[]): string | null {
  for (const module of modules) {
    if (!PROJECTS.has(module.project.name)) continue;
    const kooi: unknown = Reflect.get(module.project.getProvidedContext(), 'kooi');
    if (typeof kooi !== 'object' || kooi === null) continue;
    const message: unknown = Reflect.get(kooi, 'message');
    if (Reflect.get(kooi, 'kind') === 'start-niet' && typeof message === 'string') return message;
  }
  return null;
}

export default class SkipReporter implements Reporter {
  onTestRunEnd(modules: readonly TestModule[]): void {
    const names = skipped(modules);
    if (names.length === 0) return;
    if (isCi()) {
      for (const name of names) process.stderr.write(`✗ skipped in CI: ${name}; in CI no test is skipped (ADR 0088)\n`);
      process.exitCode = 1;
      return;
    }
    const reason = reasonCage(modules);
    const why = reason === null ? '' : `, because the cage cannot start here (${reason})`;
    process.stdout.write(
      `⚠ skipped: ${String(names.length)} tests${why}; they run in CI, where skipping is red (ADR 0088)\n`,
    );
  }
}
