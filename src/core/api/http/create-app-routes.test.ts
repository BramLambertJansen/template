import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import type { Method } from '../../shared/contract.ts';
import { defineContract, defineRoute } from '../route/fixture.test-helper.ts';
import { createApp } from './create-app.ts';

// Spec route-valkuilen, punt 1 en 2: createApp weigert bij het opstarten een dubbele route en een route die door een corepad
// overschaduwd wordt (of er zelf een overschaduwt). Alleen opstart: createApp gooit al bij het aanmaken, dus er is geen auth,
// withUser of database nodig.

function route(method: Method, path: `/${string}`) {
  const contract = defineContract({
    method,
    path,
    input: z.object({}).strict(),
    output: z.object({ ok: z.boolean() }).strict(),
    permission: 'notes:read',
  });
  return defineRoute(contract, () => ({ ok: true }));
}

function start(...routes: ReturnType<typeof route>[]) {
  return () => createApp({ routes });
}

const dubbel = (nieuw: string, eerste: string) =>
  new Error(`createApp: dubbele route ${nieuw} (zelfde methode en pad als ${eerste})`);
const botst = (methodPad: string) =>
  new Error(
    `createApp: route ${methodPad} botst met een corepad; het eerste segment mag geen health, ready, auth, dev, parameter of * zijn`,
  );

describe('route-valkuilen/AC-1: dubbele routes', () => {
  test('route-valkuilen/AC-1: GET /x/:id en GET /x/:slug zijn dubbel', () => {
    expect(start(route('GET', '/x/:id'), route('GET', '/x/:slug'))).toThrow(dubbel('GET /x/:slug', 'GET /x/:id'));
  });

  test('route-valkuilen/AC-1: precies hetzelfde contractpad twee keer is dubbel', () => {
    expect(start(route('GET', '/x/:id'), route('GET', '/x/:id'))).toThrow(dubbel('GET /x/:id', 'GET /x/:id'));
  });

  test('route-valkuilen/AC-1: twee keer hetzelfde statische pad is dubbel', () => {
    expect(start(route('POST', '/notes'), route('POST', '/notes'))).toThrow(dubbel('POST /notes', 'POST /notes'));
  });

  test('route-valkuilen/AC-1: een patroonparameter /x/:id{[0-9]+} naast /x/:slug is dubbel', () => {
    expect(start(route('GET', '/x/:slug'), route('GET', '/x/:id{[0-9]+}'))).toThrow(
      dubbel('GET /x/:id{[0-9]+}', 'GET /x/:slug'),
    );
  });

  test('route-valkuilen/AC-1: GET /x/:id? naast GET /x is dubbel (Hono vangt met /x/:id? ook /x)', () => {
    expect(start(route('GET', '/x/:id?'), route('GET', '/x'))).toThrow(dubbel('GET /x', 'GET /x/:id?'));
  });

  test('route-valkuilen/AC-1: GET /x/:id? naast GET /x/:slug is dubbel', () => {
    expect(start(route('GET', '/x/:slug'), route('GET', '/x/:id?'))).toThrow(dubbel('GET /x/:id?', 'GET /x/:slug'));
  });

  test('route-valkuilen/AC-1: de volgorde maakt niet uit: GET /x vóór GET /x/:id? is ook dubbel', () => {
    expect(start(route('GET', '/x'), route('GET', '/x/:id?'))).toThrow(dubbel('GET /x/:id?', 'GET /x'));
  });
});

describe('route-valkuilen/AC-2: toegestane combinaties', () => {
  test('route-valkuilen/AC-2: GET /x/:id en DELETE /x/:id (andere methode, zelfde pad) starten', () => {
    expect(start(route('GET', '/x/:id'), route('DELETE', '/x/:id'))).not.toThrow();
  });

  test('route-valkuilen/AC-2: GET /x/:id en GET /x/:id/y (zelfde methode, ander pad) starten', () => {
    expect(start(route('GET', '/x/:id'), route('GET', '/x/:id/y'))).not.toThrow();
  });

  test('route-valkuilen/AC-2: een statisch segment naast een parameter (GET /x/new en GET /x/:id) start', () => {
    expect(start(route('GET', '/x/new'), route('GET', '/x/:id'))).not.toThrow();
  });
});

describe('route-valkuilen/AC-3: gereserveerde eerste segmenten', () => {
  test.each<[Method, `/${string}`]>([
    ['GET', '/health'],
    ['GET', '/ready'],
    ['POST', '/auth/x'],
    ['POST', '/dev/login-as'],
    ['GET', '/dev/files/:token'],
    ['GET', '/auth'],
    ['PUT', '/dev/files/:token'],
    ['GET', '/dev'],
    ['DELETE', '/health/deep'],
  ])('route-valkuilen/AC-3: %s %s botst met een corepad, ook zonder ready, devLogin en files', (method, path) => {
    expect(start(route(method, path))).toThrow(botst(`${method} ${path}`));
  });
});

describe('route-valkuilen/AC-4: een parameter of * als eerste segment', () => {
  test('route-valkuilen/AC-4: GET /:slug botst met een corepad', () => {
    expect(start(route('GET', '/:slug'))).toThrow(botst('GET /:slug'));
  });

  test('route-valkuilen/AC-4: GET /:id{[0-9]+} (patroonparameter) botst met een corepad', () => {
    expect(start(route('GET', '/:id{[0-9]+}'))).toThrow(botst('GET /:id{[0-9]+}'));
  });

  test('route-valkuilen/AC-4: GET /* botst met een corepad', () => {
    expect(start(route('GET', '/*'))).toThrow(botst('GET /*'));
  });

  test('route-valkuilen/AC-4: GET /*/x botst met een corepad', () => {
    expect(start(route('GET', '/*/x'))).toThrow(botst('GET /*/x'));
  });
});

describe('route-valkuilen/AC-5: de vergelijking is per segment', () => {
  test('route-valkuilen/AC-5: GET /healthz, GET /devices en GET /authors/:id starten', () => {
    expect(start(route('GET', '/healthz'), route('GET', '/devices'), route('GET', '/authors/:id'))).not.toThrow();
  });

  test('route-valkuilen/AC-5: gereserveerde woorden verderop in het pad zijn toegestaan (GET /x/health)', () => {
    expect(start(route('GET', '/x/health'), route('GET', '/x/:id/auth'))).not.toThrow();
  });
});
