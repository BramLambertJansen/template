-- migrate:up
-- Bewaarregel in de vorm van R-DB-17, met hoofdletters, witruimte, commentaar en aanhalingstekens.
ALTER   TABLE "app"."retention"   NO FORCE ROW LEVEL SECURITY;  -- tijdelijk
/* registratie */
INSERT INTO app.retention VALUES (
  'public.z', null, null, 'app', 'reden'
);
-- nog een rij
INSERT INTO "app"."retention" values ('public.w', null, null, 'app', 'reden');
ALTER TABLE app.retention
  FORCE ROW LEVEL SECURITY;
