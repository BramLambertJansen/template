import { z } from 'zod';
import type { Method } from '../../src/core/shared/contract.ts';
import type { Role } from '../../src/shared/roles.ts';
import { routeLabel, sampleFor, type AppRoute, type RouteSample } from './fixtures.ts';

// Wat alleen de spec weet (spec security-suite, "Wat niet generiek kan"): welke route bij welke tabel hoort en wie de eigenaar is.
// Alleen gegevens, geen asserties; een testpad, dus een developer kan hier geen uitzondering in zetten (rolhek;
// op GitHub de review van een code-eigenaar, R-REPO-02).
// Eén regel per route in het register (`routes` in src/api/app.ts) en één regel per owner-tabel; ontbreekt er een, dan is de
// suite rood met de naam ervan (AC-11), nooit stil overgeslagen.

export type Actie = 'create' | 'read' | 'list' | 'update' | 'delete';

export type RouteKlasse =
  // Altijd het account uit de sessie (ctx.actor); geen rijen per eigenaar.
  | { readonly scope: 'eigen-account' }
  // Alleen admin met MFA; geen rijen per eigenaar. De reden van de classificatie is een reviewpunt.
  | { readonly scope: 'admin' }
  // Rijen met owner_id: krijgt automatisch de A-tegen-B-tests (AC-9, AC-10).
  | { readonly scope: 'eigenaar'; readonly resource: string; readonly actie: Actie };

// Wat een stap na create ziet (ResourceRegel.afronden): het antwoord van create, dezelfde zender als dezelfde gebruiker en de app voor
// een URL die create teruggaf. Structureel getypt, zodat resources.ts geen type uit controles.ts nodig heeft.
export interface AfrondContext {
  readonly id: string;
  readonly antwoord: unknown;
  readonly zend: (aanroep: {
    readonly method: Method;
    readonly pad: string;
    readonly params: Readonly<Record<string, string>>;
    readonly invoer: Readonly<Record<string, unknown>>;
  }) => Promise<{ readonly status: number; readonly tekst: string }>;
  readonly fetch: (request: Request) => Promise<Response>;
}

export interface ResourceRegel {
  // Twee acteurs met deze toegestane rol; admin-acteurs hebben echte MFA-sessies. Standaard user.
  readonly rol?: Role;
  // 'schema.tabel', zoals de catalogus hem geeft (public.invoices).
  readonly tabel: string;
  readonly sample: {
    // Geldige velden voor de create-route (en, tenzij `rij` er is, de kolommen van een directe insert). Heeft de lijst `q`, dan
    // is de eerste niet-lege tekstwaarde de zoekterm en moet A daarmee deze rij vinden: zet het doorzochte veld vooraan (#813).
    readonly create: Readonly<Record<string, unknown>>;
    // Een tweede, andere geldige rij voor paginering met A en B. Heeft de lijst q, zet het doorzochte veld vooraan in beide
    // samples: de eerste tekstwaarde van create bevat geen % of _, die van createTweede bevat beide tekens (security/AC-16).
    readonly createTweede: Readonly<Record<string, unknown>>;
    // Een geldige, van create en createTweede verschillende (unieke) create-input voor de spoof-controle (AC-10): die voegt er een
    // onbekend veld aan toe en eist 400 VALIDATION. Verplicht zodra er een create-route is; ontbreekt hij, dan is de suite rood.
    readonly spoof?: Readonly<Record<string, unknown>>;
    // Geldige velden voor de update-route. Alleen nodig bij een update-route (API-controle) of als de app-rol UPDATE-recht op
    // de tabel heeft (databasecontrole, tenzij `updateRij` er is); zonder update-route en zonder update-grant mag hij weg.
    readonly update?: Readonly<Record<string, unknown>>;
    // De kolom (met waarde) voor de directe update-proef op de database, als de veldnamen van de API afwijken van de
    // kolomnamen (zelfde patroon als `rij` naast `create`). Gaat voor op `update`.
    readonly updateRij?: Readonly<Record<string, unknown>>;
    // De kolommen voor een directe insert, als de veldnamen van de API afwijken van de kolomnamen.
    readonly rij?: Readonly<Record<string, unknown>>;
  };
  // 'GET /pad' van de lijstroute (eigenaar-route met actie list).
  readonly lijst: string;
  // Alleen als een rij na create nog niet zichtbaar is (bestanden: pas na uploaden en complete staat ze in lijst en download): de
  // stappen die de suite na elke create uitvoert, als dezelfde gebruiker. Een falende stap breekt de controle af met zijn melding.
  readonly afronden?: (stap: AfrondContext) => Promise<void>;
}

