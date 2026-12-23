// Gruppe: alle Personen als Karten – Profilbild, Name und ihr Titel. Antippen öffnet das Profil.
import { S } from '../core/state.js';
import { $, esc, av } from '../core/util.js';
import { view } from '../core/ui.js';
import { titleChips } from './profile-extra.js';

function renderGruppe() {
  if (!S.me || location.hash !== '#gruppe') return;
  const list = S.members.filter(x => x.claimed).sort((a, b) => (a.id === S.me.id) - (b.id === S.me.id) || a.name.localeCompare(b.name, 'de'));
  $('#gruppe').innerHTML = `<div class="gpeople">${list.map(x => {
    const own = x.id === S.me.id, t = titleChips(x.id);
    return `<a class="gp" href="#${own ? 'profil' : 'profil-' + esc(x.id)}">${av(x)}<div class="gpt"><b>${esc(x.name)}${own ? ' <small>Du</small>' : ''}</b>${t ? `<div class="gpc">${t}</div>` : ''}</div><span class="chev">›</span></a>`;
  }).join('')}</div>`;
}
view('gruppe', renderGruppe);
