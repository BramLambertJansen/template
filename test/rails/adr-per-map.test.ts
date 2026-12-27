import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { documentKind } from '../../rails/hooks/lib/document-state.mjs';
import { docsKrimp, docsViolations } from '../../scripts/kit/check-docs.mjs';

// templateregime/AC-9 (ADR 0089 point 1, 4 and 6): `check-docs` tests `docs/adr/`, `docs/specs/`, `docs/template/adr/`
// and `docs/template/specs/` alike: links, status words, unique numbers per directory, heading number equal to file
// number and AC to test. A number counts per directory; the range 0001-0099 / 0100+ no longer exists. In the two
// template directories a withdrawn or superseded document is red (vervallen-documenten-weg/AC-6); in `docs/specs/` and
// `docs/adr/` every valid status stays green.
const dirs: string[] = [];
beforeEach(() => {
  vi.stubEnv('GITHUB_ACTIONS', 'false');
});
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]) {
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd });
}

const ADR_MAPPEN = ['docs/adr', 'docs/template/adr'] as const;
const SPEC_MAPPEN = ['docs/specs', 'docs/template/specs'] as const;
const DUBBEL_PREFIX: Record<(typeof ADR_MAPPEN)[number], string> = {
  'docs/adr': 'docs:adr',
  'docs/template/adr': 'docs:template/adr',
};

const adr = (nummer: string, status = 'geaccepteerd', kop = nummer): string =>
  `# ${kop} — Demo\n\nStatus: ${status}\n\nThe decision.\n`;

