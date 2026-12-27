-- migrate:up
-- Spec stay-signed-in: the mark of a session with the choice "stay signed in on this device". Only auth_service writes
-- it, through its grants on schema better_auth; app_definer gets no right on the column.
alter table better_auth.session add column kit_stay_signed_in boolean not null default false;

-- migrate:down
-- Append-only: no down migrations (docs/framework.md §10).
