// Tractage Romilly — prototype
// Carte : OpenStreetMap (tuiles) + rues chargées via l'API Overpass
// Données partagées : Firebase Firestore (ou stockage local en mode démo)

const CFG = window.TRACTAGE_CONFIG || {};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const fmtD = s => { const p = String(s || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''; };
const fmtT = t => { const d = new Date(t); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' ' + pad(d.getHours()) + 'h' + pad(d.getMinutes()); };
const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const slug = s => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 120) || 'rue';
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } }
};

const TYPES = ['Question', 'Problème dans la rue', 'Demande à recontacter', 'Soutien / envie d\'aider', 'Désaccord', 'Autre'];
const VILLE = CFG.VILLE || 'Romilly-sur-Seine';
const QUERY = `[out:json][timeout:60];
area["ref:INSEE"="10323"]["boundary"="administrative"]->.a;
way(area.a)["highway"~"^(trunk|primary|secondary|tertiary|residential|unclassified|living_street|pedestrian)$"]["name"];
out geom;`;
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];

const S = { rues: new Map(), passages: [], infos: [], period: 0, filt: 'ouvertes', sel: null };
let me = { uid: ls.get('tr-uid', ''), pseudo: ls.get('tr-pseudo', '') };
if (!me.uid) { me.uid = 'u' + Math.random().toString(36).slice(2, 12); ls.set('tr-uid', me.uid); }

const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2200); };
const note = m => { $('#note').textContent = m || ''; };
const who = r => r.uid === me.uid ? 'Vous' : (r.pseudo || 'Militant·e');

/* ---------- Carte ---------- */
const map = L.map('map', { zoomControl: false, preferCanvas: true, minZoom: 12 }).setView(CFG.CENTRE || [48.517, 3.727], 14);
L.control.zoom({ position: 'topright' }).addTo(map);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">contributeurs OpenStreetMap</a>'
}).addTo(map);
map.attributionControl.setPrefix(false);
const rend = L.canvas({ tolerance: 14 });
const lines = new Map();
const infoLayer = L.layerGroup().addTo(map);
const COL = { ok: '#12805c', part: '#e0a01a' };
const probe = document.createElement('i'); probe.style.cssText = 'position:absolute;width:0;height:0;color:var(--todo)'; document.body.appendChild(probe);
const todoCol = () => getComputedStyle(probe).color || '#5f6670';
let meMarker = null;

