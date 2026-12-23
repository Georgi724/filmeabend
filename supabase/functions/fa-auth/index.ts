// Konten: persönlicher Link loggt direkt ein (link), alter Weg mit Passwort (claim), Admins erstellen Einladungen (invite).
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const sha = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))).map(b => b.toString(16).padStart(2, '0')).join('');
const emailFor = (id: string) => `${id}@filmeabend-zeta.vercel.app`;
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => ALPHA[b % ALPHA.length]).join('');

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const body = await req.json();
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

    if (body.action === 'link') {
      // Persönlicher Link (einmal gültig): Konto ohne Passwort anlegen und direkt anmelden.
      // Gibt einen einmaligen Anmelde-Token zurück, den die App gegen eine Sitzung tauscht.
      const { member_id, code } = body;
      if (typeof member_id !== 'string' || typeof code !== 'string') return json({ error: 'bad' }, 400);
      const { data: m } = await admin.from('fa_members').select('id,user_id,invite_hash').eq('id', member_id).maybeSingle();
      await new Promise(r => setTimeout(r, 400)); // bremst Durchprobieren
      if (!m || !m.invite_hash || m.invite_hash !== await sha(code.trim().toUpperCase())) return json({ error: 'Der Link ist ungültig oder wurde schon benutzt. Lass dir einen neuen schicken.' }, 403);
      let uid = m.user_id;
      if (!uid) {
        const { data: u, error } = await admin.auth.admin.createUser({ email: emailFor(m.id), email_confirm: true, user_metadata: { app: 'filmabend' } });
        if (error || !u.user) return json({ error: 'Konto konnte nicht angelegt werden.' }, 500);
        uid = u.user.id;
      }
      // Link verbrauchen (nur wenn er noch derselbe ist – zwei gleichzeitige Klicks gewinnen nicht beide)
      const { data: upd, error: e2 } = await admin.from('fa_members').update({ user_id: uid, invite_hash: null, ...(m.user_id ? {} : { has_pw: false }) }).eq('id', m.id).eq('invite_hash', m.invite_hash).select('id');
      if (e2 || !upd || !upd.length) { if (!m.user_id) await admin.auth.admin.deleteUser(uid); return json({ error: 'Der Link wurde gerade schon benutzt.' }, 409); }
      const { data: l, error: e3 } = await admin.auth.admin.generateLink({ type: 'magiclink', email: emailFor(m.id) });
      if (e3 || !l || !l.properties) return json({ error: 'Anmelden ging nicht.' }, 500);
      return json({ ok: true, token_hash: l.properties.hashed_token });
    }

    if (body.action === 'claim') {
      const { member_id, code, password } = body;
      if (typeof member_id !== 'string' || typeof code !== 'string' || typeof password !== 'string') return json({ error: 'bad' }, 400);
      if (password.length < 6 || password.length > 72) return json({ error: 'Passwort muss mindestens 6 Zeichen haben.' }, 400);
      const { data: m } = await admin.from('fa_members').select('id,user_id,invite_hash').eq('id', member_id).maybeSingle();
      await new Promise(r => setTimeout(r, 400)); // bremst Durchprobieren
      if (!m || !m.invite_hash || m.invite_hash !== await sha(code.trim().toUpperCase())) return json({ error: 'Code stimmt nicht.' }, 403);
      if (m.user_id) return json({ error: 'Dieses Konto ist schon eingerichtet.' }, 409);
      const { data: u, error } = await admin.auth.admin.createUser({ email: emailFor(m.id), password, email_confirm: true, user_metadata: { app: 'filmabend' } });
      if (error || !u.user) return json({ error: 'Konto konnte nicht angelegt werden.' }, 500);
      const { error: e2 } = await admin.from('fa_members').update({ user_id: u.user.id, invite_hash: null }).eq('id', m.id).is('user_id', null);
      if (e2) { await admin.auth.admin.deleteUser(u.user.id); return json({ error: 'Konto konnte nicht verknüpft werden.' }, 500); }
      return json({ ok: true });
    }

    if (body.action === 'invite') {
      // Aufrufer muss eingeloggter Admin sein
      const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
      const { data: who } = await admin.auth.getUser(jwt);
      if (!who || !who.user) return json({ error: 'Nicht angemeldet.' }, 401);
      const { data: me } = await admin.from('fa_members').select('id,is_admin').eq('user_id', who.user.id).maybeSingle();
      if (!me || !me.is_admin) return json({ error: 'Nur für Admins.' }, 403);

      const code = newCode(), hash = await sha(code);
      if (body.name) {
        const name = String(body.name).trim().slice(0, 30);
        if (!name) return json({ error: 'Name fehlt.' }, 400);
        const { data: dup } = await admin.from('fa_members').select('id').ilike('name', name).maybeSingle();
        if (dup) return json({ error: 'Den Namen gibt es schon.' }, 409);
        const { data: m, error } = await admin.from('fa_members').insert({ name, invite_hash: hash }).select('id').single();
        if (error) return json({ error: error.message }, 500);
        return json({ ok: true, member_id: m.id, code });
      }
      const { data: m } = await admin.from('fa_members').select('id,user_id').eq('id', body.member_id).maybeSingle();
      if (!m) return json({ error: 'Unbekannt.' }, 404);
      if (m.id === me.id) return json({ error: 'Dein eigenes Konto kannst du hier nicht zurücksetzen.' }, 400);
      // Neuer Code = Passwort zurücksetzen. Bewertungen etc. hängen an der Mitglieds-ID und bleiben.
      if (m.user_id) await admin.auth.admin.deleteUser(m.user_id);
      const { error } = await admin.from('fa_members').update({ user_id: null, invite_hash: hash }).eq('id', m.id);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, member_id: m.id, code });
    }

    return json({ error: 'unknown' }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