// De routes van het register: eigen-account, admin en (deel B van spec bestandsopslag) de eigenaar-routes van public.files.
export const routeClassificatie: Readonly<Record<string, RouteKlasse>> = {
  'GET /me': { scope: 'eigen-account' },
  'PATCH /me': { scope: 'eigen-account' },
  'GET /me/sessions': { scope: 'eigen-account' },
  'DELETE /me/sessions/:id': { scope: 'eigen-account' },
  'POST /me/sessions/revoke-others': { scope: 'eigen-account' },
  'POST /me/email/bevestigen': { scope: 'eigen-account' },
  'GET /me/export': { scope: 'eigen-account' },
  'GET /accounts': { scope: 'admin' },
  'POST /accounts/invite': { scope: 'admin' },
  'POST /accounts/:id/reinvite': { scope: 'admin' },
  'DELETE /accounts/:id/invitation': { scope: 'admin' },
  'POST /accounts/:id/reset-link': { scope: 'admin' },
  'POST /accounts/:id/block': { scope: 'admin' },
  'POST /accounts/:id/unblock': { scope: 'admin' },
  'POST /accounts/:id/deactivate': { scope: 'admin' },
  'POST /accounts/:id/activate': { scope: 'admin' },
  'DELETE /accounts/:id': { scope: 'admin' },
  // Bestandsopslag (spec bestandsopslag, deel B): eigen bestanden per gebruiker; een vreemd id geeft NOT_FOUND.
  'POST /files': { scope: 'eigenaar', resource: 'files', actie: 'create' },
  'GET /files': { scope: 'eigenaar', resource: 'files', actie: 'list' },
  'GET /files/:id/download': { scope: 'eigenaar', resource: 'files', actie: 'read' },
  'POST /files/:id/complete': { scope: 'eigenaar', resource: 'files', actie: 'update' },
  'DELETE /files/:id': { scope: 'eigenaar', resource: 'files', actie: 'delete' },
};

// Bestandsopslag (spec bestandsopslag, "Raakt ook"): een rij is pas zichtbaar in lijst en download als ze `ready` is, en de API
// maakt alleen `pending`-rijen (de insert-grant geeft geen status, de update-grant alleen via complete). `afronden` doet daarom na
// elke create het echte pad: het bestand naar de signed URL en POST complete. De sample is een PDF van BESTAND_BYTES bytes.
const BESTAND_BYTES = 1024;
const bestand = (naam: string) => ({ filename: naam, contentType: 'application/pdf', sizeBytes: BESTAND_BYTES });
const startAntwoord = z.object({
  upload: z.object({ url: z.string(), method: z.string(), headers: z.record(z.string(), z.string()) }),
});

async function bestandAfronden({ id, antwoord, zend, fetch }: AfrondContext): Promise<void> {
  const { upload } = startAntwoord.parse(antwoord);
  const put = await fetch(
    new Request(upload.url, {
      method: upload.method,
      headers: upload.headers,
      body: new Uint8Array(BESTAND_BYTES).fill(1),
    }),
  );
  if (!put.ok) throw new Error(`files: het uploaden naar de signed URL gaf ${String(put.status)}`);
  const klaar = await zend({ method: 'POST', pad: '/files/:id/complete', params: { id }, invoer: {} });
  if (klaar.status !== 200) throw new Error(`files: complete gaf ${String(klaar.status)} ${klaar.tekst.slice(0, 160)}`);
}

