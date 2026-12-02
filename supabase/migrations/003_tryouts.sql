-- Meta lab (rank draft experiments). Already applied to Supabase project EclipseForcePrime.
create table if not exists public.tryouts (id text primary key, data jsonb not null, updated_at timestamptz not null default now());
alter table public.tryouts enable row level security;
create policy tryouts_read on public.tryouts for select to anon, authenticated using (true);
create policy tryouts_write on public.tryouts for all to authenticated using (public.is_admin()) with check (public.is_admin());
alter publication supabase_realtime add table public.tryouts;