function parseOverpass(j) {
  const out = new Map();
  for (const e of j.elements || []) {
    if (e.type !== 'way' || !e.geometry || !e.tags || !e.tags.name) continue;
    const id = slug(e.tags.name);
    if (!out.has(id)) out.set(id, { n: e.tags.name, g: [] });
    out.get(id).g.push(e.geometry.map(p => [+p.lat.toFixed(5), +p.lon.toFixed(5)]));
  }
  return out;
}
async function fetchT(url, opt = {}, ms = 25000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...opt, signal: c.signal }); } finally { clearTimeout(t); }
}
async function loadRues() {
  // 1. Plan intégré à l'appli (rues.json, mis à jour chaque mois par GitHub)
  try {
    const r = await fetchT('rues.json?v=' + new Date().toISOString().slice(0, 10), {}, 20000);
    if (r.ok) {
      const j = await r.json();
      if (j.rues && j.rues.length) { S.rues = new Map(j.rues); ls.set('tr-rues', { v: VILLE, t: Date.now(), rues: j.rues }); drawRues(); return; }
    }
  } catch (e) { /* on essaie la suite */ }
  // 2. Copie gardée sur le téléphone
  const cache = ls.get('tr-rues', null);
  if (cache && cache.v === VILLE) { S.rues = new Map(cache.rues); drawRues(); return; }
  // 3. Serveurs OpenStreetMap en direct
  for (const url of OVERPASS) {
    try {
      const r = await fetchT(url, { method: 'POST', body: 'data=' + encodeURIComponent(QUERY), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, 40000);
      if (!r.ok) continue;
      const rues = parseOverpass(await r.json());
      if (!rues.size) continue;
      S.rues = rues; ls.set('tr-rues', { v: VILLE, t: Date.now(), rues: [...rues] }); drawRues(); return;
    } catch (e) { /* serveur suivant */ }
  }
  $('#prog').innerHTML = 'Plan indisponible<small>Vérifiez la connexion puis rechargez la page</small>';
}
function drawRues() {
  for (const [id, r] of S.rues) {
    if (lines.has(id)) continue;
    const pl = L.polyline(r.g, { renderer: rend, weight: 4, lineCap: 'round', interactive: false }).addTo(map);
    lines.set(id, pl);
  }
  if (lines.size) map.fitBounds(L.featureGroup([...lines.values()]).getBounds(), { padding: [10, 10] });
  render();
}
const mid = id => { const r = S.rues.get(id); if (!r) return null; const f = r.g[Math.floor(r.g.length / 2)]; return f[Math.floor(f.length / 2)]; };

/* ---------- Données : Firebase ou local ---------- */
let store;
function localStore() {
  const key = c => 'tr-' + (CFG.EQUIPE || 'demo') + '-' + c;
  const subs = {};
  const emit = c => (subs[c] || []).forEach(f => f(ls.get(key(c), [])));
  return {
    shared: false,
    sub(c, f) { (subs[c] ||= []).push(f); f(ls.get(key(c), [])); },
    async add(c, rec) { const a = ls.get(key(c), []); a.push({ id: 'l' + Date.now() + Math.random().toString(36).slice(2, 6), ...rec }); ls.set(key(c), a); emit(c); },
    async del(c, id) { ls.set(key(c), ls.get(key(c), []).filter(x => x.id !== id)); emit(c); },
    async upd(c, id, o) { ls.set(key(c), ls.get(key(c), []).map(x => x.id === id ? { ...x, ...o } : x)); emit(c); }
  };
}
async function firebaseStore() {
  const V = '10.12.2', base = `https://www.gstatic.com/firebasejs/${V}/`;
  const { initializeApp } = await import(base + 'firebase-app.js');
  const { getAuth, signInAnonymously } = await import(base + 'firebase-auth.js');
  const fs = await import(base + 'firebase-firestore.js');
  const app = initializeApp(CFG.firebase);
  const cred = await signInAnonymously(getAuth(app));
  me.uid = cred.user.uid;
  const db = fs.getFirestore(app);
  const col = c => fs.collection(db, 'equipes', CFG.EQUIPE || 'demo', c);
  return {
    shared: true,
    sub(c, f) {
      const timer = setTimeout(() => note('Les données ne sont pas encore joignables. Vérifiez la connexion.'), 10000);
      fs.onSnapshot(col(c), s => { clearTimeout(timer); note(''); f(s.docs.map(d => ({ id: d.id, ...d.data() }))); },
        e => { clearTimeout(timer); note('Synchronisation interrompue (' + e.code + ').'); });
    },
    add: (c, rec) => fs.addDoc(col(c), rec),
    del: (c, id) => fs.deleteDoc(fs.doc(col(c), id)),
    upd: (c, id, o) => fs.updateDoc(fs.doc(col(c), id), o)
  };
}
const fail = e => { console.error(e); toast(e && e.code === 'permission-denied' ? 'Action refusée' : 'Échec, réessayez'); };

/* ---------- Affichage ---------- */
function index() {
  const lim = S.period ? Date.now() - S.period * 864e5 : 0, ix = new Map();
  for (const p of S.passages) {
    const o = ix.get(p.rue) || { st: null, last: null };
    if (!o.last || p.t > o.last.t) o.last = p;
    if (p.t >= lim) { if (!p.partiel) o.st = 'ok'; else if (o.st !== 'ok') o.st = 'part'; }
    ix.set(p.rue, o);
  }
  return ix;
}
function render() {
  const ix = index(), todo = todoCol();
  let ok = 0, part = 0;
  for (const [id, pl] of lines) {
    const st = ix.get(id)?.st;
    if (st === 'ok') ok++; else if (st === 'part') part++;
    pl.setStyle({ color: st ? COL[st] : todo, weight: id === S.sel ? 10 : (st ? 6 : 4), opacity: st || id === S.sel ? 1 : .75 });
  }
  const tot = S.rues.size, pc = tot ? Math.round(ok / tot * 100) : 0;
  if (tot) $('#prog').innerHTML = `${pc} % <small>${ok} rue${ok > 1 ? 's' : ''} tractée${ok > 1 ? 's' : ''}, ${part} en partie, sur ${tot}</small>`;
  $('#pbar').style.width = pc + '%';
  document.querySelectorAll('#ifilt .chip').forEach(b => b.setAttribute('aria-pressed', b.dataset.f === S.filt));
  infoLayer.clearLayers();
  const open = S.infos.filter(i => !i.traitee);
  for (const i of open) {
    const m = mid(i.rue);
    if (m) L.circleMarker(m, { renderer: rend, radius: 8, color: '#fff', weight: 2, fillColor: '#7b3fe4', fillOpacity: 1 })
      .on('click', e => { L.DomEvent.stop(e); select(i.rue, false); }).addTo(infoLayer);
  }
  const nb = $('#nb'); nb.hidden = !open.length; nb.textContent = open.length;
  renderInfos(); renderBilan(ix); if (S.sel) renderSheet(ix);
}

function renderSheet(ix) {
  const id = S.sel, r = S.rues.get(id), sh = $('#sheet');
  if (!r) { sh.hidden = true; return; }
  const ae = document.activeElement;
  if (!sh.hidden && sh.dataset.id === id && sh.contains(ae) && /TEXTAREA|SELECT/.test(ae.tagName)) return;
  const keep = !sh.hidden && sh.dataset.id === id ? { t: sh.querySelector('#itxt')?.value, y: sh.querySelector('#ityp')?.value, s: sh.scrollTop } : null;
  sh.dataset.id = id;
  const o = ix.get(id), hist = S.passages.filter(p => p.rue === id).sort((a, b) => b.t - a.t), infos = S.infos.filter(i => i.rue === id).sort((a, b) => b.t - a.t);
  const st = o?.st === 'ok' ? 'Tractée' : o?.st === 'part' ? 'Tractée en partie' : 'À faire';
  const last = o?.last ? `Dernier passage le <b>${esc(fmtD(o.last.date))}</b> par ${esc(who(o.last))}` : 'Personne n\'est encore passé';
  sh.innerHTML = `<div class="grip"></div><div class="sh-head"><h2>${esc(r.n)}</h2><button class="x" id="cls" aria-label="Fermer">×</button></div>
  <p class="st"><b>${st}</b>${S.period ? ` sur ${S.period} jours` : ''} · ${last}</p>
  <div class="row"><button class="btn ok" id="pOk">J'ai tracté toute la rue</button><button class="btn part" id="pPart">Une partie seulement</button></div>
  <h3>Signaler une info d'un habitant</h3>
  <label for="ityp">Type</label><select id="ityp">${TYPES.map(t => `<option>${esc(t)}</option>`).join('')}</select>
  <label for="itxt">Ce qui a été dit</label><textarea id="itxt" maxlength="600" placeholder="Ex. : trottoir défoncé près de l'école, demande qu'on repasse avec le programme"></textarea>
  <p class="hint">Pas de nom, de numéro de porte ni d'opinion politique d'une personne identifiable.</p>
  <button class="btn" id="iSend" style="width:100%">Envoyer l'info</button>
  ${infos.length ? `<h3>Infos sur cette rue</h3>` + infos.map(i => `<div class="info ${i.traitee ? 'done' : ''}"><span class="tag">${esc(i.type)}</span><div>${esc(i.texte)}</div><div class="meta"><span>${esc(who(i))}</span><span>${esc(fmtT(i.t))}</span>${i.traitee ? '<span>traitée</span>' : ''}</div></div>`).join('') : ''}
  <h3>Passages</h3>${hist.length ? `<ul class="hist">${hist.slice(0, 15).map(p => `<li><span><span class="dot" style="--c:${p.partiel ? 'var(--part)' : 'var(--ok)'}"></span>${esc(fmtD(p.date))} · ${esc(who(p))}${p.partiel ? ' (partie)' : ''}</span>${p.uid === me.uid ? `<button class="btn sm ghost" data-del="${esc(p.id)}">Annuler</button>` : ''}</li>`).join('')}</ul>` : '<p class="empty">Aucun passage enregistré.</p>'}`;
  if (keep) { if (keep.t) sh.querySelector('#itxt').value = keep.t; if (keep.y) sh.querySelector('#ityp').value = keep.y; sh.scrollTop = keep.s; }
  sh.hidden = false;
}
function renderInfos() {
  const l = S.infos.filter(i => S.filt === 'toutes' || (S.filt === 'traitees') === !!i.traitee).sort((a, b) => b.t - a.t);
  $('#ilist').innerHTML = l.length ? l.map(i => `<div class="info ${i.traitee ? 'done' : ''}"><span class="tag">${esc(i.type)}</span>
   <div style="margin-top:6px">${esc(i.texte)}</div>
   <div class="meta"><button class="linkb" data-go="${esc(i.rue)}">${esc(i.nom)}</button><span>${esc(who(i))}</span><span>${esc(fmtT(i.t))}</span></div>
   <div class="acts"><button class="btn sm ${i.traitee ? 'ghost' : ''}" data-tog="${esc(i.id)}">${i.traitee ? 'Rouvrir' : 'Marquer traitée'}</button></div></div>`).join('')
    : `<p class="empty">${S.filt === 'ouvertes' ? 'Rien à traiter pour l\'instant. Les infos signalées depuis la fiche d\'une rue arrivent ici.' : 'Aucune info.'}</p>`;
}
function renderBilan(ix) {
  const lim = S.period ? Date.now() - S.period * 864e5 : 0, ps = S.passages.filter(p => p.t >= lim);
  let ok = 0; for (const o of ix.values()) if (o.st === 'ok') ok++;
  const tot = S.rues.size, by = {};
  for (const p of ps) { const k = who(p); by[k] = (by[k] || 0) + 1; }
  const rank = Object.entries(by).sort((a, b) => b[1] - a[1]);
  const lastP = [...S.passages].sort((a, b) => b.t - a.t).slice(0, 10);
  
  $('#bilan').innerHTML = `<h1>Bilan</h1>
  <div class="big">${tot ? Math.round(ok / tot * 100) : 0} %</div><p class="hint">des rues de ${esc(VILLE)} entièrement tractées</p>
  <div class="stats"><div><b>${ok}</b><span>rues faites</span></div><div><b>${Math.max(0, tot - ok)}</b><span>restantes</span></div><div><b>${ps.length}</b><span>passages</span></div></div>
  <h3>Par militant·e</h3>${rank.length ? `<table><thead><tr><th>Qui</th><th class="n">Passages</th></tr></thead><tbody>${rank.map(([q, n]) => `<tr><td>${esc(q)}</td><td class="n">${n}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">Aucun passage sur la période.</p>'}
  <h3>Derniers passages</h3>${lastP.length ? `<ul class="hist">${lastP.map(p => `<li><span><span class="dot" style="--c:${p.partiel ? 'var(--part)' : 'var(--ok)'}"></span><button class="linkb" data-go="${esc(p.rue)}">${esc(p.nom)}</button></span><span>${esc(fmtD(p.date))} · ${esc(who(p))}</span></li>`).join('')}</ul>` : '<p class="empty">Rien encore.</p>'}
  <div class="me"><span>Vous apparaissez comme <b>${esc(me.pseudo || '—')}</b></span><button class="btn sm ghost" id="chg">Changer</button></div>
  <p class="hint">${store?.shared ? 'Données partagées avec toute l\'équipe.' : 'Mode démo : les données restent sur ce téléphone.'}</p>`;
}

/* ---------- Actions ---------- */
function select(id, fly) {
  S.sel = id; $('#sugg').hidden = true; if (fly) $('#q').value = '';
  if (fly && lines.get(id)) map.fitBounds(lines.get(id).getBounds(), { maxZoom: 17, paddingBottomRight: [0, 260], paddingTopLeft: [20, 20] });
  show('carte'); render();
}
function closeSheet() { S.sel = null; $('#sheet').hidden = true; render(); }
async function addPassage(partiel) {
  const r = S.rues.get(S.sel); if (!r) return;
  try { await store.add('passages', { rue: S.sel, nom: r.n, date: today(), t: Date.now(), uid: me.uid, pseudo: me.pseudo, partiel: !!partiel }); }
  catch (e) { return fail(e); }
  toast(partiel ? 'Passage partiel enregistré' : 'Rue marquée comme tractée');
}
async function addInfo() {
  const sh = $('#sheet'), ta = sh.querySelector('#itxt'), txt = ta.value.trim(), type = sh.querySelector('#ityp').value;
  if (!txt) { ta.focus(); return toast('Écrivez l\'info d\'abord'); }
  const r = S.rues.get(S.sel); ta.value = ''; ta.blur();
  try { await store.add('infos', { rue: S.sel, nom: r.n, type, texte: txt.slice(0, 600), t: Date.now(), uid: me.uid, pseudo: me.pseudo, traitee: false }); }
  catch (e) { ta.value = txt; return fail(e); }
  toast('Info envoyée à l\'équipe');
}
async function toggleInfo(iid) {
  const i = S.infos.find(x => x.id === iid); if (!i) return;
  try { await store.upd('infos', iid, { traitee: !i.traitee }); } catch (e) { fail(e); }
}
async function delPassage(pid) {
  try { await store.del('passages', pid); toast('Passage annulé'); } catch (e) { fail(e); }
}
function show(v) {
  document.querySelectorAll('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.v === v));
  if (v !== 'carte') $('#sheet').hidden = true;
  if (v === 'carte') { setTimeout(() => map.invalidateSize(), 0); if (S.sel) render(); }
}
function askPseudo() { $('#pseudo').value = me.pseudo || ''; $('#dlg').hidden = false; setTimeout(() => $('#pseudo').focus(), 50); }

/* ---------- Événements ---------- */
document.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) show(b.dataset.v); });
$('#ifilt').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) { S.filt = b.dataset.f; render(); } });
// Toucher la carte : on prend la rue la plus proche du doigt (tolérance large pour le tactile)
function nearest(latlng, maxPx) {
  const p = map.latLngToContainerPoint(latlng); let best = null, bd = maxPx;
  for (const [id, r] of S.rues) for (const line of r.g) {
    let prev = null;
    for (const ll of line) {
      const q = map.latLngToContainerPoint(ll);
      if (prev) { const d = L.LineUtil.pointToSegmentDistance(p, prev, q); if (d < bd) { bd = d; best = id; } }
      prev = q;
    }
  }
  return best;
}
map.on('click', e => {
  const id = nearest(e.latlng, 28);
  if (id) select(id, false); else if (S.sel) closeSheet();
});
document.addEventListener('click', e => {
  const t = e.target.closest('button,[data-go]'); if (!t) return;
  if (t.dataset.go) select(t.dataset.go, true);
  else if (t.dataset.tog) toggleInfo(t.dataset.tog);
  else if (t.dataset.del) delPassage(t.dataset.del);
  else if (t.id === 'cls') closeSheet();
  else if (t.id === 'pOk') addPassage(false);
  else if (t.id === 'pPart') addPassage(true);
  else if (t.id === 'iSend') addInfo();
  else if (t.id === 'chg') askPseudo();
});
$('#pform').addEventListener('submit', e => {
  e.preventDefault(); const v = $('#pseudo').value.trim(); if (!v) return;
  me.pseudo = v.slice(0, 30); ls.set('tr-pseudo', me.pseudo); $('#dlg').hidden = true; render();
});
$('#loc').addEventListener('click', () => {
  if (!navigator.geolocation) return toast('Localisation indisponible');
  navigator.geolocation.getCurrentPosition(p => {
    const ll = [p.coords.latitude, p.coords.longitude];
    if (meMarker) meMarker.setLatLng(ll); else meMarker = L.circleMarker(ll, { radius: 9, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1 }).addTo(map);
    map.setView(ll, 17);
  }, () => toast('Autorisez la localisation dans le navigateur'), { enableHighAccuracy: true, timeout: 10000 });
});
const q = $('#q'), sg = $('#sugg');
q.addEventListener('input', () => {
  const v = norm(q.value.trim()); if (!v) { sg.hidden = true; return; }
  const hits = [...S.rues].filter(([, r]) => norm(r.n).includes(v)).slice(0, 8);
  sg.innerHTML = hits.length ? hits.map(([id, r]) => `<li><button data-go="${esc(id)}">${esc(r.n)}</button></li>`).join('') : '<li class="empty" style="padding:10px">Aucune rue trouvée</li>';
  sg.hidden = false;
});
q.addEventListener('keydown', e => { if (e.key === 'Enter') { const b = sg.querySelector('[data-go]'); if (b) { select(b.dataset.go, true); q.blur(); } } if (e.key === 'Escape') sg.hidden = true; });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.sel) closeSheet(); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', render);

/* ---------- Démarrage ---------- */
(async () => {
  if (!me.pseudo) askPseudo();
  if (CFG.firebase && CFG.firebase.apiKey) {
    try { store = await firebaseStore(); }
    catch (e) { console.error(e); store = localStore(); note('Connexion à la base impossible : mode démo, rien n\'est partagé.'); }
  } else { store = localStore(); note('Mode démo : les données restent sur ce téléphone.'); setTimeout(() => note(''), 6000); }
  store.sub('passages', d => { S.passages = d.filter(x => x.rue && typeof x.t === 'number'); render(); });
  store.sub('infos', d => { S.infos = d.filter(x => x.rue && typeof x.t === 'number'); render(); });
  render();
  loadRues();
})();
