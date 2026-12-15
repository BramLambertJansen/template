import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  TEMPLATE_URL_FIXTURE,
  draai,
  git,
  leesResultaat,
  maakFixture,
  ruimOp,
  schrijvendeGhAanroepen,
  type Fixture,
} from './nieuwe-app-kit.ts';

// Tests for `koppel` of scripts/kit/nieuwe-app.mjs (spec nieuwe-app-script, AC-3, AC-4 and the koppel part of AC-5),
// written before the build. The fake template is a local repo; the fixture repo redirects the https URL to that
// directory with `url.<pad>.insteadOf`, so `git fetch` works without a network and the remote URL in the config stays
// the https URL.
afterEach(ruimOp);

const ouders = (fx: Fixture, rev = 'HEAD'): string[] =>
  git(fx.repo, 'rev-list', '--parents', '-n', '1', rev).split(' ').slice(1);
const onderwerp = (fx: Fixture): string => git(fx.repo, 'log', '-1', '--format=%s');

function toestand(fx: Fixture): Record<string, string> {
  return {
    head: git(fx.repo, 'rev-parse', 'HEAD'),
    remotes: git(fx.repo, 'remote', '-v'),
    refs: git(fx.repo, 'for-each-ref', 'refs/remotes'),
    status: git(fx.repo, 'status', '--porcelain'),
  };
}

function commitBestand(fx: Fixture, naam: string, bericht: string): void {
  writeFileSync(path.join(fx.repo, naam), `${bericht}\n`);
  git(fx.repo, 'add', '-A');
  git(fx.repo, 'commit', '-q', '-m', bericht);
}

describe('nieuwe-app-script/AC-3: koppel on a fresh fixture', () => {
  test('nieuwe-app-script/AC-3 koppel makes a merge with two parents, an empty diff and push URL DISABLED', () => {
    const fx = maakFixture();
    const vooraf = git(fx.repo, 'rev-parse', 'HEAD');
    const r = draai(fx, ['koppel']);
    expect(r.status, r.uit).toBe(0);
    expect(ouders(fx)).toHaveLength(2);
    expect(ouders(fx)[0]).toBe(vooraf);
    expect(git(fx.repo, 'diff', 'HEAD~1', '--stat'), 'the merge does not change the content').toBe('');
    expect(git(fx.repo, 'config', '--get', 'remote.template.pushurl')).toBe('DISABLED');
    expect(git(fx.repo, 'config', '--get', 'remote.template.url')).toBe(TEMPLATE_URL_FIXTURE);
    expect(ouders(fx)[1]).toBe(git(fx.template, 'rev-parse', 'HEAD'));
    expect(onderwerp(fx)).toBe(`chore: link to template (${git(fx.repo, 'rev-parse', '--short', 'template/main')})`);
  });

  test('nieuwe-app-script/AC-3 the result names the merge commit as head and the full template sha and tree ID', () => {
    const fx = maakFixture();
    const r = draai(fx, ['koppel']);
    expect(r.status, r.uit).toBe(0);
    const resultaat = leesResultaat(fx.repo, 'koppel');
    expect(resultaat.head).toBe(git(fx.repo, 'rev-parse', 'HEAD'));
    expect(resultaat.uitslag).toBe('ok');
    const waarden = Object.values(resultaat.gegevens ?? {}).map(String);
    expect(waarden, 'gegevens contains the full template sha').toContain(git(fx.template, 'rev-parse', 'HEAD'));
    expect(waarden, 'gegevens contains the tree ID').toContain(git(fx.template, 'rev-parse', 'HEAD^{tree}'));
    expect(r.stdout).toMatch(/^nieuwe-app koppel: ok \(\d+ steps\) → \.template\/nieuwe-app-koppel\.json$/m);
  });

  test('nieuwe-app-script/AC-3 a second run is skipped with exit code 0 and leaves HEAD in place', () => {
    const fx = maakFixture();
    draai(fx, ['koppel']);
    const vooraf = git(fx.repo, 'rev-parse', 'HEAD');
    const r = draai(fx, ['koppel']);
    expect(r.status, r.uit).toBe(0);
    expect(r.stdout).toContain('· already linked to template/main (skipped)');
    expect(git(fx.repo, 'rev-parse', 'HEAD')).toBe(vooraf);
  });

  test('nieuwe-app-script/AC-3 also after an extra rename commit above the merge a second run is skipped', () => {
    const fx = maakFixture();
    draai(fx, ['koppel']);
    commitBestand(fx, 'hernoemd.txt', 'chore: rename to mijn-app');
    const vooraf = git(fx.repo, 'rev-parse', 'HEAD');
    const r = draai(fx, ['koppel']);
    expect(r.status, r.uit).toBe(0);
    expect(r.stdout).toContain('· already linked to template/main (skipped)');
    expect(git(fx.repo, 'rev-parse', 'HEAD')).toBe(vooraf);
  });

  test('nieuwe-app-script/AC-3 an existing remote template with the right URL and push URL DISABLED without a merge links with 0', () => {
    const fx = maakFixture();
    git(fx.repo, 'remote', 'add', 'template', TEMPLATE_URL_FIXTURE);
    git(fx.repo, 'remote', 'set-url', '--push', 'template', 'DISABLED');
    const r = draai(fx, ['koppel']);
    expect(r.status, r.uit).toBe(0);
    expect(ouders(fx)).toHaveLength(2);
    expect(git(fx.repo, 'diff', 'HEAD~1', '--stat')).toBe('');
  });

  test('nieuwe-app-script/AC-3 a remote template with another URL gives exit code 1 and leaves HEAD unchanged', () => {
    const fx = maakFixture();
    const andere = 'https://github.com/iemand/anders.git';
    git(fx.repo, 'remote', 'add', 'template', andere);
    git(fx.repo, 'remote', 'set-url', '--push', 'template', 'DISABLED');
    const vooraf = git(fx.repo, 'rev-parse', 'HEAD');
    const r = draai(fx, ['koppel']);
    expect(r.status, r.uit).toBe(1);
    expect(r.stdout).toContain(`✗ remote template points to ${andere}, expected ${TEMPLATE_URL_FIXTURE}`);
    expect(r.stdout).toContain('→ stop and put it to the owner (docs/nieuwe-app.md, 5.1)');
    expect(git(fx.repo, 'rev-parse', 'HEAD')).toBe(vooraf);
  });
});

