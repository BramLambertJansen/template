import type { SessionStrength } from '../../shared/can.ts';
import type { AuditActions, AuditFn } from '../../shared/audit.ts';
import type { Method } from '../../shared/contract.ts';
import type { UserId } from '../../shared/ids.ts';
import type { Tx } from '../db/types.ts';
import type { PrivacyContext } from '../privacy/index.ts';

// Wat een handler en de partnerstap van de kit krijgen. Een eigen bestand zodat kit.ts (RouteDef) en partner.ts
// (PartnerStep) het allebei gebruiken zonder elkaar in een kring te importeren; kit.ts exporteert het opnieuw.

export interface RouteActor {
  readonly userId: UserId;
  // De sessie van dit verzoek (niet het token): voor routes die sessies tonen of beëindigen.
  readonly sessionId: string;
  // De rol uit user_roles; de permissiecontrole heeft al vastgesteld dat het register van de app hem kent.
  readonly role: string;
  readonly sessionStrength: SessionStrength;
  readonly name: string;
  readonly email: string;
  // TOTP ingesteld (twoFactorEnabled uit de sessie); false als de gateway het niet levert (spec accountbeheer-uitbreiding).
  readonly twoFactorEnabled: boolean;
}

// Wat prepare krijgt (spec bestandsopslag, "Route kit in twee fasen"): de gevalideerde input, de actor zonder rol (de rol
// komt pas in de tweede withUser) en services; geen tx, want prepare draait zonder transactie en zonder verbinding.
export interface PrepareContext<Input, Services = unknown> {
  readonly input: Input;
  readonly actor: { readonly userId: UserId; readonly sessionStrength: SessionStrength };
  readonly services: Services;
}

// services: wat de app in createApp meegeeft (bijv. uitnodigen via Better Auth); getypt via createRouteKit<…, Services>.
export interface RouteContext<Input, Services = unknown, Audit extends AuditActions = AuditActions> {
  readonly input: Input;
  readonly actor: RouteActor;
  readonly tx: Tx;
  readonly services: Services;
  readonly audit: AuditFn<Audit>;
  // De headers van het verzoek, voor een aanroep van Better Auth namens deze gebruiker (auth.api.* leest de sessie eruit).
  readonly headers: Headers;
  // Externe gevolgen pas na commit; compensatie pas na rollback en vrijgeven van de verbinding.
  readonly afterCommit: (effect: () => Promise<unknown>) => void;
  readonly afterRollback: (effect: () => Promise<unknown>) => void;
  // Export en verwijderen (spec privacy): gebonden aan deze tx en ctx.actor; alleen in het gewone routepad bruikbaar.
  readonly privacy: PrivacyContext;
}

// Context van een handler (spec route-valkuilen, punt 4): een GET-handler krijgt geen audit. Niet distributief, zodat een
// brede M (Method) audit houdt en generieke code in core blijft typechecken.
export type HandlerContext<M extends Method, Input, Services = unknown, Audit extends AuditActions = AuditActions> = [
  M,
] extends ['GET']
  ? Omit<RouteContext<Input, Services, Audit>, 'audit'>
  : RouteContext<Input, Services, Audit>;

// Spec route-valkuilen, punt 4: bij een GET-contract krijgt de handler van de app een context zonder audit, ook bij het
// uitvoeren (type en waarde gelijk). Andere methoden krijgen de context ongewijzigd.
export function handlerContext<Input, Services>(
  method: Method,
  ctx: HandlerContext<'GET', Input, Services>,
): HandlerContext<'GET', Input, Services> {
  if (method !== 'GET') return ctx;
  // Elke sleutel behalve audit; een nieuwe sleutel in RouteContext moet hier bij (het returntype eist hem).
  const { input, actor, tx, services, headers, afterCommit, afterRollback, privacy } = ctx;
  return { input, actor, tx, services, headers, afterCommit, afterRollback, privacy };
}
