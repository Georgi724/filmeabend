// Geplante Filmabende: Termin + Ort anlegen, zu- oder absagen, zur Uhrzeit mit allen Zusagen starten.
// Es gibt immer nur einen Filmabend: einen geplanten ODER einen laufenden (in der Datenbank erzwungen).
// Nutzt vorhandene Daten: Orte aus eurem Verlauf, Gastgeber als Standardort, Zusagen werden zur Runde,
// der geplante Ort wird beim Übernehmen des Films vorausgewählt.
import { S, memberOf } from '../core/state.js';
import { sb, save, reload } from '../core/data.js';
import { $, esc, av, listDe } from '../core/util.js';
import { action, confirmTap, openSheet, closeSheet, sheetId, placePicker, bindPlacePicker, pickedPlace, toast } from '../core/ui.js';
import { placeOptions } from '../views/rating.js';
import { startSession } from './session.js';

const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayLabel = d => {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  const diff = Math.round((x - t) / 864e5);
  return diff === 0 ? 'Heute' : diff === 1 ? 'Morgen' : new Date(d).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
};
const timeLabel = d => new Date(d).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
// Starten geht ab 6 Stunden vor Beginn (also am Tag selbst) bis 12 Stunden danach
const startable = p => Date.now() > new Date(p.starts_at) - 6 * 3600e3;

export const openPlans = () => S.plans.filter(p => p.status === 'open' && Date.now() - new Date(p.starts_at) < 12 * 3600e3);

const until = d => {
  const min = Math.round((new Date(d) - Date.now()) / 6e4);
  if (min <= -1) return 'läuft';
  if (min < 60) return `in ${Math.max(1, min)} Min.`;
  if (min < 24 * 60) return `in ${Math.round(min / 60)} Std.`;
  const days = Math.round(min / 1440);
  return `in ${days} ${days === 1 ? 'Tag' : 'Tagen'}`;
};
const PIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';

export function plansHtml() {
  return openPlans().map(p => {
    const d = new Date(p.starts_at), host = memberOf(p.host), mine = p.rsvp[S.me.id];
    const yes = S.members.filter(m => p.rsvp[m.id] === 'yes'), no = S.members.filter(m => p.rsvp[m.id] === 'no');
    const open = S.members.filter(m => !p.rsvp[m.id]);
    const canEdit = p.host === S.me.id || S.me.admin;
    const rsvp = mine
      ? `<div class="pl-me ${mine}"><span>${mine === 'yes' ? '✓ Du bist dabei' : 'Du kannst nicht'}</span><button data-a="plan-rsvp" data-id="${esc(p.id)}" data-v="${mine === 'yes' ? 'no' : 'yes'}">${mine === 'yes' ? 'Doch nicht' : 'Doch dabei'}</button></div>`
      : `<div class="pl-ask"><button class="b1" data-a="plan-rsvp" data-id="${esc(p.id)}" data-v="yes">Bin dabei</button><button class="b2" data-a="plan-rsvp" data-id="${esc(p.id)}" data-v="no">Kann nicht</button></div>`;
    return `<div class="plan">
      <div class="pl-head">
        <div class="pl-cal"><small>${esc(d.toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', ''))}</small><b>${d.getDate()}</b><small>${esc(d.toLocaleDateString('de-DE', { month: 'short' }).replace('.', ''))}</small></div>
        <div class="pl-info">
          <span class="pl-lab">${esc(dayLabel(p.starts_at).split(',')[0])} · ${esc(until(p.starts_at))}</span>
          <b class="pl-time">${esc(timeLabel(p.starts_at))} Uhr</b>
          <span class="pl-where">${PIN}${esc(p.place || 'Ort noch offen')}</span>
        </div>
        ${canEdit ? `<button class="pl-edit" data-a="plan-edit" data-id="${esc(p.id)}" aria-label="Bearbeiten">⋯</button>` : ''}
      </div>
      ${p.note ? `<p class="pl-note">${esc(p.note)}</p>` : ''}
      <div class="pl-who">
        ${yes.map(m => `<span class="pl-chip">${av(m)}${esc(m.name)}</span>`).join('')}
        ${no.map(m => `<span class="pl-chip no">${av(m)}${esc(m.name)}</span>`).join('')}
        ${open.length ? `<span class="pl-open" title="${esc(listDe(open.map(m => m.name)))}">+${open.length} noch offen</span>` : ''}
      </div>
      ${rsvp}
      ${startable(p) && mine === 'yes' && !S.session ? `<button class="b1 wide pl-go" data-a="plan-start" data-id="${esc(p.id)}">Filmabend starten</button>` : ''}
      <div class="pl-foot">geplant von ${esc(host.name)}</div>
    </div>`;
  }).join('');
}

