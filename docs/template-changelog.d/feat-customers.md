---
soort: toegevoegd
---

- Customers (spec `customers`): a signed-in `user` or `admin` keeps a list of their own customers (name, email address,
  note) on `/klanten`, with the menu item "Klanten" after "Bestanden" in the sidebar. New table `public.customers` (RLS forced, column
  grants, four `customers_*_own` policies, retention row), the permissions `customers:read` and `customers:write` for
  `user` and `admin`, the routes `GET`, `POST`, `PATCH` and `DELETE /api/customers`, the exporter `customers` in
  `GET /api/me/export` and `CustomerId`, `CUSTOMER_LIMITS` and the contract in `src/shared`. It is the plain owner
  resource example next to `/bestanden` (`docs/gouden-pad.md`, "Customers").

### Bij een update

- Run the new migration `20261222120000_customers.sql` with your migrations and regenerate the schema
  (`pnpm db:generate`). An app that does not want customers removes the feature: do not take over the migration, the
  route (`src/api/routes/customers.ts`) and its registration in `src/api/app.ts`, the contract and its registration in
  `src/shared/contracts/index.ts`, `CustomerId`, `CUSTOMER_LIMITS`, the two permissions, the exporter in
  `src/api/privacy.ts`, `src/web/features/customers/`, `src/web/routes/_app/klanten.tsx` (then regenerate
  `src/web/routeTree.gen.ts`), the nav item and the `customers` texts, together with the tests and the `customers`
  entries in `test/security/resources.ts`.
- An app test that lists the menu items or permissions exactly (`src/web/routes.test.tsx`,
  `src/shared/permissions.test.ts`) gets the new entries `Klanten`, `customers:read` and `customers:write`.
