---
paths:
  - "src/core/**"
---

# Regels voor `src/core`

Letterlijk uit `docs/framework.md`; bij verschil wint het regelboek.

- **R-LAAG-01** Zones: `src/core/{api,web,shared}` is template (in app alleen via template-merge); app-code in `src/{api,web,shared}` (0040)
- **R-ARCH-07** `check-core` laat wijziging van `src/core/` in app falen behalve vertrouwde template-merge; verplicht in app-ruleset. Bekend gat: merge met oudere template-commit kan core terugzetten of wissen (0040)
- **R-REPO-03** De padtabel `paden` (`.claude/gates.json`, in een app aangevuld met het optionele app-bestand gates.app.json ernaast, dat alleen toevoegt of aanscherpt) heeft twee losse assen met elk een eigen term: een **gate-pad** heeft schrijven `gate` of hoger, het rolhek meldt of weigert het schrijven per rol (R-ROL-01, R-ROL-02, R-WERK-10); op een **eigenaarpad** merget de eigenaar, `pnpm pr:merge` weigert (R-REPO-01); zo is `src/shared/permissions.ts` geen gate-pad maar in de template wel een eigenaarpad; "beschermd pad" is geen term meer; per pad: `feiten.mjs pad <pad>` (schrijven, besluit, merge); geen gegenereerde bestanden of `.env*` bewerken (0046, 0093)
- **R-LAAG-02** App importeert core, core nooit app; core krijgt app-input als argument van compositie-root (`src/api/app.ts`, `src/api/kit.ts`, `src/api/server.ts`, `src/web/lib/api.ts`); de app-zone bevat configuratie en registraties, geen koppeling tussen core-onderdelen (die doet `runServer` in `src/core/api/server.ts`); geen globale registratie of singleton (0040)
- **R-ARCH-02** Elk uitbreidingspunt heeft core-test dat app het zonder core-wijziging gebruikt (plaats en gebruik: ADR 0040 punt 10); core/app-tabel via `src/shared/{permissions,roles,errors,limits,ids,audit}.ts` (0040, 0092)
- **R-ARCH-01** App breidt uit door registreren, nooit core wijzigen; past iets niet: stel uitbreidingsplek in template voor; core-fout oplossen in template (0040)
- **R-ARCH-03** Nieuwe rol: registreren in `src/shared/roles.ts` (`defineRoles`, vlag `beheer`; `user` en `admin` zijn vast), migratie met `app.register_role`, seed-account in `src/api/dev/seed-accounts.ts`, naam in `roleLabels`; weghalen via `app.unregister_role`; core noemt geen rolnamen (0092)

Hoe (geen norm):

- Core-updates in een app via de merge van een `template-v`-tag (R-LAAG-01); `check-core` is een job in `guard.yml` (`scripts/kit/check-core.mjs`) en staat in de template zelf uit. In de template is `src/core/**` een gate-pad en een eigenaarpad: de eigenaar merget (R-REPO-03).
- `src/shared` is app-code, dus core importeert er niet uit (R-LAAG-02). Uitbreidingsplekken: permissies, foutcodes, limieten, env, componentvarianten.
- `roleLabels` staat in `src/web/copy/ui.ts`; TypeScript dwingt seed-account en naam af, de dev-rolwisselaar toont de rol dan vanzelf.

## Gebouwd: waar alles staat

`src/core/api/{env.ts,db,http,auth,mail}`, en in `src/core/shared`: `errors.ts` (`defineErrorCodes`), `can.ts` (`definePermissions`,
MFA-eis voor elke beheerrol), `limits.ts`, `assert.ts`, `unsafe-cast.ts`, `ids.ts` (`brandedId`), `money.ts` (`Cents`), `cursor.ts`; de API-client (met `uploadFile`);
de dependency-cruiser-regel core → app; `check-core`. Bestandsopslag (spec bestandsopslag, deel A): de poort in `src/core/api/storage/`
(`defineFileStorage`, `createFileService`, de lokale adapter, `fileStorageContract` in `testing.ts`), grenzen `FileLimits` in `limits.ts`.
ST-03: de runner `src/core/api/jobs` en de mail-outbox (taak `core.mail`, `sendCoreMail`; R-JOB-05). Een job
gebruikt van Drizzle alleen de querybouwer met de tx uit `withJob`, zoals een route met `withUser`.
ST-05 deel B: het privacymechanisme `src/core/api/privacy` (`defineExporter`, `createApp({ privacy })`,
`ctx.privacy.exportForActor()`). ST-05 deel C: `ctx.privacy.deleteAccount(id)` en de verwijderaars (`defineEraser`,
`src/core/api/privacy/index.ts`; R-PRIV-02).

## Besloten, nog niet gebouwd

ST-22 beheeroverzichten (spec `beheeroverzichten`, goedgekeurd); de eisen staan bij dat roadmap-item (R-DOC-10).
Bouw een core-onderdeel alleen in het stuk van de roadmap waar het hoort.
