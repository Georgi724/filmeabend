// Konto einrichten: Einladungscode prüfen, Login anlegen, mit fa_members verknüpfen.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const sha = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))).map(b => b.toString(16).padStart(2, '0')).join('');
export const emailFor = (id: string) => `${id}@filmeabend-zeta.vercel.app`;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { action, member_id, code, password } = await req.json();
    if (action !== 'claim') return json({ error: 'unknown' }, 400);
    if (typeof member_id !== 'string' || typeof code !== 'string' || typeof password !== 'string') return json({ error: 'bad' }, 400);
    if (password.length < 6 || password.length > 72) return json({ error: 'Passwort muss mindestens 6 Zeichen haben.' }, 400);
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const { data: m } = await admin.from('fa_members').select('id,user_id,invite_hash').eq('id', member_id).maybeSingle();
    await new Promise(r => setTimeout(r, 400)); // bremst Durchprobieren
    if (!m || !m.invite_hash || m.invite_hash !== await sha(code.trim().toUpperCase())) return json({ error: 'Code stimmt nicht.' }, 403);
    if (m.user_id) return json({ error: 'Dieses Konto ist schon eingerichtet.' }, 409);
    const { data: u, error } = await admin.auth.admin.createUser({ email: emailFor(m.id), password, email_confirm: true, user_metadata: { app: 'filmabend' } });
    if (error || !u.user) return json({ error: 'Konto konnte nicht angelegt werden.' }, 500);
    const { error: e2 } = await admin.from('fa_members').update({ user_id: u.user.id, invite_hash: null }).eq('id', m.id).is('user_id', null);
    if (e2) { await admin.auth.admin.deleteUser(u.user.id); return json({ error: 'Konto konnte nicht verknüpft werden.' }, 500); }
    return json({ ok: true, email: emailFor(m.id) });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
