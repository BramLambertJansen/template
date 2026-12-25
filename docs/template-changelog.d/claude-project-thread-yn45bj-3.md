---
kind: changed
---

- The security suite has a kit part and an app part (spec kit-and-app-parts, ticket 51): own permissions, kit permissions for own roles and own MFA roles are in `test/security/app/oracle.ts`, own route classes, resources and samples in `test/security/app/resources.ts`, joined by `test/security/join.ts`. A row for a kit permission, route, resource or table is refused while the suite loads. `pnpm new:resource` prints its security lines for the two app files. No permission or behaviour changes.

### When updating

- Add `test/security/app/oracle.ts` (`APP_ORACLE`, `APP_ROLE_GRANTS`, `APP_MFA_ROLES`) and `test/security/app/resources.ts` (`APP_ROUTES`, `APP_RESOURCES`, `APP_SAMPLES`), empty constants included, if the update did not bring them: the suite does not load without them. Take the constant names and types from the starter.
- Move your own rows out of `test/security/fixtures.ts` and `test/security/resources.ts` to these two files and take the kit version of both. The rows of the files feature (`files:read`, `files:write`, the `/files` routes, the resource `files` and the sample of `POST /files`) are app rows now.