// ---------- Zu-/Absage ----------
action('plan-rsvp', async el => {
  const p = S.plans.find(x => x.id === el.dataset.id); if (!p) return;
  const v = el.dataset.v;
  p.rsvp[S.me.id] = v;
  await save(sb.from('fa_plan_rsvp').upsert({ plan_id: p.id, member_id: S.me.id, answer: v, updated_at: new Date().toISOString() }));
});
action('plan-start', async el => { const p = S.plans.find(x => x.id === el.dataset.id); if (!p) return; el.disabled = true; await startSession(p); });

// ---------- Anlegen / bearbeiten ----------
function defaultStart() {
  const d = new Date();
  if (d.getHours() >= 19) d.setDate(d.getDate() + 1);
  return { date: ymd(d), time: '20:00' };
}
function openPlanSheet(p = null) {
  const def = p ? { date: ymd(new Date(p.starts_at)), time: timeLabel(p.starts_at) } : defaultStart();
  const quick = [0, 1, 2, 3, 4, 5, 6].map(i => { const d = new Date(); d.setDate(d.getDate() + i); return d; })
    .filter((d, i) => i < 2 || d.getDay() === 5 || d.getDay() === 6).slice(0, 4);
  const opts = placeOptions();
  const place = p ? (p.place || '') : 'Bei ' + S.me.name;
  const s = openSheet(`<h3>${p ? 'Filmabend bearbeiten' : 'Filmabend planen'}</h3><div class="mut">Termin und Ort festlegen, die anderen sagen zu oder ab.</div>
    <div class="fl">Tag</div>
    <div class="places pl-days">${quick.map(d => `<button type="button" data-day="${ymd(d)}" aria-pressed="${ymd(d) === def.date}">${esc(dayLabel(d).split(',')[0])}</button>`).join('')}<input type="date" id="pl-date" value="${def.date}" min="${ymd(new Date())}" aria-label="Datum"></div>
    <label class="fl">Uhrzeit<input type="time" id="pl-time" value="${def.time}" step="900"></label>
    <div class="fl">Ort</div>
    ${placePicker(place && !opts.includes(place) ? [place, ...opts] : opts, place)}
    <label class="fl">Notiz <span class="mut">(optional)</span><input id="pl-note" maxlength="120" placeholder="z. B. Pizza wird bestellt" value="${esc(p ? p.note || '' : '')}"></label>
    <div class="sbtn" style="margin-top:18px">${p ? `<button class="b2" data-a="plan-cancel">Absagen</button>` : ''}<button class="b1" data-a="plan-save">${p ? 'Speichern' : 'Planen'}</button></div>`, p ? p.id : 'new');
  bindPlacePicker(s);
  s.querySelectorAll('[data-day]').forEach(b => b.addEventListener('click', () => {
    s.querySelectorAll('[data-day]').forEach(x => x.setAttribute('aria-pressed', 'false'));
    b.setAttribute('aria-pressed', 'true'); $('#pl-date').value = b.dataset.day;
  }));
  $('#pl-date').addEventListener('change', () => s.querySelectorAll('[data-day]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.day === $('#pl-date').value))));
}
action('plan-new', () => { if (openPlans().length || S.session) { toast('Es gibt schon einen Filmabend.'); return; } openPlanSheet(); });
action('plan-edit', el => openPlanSheet(S.plans.find(x => x.id === el.dataset.id)));
action('plan-save', async el => {
  const id = sheetId(), date = $('#pl-date').value, time = $('#pl-time').value || '20:00';
  const starts = new Date(`${date}T${time}`);
  if (!date || isNaN(starts)) { toast('Bitte Tag und Uhrzeit wählen.'); return; }
  if (starts < Date.now() - 3600e3) { toast('Der Termin liegt in der Vergangenheit.'); return; }
  const row = { starts_at: starts.toISOString(), place: pickedPlace($('#sheet')), note: $('#pl-note').value.trim().slice(0, 120) || null };
  el.disabled = true;
  if (id === 'new') {
    // Liegengebliebene Planung (über 12 Std. vorbei, nie gestartet) zuerst schließen
    await sb.from('fa_plans').update({ status: 'cancelled' }).eq('status', 'open').lt('starts_at', new Date(Date.now() - 12 * 3600e3).toISOString());
    const { data, error } = await sb.from('fa_plans').insert({ ...row, host: S.me.id }).select('id').single();
    if (error) { el.disabled = false; toast(error.code === '23505' ? 'Es ist schon ein Filmabend geplant.' : 'Ging nicht: ' + error.message); return; }
    await sb.from('fa_plan_rsvp').insert({ plan_id: data.id, member_id: S.me.id, answer: 'yes' });
  } else {
    const { error } = await sb.from('fa_plans').update(row).eq('id', id);
    if (error) { el.disabled = false; toast('Ging nicht: ' + error.message); return; }
  }
  closeSheet(); reload();
});
action('plan-cancel', async el => {
  if (!confirmTap(el, 'Wirklich absagen?')) return;
  const id = sheetId(); closeSheet();
  await save(sb.from('fa_plans').update({ status: 'cancelled' }).eq('id', id));
});