function spec(status: string, extra = ''): string {
  return [
    '---',
    `status: ${status}`,
    'namespace: kaart',
    '---',
    '',
    '# Map',
    '',
    '## Hergebruik en UX',
    '',
    'No new UI.',
    '',
    '## Acceptatiecriteria',
    '',
    '- **kaart/AC-1** — Given something, then this.',
    extra,
    '',
  ].join('\n');
}

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'adr-per-map-'));
  const all = { 'package.json': JSON.stringify({ scripts: {} }), ...files };
  for (const [file, content] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

// Only the reports about the document directories: the fixture is small on purpose and the rest of check-docs does
// not take part here.
const DOCUMENT = /^docs:(?:docs\/(?:template\/)?(?:adr|specs)\/|(?:template\/)?adr:\d{4}:dubbel|ac:)/;

async function sleutels(files: Record<string, string>): Promise<string[]> {
  const violations = await docsViolations(repo(files));
  return violations.map((violation) => violation.key).filter((key) => DOCUMENT.test(key));
}

describe('templateregime/AC-9 numbers are unique per directory', () => {
  test('templateregime/AC-9 the same number in docs/adr/ and docs/template/adr/ is no duplicate', async () => {
    const keys = await sleutels({
      'docs/adr/0005-eerste.md': adr('0005'),
      'docs/template/adr/0005-tweede.md': adr('0005'),
    });

    expect(keys).toStrictEqual([]);
  });

  test('templateregime/AC-9 every number of both directories may exist at the same time, also 0099 and 0100 (the old range is withdrawn)', async () => {
    const keys = await sleutels({
      'docs/adr/0042-app.md': adr('0042'),
      'docs/adr/0100-app.md': adr('0100'),
      'docs/template/adr/0042-template.md': adr('0042'),
      'docs/template/adr/0100-template.md': adr('0100'),
      'docs/template/adr/0099-template.md': adr('0099'),
    });

    expect(keys).toStrictEqual([]);
  });

  test.each(ADR_MAPPEN)('templateregime/AC-9 the same number twice in %s is red', async (map) => {
    const keys = await sleutels({
      [`${map}/0005-eerste.md`]: adr('0005'),
      [`${map}/0005-tweede.md`]: adr('0005'),
    });

    expect(keys).toStrictEqual([`${DUBBEL_PREFIX[map]}:0005:dubbel`]);
  });

  test('templateregime/AC-9 a duplicate in one directory leaves the other directory with the same number alone', async () => {
    const keys = await sleutels({
      'docs/adr/0005-eerste.md': adr('0005'),
      'docs/adr/0005-tweede.md': adr('0005'),
      'docs/template/adr/0005-enige.md': adr('0005'),
    });

    expect(keys).toStrictEqual(['docs:adr:0005:dubbel']);
  });

  test('templateregime/AC-9 a duplicate in both directories gives two separate messages', async () => {
    const keys = await sleutels({
      'docs/adr/0005-eerste.md': adr('0005'),
      'docs/adr/0005-tweede.md': adr('0005'),
      'docs/template/adr/0005-eerste.md': adr('0005'),
      'docs/template/adr/0005-tweede.md': adr('0005'),
    });

    expect(keys.sort()).toStrictEqual(['docs:adr:0005:dubbel', 'docs:template/adr:0005:dubbel']);
  });
});

describe('templateregime/AC-9 the heading number is the file number', () => {
  test.each(ADR_MAPPEN)('templateregime/AC-9 a heading with another number in %s is red (adr-kop)', async (map) => {
    const bestand = `${map}/0005-demo.md`;

    expect(await sleutels({ [bestand]: adr('0005', 'geaccepteerd', '0006') })).toStrictEqual([
      `docs:${bestand}:adr-kop`,
    ]);
  });

  test.each(ADR_MAPPEN)('templateregime/AC-9 a heading with the file number in %s is green', async (map) => {
    expect(await sleutels({ [`${map}/0005-demo.md`]: adr('0005') })).toStrictEqual([]);
  });
});

describe('templateregime/AC-9 status words', () => {
  test.each(ADR_MAPPEN)('templateregime/AC-9 an invalid status word in an ADR in %s is red', async (map) => {
    const bestand = `${map}/0005-demo.md`;

    expect(await sleutels({ [bestand]: adr('0005', 'invented') })).toStrictEqual([`docs:${bestand}:status`]);
  });

  test.each(['voorgesteld', 'geaccepteerd'])(
    'templateregime/AC-9 the status word "%s" in docs/template/adr/ is green',
    async (status) => {
      expect(await sleutels({ 'docs/template/adr/0005-demo.md': adr('0005', status) })).toStrictEqual([]);
    },
  );

  test.each(SPEC_MAPPEN)('templateregime/AC-9 an invalid status word in a spec in %s is red', async (map) => {
    const bestand = `${map}/kaart.md`;
    const keys = await sleutels({ [bestand]: spec('invented') });

    expect(keys).toStrictEqual([`docs:${bestand}:status`]);
  });

  test.each(['voorstel', 'goedgekeurd'])(
    'templateregime/AC-9 the status word "%s" in docs/template/specs/ is green',
    async (status) => {
      expect(await sleutels({ 'docs/template/specs/kaart.md': spec(status) })).toStrictEqual([]);
    },
  );

  test('templateregime/AC-9 an approved template spec without "Hergebruik en UX" is red', async () => {
    const zonder = spec('goedgekeurd').replace('## Hergebruik en UX\n\nNo new UI.\n', '');

    expect(await sleutels({ 'docs/template/specs/kaart.md': zonder })).toStrictEqual([
      'docs:docs/template/specs/kaart.md:hergebruik',
    ]);
  });
});

// vervallen-documenten-weg/AC-6: the two template directories hold no withdrawn or superseded document; in
// `docs/specs/` and `docs/adr/` (an app) every valid status stays allowed. The green cases test only that the key
// `vervallen-in-template` is missing: a `gebouwd` fixture without a test rightly gives a `docs:ac:` key (AC coverage).
const VERVALLEN_IN_TEMPLATE = 'vervallen-in-template';
const MELDING = (pad: string): string =>
  `${pad}: a withdrawn or superseded document does not belong in docs/template/ (R-CI-06); move living ACs to a living spec and delete it, git is the history`;

async function vervallenSleutels(files: Record<string, string>): Promise<string[]> {
  return (await sleutels(files)).filter((key) => key.endsWith(`:${VERVALLEN_IN_TEMPLATE}`));
}

describe('vervallen-documenten-weg/AC-6 withdrawn or superseded in docs/template/ is red', () => {
  test('vervallen-documenten-weg/AC-6 a template spec with status withdrawn is red', async () => {
    const bestand = 'docs/template/specs/kaart.md';

    expect(await sleutels({ [bestand]: spec('vervallen') })).toStrictEqual([
      `docs:${bestand}:${VERVALLEN_IN_TEMPLATE}`,
    ]);
  });

  test.each(['vervallen', 'vervangen door 0006'])(
    'vervallen-documenten-weg/AC-6 a template ADR with Status: %s is red',
    async (status) => {
      const bestand = 'docs/template/adr/0005-demo.md';

      expect(await sleutels({ [bestand]: adr('0005', status) })).toStrictEqual([
        `docs:${bestand}:${VERVALLEN_IN_TEMPLATE}`,
      ]);
    },
  );

  // ADDED (ADR 0100 point 4): the English status words, which the template documents use, had only the search over the
  // real folders in the removed vervallen-documenten-weg.test.ts.
  test('english-conversion-docs/AC-3 a template spec with status: withdrawn is red', async () => {
    const bestand = 'docs/template/specs/kaart.md';

    expect(await sleutels({ [bestand]: spec('withdrawn') })).toStrictEqual([
      `docs:${bestand}:${VERVALLEN_IN_TEMPLATE}`,
    ]);
  });

  test.each(['withdrawn', 'superseded by 0006'])(
    'english-conversion-docs/AC-3 a template ADR with Status: %s is red',
    async (status) => {
      const bestand = 'docs/template/adr/0005-demo.md';

      expect(await sleutels({ [bestand]: adr('0005', status) })).toStrictEqual([
        `docs:${bestand}:${VERVALLEN_IN_TEMPLATE}`,
      ]);
    },
  );

  test('vervallen-documenten-weg/AC-6 the message holds the literal text with the path', async () => {
    const bestand = 'docs/template/specs/kaart.md';
    const violations = await docsViolations(repo({ [bestand]: spec('vervallen') }));
    const melding = violations.find((violation) => violation.key === `docs:${bestand}:${VERVALLEN_IN_TEMPLATE}`);

    expect(melding?.message).toBe(MELDING(bestand));
  });
});

describe('vervallen-documenten-weg/AC-6 allowed statuses give no message', () => {
  test.each(['voorstel', 'goedgekeurd', 'gebouwd'])(
    'vervallen-documenten-weg/AC-6 a template spec with status %s gives no vervallen-in-template',
    async (status) => {
      expect(await vervallenSleutels({ 'docs/template/specs/kaart.md': spec(status) })).toStrictEqual([]);
    },
  );

  test.each(['voorgesteld', 'geaccepteerd'])(
    'vervallen-documenten-weg/AC-6 a template ADR with Status: %s gives no vervallen-in-template',
    async (status) => {
      expect(await vervallenSleutels({ 'docs/template/adr/0005-demo.md': adr('0005', status) })).toStrictEqual([]);
    },
  );

  test('vervallen-documenten-weg/AC-6 a spec with status withdrawn in docs/specs/ gives no vervallen-in-template', async () => {
    expect(await vervallenSleutels({ 'docs/specs/kaart.md': spec('vervallen') })).toStrictEqual([]);
  });

  test.each(['vervallen', 'vervangen door 0006'])(
    'vervallen-documenten-weg/AC-6 an ADR with Status: %s in docs/adr/ gives no vervallen-in-template',
    async (status) => {
      expect(await vervallenSleutels({ 'docs/adr/0005-demo.md': adr('0005', status) })).toStrictEqual([]);
    },
  );
});

describe('templateregime/AC-9 links', () => {
  test('templateregime/AC-9 a broken link in a template spec is red', async () => {
    const keys = await sleutels({
      'docs/template/specs/kaart.md': spec('voorstel', 'See [the rest](bestaat-niet.md).'),
    });

    expect(keys).toStrictEqual(['docs:docs/template/specs/kaart.md:link:bestaat-niet.md']);
  });

  test.each([...ADR_MAPPEN, ...SPEC_MAPPEN])(
    'templateregime/AC-9 a broken link in a document in %s is red',
    async (map) => {
      const bestand = ADR_MAPPEN.some((adrMap) => adrMap === map) ? `${map}/0005-demo.md` : `${map}/kaart.md`;
      const tekst = ADR_MAPPEN.some((adrMap) => adrMap === map)
        ? `${adr('0005')}\nSee [elsewhere](bestaat-niet.md).\n`
        : spec('voorstel', 'See [elsewhere](bestaat-niet.md).');

      expect(await sleutels({ [bestand]: tekst })).toStrictEqual([`docs:${bestand}:link:bestaat-niet.md`]);
    },
  );

  test('templateregime/AC-9 a link in a template spec to an existing template ADR is green', async () => {
    const keys = await sleutels({
      'docs/template/adr/0005-demo.md': adr('0005'),
      'docs/template/specs/kaart.md': spec('voorstel', 'See [the decision](../adr/0005-demo.md).'),
    });

    expect(keys).toStrictEqual([]);
  });

  test('templateregime/AC-9 a link in a template spec to an ADR that is only in docs/adr/ is red', async () => {
    const keys = await sleutels({
      'docs/adr/0005-demo.md': adr('0005'),
      'docs/template/specs/kaart.md': spec('voorstel', 'See [the decision](../adr/0005-demo.md).'),
    });

    expect(keys).toStrictEqual(['docs:docs/template/specs/kaart.md:link:../adr/0005-demo.md']);
  });
});

describe('templateregime/AC-9 AC to test for built template specs', () => {
  const SPEC = 'docs/template/specs/kaart.md';

  // ADR 0104: rule 6 is a ratchet against the merge base (`docsKrimp`): an AC that was built on main and no longer has
  // a test is red. Base: origin/main with the spec and a covering test; the worktree changes the test.
  const BASIS_TEST = 'test/rails/kaart.test.ts';

  async function krimpSleutels(head: Record<string, string | null>): Promise<string[]> {
    const root = repo({ [SPEC]: spec('goedgekeurd'), [BASIS_TEST]: "test('kaart/AC-1 does something', () => {});\n" });
    dirs.push(root);
    git(root, 'commit', '-qm', 'base');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const wijziging: Record<string, string | null> = { [BASIS_TEST]: null, ...head };
    for (const [file, inhoud] of Object.entries(wijziging)) {
      if (inhoud === null) rmSync(path.join(root, file), { force: true });
      else {
        mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
        writeFileSync(path.join(root, file), inhoud);
      }
    }
    git(root, 'add', '-A');
    return (await docsKrimp(root)).map((violation) => violation.key).filter((key) => key.startsWith('docs:ac:'));
  }

  test('templateregime/AC-9 a template spec that was built and loses its test is red', async () => {
    expect(await krimpSleutels({})).toStrictEqual(['docs:ac:kaart:AC-1']);
  });

  test('templateregime/AC-9 a test with <namespace>/AC-n covers the AC of a built template spec', async () => {
    const keys = await sleutels({
      [SPEC]: spec('goedgekeurd'),
      'test/rails/kaart.test.ts': "test('kaart/AC-1 does something', () => {});\n",
    });

    expect(keys).toStrictEqual([]);
  });

  test('templateregime/AC-9 a test outside the test paths does not cover the AC', async () => {
    expect(await krimpSleutels({ 'src/kaart.ts': '// kaart/AC-1\n' })).toStrictEqual(['docs:ac:kaart:AC-1']);
  });

  test('templateregime/AC-9 an approved template spec without a test (never built) is no loss', async () => {
    expect(await sleutels({ [SPEC]: spec('goedgekeurd') })).toStrictEqual([]);
  });
});

describe('templateregime/AC-9 documentKind', () => {
  test.each(ADR_MAPPEN)('templateregime/AC-9 %s/0001-x.md is an adr', (map) => {
    expect(documentKind(`${map}/0001-x.md`)).toBe('adr');
  });

  test.each(SPEC_MAPPEN)('templateregime/AC-9 %s/x.md is a spec', (map) => {
    expect(documentKind(`${map}/x.md`)).toBe('spec');
  });

  test.each([
    'docs/template/adr/x.md',
    'docs/template/specs/0001-x.md.bak',
    'docs/template/other/x.md',
    'docs/template/x.md',
  ])('templateregime/AC-9 %s is no document', (file) => {
    expect(documentKind(file)).toBeNull();
  });
});
