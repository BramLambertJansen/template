import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { definePermissions } from './can.ts';
import { createContracts } from './contract.ts';
import { baseRoles } from './roles.ts';

// Spec route-valkuilen, point 3: on GET and DELETE the client puts every field into the query string with String(v) and
// the server reads only strings, so defineContract refuses at load time a field that does not survive that trip.

const permissions = definePermissions(baseRoles, { 'x:read': { roles: ['user', 'admin'] } });
const { defineContract } = createContracts(permissions);

const output = z.object({ ok: z.boolean() }).strict();

function define(method: 'GET' | 'DELETE' | 'POST', field: z.ZodType) {
  return () =>
    defineContract({ method, path: '/x', input: z.object({ q: field }).strict(), output, permission: 'x:read' });
}

function melding(method: string, soort: string, veld = 'q') {
  return new Error(
    `${method} /x: queryveld '${veld}' kan niet als querystring (${soort}); gebruik z.string(), z.enum(), z.coerce.number() of z.stringbool()`,
  );
}

const methods = ['GET', 'DELETE'] as const;

describe('route-valkuilen/AC-6: GET en DELETE weigeren een veld dat niet als querystring kan', () => {
  describe.each(methods)('%s', (method) => {
    test('route-valkuilen/AC-6: z.number() geeft soort number', () => {
      expect(define(method, z.number())).toThrow(melding(method, 'number'));
    });

    test('route-valkuilen/AC-6: z.boolean() geeft soort boolean', () => {
      expect(define(method, z.boolean())).toThrow(melding(method, 'boolean'));
    });

    test('route-valkuilen/AC-6: z.coerce.boolean() geeft soort coerce.boolean (maakt van "false" true)', () => {
      expect(define(method, z.coerce.boolean())).toThrow(melding(method, 'coerce.boolean'));
    });

    test('route-valkuilen/AC-6: z.array(z.string()) geeft soort array', () => {
      expect(define(method, z.array(z.string()))).toThrow(melding(method, 'array'));
    });

    test('route-valkuilen/AC-6: z.object({}) geeft soort object', () => {
      expect(define(method, z.object({}))).toThrow(melding(method, 'object'));
    });

    test('route-valkuilen/AC-6: z.string().nullable() geeft soort nullable', () => {
      expect(define(method, z.string().nullable())).toThrow(melding(method, 'nullable'));
    });

    test('route-valkuilen/AC-6: z.literal(1) geeft soort literal', () => {
      expect(define(method, z.literal(1))).toThrow(melding(method, 'literal'));
    });

    test('route-valkuilen/AC-6: z.union([z.string(), z.number()]) geeft de soort van de eerste geweigerde optie: number', () => {
      expect(define(method, z.union([z.string(), z.number()]))).toThrow(melding(method, 'number'));
    });
  });

  test('route-valkuilen/AC-6: de melding noemt de naam van het veld dat faalt', () => {
    const input = z.object({ ok: z.string(), pagina: z.number() }).strict();

    expect(() => defineContract({ method: 'GET', path: '/x', input, output, permission: 'x:read' })).toThrow(
      melding('GET', 'number', 'pagina'),
    );
  });

  test.each([
    ['z.string().optional().nullable()', z.string().optional().nullable(), 'nullable'],
    ['z.string().nullish()', z.string().nullish(), 'nullable'],
    ['z.number().optional()', z.number().optional(), 'number'],
    ['z.number().default(1)', z.number().default(1), 'number'],
    ['z.boolean().prefault(true)', z.boolean().prefault(true), 'boolean'],
    ['z.preprocess(f, z.string())', z.preprocess((v) => v, z.string()), 'transform'],
    ["z.string().catch('')", z.string().catch(''), 'catch'],
    ['z.string().readonly()', z.string().readonly(), 'readonly'],
    ['z.number().transform(String)', z.number().transform(String), 'number'],
    ['z.enum met nummerwaarde via z.literal([1, 2])', z.literal([1, 2]), 'literal'],
  ])('route-valkuilen/AC-6: %s (ook achter optional, default en prefault)', (_naam, field, soort) => {
    expect(define('GET', field)).toThrow(melding('GET', soort));
  });
});

describe('route-valkuilen/AC-7: toegestane velden', () => {
  test.each([
    ['z.string().trim().max(5)', z.string().trim().max(5)],
    ['z.uuid()', z.uuid()],
    ['z.email()', z.email()],
    ['z.coerce.string()', z.coerce.string()],
    ["z.enum(['a', 'b'])", z.enum(['a', 'b'])],
    ["z.literal('a')", z.literal('a')],
    ['z.coerce.number().int().default(1)', z.coerce.number().int().default(1)],
    ['z.coerce.number().min(1).optional()', z.coerce.number().min(1).optional()],
    ['z.stringbool().optional()', z.stringbool().optional()],
    ['z.string().transform((v) => v)', z.string().transform((v) => v)],
    ["z.union([z.literal('a'), z.literal('b')])", z.union([z.literal('a'), z.literal('b')])],
    ["z.string().prefault('x')", z.string().prefault('x')],
  ])('route-valkuilen/AC-7: %s is toegestaan bij GET en DELETE', (_naam, field) => {
    for (const method of methods) expect(define(method, field)).not.toThrow();
  });

  test('route-valkuilen/AC-7: één GET-contract met alle toegestane velden komt terug als contract', () => {
    const input = z
      .object({
        a: z.string().trim().max(5),
        b: z.uuid(),
        c: z.enum(['a', 'b']),
        d: z.literal('a'),
        e: z.coerce.number().int().default(1),
        f: z.stringbool().optional(),
        g: z.string().transform((v) => v),
        h: z.union([z.literal('a'), z.literal('b')]),
      })
      .strict();

    const contract = defineContract({ method: 'GET', path: '/x', input, output, permission: 'x:read' });

    expect(contract).toMatchObject({ method: 'GET', path: '/x', permission: 'x:read' });
    expect(contract.input).toBe(input);
  });

  test('route-valkuilen/AC-7: een lege input z.object({}).strict() bij GET is toegestaan', () => {
    const input = z.object({}).strict();

    expect(() => defineContract({ method: 'GET', path: '/x', input, output, permission: 'x:read' })).not.toThrow();
  });

  test.each(['POST', 'PUT', 'PATCH'] as const)(
    'route-valkuilen/AC-7: %s met z.boolean() en z.array(z.string()) blijft toegestaan',
    (method) => {
      const input = z.object({ flag: z.boolean(), lijst: z.array(z.string()), n: z.number() }).strict();

      expect(() => defineContract({ method, path: '/x', input, output, permission: 'x:read' })).not.toThrow();
    },
  );
});