describe('nieuwe-app-script/AC-4: koppel refuses a deviating or dirty fixture', () => {
  test('nieuwe-app-script/AC-4 a tree that differs from template/main gives exit code 1 and leaves HEAD unchanged', () => {
    const fx = maakFixture({ extra: { 'extra.txt': 'more than the template\n' } });
    const vooraf = git(fx.repo, 'rev-parse', 'HEAD');
    const r = draai(fx, ['koppel']);
    expect(r.status, r.uit).toBe(1);
    expect(r.stdout).toContain('✗ tree of HEAD differs from template/main; not linked');
    expect(r.stdout).toContain('→ stop and put a recovery choice to the owner (docs/nieuwe-app.md, 5.1)');
    expect(git(fx.repo, 'rev-parse', 'HEAD')).toBe(vooraf);
    expect(ouders(fx)).toHaveLength(0);
    expect(leesResultaat(fx.repo, 'koppel').uitslag).toBe('fout');
  });

  test.each([
    { soort: 'an untracked file', bestand: 'vuil.txt' },
    { soort: 'a changed tracked file', bestand: 'README.md' },
  ])('nieuwe-app-script/AC-4 a dirty worktree ($soort) gives exit code 1 and leaves HEAD unchanged', ({ bestand }) => {
    const fx = maakFixture();
    writeFileSync(path.join(fx.repo, bestand), 'anders\n');
    const vooraf = git(fx.repo, 'rev-parse', 'HEAD');
    const r = draai(fx, ['koppel']);
    expect(r.status, r.uit).toBe(1);
    expect(r.stdout).toContain('✗ working tree not clean');
    expect(r.stdout).toContain('→ commit or restore first; koppel runs only on a fresh copy');
    expect(git(fx.repo, 'rev-parse', 'HEAD')).toBe(vooraf);
  });

  test('nieuwe-app-script/AC-4 with two own commits koppel gives exit code 1 and leaves HEAD unchanged', () => {
    const fx = maakFixture();
    commitBestand(fx, 'one.txt', 'feat: own work');
    const vooraf = git(fx.repo, 'rev-parse', 'HEAD');
    const r = draai(fx, ['koppel']);
    expect(r.status, r.uit).toBe(1);
    expect(r.stdout).toContain('✗');
    expect(git(fx.repo, 'rev-parse', 'HEAD')).toBe(vooraf);
    expect(ouders(fx)).toHaveLength(1);
  });

  test('nieuwe-app-script/AC-4 an error writes herstel and uitslag fout in the result file', () => {
    const fx = maakFixture();
    writeFileSync(path.join(fx.repo, 'vuil.txt'), 'x\n');
    const r = draai(fx, ['koppel']);
    const resultaat = leesResultaat(fx.repo, 'koppel');
    expect(r.status).toBe(1);
    expect(resultaat.uitslag).toBe('fout');
    expect(resultaat.stappen.some((s) => s.status === 'fout' && s.herstel !== null)).toBe(true);
  });
});

describe('nieuwe-app-script/AC-5: koppel --dry-run changes nothing', () => {
  test('nieuwe-app-script/AC-5 koppel --dry-run leaves HEAD, remotes, refs/remotes and worktree equal and does not call gh to write', () => {
    const fx = maakFixture();
    const vooraf = toestand(fx);
    const r = draai(fx, ['koppel', '--dry-run']);
    expect(r.status, r.uit).toBe(0);
    expect(toestand(fx)).toStrictEqual(vooraf);
    expect(schrijvendeGhAanroepen(fx)).toStrictEqual([]);
    expect(r.stdout).toMatch(/^\(dry-run\) /m);
    const resultaat = leesResultaat(fx.repo, 'koppel');
    expect(resultaat.dryRun).toBe(true);
    expect(resultaat.head, 'head stays the existing HEAD').toBe(vooraf['head']);
  });

  test('nieuwe-app-script/AC-5 koppel --dry-run also reports a deviating tree with exit code 1, without changing anything', () => {
    const fx = maakFixture({ extra: { 'extra.txt': 'more\n' } });
    const vooraf = toestand(fx);
    const r = draai(fx, ['koppel', '--dry-run']);
    expect(r.status, r.uit).toBe(1);
    expect(r.stdout).toContain('✗ tree of HEAD differs from template/main; not linked');
    expect(toestand(fx)).toStrictEqual(vooraf);
  });
});
