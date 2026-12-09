-- migrate:up
ALTER   TABLE "app"."retention"   NO   FORCE ROW LEVEL SECURITY;
INSERT INTO "app"."retention" (table_name, keep, retention, owner, reason)
  VALUES ('public.a', NULL, interval '30 days', 'app', 'first'),
         ('public.b', NULL, NULL, 'app', 'second');
INSERT   INTO   app.retention
  VALUES ('public.c', null, interval '1 day', 'app', 'third');
ALTER TABLE "app"."retention" FORCE ROW LEVEL SECURITY;

-- migrate:down
-- Append-only: geen down-migraties (docs/framework.md §10).
