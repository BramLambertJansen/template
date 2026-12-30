-- migrate:up
-- Retention row in the shape of R-DB-17, with upper case, whitespace, comments and quotes.
ALTER   TABLE "app"."retention"   NO FORCE ROW LEVEL SECURITY;  -- temporary
/* registration */
INSERT INTO app.retention VALUES (
  'public.z', null, null, 'app', 'reason'
);
-- one more row
INSERT INTO "app"."retention" values ('public.w', null, null, 'app', 'reason');
ALTER TABLE app.retention
  FORCE ROW LEVEL SECURITY;
