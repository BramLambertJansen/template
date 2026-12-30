-- migrate:up
select 1;
--migrate:down
drop function app.f();
