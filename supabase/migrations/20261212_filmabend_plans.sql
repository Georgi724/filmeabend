-- Geplante Filmabende (Termin, Ort) mit Zu-/Absagen
create table if not exists fa_plans (
  id uuid primary key default gen_random_uuid(),
  host uuid not null references fa_members(id) on delete cascade,
  starts_at timestamptz not null,
  place text,
  note text,
  status text not null default 'open' check (status in ('open','started','cancelled')),
  session_id uuid references fa_sessions(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists fa_plans_one_per_day on fa_plans (((starts_at at time zone 'Europe/Berlin')::date)) where status = 'open';
create table if not exists fa_plan_rsvp (
  plan_id uuid not null references fa_plans(id) on delete cascade,
  member_id uuid not null references fa_members(id) on delete cascade,
  answer text not null check (answer in ('yes','maybe','no')),
  updated_at timestamptz not null default now(),
  primary key (plan_id, member_id)
);
alter table fa_sessions add column if not exists plan_id uuid references fa_plans(id) on delete set null;
alter table fa_plans enable row level security;
alter table fa_plan_rsvp enable row level security;
revoke all on fa_plans, fa_plan_rsvp from anon;
create policy fa_plans_read on fa_plans for select to authenticated using (fa_me() is not null);
create policy fa_plans_insert on fa_plans for insert to authenticated with check (host = fa_me());
create policy fa_plans_update on fa_plans for update to authenticated using (fa_me() is not null) with check (fa_me() is not null);
create policy fa_plan_rsvp_read on fa_plan_rsvp for select to authenticated using (fa_me() is not null);
create policy fa_plan_rsvp_insert on fa_plan_rsvp for insert to authenticated with check (member_id = fa_me());
create policy fa_plan_rsvp_update on fa_plan_rsvp for update to authenticated using (member_id = fa_me()) with check (member_id = fa_me());
create policy fa_plan_rsvp_delete on fa_plan_rsvp for delete to authenticated using (member_id = fa_me());
alter publication supabase_realtime add table fa_plans, fa_plan_rsvp;
-- Termin/Ort/Notiz/Absagen nur Gastgeber oder Admin; Starten darf jedes Mitglied
create or replace function public.fa_plans_guard() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare me uuid := fa_me(); adm boolean;
begin
  select is_admin into adm from fa_members where id = me;
  if me = old.host or coalesce(adm, false) then return new; end if;
  if new.host is distinct from old.host or new.starts_at is distinct from old.starts_at or new.place is distinct from old.place
     or new.note is distinct from old.note or new.status = 'cancelled' then
    raise exception 'Nur der Gastgeber kann den Abend ändern';
  end if;
  return new;
end $$;
drop trigger if exists fa_plans_guard on fa_plans;
create trigger fa_plans_guard before update on fa_plans for each row execute function public.fa_plans_guard();

-- Nachträglich: nur Zu-/Absage, immer nur ein geplanter Abend, liegengebliebene darf jeder schließen
delete from fa_plan_rsvp where answer = 'maybe';
alter table fa_plan_rsvp drop constraint if exists fa_plan_rsvp_answer_check;
alter table fa_plan_rsvp add constraint fa_plan_rsvp_answer_check check (answer in ('yes','no'));
drop index if exists fa_plans_one_per_day;
create unique index if not exists fa_plans_one_open on fa_plans ((true)) where status = 'open';
create or replace function public.fa_plans_guard() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare me uuid := fa_me(); adm boolean;
begin
  select is_admin into adm from fa_members where id = me;
  if me = old.host or coalesce(adm, false) then return new; end if;
  if new.status = 'cancelled' and old.starts_at < now() - interval '12 hours' then return new; end if;
  if new.host is distinct from old.host or new.starts_at is distinct from old.starts_at or new.place is distinct from old.place
     or new.note is distinct from old.note or new.status = 'cancelled' then
    raise exception 'Nur der Gastgeber kann den Abend ändern';
  end if;
  return new;
end $$;
