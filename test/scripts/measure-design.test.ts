import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';

// Spec ontwerp-overnemen, part 5a: the pure functions of `scripts/kit/measure-design.mjs` (AC-6 to AC-9). The module is
// only loaded in the test, so a missing export fails on an assertion.
//
// Contract this test pins (a proposal to the developer, within what the spec names):
//   parseArgs(argv: string[])  argv without node and script, like process.argv.slice(2); does not check that the source
//     exists → { ok: true, options: { source, name, js, out } } | { ok: false, code: 2, message }
//   toOklch(css: string) → 'oklch(L C H)' | 'oklch(L C H / a)' | null (fully transparent)
//   summarizeStyles(elements) → { colors: { text, background, border }, fonts: { families, sizes, weights, lineHeights },
//     spacing, radii }, every list [{ value: string, count: number }]; an element is an object with the computed
//     styles in camelCase (see ELEMENTS)
//   outputPermitted(path: string, isIgnored: (path) => boolean) → { ok: true } | { ok: false, code: 2, message }
//   execute(argv: string[], { launcher: { launch(options) }, isIgnored, report: (line) => void }) → Promise<number>
//     (exit code); for a local file launch gets { args } with --host-resolver-rules=MAP * ~NOTFOUND
//   requestPermitted(source: string, url: string) → boolean; source is an absolute path to the .html file (or an
//     https URL); a symlink inside the directory that points outside counts as outside (realpath of both sides)
//   followRedirects(source: string, url: string, fetch: (url) => Promise<{ status, headers }>) →
//     Promise<{ permitted: boolean, answer?: <last result of fetch>, blocked: string[] }>; follows 3xx with
//     headers.location (relative to the current step), never calls fetch for a target that requestPermitted refuses,
//     and stops after at most 20 calls of fetch (then permitted: false)
//   toOklch: also oklab() and oklch() with alpha; an unknown modern format (color(), lab()) stays the raw value
const MODULE = ['../../scripts/kit', 'measure-design.mjs'].join('/');

const USAGE =
  'Usage: node scripts/kit/measure-design.mjs <source.html|https-url> --name <source> [--js] [--out <folder>]';
const INVALID_NAME = "Invalid --name: only lower case letters, digits and '-'.";
const ONLY_HTML = 'Only a local .html file or an https URL.';
// CHANGED (spec build-skills, PR 4, and spec design-skill): the message names the skill by its new name.
const NO_CHROMIUM =
  'No Chromium available: read the source statically (skill design) or run on a device with Playwright browsers.';
const notIgnored = (map: string) =>
  `Output directory ${map} is not ignored by git; screenshots do not belong in the repo.`;

async function call(name: string, ...args: unknown[]): Promise<unknown> {
  const loaded: unknown = await import(/* @vite-ignore */ MODULE).catch(() => null);
  expect(loaded, 'scripts/kit/measure-design.mjs loads').not.toBeNull();
  const fn: unknown = typeof loaded === 'object' && loaded !== null ? Reflect.get(loaded, name) : undefined;
  expect(typeof fn, `${name} is an exported function`).toBe('function');
  if (typeof fn !== 'function') throw new Error(`${name} is missing`);
  const result: unknown = await Reflect.apply(fn, undefined, args);
  return result;
}

function field(value: unknown, ...keys: string[]): unknown {
  let current = value;
  for (const key of keys)
    current = typeof current === 'object' && current !== null ? Reflect.get(current, key) : undefined;
  return current;
}

const temporary = mkdtempSync(path.join(tmpdir(), 'ontwerp-meten-'));
afterAll(() => {
  rmSync(temporary, { recursive: true, force: true });
});

