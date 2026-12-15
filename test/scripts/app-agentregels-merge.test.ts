import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { planAppInit } from '../../scripts/kit/app-init.mjs';
import { draai, git, nieuweMap, schrijf } from './app-padtabel-fixture';
import { IN_TE_VULLEN, STUB, TEMPLATE_BESTANDEN, skelet } from './app-agentregels-kit';

// app-agentregels/AC-4 (docs/template/specs/app-agentregels.md): an app starts with the output of `app:init` and then fills
// in `docs/app.md`. The template changes `CLAUDE.md`, `AGENTS.md` and a file under `.claude/rules/`, and the app runs
// `git merge template/main`: no conflict, `docs/app.md` unchanged, the three template files with the new content. The app
// history has the template commit with the stub as ancestor (a clone), as after the linking.
const dirs: string[] = [];
const options = { slug: 'urenregistratie', name: 'Urenregistratie', sha: 'abc1234' };
const AGENTREGELS = ['CLAUDE.md', 'AGENTS.md', '.claude/rules/api.md'];
const OUD: Record<string, string> = {
  'CLAUDE.md': '@AGENTS.md\n@docs/app.md\n\nAdditions for Claude Code.\n',
  'AGENTS.md': '# AGENTS.md\n\n## Rules\n\n- Rule one.\n',
  '.claude/rules/api.md': '# API\n\n- Route via defineRoute.\n',
};
const NIEUW: Record<string, string> = {
  'CLAUDE.md': '@AGENTS.md\n@docs/app.md\n\nAdditions for Claude Code.\n\n## Economical with context\n\n- New.\n',
  'AGENTS.md': '# AGENTS.md\n\n## Rules\n\n- Rule one, tightened.\n- Rule two.\n',
  '.claude/rules/api.md': '# API\n\n- Route via defineRoute or definePartnerRoute.\n',
};
const INGEVULD = skelet('Urenregistratie').replace(IN_TE_VULLEN, 'Time tracking for an office of ten people.');

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const lees = (dir: string, rel: string) => readFileSync(path.join(dir, rel), 'utf8');

interface Samenvoeging {
  app: string;
  naInit: string;
  merge: { status: number | null; stderr: string; stdout: string };
  ongemerged: string[];
}

/** Template (base, then the agent rules changed) and app (app:init, docs/app.md filled in), then the merge in the app. */
function bouw(): Samenvoeging {
  const template = nieuweMap('app-agentregels-template-', dirs);
  git(template, 'init', '-q', '-b', 'main');
  schrijf(template, { ...TEMPLATE_BESTANDEN, ...OUD });
  git(template, 'add', '-A');
  git(template, 'commit', '-q', '-m', 'template: base');

  const app = path.join(nieuweMap('app-agentregels-app-', dirs), 'app');
  git(template, 'clone', '-q', '-o', 'template', template, app);
  schrijf(app, Object.fromEntries(planAppInit(app, options).map(({ pad, inhoud }) => [pad, inhoud])));
  const naInit = lees(app, 'docs/app.md');
  git(app, 'add', '-A');
  git(app, 'commit', '-q', '-m', 'chore: rename to urenregistratie');
  schrijf(app, { 'docs/app.md': INGEVULD });
  git(app, 'commit', '-q', '-am', 'docs: describe the app');

  schrijf(template, NIEUW);
  git(template, 'commit', '-q', '-am', 'template: agent rules');
  git(app, 'fetch', '-q', 'template');
  const merge = draai(app, ['git', 'merge', '--no-edit', 'template/main']);
  const ongemerged = git(app, 'diff', '--name-only', '--diff-filter=U').split('\n').filter(Boolean);
  return { app, naInit, merge, ongemerged };
}

describe('app-agentregels/AC-4 a template update in an app with a filled-in docs/app.md', () => {
  test('app-agentregels/AC-4: the app starts with the skeleton of app:init, not with the stub', () => {
    const { naInit } = bouw();

    expect(INGEVULD).not.toBe(skelet('Urenregistratie'));
    expect(naInit).not.toBe(STUB);
    expect(naInit).toBe(skelet('Urenregistratie'));
  });

  test('app-agentregels/AC-4: git merge template/main gives no conflict', () => {
    const { app, merge, ongemerged } = bouw();

    expect(merge.status, `${merge.stdout}\n${merge.stderr}`).toBe(0);
    expect(ongemerged).toStrictEqual([]);
    expect(git(app, 'status', '--porcelain')).toBe('');
    expect(git(app, 'rev-list', '--parents', '-n', '1', 'HEAD').split(' ')).toHaveLength(3);
  });

  test('app-agentregels/AC-4: docs/app.md is unchanged after the merge', () => {
    const { app } = bouw();

    expect(lees(app, 'docs/app.md')).toBe(INGEVULD);
    expect(git(app, 'diff', '--name-only', 'HEAD~1', 'HEAD').split('\n').toSorted()).toStrictEqual(
      [...AGENTREGELS].toSorted(),
    );
  });

  test.each(AGENTREGELS)('app-agentregels/AC-4: %s has the new content of the template after the merge', (bestand) => {
    const { app } = bouw();

    expect(NIEUW[bestand]).not.toBe(OUD[bestand]);
    expect(lees(app, bestand)).toBe(NIEUW[bestand]);
  });
});
