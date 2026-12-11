alter table public.fa_movies add column if not exists runtime int check (runtime between 1 and 600);
alter table public.fa_movies drop constraint if exists fa_movies_status_check;
alter table public.fa_movies add constraint fa_movies_status_check check (status in ('pool','watched','suggested'));
alter table public.fa_movies add column if not exists reason text check (char_length(reason) <= 200);

create table public.fa_sessions (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'lobby' check (status in ('lobby','swipe','done','cancelled')),
  host uuid references public.fa_members(id) on delete set null,
  members uuid[] not null default '{}',
  deck uuid[] not null default '{}',
  result uuid references public.fa_movies(id) on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index fa_sessions_created_idx on public.fa_sessions(created_at desc);

create table public.fa_votes (
  session_id uuid not null references public.fa_sessions(id) on delete cascade,
  movie_id uuid not null references public.fa_movies(id) on delete cascade,
  member_id uuid not null references public.fa_members(id) on delete cascade,
  vote smallint not null check (vote in (-1,0,1)),
  created_at timestamptz not null default now(),
  primary key (session_id, movie_id, member_id)
);

alter table public.fa_sessions enable row level security;
alter table public.fa_votes enable row level security;
create policy fa_sessions_read on public.fa_sessions for select to anon, authenticated using (true);
create policy fa_sessions_insert on public.fa_sessions for insert to anon, authenticated with check (true);
create policy fa_sessions_update on public.fa_sessions for update to anon, authenticated using (true) with check (true);
create policy fa_votes_read on public.fa_votes for select to anon, authenticated using (true);
create policy fa_votes_insert on public.fa_votes for insert to anon, authenticated with check (true);
create policy fa_votes_update on public.fa_votes for update to anon, authenticated using (true) with check (true);
alter publication supabase_realtime add table public.fa_sessions, public.fa_votes;

create or replace function public.fa_join(p_session uuid, p_member uuid)
returns void language sql security definer set search_path = public as $$
  update public.fa_sessions
     set members = (select array_agg(distinct x) from unnest(members || p_member) x)
   where id = p_session and status in ('lobby','swipe');
$$;
revoke all on function public.fa_join(uuid, uuid) from public;
grant execute on function public.fa_join(uuid, uuid) to anon, authenticated;
