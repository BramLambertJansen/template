-- migrate:up
do $$
begin
  execute $q$ALTER TABLE public.x DISABLE ROW LEVEL SECURITY$q$;
end
$$;
