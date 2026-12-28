-- Turnier per Link: öffentlicher Stand (pub, ohne Stärkewerte) und geheimer Link-Token.
-- Zuschauer ohne Konto lesen nur pub über fa_cup_view(token) – nie data (dort stehen die Stärken).
alter table fa_cup add column if not exists token text unique;
alter table fa_cup add column if not exists pub jsonb not null default '{}'::jsonb;
create or replace function fa_cup_view(t text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('pub', pub, 'now', (extract(epoch from now()) * 1000)::bigint)
  from fa_cup where token is not null and length(t) >= 16 and token = t
$$;
create or replace function fa_time() returns bigint language sql stable as $$ select (extract(epoch from now()) * 1000)::bigint $$;
revoke all on function fa_cup_view(text) from public;
grant execute on function fa_cup_view(text) to anon, authenticated;
grant execute on function fa_time() to anon, authenticated;
