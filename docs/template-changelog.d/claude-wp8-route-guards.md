---
soort: gewijzigd
---

- De route-kit weigert drie routevalkuilen vroeg (spec `route-valkuilen`): `createApp` gooit bij het opstarten op een
  dubbele route (zelfde methode en genormaliseerd pad) of een route waarvan het eerste segment `health`, `ready`, `auth`,
  `dev`, een parameter of `*` is (`src/core/api/http/create-app.ts`); `defineContract` gooit bij het laden op een GET- of
  DELETE-veld dat niet als querystring kan (`src/core/shared/contract.ts`); een GET-handler krijgt geen `ctx.audit` meer,
  in het type en bij het uitvoeren (`HandlerContext` in `src/core/api/route/context.ts`).

### Bij een update

- Een app-contract met GET- of DELETE-input buiten `z.string()`, `z.enum()`, string-`z.literal()`, `z.coerce.number()`
  of `z.stringbool()` gooit nu bij het laden: zet het veld om, bijvoorbeeld `z.number()` naar `z.coerce.number()`,
  `z.boolean()` of `z.coerce.boolean()` naar `z.stringbool()`, en laat `.nullable()` weg. Een dubbele of met core botsende
  route gooit nu bij het opstarten: verplaats de route naar een eigen pad. `ctx.audit` in een GET-handler compileert niet
  meer: maak een geaudite lezing een POST-route. Zulke routes werkten al niet.