describe('ontwerp-overnemen/AC-6: parseArgs', () => {
  test.each([
    { testCase: 'no source', argv: ['--name', 'my-source'], message: USAGE },
    { testCase: 'nothing at all', argv: [], message: USAGE },
    {
      testCase: 'an unknown flag',
      argv: ['example.html', '--name', 'my-source', '--snel'],
      message: 'measure-design.mjs: unknown flag --snel',
    },
    { testCase: '--name ../x', argv: ['example.html', '--name', '../x'], message: INVALID_NAME },
    { testCase: '--name Source', argv: ['example.html', '--name', 'Source'], message: INVALID_NAME },
    { testCase: 'an http source', argv: ['http://example.com', '--name', 'ex'], message: ONLY_HTML },
    { testCase: 'a file source', argv: ['file:///tmp/voorbeeld.html', '--name', 'ex'], message: ONLY_HTML },
    { testCase: 'an ftp source', argv: ['ftp://example.com/voorbeeld.html', '--name', 'ex'], message: ONLY_HTML },
  ])(
    'ontwerp-overnemen/AC-6: refuses $testCase with exit code 2 and the literal message',
    async ({ argv, message }) => {
      const result = await call('parseArgs', argv);

      expect(result).toStrictEqual({ ok: false, code: 2, message });
    },
  );

  test('ontwerp-overnemen/AC-6: accepts a local html file with the default output directory', async () => {
    const result = await call('parseArgs', ['example.html', '--name', 'my-source']);

    expect(field(result, 'ok')).toBe(true);
    expect(String(field(result, 'options', 'source'))).toMatch(/(?:^|[\\/])example\.html$/);
    expect(field(result, 'options', 'name')).toBe('my-source');
    expect(field(result, 'options', 'js')).toBe(false);
    const out = String(field(result, 'options', 'out'));
    expect(path.relative(process.cwd(), path.resolve(out))).toBe(path.join('.runner-output', 'design', 'my-source'));
  });

  test('english-conversion-contract/AC-7: the joined form of --name and --out reads as the separate form', async () => {
    const separate = await call('parseArgs', ['example.html', '--name', 'my-source', '--out', 'shots']);
    const joined = await call('parseArgs', ['example.html', '--name=my-source', '--out=shots']);

    expect(separate).toMatchObject({ ok: true, options: { name: 'my-source', out: 'shots' } });
    expect(joined).toStrictEqual(separate);
  });

  test('ontwerp-overnemen/AC-6: accepts an https URL with --js', async () => {
    const result = await call('parseArgs', ['https://example.com', '--name', 'ex', '--js']);

    expect(field(result, 'ok')).toBe(true);
    expect(String(field(result, 'options', 'source'))).toMatch(/^https:\/\/example\.com\/?$/);
    expect(field(result, 'options', 'name')).toBe('ex');
    expect(field(result, 'options', 'js')).toBe(true);
    const out = String(field(result, 'options', 'out'));
    expect(path.relative(process.cwd(), path.resolve(out))).toBe(path.join('.runner-output', 'design', 'ex'));
  });
});

