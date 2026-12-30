import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { realTemplateRepository } from '../rails/template-repo-kit';

// CHANGED (template-repo, R-TEST-02: the spec names this file): the template repo comes from `template.repository` in
// .claude/gates.json (the config loaded here) instead of from the constant TEMPLATE_REPOSITORY, which is withdrawn.

const FILE = 'src/core/web/ui/toast.tsx';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const files: Record<string, string> = { [FILE]: 'export const version = 1;\n' };

function write(repository: string) {
  return decide(
    {
      agent_type: 'developer',
      tool_name: 'Write',
      tool_input: { file_path: `/repo/${FILE}`, content: 'export const version = 2;\n' },
    },
    {
      root: '/repo',
      cwd: '/repo',
      config,
      read: (file) => files[file] ?? null,
      committed: () => false,
      isDir: () => false,
      branch: 'fix/toasts',
      authority: {
        registry: { version: 1, requiredChecks: ['gate:fast'], decisions: [] },
        repository,
        branch: 'fix/toasts',
        trusted: (file) => files[file] ?? null,
        working: (file) => files[file] ?? null,
        safe: () => true,
      },
    },
  );
}

test('ADR 0056: the known developer gets the UI scope in the template as a review notice, without a mandate record', () => {
  const result = write(realTemplateRepository());

  expect(result.ask).toEqual([]);
  expect(result.deny).toEqual([]);
  expect(result.context.join('\n')).toContain('functional UI (ADR 0056)');
  // CHANGED (template-repo/AC-4, ADR 0128): the notice names the brief instead of the mini spec.
  expect(result.context).toContain(
    `${FILE}: functional UI (ADR 0056): no prior decision; new behavior starts from a brief in the PR, a new component in the kit from a spec, a limited fix from neither (ADR 0128); the owner reviews it in the PR`,
  );
});

test('ADR 0056: the same source action gives no UI exception in an app; check-core and the lane stay responsible', () => {
  expect(write('owner/app').context.join('\n')).not.toContain('functional UI (ADR 0056)');
});
