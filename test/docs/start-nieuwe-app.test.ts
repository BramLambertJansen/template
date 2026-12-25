import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';
import { inKooi } from '../../scripts/kit/kooi.mjs';
import { vermogen } from '../setup/vermogen.ts';

const document = readFileSync(new URL('../../START-NIEUWE-APP.md', import.meta.url), 'utf8');
const firstDocument = 'START-NIEUWE-APP.md';
const secondDocument = 'nieuwe-app.md';
// Since spec nieuwe-app-script (OV-3), step 6 also fetches the setup script, after the two instructions.
const setupScript = 'nieuwe-app.mjs';

function runBootstrap(failure = '') {
  // CHANGED (english-conversion-docs/AC-24): the step title was '6. **Instructies klaarzetten en agent starten.**'.
  const step = document.split(/^6\. \*\*Put the instructions in place and start the agent\.\*\*/m)[1]?.split(/^7\. /m)[0];
  const block = step?.match(/^ {3}```bash\n([\s\S]+?)^ {3}```/m)?.[1];
  if (block === undefined) throw new Error('The Bash block of step 6 is missing');

  const home = realpathSync(mkdtempSync(join(tmpdir(), 'start-nieuwe-app-')));
  onTestFinished(() => {
    rmSync(home, { recursive: true, force: true });
  });
  const bin = join(home, 'bin');
  const setup = join(home, 'setup');
  const trace = join(home, 'trace');
  mkdirSync(bin);
  writeFileSync(trace, '');

  // An earlier attempt may have left the directory and both files behind.
  if (failure !== '') {
    mkdirSync(setup);
    for (const name of [firstDocument, secondDocument]) writeFileSync(join(setup, name), 'Old version\n');
  }

  const stubs = {
    mkdir: `printf 'mkdir\n' >> "$TRACE"
[[ "$FAILURE" != mkdir && "\${@: -1}" == "$HOME/setup" ]] || exit 1
/bin/mkdir -p -- "$HOME/setup"`,
    curl: `while (( $# )); do
  case "$1" in
    https://*) name="\${1##*/}" ;;
    -o) output="$2"; shift ;;
  esac
  shift
done
printf 'curl %s\n' "$name" >> "$TRACE"
[[ "$name" != "$FAILURE" && "$output" == "$HOME/setup/$name" ]] || exit 22
printf '%s\n' "$name" > "$output"`,
    claude: `printf 'claude %s\n' "$PWD" >> "$TRACE"
[[ "$PWD" == "$HOME/setup" ]] || exit 1
for name in ${firstDocument} ${secondDocument}; do
  IFS= read -r content < "$name" || exit 1
  printf '%s\n' "$content" >> "$TRACE"
done`,
  };
  for (const [name, script] of Object.entries(stubs)) {
    writeFileSync(join(bin, name), `#!/bin/bash\n${script}\n`, { mode: 0o700 });
  }

  const result = inKooi(`PATH="$HOME/bin"\n${block}`, {
    werkmap: home,
    env: { TRACE: trace, FAILURE: failure },
    timeout: 3_000,
  });
  return { result, setup, calls: readFileSync(trace, 'utf8').trim().split('\n') };
}

test('step 6 starts Claude from the setup directory after both instructions are fetched', (ctx) => {
  ctx.skip(vermogen('kooi').ontbreekt, vermogen('kooi').melding);
  const { result, setup, calls } = runBootstrap();
  expect(result.status, result.stderr).toBe(0);
  expect(calls).toEqual([
    'mkdir',
    `curl ${firstDocument}`,
    `curl ${secondDocument}`,
    `curl ${setupScript}`,
    `claude ${setup}`,
    firstDocument,
    secondDocument,
  ]);
});

// test.each passes no test context: here the form with skipIf (tests-naar-vermogen AC-3, fallback).
test.skipIf(vermogen('kooi').ontbreekt).each([
  { failure: 'mkdir', expected: ['mkdir'] },
  { failure: firstDocument, expected: ['mkdir', `curl ${firstDocument}`] },
  { failure: secondDocument, expected: ['mkdir', `curl ${firstDocument}`, `curl ${secondDocument}`] },
  {
    failure: setupScript,
    expected: ['mkdir', `curl ${firstDocument}`, `curl ${secondDocument}`, `curl ${setupScript}`],
  },
])('step 6 stops when $failure fails, also when the setup directory already exists', ({ failure, expected }) => {
  const { calls } = runBootstrap(failure);
  expect(calls).toEqual(expected);
});

test('the start instruction says before its first section that no real app starts yet and that the agent stops', () => {
  const opening = document.slice(0, document.indexOf('\n## '));
  expect(opening).toContain('**Do not start a real app yet.**');
  expect(opening).toMatch(/\bF1\b[\s\S]*\bF2\b/);
  expect(opening).toContain('Stop and tell the user');
});

test('the setup playbook says before its first section that no real app starts yet and that the agent stops', () => {
  const playbook = readFileSync(new URL(`../../docs/${secondDocument}`, import.meta.url), 'utf8');
  const opening = playbook.slice(0, playbook.indexOf('\n## '));
  expect(opening).toContain('**Do not start a real app yet.**');
  expect(opening).toMatch(/\bF1\b[\s\S]*\bF2\b/);
  expect(opening).toContain('Stop and tell the user');
});
