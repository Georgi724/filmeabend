-- Auslosung vom iPad: Das Handy des Besitzers legt im privaten data.plan vorab mehrere faire Aufteilungen ab
-- (berechnet aus den Stärken). Diese Funktion zieht mit dem Steuer-Token eine davon – Stärken verlassen die Datenbank nie.
-- plan = { c0: [Aufteilung…], c1: [[Aufteilung…] je c0-Variante], cur: [Aufteilung…], curBase: <Teams von Turnier 1>, used0: n }
create or replace function fa_cup_draw(c text, ci int, v int) returns boolean language plpgsql security definer set search_path = public as $$
declare
  d jsonb; pl jsonb; vars jsonb; teams jsonb; cups jsonb; games jsonb := '[]'::jsonb; mins int; legs int; n int; i int;
  ord int[][] := array[[0,1],[2,0],[1,2],[1,0],[0,2],[2,1]];
  at bigint := (extract(epoch from now()) * 1000)::bigint + 2500;
begin
  if length(c) < 16 or ci not in (0, 1) then return false; end if;
  select data into d from fa_cup where ctl = c for update;
  if d is null then return false; end if;
  pl := d->'plan';
  if pl is null then return false; end if;
  cups := coalesce(d->'cups', '[]'::jsonb);
  if ci = 0 then
    vars := pl->'c0';
  elsif jsonb_array_length(cups) > 0 and pl->'curBase' = cups->0->'teams' and jsonb_array_length(coalesce(pl->'cur', '[]')) > 0 then
    vars := pl->'cur';
  else
    vars := pl->'c1'->coalesce((pl->>'used0')::int, 0);
  end if;
  n := coalesce(jsonb_array_length(vars), 0);
  if n = 0 then return false; end if;
  teams := vars->(abs(v) % n);
  mins := coalesce((d->'cfg'->>'min')::int, 8);
  legs := coalesce((d->'cfg'->>'legs')::int, 2);
  for i in 1..(case when legs = 1 then 3 else 6 end) loop
    games := games || jsonb_build_object('a', ord[i][1], 'b', ord[i][2], 'ga', 0, 'gb', 0, 'done', false, 'left', mins * 60000, 'run', 0, 'st', 0);
  end loop;
  -- Turnier ci neu, alles danach weg
  cups := (select coalesce(jsonb_agg(x order by o), '[]'::jsonb) from jsonb_array_elements(cups) with ordinality as t(x, o) where o <= ci)
          || jsonb_build_array(jsonb_build_object('teams', teams, 'games', games, 'state', 'drawn'));
  if ci = 0 then pl := pl || jsonb_build_object('used0', abs(v) % n); end if;
  update fa_cup set
    data = data || jsonb_build_object('cups', cups, 'plan', pl, 'draw', jsonb_build_object('ci', ci, 'at', at)),
    pub = pub || jsonb_build_object('cups', cups, 'draw', jsonb_build_object('ci', ci, 'at', at), 'upd', at - 2500),
    updated_at = now()
  where ctl = c;
  return true;
end $$;
revoke all on function fa_cup_draw(text, int, int) from public;
grant execute on function fa_cup_draw(text, int, int) to anon, authenticated;
