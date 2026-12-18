-- Fridge Day Planner: phone sync backend for Supabase.
--
-- Run this once in your project: Supabase dashboard -> SQL Editor -> New query -> paste -> Run.
--
-- Design: one row per household. The row id is a long random "household code" (128 bits)
-- that only the fridge and the family's phones know. Row Level Security is on and there
-- are NO table policies, so the public (anon) key cannot read or list the table at all.
-- The only way in is through the two functions below, and each one needs the exact code.
-- Without the code there is nothing to find, and codes cannot be guessed or enumerated.

create table if not exists public.households (
  code        text primary key check (char_length(code) between 20 and 64),
  data        jsonb       not null default '{}'::jsonb,
  version     integer     not null default 1,
  updated_at  timestamptz not null default now()
);

alter table public.households enable row level security;
revoke all on public.households from anon, authenticated;

-- Read a household. Returns zero rows when the code is unknown.
create or replace function public.get_household(p_code text)
returns table (data jsonb, version integer)
language sql
security definer
set search_path = public
as $$
  select h.data, h.version
  from public.households h
  where h.code = p_code;
$$;

-- Save a household with optimistic locking. Pass the version you last read
-- (0 when the household does not exist yet). Returns the new version, or null when
-- someone else saved first, in which case the app reads again, merges and retries.
create or replace function public.put_household(p_code text, p_data jsonb, p_expected_version integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  new_version integer;
begin
  if p_code is null or char_length(p_code) < 20 or char_length(p_code) > 64 then
    raise exception 'invalid household code';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or pg_column_size(p_data) > 500000 then
    raise exception 'invalid household data';
  end if;

  if p_expected_version = 0 then
    insert into public.households (code, data, version)
    values (p_code, p_data, 1)
    on conflict (code) do nothing
    returning version into new_version;
  else
    update public.households
       set data = p_data, version = version + 1, updated_at = now()
     where code = p_code and version = p_expected_version
    returning version into new_version;
  end if;

  return new_version;
end;
$$;

revoke all on function public.get_household(text) from public;
revoke all on function public.put_household(text, jsonb, integer) from public;
grant execute on function public.get_household(text) to anon, authenticated;
grant execute on function public.put_household(text, jsonb, integer) to anon, authenticated;
