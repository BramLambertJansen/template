// Error forms for early-tests/AC-5 (not a test). `message` and `diff` are what Vitest 5.1 really gives; the cases are
// the forms of CI run 50293867408 (job test:db) and the neighbours that must not pass for them.

export type ErrorForm = { readonly message?: string; readonly diff?: string };
export type Case = readonly [name: string, errors: readonly ErrorForm[]];

const DIFF = '- Expected\n+ Received\n\n';
const BODY = '{"code":"NOT_IMPLEMENTED","requestId":"c4909486-3bd8-46d5-9792-49f731bc07c7"}';

/** `expect(response.status, body).toBe(wanted)`. */
function status(wanted: number, got = 501, body = BODY): ErrorForm {
  return {
    message: `${body}: expected ${String(got)} to be ${String(wanted)} // Object.is equality`,
    diff: `${DIFF}- ${String(wanted)}\n+ ${String(got)}`,
  };
}

/** `expect({ status, code }).toStrictEqual(wanted)` against the 501. */
function failure(wanted: number, code: string): ErrorForm {
  return {
    message: `expected { Object (status, code) } to strictly equal { status: ${String(wanted)}, code: '${code}' }`,
    diff: `${DIFF}  {\n-   "code": "${code}",\n-   "status": ${String(wanted)},\n+   "code": "NOT_IMPLEMENTED",\n+   "status": 501,\n  }`,
  };
}

/** A list of problem sentences that had to be empty. */
function list(...lines: string[]): ErrorForm {
  return {
    message: `expected [ Array(${String(lines.length)}) ] to strictly equal []`,
    diff: `${DIFF}- []\n+ [\n${lines.map((line) => `+   ${JSON.stringify(line)},\n`).join('')}+ ]`,
  };
}

/** `expect(problem).toBeUndefined()`: Vitest prints the values without a prefix per line. */
function sentence(text: string): ErrorForm {
  return {
    message: `expected '${text.slice(0, 36)}…' to be undefined`,
    diff: `- Expected:\nundefined\n\n+ Received:\n${JSON.stringify(text)}`,
  };
}

/** Two different strings: Vitest gives two labelled lines, without `-`/`+`. */
function strings(wanted: string, got: string): ErrorForm {
  return {
    message: `expected '${got}' to be '${wanted}' // Object.is equality`,
    diff: `Expected: "${wanted}"\nReceived: "${got}"`,
  };
}

const MFA = 'adminMfa got 501 NOT_IMPLEMENTED; only 200 or 404 NOT_FOUND is good';
const OWNER = `customers: A could not create a row with sample.create (501 ${BODY})`;
const SAMPLE: ErrorForm = { message: "add a sample to test/security/resources.ts (field 'email', type 'nullable')" };
const SHORTER: ErrorForm = {
  message: "AC-6: expected [ 'DELETE /accounts/:id', …(23) ] to strictly equal [ 'DELETE /accounts/:id', …(25) ]",
  diff: `${DIFF}@@ -9,20 +9,18 @@\n    "GET /me",\n-   "PATCH /customers/:id",\n    "PATCH /me",\n-   "POST /customers",\n    "POST /files",\n  ]`,
};

const green = '\u001b[32m';
const red = '\u001b[31m';
const off = '\u001b[39m';

/** The same error with Vitest's colours in the diff. */
function colored(error: ErrorForm): ErrorForm {
  const lines = (error.diff ?? '').split('\n').map((line) => {
    if (line.startsWith('-')) return `${green}${line}${off}`;
    return line.startsWith('+') ? `${red}${line}${off}` : `\u001b[2m${line}\u001b[22m`;
  });
  return { ...error, diff: lines.join('\n') };
}

export const WAITING: readonly Case[] = [
  ['a status: 501 instead of 200', [status(200)]],
  ['an object with status and code: 501 instead of 404', [failure(404, 'NOT_FOUND')]],
  ['a list that names the code', [list(OWNER)]],
  ['a list with two 501 lines', [list(OWNER, 'files: (501 NOT_IMPLEMENTED)')]],
  ['a sentence that names the code and expects 200 or 404', [sentence(MFA)]],
  ['415 is not a refusal of a guard', [status(415)]],
  ['a thrown error that names NOT_IMPLEMENTED', [{ message: `setup failed: 501 ${BODY}` }]],
  ['two waiting errors', [status(200), failure(404, 'NOT_FOUND')]],
  ['a coloured diff', [colored(failure(404, 'NOT_FOUND'))]],
];

export const REFUSAL: readonly Case[] = [
  ['the cursor test of run 3: 400 VALIDATION', [failure(400, 'VALIDATION')]],
  ['a status 400', [status(400)]],
  ['a status 401', [status(401)]],
  ['a status 403', [status(403)]],
  ['a status 413', [status(413)]],
  ['a status 429', [status(429)]],
  ['the code UNAUTHENTICATED', [strings('UNAUTHENTICATED', 'NOT_IMPLEMENTED')]],
  ['the code FORBIDDEN', [strings('FORBIDDEN', 'NOT_IMPLEMENTED')]],
  ['the code MFA_REQUIRED', [failure(403, 'MFA_REQUIRED')]],
  ['the code VALIDATION alone', [strings('VALIDATION', 'NOT_IMPLEMENTED')]],
  ['inside a sentence in a list', [list(`an empty name: expected 400 VALIDATION, got 501 ${BODY}`)]],
  ['inside a sentence that had to be undefined', [sentence('member got 501 NOT_IMPLEMENTED; only 403 is good')]],
  ['a coloured diff', [colored(failure(400, 'VALIDATION'))]],
  ['one waiting and one refusal', [status(200), status(403)]],
];

export const REAL: readonly Case[] = [
  ['run 3: 400 instead of 200', [status(200, 400, '{"code":"VALIDATION"}')]],
  ['run 3: the missing sample (POST)', [SAMPLE]],
  ['run 3: the missing sample (PATCH)', [SAMPLE]],
  ['run 3: the shorter route list, nothing received differs', [SHORTER]],
  ['an amount of 501 cents instead of 500', [status(500, 501, 'total')]],
  ['a count of 501 instead of 12', [status(12, 501, 'rows')]],
  ['a list with one 501 and one other problem', [list(OWNER, 'files: B can read the row of A')]],
  ['expects NOT_IMPLEMENTED and gets another code', [strings('NOT_IMPLEMENTED', 'INTERNAL_ERROR')]],
  ['one waiting and one other error', [status(200), status(2, 1, 'count')]],
  ['one waiting and one thrown error', [status(200), SAMPLE]],
  ['a failure without an error', []],
  ['a thrown error that only says 501', [{ message: 'request failed with 501' }]],
  ['the PostgreSQL code 42501 is not the 501', [list('customers: B update gave an unexpected error: 42501')]],
  [
    'the 501 only in an unchanged line',
    [{ message: 'expected object to equal', diff: `${DIFF}  [\n    "NOT_IMPLEMENTED 501",\n-   "a",\n+   "b",\n  ]` }],
  ],
  ['a coloured diff', [colored(status(200, 400, '{"code":"VALIDATION"}'))]],
];
