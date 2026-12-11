create table public.fa_prefs (
  member_id uuid primary key references public.fa_members(id) on delete cascade,
  likes int[] not null default '{}',
  dislikes int[] not null default '{}',
  length text check (length in ('kurz','egal','lang')),
  era text check (era in ('neu','egal','klassiker')),
  updated_at timestamptz not null default now()
);
alter table public.fa_prefs enable row level security;
create policy fa_prefs_read on public.fa_prefs for select to anon, authenticated using (true);
create policy fa_prefs_insert on public.fa_prefs for insert to anon, authenticated with check (true);
create policy fa_prefs_update on public.fa_prefs for update to anon, authenticated using (true) with check (true);
