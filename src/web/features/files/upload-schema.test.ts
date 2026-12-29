import { errorTexts } from '#web/copy/errors.ts';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { FILE_LIMITS } from '#shared/limits.ts';

// The form derivation from a `File` (spec bestandsopslag, "Form": files/AC-8 and files/AC-9 in the UI, before the
// request).
// Expected module path: src/web/features/files/upload-schema.ts with two exports:
//   uploadSchema: a zod schema for `{ file: File }`. An empty `file.type` or a type outside FILE_LIMITS.allowedTypes
//     gives the text of FILE_TYPE_NOT_ALLOWED on path ['file'], a file above FILE_LIMITS.maxBytes that of FILE_TOO_LARGE
//     (texts verbatim from the spec; in the app they are in src/web/copy/errors.ts).
//   toStartRequest(file: File): { filename, contentType, sizeBytes }, the body of POST /api/files.
// The module is loaded dynamically with a literal path: as long as it does not exist, load() catches the import error
// and the test fails on an assertion (typecheck does report a missing module).
const NOT_ALLOWED = errorTexts.FILE_TYPE_NOT_ALLOWED;
const TOO_LARGE = errorTexts.FILE_TOO_LARGE;

const isSchema = (waarde: unknown): waarde is z.ZodType => waarde instanceof z.ZodType;
const isFunction = (waarde: unknown): waarde is (file: File) => unknown => typeof waarde === 'function';

async function load(): Promise<{
  schema: z.ZodType | undefined;
  toStartRequest: ((file: File) => unknown) | undefined;
}> {
  try {
    const loaded: unknown = await import('./upload-schema.ts');
    if (typeof loaded !== 'object' || loaded === null) return { schema: undefined, toStartRequest: undefined };
    const schema: unknown = Reflect.get(loaded, 'uploadSchema');
    const toStartRequest: unknown = Reflect.get(loaded, 'toStartRequest');
    return {
      schema: isSchema(schema) ? schema : undefined,
      toStartRequest: isFunction(toStartRequest) ? toStartRequest : undefined,
    };
  } catch {
    return { schema: undefined, toStartRequest: undefined };
  }
}

const pdf = (size: number, type = 'application/pdf', name = 'report.pdf') =>
  new File([new Uint8Array(size)], name, { type });

async function messages(file: File): Promise<string[]> {
  const { schema } = await load();
  expect(schema, 'upload-schema.ts must export uploadSchema (zod schema for { file: File })').toBeDefined();
  const result = schema?.safeParse({ file });
  if (result === undefined || result.success) return [];
  return result.error.issues.filter((issue) => issue.path[0] === 'file').map((issue) => issue.message);
}

describe('uploadSchema (files/AC-8, files/AC-9)', () => {
  test('files/AC-7: an allowed file within the size is valid', async () => {
    const { schema } = await load();
    expect(schema, 'upload-schema.ts must export uploadSchema').toBeDefined();
    expect(schema?.safeParse({ file: pdf(1024) }).success).toBe(true);
    expect(schema?.safeParse({ file: pdf(FILE_LIMITS.maxBytes) }).success).toBe(true);
  });

  test('files/AC-8: an empty file type gives the text of FILE_TYPE_NOT_ALLOWED', async () => {
    expect(await messages(pdf(1024, ''))).toStrictEqual([NOT_ALLOWED]);
  });

  test('files/AC-8: a type outside allowedTypes gives the text of FILE_TYPE_NOT_ALLOWED', async () => {
    expect(await messages(pdf(1024, 'text/plain', 'notities.txt'))).toStrictEqual([NOT_ALLOWED]);
    expect(await messages(pdf(1024, 'image/png', 'image.png'))).toStrictEqual([NOT_ALLOWED]);
  });

  test('files/AC-9: a file above FILE_LIMITS.maxBytes gives the text of FILE_TOO_LARGE', async () => {
    expect(await messages(pdf(FILE_LIMITS.maxBytes + 1))).toStrictEqual([TOO_LARGE]);
  });

  test('files/AC-7: without a file the form is invalid (no File)', async () => {
    const { schema } = await load();
    expect(schema, 'upload-schema.ts must export uploadSchema').toBeDefined();
    expect(schema?.safeParse({}).success).toBe(false);
    expect(schema?.safeParse({ file: null }).success).toBe(false);
  });
});

describe('toStartRequest (files/AC-7)', () => {
  test('files/AC-7: filename, contentType and sizeBytes come from name, type and size of the file', async () => {
    const { toStartRequest } = await load();
    expect(toStartRequest, 'upload-schema.ts must export toStartRequest').toBeDefined();
    expect(toStartRequest?.(pdf(1536, 'application/pdf', 'Café annual report.pdf'))).toStrictEqual({
      filename: 'Café annual report.pdf',
      contentType: 'application/pdf',
      sizeBytes: 1536,
    });
  });
});