// Reference: sRGB → OKLab → OKLCH after Björn Ottosson (https://bottosson.github.io/posts/oklab/).
function referenceOklch(red: number, green: number, blue: number): [number, number, number] {
  const linear = (channel: number) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = [linear(red), linear(green), linear(blue)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lab = [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
  const [lightness = 0, a = 0, bAs = 0] = lab;
  const tint = (Math.atan2(bAs, a) * 180) / Math.PI;
  return [lightness, Math.hypot(a, bAs), tint < 0 ? tint + 360 : tint];
}

function readOklch(value: unknown): number[] {
  const match = /^oklch\((\S+) (\S+) (\S+)\)$/.exec(String(value));
  expect(match, `${String(value)} is oklch(L C H)`).not.toBeNull();
  return [match?.[1], match?.[2], match?.[3]].map(Number);
}

describe('ontwerp-overnemen/AC-7: toOklch', () => {
  test.each([
    { css: '#ffffff', expected: 'oklch(1 0 0)' },
    { css: 'rgb(0, 0, 0)', expected: 'oklch(0 0 0)' },
  ])('ontwerp-overnemen/AC-7: $css becomes $expected', async ({ css, expected }) => {
    expect(await call('toOklch', css)).toBe(expected);
  });

  test('ontwerp-overnemen/AC-7: rgb(29, 78, 216) lies within 0,002 of the OKLab formula, with three decimals', async () => {
    const outcome = await call('toOklch', 'rgb(29, 78, 216)');
    const [l = Number.NaN, c = Number.NaN, h = Number.NaN] = readOklch(outcome);
    const [refL, refC, refH] = referenceOklch(29, 78, 216);

    expect(Math.abs(l - refL)).toBeLessThanOrEqual(0.002);
    expect(Math.abs(c - refC)).toBeLessThanOrEqual(0.002);
    expect(Math.abs(h - refH)).toBeLessThanOrEqual(0.002);
    for (const part of String(outcome).slice('oklch('.length, -1).split(' '))
      expect(part).toMatch(/^\d+(?:\.\d{1,3})?$/);
  });

  // Fixed external reference, computed independently of referenceOklch above via the route of CSS Color 4: sRGB →
  // XYZ (D65) → LMS (M1) → cube root → OKLab (M2) → OKLCH: L 0.48820, C 0.21717, H 264.376°. The two routes differ by
  // less than 1e-4; 0,002 leaves only the rounding to three decimals, also for the hue in degrees.
  test('ontwerp-overnemen/AC-7: rgb(29, 78, 216) lies within 0,002 of the fixed reference oklch(0.4882 0.2172 264.376)', async () => {
    const [l = Number.NaN, c = Number.NaN, h = Number.NaN] = readOklch(await call('toOklch', 'rgb(29, 78, 216)'));

    expect(Math.abs(l - 0.4882)).toBeLessThanOrEqual(0.002);
    expect(Math.abs(c - 0.21717)).toBeLessThanOrEqual(0.002);
    expect(Math.abs(h - 264.376)).toBeLessThanOrEqual(0.002);
  });

  // The browser sometimes already gives modern colours as oklab(); C = √(a² + b²), H = atan2(b, a):
  // 0,1 and -0,1 → 0,141 and 315°.
  test.each([
    { css: 'oklab(0.5 0.1 -0.1)', expected: 'oklch(0.5 0.141 315)' },
    { css: 'oklab(0.5 0.1 -0.1 / 0.5)', expected: 'oklch(0.5 0.141 315 / 0.5)' },
  ])('ontwerp-overnemen/AC-7: $css becomes $expected', async ({ css, expected }) => {
    expect(await call('toOklch', css)).toBe(expected);
  });

  test('ontwerp-overnemen/AC-7: oklch with alpha 0 is fully transparent and gives null', async () => {
    expect(await call('toOklch', 'oklch(0.5 0.1 200 / 0)')).toBeNull();
  });

  // An unknown modern format is not lost: it stays the raw value, so the mapping still sees it.
  test.each(['color(display-p3 1 0 0)', 'lab(50 40 30)'])(
    'ontwerp-overnemen/AC-7: %s stays the raw value, not null',
    async (css) => {
      expect(await call('toOklch', css)).toBe(css);
    },
  );

  test('ontwerp-overnemen/AC-7: rgba(255, 0, 0, 0.5) ends in / 0.5', async () => {
    expect(String(await call('toOklch', 'rgba(255, 0, 0, 0.5)'))).toMatch(/^oklch\(\S+ \S+ \S+ \/ 0\.5\)$/);
  });

  test.each(['rgba(0, 0, 0, 0)', 'transparent'])('ontwerp-overnemen/AC-7: %s gives null', async (css) => {
    expect(await call('toOklch', css)).toBeNull();
  });
});

// Computed styles as getComputedStyle gives them (camelCase), per visible element.
const ELEMENTS = [
  {
    color: 'rgb(0, 0, 0)',
    backgroundColor: 'rgb(255, 255, 255)',
    borderColor: 'rgb(0, 0, 0)',
    fontFamily: '"Inter", sans-serif',
    fontSize: '16px',
    fontWeight: '400',
    lineHeight: '24px',
    padding: '16px',
    margin: '8px',
    gap: '16px',
    borderRadius: '8px',
  },
  {
    color: 'rgb(0, 0, 0)',
    backgroundColor: 'rgba(0, 0, 0, 0)',
    borderColor: 'rgb(0, 0, 0)',
    fontFamily: '"Inter", sans-serif',
    fontSize: '14px',
    fontWeight: '700',
    lineHeight: '20px',
    padding: '8px',
    margin: '16px',
    gap: '8px',
    borderRadius: '8px',
  },
  {
    color: 'rgb(255, 255, 255)',
    backgroundColor: 'rgb(0, 0, 0)',
    borderColor: 'transparent',
    fontFamily: '"Inter", sans-serif',
    fontSize: '16px',
    fontWeight: '400',
    lineHeight: '24px',
    padding: '16px',
    margin: '16px',
    gap: '16px',
    borderRadius: '4px',
  },
];

const values = (list: unknown) => (Array.isArray(list) ? list.map((item: unknown) => field(item, 'value')) : []);

describe('ontwerp-overnemen/AC-8: summarizeStyles', () => {
  test('ontwerp-overnemen/AC-8: counts colors separately for text, surface and border, sorted, without transparent', async () => {
    const together = await call('summarizeStyles', ELEMENTS);

    expect(field(together, 'colors')).toStrictEqual({
      text: [
        { value: 'oklch(0 0 0)', count: 2 },
        { value: 'oklch(1 0 0)', count: 1 },
      ],
      // Equal count: then by value.
      background: [
        { value: 'oklch(0 0 0)', count: 1 },
        { value: 'oklch(1 0 0)', count: 1 },
      ],
      border: [{ value: 'oklch(0 0 0)', count: 2 }],
    });
  });

  test('ontwerp-overnemen/AC-8: sizes in rem and families without quotes', async () => {
    const together = await call('summarizeStyles', ELEMENTS);

    expect(field(together, 'fonts', 'families')).toStrictEqual([{ value: 'Inter, sans-serif', count: 3 }]);
    expect(field(together, 'fonts', 'sizes')).toStrictEqual([
      { value: '1rem', count: 2 },
      { value: '0.875rem', count: 1 },
    ]);
    expect(field(together, 'fonts', 'lineHeights')).toStrictEqual([
      { value: '1.5rem', count: 2 },
      { value: '1.25rem', count: 1 },
    ]);
    expect(values(field(together, 'fonts', 'weights')).map(String)).toStrictEqual(['400', '700']);
  });

  test('ontwerp-overnemen/AC-8: spacings and radii without duplicate values', async () => {
    const together = await call('summarizeStyles', ELEMENTS);
    const distances = values(field(together, 'spacing'));

    expect(distances).toStrictEqual(['1rem', '0.5rem']);
    expect(new Set(distances).size).toBe(distances.length);
    expect(field(together, 'radii')).toStrictEqual([
      { value: '0.5rem', count: 2 },
      { value: '0.25rem', count: 1 },
    ]);
  });

  test('ontwerp-overnemen/AC-8: input in another order gives the same output', async () => {
    const ahead = await call('summarizeStyles', ELEMENTS);
    const backwards = await call('summarizeStyles', [...ELEMENTS].reverse());
    const shuffled = await call('summarizeStyles', [ELEMENTS[1], ELEMENTS[2], ELEMENTS[0]]);

    expect(field(ahead, 'colors')).toBeDefined();
    expect(backwards).toStrictEqual(ahead);
    expect(shuffled).toStrictEqual(ahead);
  });
});

describe('ontwerp-overnemen/AC-9: output directory and no Chromium', () => {
  test('ontwerp-overnemen/AC-9: refuses a directory git does not ignore with the literal message', async () => {
    const asked: unknown[] = [];
    const isIgnored = (path: unknown) => {
      asked.push(path);
      return false;
    };
    const result = await call('outputPermitted', 'docs/ontwerp', isIgnored);

    expect(result).toStrictEqual({ ok: false, code: 2, message: notIgnored('docs/ontwerp') });
    expect(asked.length).toBeGreaterThan(0);
  });

  test('ontwerp-overnemen/AC-9: accepts an ignored directory', async () => {
    const result = await call('outputPermitted', '.runner-output/design/ex', () => true);

    expect(result).toStrictEqual({ ok: true });
  });

  test('ontwerp-overnemen/AC-9: a failing launcher gives exit code 3 and the message, without a file', async () => {
    const source = path.join(temporary, 'example.html');
    writeFileSync(source, '<!doctype html><title>Example</title><p>Hello</p>');
    const out = path.join(temporary, 'out');
    const messages: string[] = [];
    const launcher = {
      launch: () => Promise.reject(new Error("Executable doesn't exist")),
    };

    const code = await call('execute', [source, '--name', 'example', '--out', out], {
      launcher,
      isIgnored: () => true,
      report: (line: string) => messages.push(line),
    });

    expect(code).toBe(3);
    expect(messages).toContain(NO_CHROMIUM);
    expect(existsSync(out) ? readdirSync(out, { recursive: true }) : []).toStrictEqual([]);
  });

  // For a local file Chromium resolves no host at all, not even via DNS prefetch outside page.route.
  test('ontwerp-overnemen/AC-9: for a local file launch gets --host-resolver-rules=MAP * ~NOTFOUND', async () => {
    const source = path.join(temporary, 'example.html');
    writeFileSync(source, '<!doctype html><title>Example</title><p>Hello</p>');
    const options: unknown[] = [];
    const launcher = {
      launch: (option?: unknown) => {
        options.push(option);
        return Promise.reject(new Error("Executable doesn't exist"));
      },
    };

    const code = await call('execute', [source, '--name', 'example', '--out', path.join(temporary, 'resolver')], {
      launcher,
      isIgnored: () => true,
      report: () => undefined,
    });
    const args = field(options[0], 'args');

    expect(code).toBe(3);
    expect(options).toHaveLength(1);
    expect(Array.isArray(args) ? args.map(String) : []).toContain('--host-resolver-rules=MAP * ~NOTFOUND');
  });

  test('ontwerp-overnemen/AC-9: an --out that git does not ignore gives exit code 2 without starting the browser', async () => {
    const source = path.join(temporary, 'example.html');
    writeFileSync(source, '<!doctype html><title>Example</title><p>Hello</p>');
    const out = path.join(temporary, 'tracked');
    const messages: string[] = [];
    let started = false;
    const launcher = {
      launch: () => {
        started = true;
        return Promise.reject(new Error('must not start'));
      },
    };

    const code = await call('execute', [source, '--name', 'example', '--out', out], {
      launcher,
      isIgnored: () => false,
      report: (line: string) => messages.push(line),
    });

    expect(code).toBe(2);
    expect(messages).toContain(notIgnored(out));
    expect(started).toBe(false);
    expect(existsSync(out)).toBe(false);
  });
});

// Network boundaries of loadSource as pure functions (review of PR #356): symlinks and redirect chains.
describe('ontwerp-overnemen/AC-10: requestPermitted and symlinks', () => {
  const base = path.join(temporary, 'symlinks');
  const map = path.join(base, 'source');
  const source = path.join(map, 'index.html');
  mkdirSync(map, { recursive: true });
  writeFileSync(source, '<!doctype html><title>Source</title>');
  writeFileSync(path.join(base, 'buiten.css'), 'body { color: red; }');
  writeFileSync(path.join(map, 'real.css'), 'body { color: blue; }');
  symlinkSync('../buiten.css', path.join(map, 'inside.css'));
  symlinkSync('source', path.join(base, 'via'));
  const url = (path: string) => pathToFileURL(path).href;

  test('ontwerp-overnemen/AC-10: a plain file in the directory is allowed', async () => {
    expect(await call('requestPermitted', source, url(path.join(map, 'real.css')))).toBe(true);
  });

  test('ontwerp-overnemen/AC-10: a symlink in the directory that points outside is refused', async () => {
    expect(await call('requestPermitted', source, url(path.join(map, 'inside.css')))).toBe(false);
  });

  test('ontwerp-overnemen/AC-10: a hidden file or a file in a hidden folder beside the source is refused', async () => {
    mkdirSync(path.join(map, '.hidden'), { recursive: true });
    for (const file of ['.settings', path.join('.hidden', 'real.css')]) {
      writeFileSync(path.join(map, file), 'x');

      expect(await call('requestPermitted', source, url(path.join(map, file))), file).toBe(false);
    }
  });

  test('ontwerp-overnemen/AC-10: a source in a hidden folder may load the files beside it', async () => {
    const hidden = path.join(map, '.own');
    mkdirSync(hidden, { recursive: true });
    writeFileSync(path.join(hidden, 'index.html'), '<!doctype html>');
    writeFileSync(path.join(hidden, 'real.css'), 'x');

    expect(await call('requestPermitted', path.join(hidden, 'index.html'), url(path.join(hidden, 'real.css')))).toBe(
      true,
    );
  });

  test('ontwerp-overnemen/AC-10: a source via a symlinked directory may load its own files', async () => {
    const via = path.join(base, 'via');

    expect(await call('requestPermitted', path.join(via, 'index.html'), url(path.join(via, 'real.css')))).toBe(true);
    expect(await call('requestPermitted', path.join(via, 'index.html'), url(path.join(via, 'inside.css')))).toBe(false);
  });

  test('ontwerp-overnemen/AC-10: a file: URL with a host is refused without an error', async () => {
    expect(await call('requestPermitted', source, 'file://ontwerp-host/elders.png')).toBe(false);
  });
});

describe('ontwerp-overnemen/AC-10: followRedirects', () => {
  const SOURCE = 'https://a.test/';
  type Answer = { status: number; headers: Record<string, string> };

  function chain(steps: Record<string, Answer>) {
    const fetched: string[] = [];
    const fetch = (target: unknown) => {
      const key = String(target);
      fetched.push(key);
      const answer = steps[key];
      return answer === undefined ? Promise.reject(new Error(`unexpected ${key}`)) : Promise.resolve(answer);
    };
    return { fetched, fetch };
  }

  test('ontwerp-overnemen/AC-10: stops at the third step to another port and does not fetch it', async () => {
    const { fetched, fetch } = chain({
      'https://a.test/x': { status: 302, headers: { location: '/y' } },
      'https://a.test/y': { status: 301, headers: { location: 'https://a.test:8443/z' } },
    });

    const outcome = await call('followRedirects', SOURCE, 'https://a.test/x', fetch);

    expect(field(outcome, 'permitted')).toBe(false);
    expect(field(outcome, 'blocked')).toStrictEqual(['https://a.test:8443/z']);
    expect(field(outcome, 'answer')).toBeUndefined();
    expect(fetched).toStrictEqual(['https://a.test/x', 'https://a.test/y']);
  });

  test('ontwerp-overnemen/AC-10: a chain within the origin gives the last answer', async () => {
    const end = { status: 200, headers: { 'content-type': 'text/css' } };
    const { fetched, fetch } = chain({
      'https://a.test/x': { status: 302, headers: { location: 'y' } },
      'https://a.test/y': { status: 307, headers: { location: 'https://a.test/z' } },
      'https://a.test/z': end,
    });

    const outcome = await call('followRedirects', SOURCE, 'https://a.test/x', fetch);

    expect(field(outcome, 'permitted')).toBe(true);
    expect(field(outcome, 'answer')).toBe(end);
    expect(field(outcome, 'blocked')).toStrictEqual([]);
    expect(fetched).toStrictEqual(['https://a.test/x', 'https://a.test/y', 'https://a.test/z']);
  });

  test('ontwerp-overnemen/AC-10: an endless redirect loop stops after at most 20 steps', async () => {
    const { fetched, fetch } = chain({
      'https://a.test/x': { status: 302, headers: { location: '/y' } },
      'https://a.test/y': { status: 302, headers: { location: '/x' } },
    });

    const outcome = await call('followRedirects', SOURCE, 'https://a.test/x', fetch);

    expect(field(outcome, 'permitted')).toBe(false);
    expect(fetched.length).toBeGreaterThan(1);
    expect(fetched.length).toBeLessThanOrEqual(20);
  });
});

// Light fix (framework §8): fetchPage delivered the final answer of a redirect chain under the original URL, so relative
// URLs after `/docs` → 301 `/docs/` resolved against the wrong path. A fulfilled 302 does not pass the Playwright route
// again, so loadSource first resolves the chain of an https source itself and navigates straight to the final URL.
// Contract:
//   with allowed: true, followRedirects also gives `url` (the URL that gave the final answer); at the limit the target
//     that is no longer fetched is in `blocked`.
//   startUrl(source: string, haal: (url) => Promise<{ status, headers }>) → Promise<string>; follows the chain with
//     followRedirects from source and gives the final URL (without a redirect, source itself); rejects with an Error
//     'Bron verwijst buiten de origin: <url>' when the chain leaves the origin or hits the limit, without fetching
//     that url.
//   chromiumArgs(source) also contains --force-webrtc-ip-handling-policy=disable_non_proxied_udp.
describe('ontwerp-overnemen/AC-10: final URL of a redirect chain', () => {
  const SOURCE = 'https://a.test/';
  type Answer = { status: number; headers: Record<string, string> };

  function chain(steps: Record<string, Answer>) {
    const fetched: string[] = [];
    const fetch = (target: unknown) => {
      const key = String(target);
      fetched.push(key);
      const answer = steps[key];
      return answer === undefined ? Promise.reject(new Error(`unexpected ${key}`)) : Promise.resolve(answer);
    };
    return { fetched, fetch };
  }

  test('ontwerp-overnemen/AC-10: followRedirects gives the URL of the last step, without a redirect the original one', async () => {
    const end = { status: 200, headers: { 'content-type': 'text/html' } };
    const withChain = chain({
      'https://a.test/docs': { status: 301, headers: { location: '/docs/' } },
      'https://a.test/docs/': { status: 302, headers: { location: 'start' } },
      'https://a.test/docs/start': end,
    });
    const without = chain({ 'https://a.test/docs/': end });

    const outcome = await call('followRedirects', SOURCE, 'https://a.test/docs', withChain.fetch);
    const direct = await call('followRedirects', SOURCE, 'https://a.test/docs/', without.fetch);

    expect(field(outcome, 'permitted')).toBe(true);
    expect(field(outcome, 'url')).toBe('https://a.test/docs/start');
    expect(field(outcome, 'answer')).toBe(end);
    expect(field(direct, 'permitted')).toBe(true);
    expect(field(direct, 'url')).toBe('https://a.test/docs/');
  });

  test('ontwerp-overnemen/AC-10: a redirect loop at the limit names the target no longer fetched in blocked', async () => {
    const { fetched, fetch } = chain({
      'https://a.test/x': { status: 302, headers: { location: '/y' } },
      'https://a.test/y': { status: 302, headers: { location: '/x' } },
    });

    const outcome = await call('followRedirects', SOURCE, 'https://a.test/x', fetch);
    const next = fetched.at(-1) === 'https://a.test/x' ? 'https://a.test/y' : 'https://a.test/x';

    expect(field(outcome, 'permitted')).toBe(false);
    expect(fetched.length).toBeLessThanOrEqual(20);
    expect(field(outcome, 'blocked')).toStrictEqual([next]);
  });

  test('ontwerp-overnemen/AC-10: startUrl gives the final URL of the chain and refuses a step outside the origin', async () => {
    const end = { status: 200, headers: { 'content-type': 'text/html' } };
    const withChain = chain({
      'https://a.test/a': { status: 302, headers: { location: '/b' } },
      'https://a.test/b': end,
    });
    const without = chain({ 'https://a.test/a': end });
    const outside = chain({ 'https://a.test/a': { status: 302, headers: { location: 'https://b.test/c' } } });
    const loop = chain({
      'https://a.test/x': { status: 302, headers: { location: '/y' } },
      'https://a.test/y': { status: 302, headers: { location: '/x' } },
    });

    expect(await call('startUrl', 'https://a.test/a', withChain.fetch)).toBe('https://a.test/b');
    expect(await call('startUrl', 'https://a.test/a', without.fetch)).toBe('https://a.test/a');
    await expect(call('startUrl', 'https://a.test/a', outside.fetch)).rejects.toThrow(
      /^Source points outside the origin:\s*https:\/\/b\.test\/c/,
    );
    expect(outside.fetched).toStrictEqual(['https://a.test/a']);
    const error: unknown = await call('startUrl', 'https://a.test/x', loop.fetch).catch((reason: unknown) => reason);
    const next = loop.fetched.at(-1) === 'https://a.test/x' ? 'https://a.test/y' : 'https://a.test/x';
    expect(error).toBeInstanceOf(Error);
    expect(error instanceof Error ? error.message : '').toMatch(/^Source points outside the origin:/);
    expect(error instanceof Error ? error.message.endsWith(next) : false).toBe(true);
    expect(loop.fetched.length).toBeLessThanOrEqual(20);
  });

  test('ontwerp-overnemen/AC-10: startUrl refuses a source that answers with an error status, also after a redirect', async () => {
    const failed = chain({
      'https://a.test/a': { status: 302, headers: { location: '/b' } },
      'https://a.test/b': { status: 404, headers: {} },
    });

    await expect(call('startUrl', 'https://a.test/a', failed.fetch)).rejects.toThrow(
      /^Source answers with status 404: https:\/\/a\.test\/b$/,
    );
  });

  test('ontwerp-overnemen/AC-10: chromiumArgs disables WebRTC UDP outside the proxy, locally and for https', async () => {
    const local = await call('chromiumArgs', path.join(temporary, 'example.html'));
    const extern = await call('chromiumArgs', 'https://a.test/docs/');
    const line = '--force-webrtc-ip-handling-policy=disable_non_proxied_udp';

    expect(Array.isArray(local) ? local.map(String) : []).toContain(line);
    expect(Array.isArray(local) ? local.map(String) : []).toContain('--host-resolver-rules=MAP * ~NOTFOUND');
    expect(Array.isArray(extern) ? extern.map(String) : []).toContain(line);
    expect(Array.isArray(extern) ? extern.map(String) : []).toContain(
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE a.test',
    );
  });
});