// De probe-resource van de suite zelf (public.security_probes, opgebouwd uit scripts/kit/templates/migratie.sql.tmpl plus het
// veld label, zie fixtures.ts). Een app voegt hier één regel per resource toe.
export const resources: Readonly<Record<string, ResourceRegel>> = {
  files: {
    tabel: 'public.files',
    sample: {
      create: bestand('beveiligingstest-a.pdf'),
      createTweede: bestand('beveiligingstest-b%_.pdf'),
      spoof: bestand('beveiligingstest-spoof.pdf'),
      // complete heeft geen body: de API-input is leeg (het id staat in het pad).
      update: {},
      // De directe update-proef op de database: een tekstkolom met UPDATE-recht (de suite plakt er '-door-b' aan; B raakt via RLS 0 rijen van A).
      updateRij: { status: 'ready' },
      // De directe insert als de gebruiker zelf: alleen de kolommen met insert-recht (status en completed_at hebben er geen), dus een
      // pending-rij met een verloop in de toekomst.
      rij: {
        filename: 'beveiligingstest-rij.pdf',
        content_type: 'application/pdf',
        size_bytes: BESTAND_BYTES,
        upload_expires_at: '2999-01-01T00:00:00.000Z',
      },
    },
    lijst: 'GET /files',
    afronden: bestandAfronden,
  },
  security_probes: {
    tabel: 'public.security_probes',
    sample: {
      create: { label: 'beveiligingstest-a' },
      createTweede: { label: 'beveiligingstest-b%_' },
      spoof: { label: 'beveiligingstest-spoof' },
      update: { label: 'beveiligingstest-gewijzigd' },
    },
    lijst: 'GET /probes',
  },
};

// De routes van de probe-app (test/security/probe-eigenaar.ts): dezelfde vorm als routeClassificatie, voor AC-9 en AC-10.
export const probeRouteClassificatie: Readonly<Record<string, RouteKlasse>> = {
  'POST /probes': { scope: 'eigenaar', resource: 'security_probes', actie: 'create' },
  'GET /probes': { scope: 'eigenaar', resource: 'security_probes', actie: 'list' },
  'GET /probes/:id': { scope: 'eigenaar', resource: 'security_probes', actie: 'read' },
  'PATCH /probes/:id': { scope: 'eigenaar', resource: 'security_probes', actie: 'update' },
  'DELETE /probes/:id': { scope: 'eigenaar', resource: 'security_probes', actie: 'delete' },
};

// De echte owner-tabellen staan ook in de probe-database (de migraties zijn gedraaid): de probe-controles op de database zien ze
// en eisen er een regel voor (AC-11). Elke probe-opzet neemt daarom de regels van de echte resources mee, naast de eigen probe.
export const resourcesBuitenProbe: Readonly<Record<string, ResourceRegel>> = Object.fromEntries(
  Object.entries(resources).filter(([naam]) => naam !== 'security_probes'),
);

// De probe in generatorvorm (test/security/probe-eigenaar.ts, openGeneratorProbe; spec suite-volgt-contract, ontwerp 6): de
// tabel uit de sjabloon met alleen `grant insert (label)`, en de routes die de generator maakt minus bewerken. Geen
// sample.update: er is geen update-route en geen update-grant.
export const generatorProbeResources: Readonly<Record<string, ResourceRegel>> = {
  ...resourcesBuitenProbe,
  security_probes_gen: {
    tabel: 'public.security_probes_gen',
    sample: {
      create: { label: 'beveiligingstest-gen-a' },
      createTweede: { label: 'beveiligingstest-gen-b%_' },
      spoof: { label: 'beveiligingstest-gen-spoof' },
    },
    lijst: 'GET /probes-gen',
  },
};

export const generatorProbeRouteClassificatie: Readonly<Record<string, RouteKlasse>> = {
  'POST /probes-gen': { scope: 'eigenaar', resource: 'security_probes_gen', actie: 'create' },
  'GET /probes-gen': { scope: 'eigenaar', resource: 'security_probes_gen', actie: 'list' },
  'DELETE /probes-gen/:id': { scope: 'eigenaar', resource: 'security_probes_gen', actie: 'delete' },
};

// Een voorbeeldinput die niet uit het zod-schema af te leiden is, per route ('METHODE /pad'). Leeg zolang elke route afleidbaar
// is. fixtures.sampleFor wijst hierheen ("voeg sample toe aan test/security/resources.ts"). Elke test haalt zijn sample via
// sampleVoor (ook routes.int.test.ts, AC-2 t/m AC-7), dus een regel hier geldt voor de hele suite.
// POST /files: sizeBytes is een positief geheel getal; de afleiding uit het schema kan daar 0 van maken.
export const routeSamples: Readonly<Record<string, RouteSample>> = {
  'POST /files': { params: {}, invoer: bestand('beveiligingstest.pdf') },
};

// De gedeclareerde sample voor de route, anders de afgeleide (sampleFor). De samples-map is alleen voor tests van deze functie.
export function sampleVoor(
  route: AppRoute,
  samples: Readonly<Record<string, RouteSample>> = routeSamples,
): RouteSample {
  const gedeclareerd = new Map(Object.entries(samples)).get(routeLabel(route));
  return gedeclareerd ?? sampleFor(route);
}
