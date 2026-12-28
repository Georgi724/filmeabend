-- Hallen-Modus (iPad): eigener Steuer-Token. Darf nur Spielstände/Timer (cups, ev) ändern, nie Spieler oder Stärken.
alter table fa_cup add column if not exists ctl text unique;
create or replace function fa_cup_view(t text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('pub', pub, 'now', (extract(epoch from now()) * 1000)::bigint,
    'view', case when ctl = t then token end, 'ctl', ctl = t)
  from fa_cup where length(t) >= 16 and (token = t or ctl = t)
  limit 1
$$;
create or replace function fa_cup_ctl(c text, p jsonb) returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if length(c) < 16 or jsonb_typeof(p->'cups') <> 'array' then return false; end if;
  update fa_cup set
    pub = pub || jsonb_build_object('cups', p->'cups', 'ev', p->'ev', 'upd', (extract(epoch from now()) * 1000)::bigint),
    data = data || jsonb_build_object('cups', p->'cups', 'ev', p->'ev'),
    updated_at = now()
  where ctl = c;
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke all on function fa_cup_ctl(text, jsonb) from public;
grant execute on function fa_cup_ctl(text, jsonb) to anon, authenticated;
grant execute on function fa_cup_view(text) to anon, authenticated;
