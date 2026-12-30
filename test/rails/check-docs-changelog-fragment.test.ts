import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { codeownersText } from '../../scripts/kit/codeowners.mjs';
import { NEW_ALWAYS_ASK, fresh } from './path-table-kit.ts';

// template-release/AC-1 (docs/template/specs/template-release.md): check-docs accepts a valid changelog fragment in
// docs/template-changelog.d/ and is red with `docs:changelog-fragment:<bestand>` and the reason for an invalid
// fragment.
// Temporary git repos, otherwise clean (the fixture has no other violation). `README.md` in the directory is not a
// fragment. The spec leaves the exact text of a reason open; the test checks the key word and that each reason is its
// own report.
const REPOSITORY = 'acme/template';
const MAP = 'docs/template-changelog.d';
const KEY = 'docs:changelog-fragment:';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(root: string, files: Record<string, string>) {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
}

/** A temporary git repo; `template: true` sets `maintenance.repository` in `.claude/gates.json` (the template itself). */
function repo(setup: { template: boolean; fragments: Record<string, string> }): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-changelog-fragment-'));
  dirs.push(root);
  const gates = {
    ...fresh(),
    template: { repository: REPOSITORY },
    ...(setup.template ? { maintenance: { repository: REPOSITORY } } : {}),
  };
  write(root, {
    'package.json': JSON.stringify({ scripts: {} }),
    '.github/CODEOWNERS': codeownersText(gates, 'eigenaar'),
    '.claude/settings.json': JSON.stringify({
      permissions: { ask: NEW_ALWAYS_ASK.map((glob) => `Edit(${glob})`) },
    }),
    '.claude/gates.json': JSON.stringify(gates),
    ...Object.fromEntries(Object.entries(setup.fragments).map(([name, text]) => [`${MAP}/${name}`, text])),
  });
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

/** The reports about fragments; any other violation in the fixture is itself an error. */
async function fragmentMessages(setup: {
  template: boolean;
  fragments: Record<string, string>;
}): Promise<{ key: string; message: string }[]> {
  const all = await docsViolations(repo(setup));
  expect(all.filter(({ key }) => !key.startsWith(KEY))).toStrictEqual([]);
  return all.map(({ key, message }) => ({ key, message }));
}

const fragment = (kind: string, rest: string): string => `---\nsoort: ${kind}\n---\n\n${rest}`;
const VALID = fragment('toegevoegd', '- A change, with spec and path.\n');
const WITH_UPDATE = fragment('gewijzigd', '- A change.\n\n### Bij een update\n\n- Do this in the app.\n');

describe('template-release/AC-1: a valid fragment is green', () => {
  test.each(['toegevoegd', 'gewijzigd', 'opgelost', 'verwijderd', 'documentatie'])(
    'template-release/AC-1: kind %s',
    async (kind) => {
      const messages = await fragmentMessages({
        template: false,
        fragments: { 'docs-spec-template-release.md': fragment(kind, '- A change.\n') },
      });

      expect(messages).toStrictEqual([]);
    },
  );

  test('template-release/AC-1: a fragment with "### Bij een update" and a list item below it, in the template and in an app', async () => {
    const fragments = { 'chore-template-release-0-3-0.md': WITH_UPDATE, 'docs-spec-template-release-2.md': VALID };

    expect(await fragmentMessages({ template: true, fragments })).toStrictEqual([]);
    expect(await fragmentMessages({ template: false, fragments })).toStrictEqual([]);
  });

  test('template-release/AC-1: README.md in the directory is not checked as a fragment', async () => {
    const messages = await fragmentMessages({
      template: false,
      fragments: {
        'README.md': '# Fragments\n\nNo front matter and no kind; this is an explanation.\n',
        'one.md': VALID,
      },
    });

    expect(messages).toStrictEqual([]);
  });
});

describe('template-release/AC-1: an invalid fragment is red with docs:changelog-fragment:<bestand> and the reason', () => {
  test.each([
    { name: 'without a kind (no front matter)', file: 'bare.md', text: '- A change.\n', reason: /kind/ },
    {
      name: 'with an unknown kind',
      file: 'unknown.md',
      text: fragment('new', '- A change.\n'),
      reason: /kind/,
    },
    {
      name: 'with an empty kind',
      file: 'empty-kind.md',
      text: '---\nsoort:\n---\n\n- A change.\n',
      reason: /kind/,
    },
    {
      name: 'without a list item',
      file: 'without-list.md',
      text: fragment('opgelost', 'Only a paragraph.\n'),
      reason: /list item/,
    },
    {
      name: 'without any content',
      file: 'without-content.md',
      text: '---\nsoort: opgelost\n---\n',
      reason: /list item/,
    },
    {
      name: 'with a ### heading other than "Bij een update"',
      file: 'other-heading.md',
      text: fragment('toegevoegd', '- A change.\n\n### Added\n\n- One more.\n'),
      reason: /heading/,
    },
    {
      name: 'with a ## heading',
      file: 'large-heading.md',
      text: fragment('toegevoegd', '## A heading\n\n- A change.\n'),
      reason: /heading/,
    },
    {
      name: 'with "### Bij een update" without a list item',
      file: 'update-empty.md',
      text: fragment('toegevoegd', '- A change.\n\n### Bij een update\n\nNo list.\n'),
      reason: /Bij een update/,
    },
    {
      name: 'with "### Bij een update" as the last line',
      file: 'update-end.md',
      text: fragment('toegevoegd', '- A change.\n\n### Bij een update\n'),
      reason: /Bij een update/,
    },
    { name: 'with capitals in the file name', file: 'Capital.md', text: VALID, reason: /name/i },
    { name: 'with an underscore in the file name', file: 'with_underscore.md', text: VALID, reason: /name/i },
    { name: 'with a file name that starts with a dash', file: '-dash.md', text: VALID, reason: /name/i },
    { name: 'with a dot in the file name', file: 'a.b.md', text: VALID, reason: /name/i },
  ])('template-release/AC-1: $name', async ({ file, text, reason }) => {
    const messages = await fragmentMessages({ template: false, fragments: { [file]: text } });

    expect(messages).toHaveLength(1);
    expect(messages[0]?.key.startsWith(KEY)).toBe(true);
    expect(messages[0]?.key.endsWith(file)).toBe(true);
    expect(messages[0]?.message).toMatch(reason);
  });

  test('template-release/AC-1: each invalid fragment gives its own report beside the valid one', async () => {
    const messages = await fragmentMessages({
      template: true,
      fragments: {
        'good.md': VALID,
        'wrong-one.md': fragment('new', '- A change.\n'),
        'wrong-two.md': fragment('opgelost', 'No list.\n'),
      },
    });

    expect(messages.map(({ key }) => key.slice(key.lastIndexOf(':') + 1)).toSorted()).toStrictEqual([
      'wrong-one.md',
      'wrong-two.md',
    ]);
  });
});
