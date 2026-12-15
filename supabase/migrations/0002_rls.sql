-- Row-level security: deny-by-default for Supabase client roles (anon, authenticated).
-- The application talks to Postgres only from the server (direct connection / service role)
-- and performs role checks in code. No policies are defined, so PostgREST clients see nothing.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all tables in schema public from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on all tables in schema public from authenticated';
  end if;
end $$;
