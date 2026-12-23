-- Modul Geld: Ausgaben teilen und ausgleichen. Beträge in Cent.
create table if not exists fa_expenses (
  id uuid primary key default gen_random_uuid(),
  payer uuid not null references fa_members(id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0 and amount_cents <= 10000000),
  title text check (title is null or length(title) <= 60),
  split uuid[] not null check (cardinality(split) between 1 and 50),
  session_id uuid references fa_sessions(id) on delete set null,
  created_by uuid not null default fa_me() references fa_members(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists fa_settlements (
  id uuid primary key default gen_random_uuid(),
  from_id uuid not null references fa_members(id) on delete cascade,
  to_id uuid not null references fa_members(id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0 and amount_cents <= 10000000),
  created_by uuid not null default fa_me() references fa_members(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (from_id <> to_id)
);
alter table fa_expenses enable row level security;
alter table fa_settlements enable row level security;
create policy fa_expenses_read on fa_expenses for select to authenticated using (fa_me() is not null);
create policy fa_expenses_ins on fa_expenses for insert to authenticated with check (created_by = fa_me());
create policy fa_expenses_del on fa_expenses for delete to authenticated
  using (created_by = fa_me() or payer = fa_me() or exists (select 1 from fa_members where id = fa_me() and is_admin));
create policy fa_settlements_read on fa_settlements for select to authenticated using (fa_me() is not null);
-- Nur wer das Geld bekommt, bestätigt den Erhalt
create policy fa_settlements_ins on fa_settlements for insert to authenticated with check (created_by = fa_me() and to_id = fa_me());
create policy fa_settlements_del on fa_settlements for delete to authenticated using (created_by = fa_me());
grant select, insert, delete on fa_expenses, fa_settlements to authenticated;
alter publication supabase_realtime add table fa_expenses, fa_settlements;
