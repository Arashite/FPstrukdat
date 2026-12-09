// app.js — State, API, render panel, dan pengikat event UI MultiRoute.

import { LEG_COLORS, fitAll, getViewbox, initMap, panToLocation, renderMarkers, renderRoute } from './map.js';

const MAX_DEST = 10;
const MIN_GAP_M = 20;
const LABELS = 'ABCDEFGHIJ';
const METHODS = { ordered: 'Sesuai Urutan', greedy: 'Otomatis (Greedy)', optimal: 'Terpendek (Optimal)' };
const HINTS = {
  EMPTY: 'Klik peta untuk memilih titik awal.',
  SELECTING_START: 'Klik peta untuk menetapkan titik awal baru.',
  SELECTING_DESTINATION: 'Klik peta untuk menambah tujuan (maks 10).',
  READY: 'Pilih Sesuai Urutan, Otomatis (Greedy), atau Bandingkan.',
  LOADING: 'Menghitung rute jalur kampus...',
  SUCCESS: 'Rute tampil di peta. Klik peta jika ingin menambah tujuan.',
  STALE: 'Titik atau moda berubah — klik ulang untuk memperbarui rute.',
  ERROR: 'Gagal menghitung rute. Cek pesan di bawah lalu coba lagi.',
};

const $ = (id) => document.getElementById(id);
const fmtCoord = (p) => `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;
const fmtDist = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`);
function fmtDur(sec) {
  const s = Math.round(sec);
  if (s < 60) return `${s} dtk`;
  const m = Math.floor(s / 60);
  return m < 60 ? (s % 60 ? `${m} mnt ${s % 60} dtk` : `${m} mnt`) : `${Math.floor(m / 60)} jam ${m % 60} mnt`;
}

// ---------- State (single source of truth) ----------
const state = {
  status: 'EMPTY', profile: 'bike', start: null, destinations: [], nextId: 1,
  result: null, compare: null, labels: {}, snapped: {},
  isStale: false, notice: null, error: null, lastAction: null, confirmReset: false,
};

const baseStatus = () => (!state.start ? 'EMPTY' : state.destinations.length ? 'READY' : 'SELECTING_DESTINATION');
const canCalc = () => Boolean(state.start && state.destinations.length && state.status !== 'LOADING');
const labelOf = (id) => state.labels[id] ?? id;

function markChanged() {
  state.error = null;
  state.confirmReset = false;
  const hasRes = Boolean(state.result || state.compare);
  if (hasRes) state.isStale = true;
  state.status = hasRes && baseStatus() === 'READY' ? 'STALE' : baseStatus();
}

function checkTooClose(pt, ignoreId) {
  const near = [state.start, ...state.destinations]
    .filter((p) => p && p.id !== ignoreId)
    .find((p) => L.latLng(p.lat, p.lng).distanceTo(L.latLng(pt.lat, pt.lng)) < MIN_GAP_M);
  return near ? `Titik terlalu dekat (< ${MIN_GAP_M} m) dengan titik ${near.label}. Pilih lokasi lain.` : null;
}

function handleMapClick(lat, lng) {
  if (state.status === 'LOADING') return;
  state.notice = null;
  if (state.status === 'EMPTY' || state.status === 'SELECTING_START') {
    const pt = { id: 'S', label: 'S', lat, lng };
    const err = checkTooClose(pt, 'S');
    if (err) { state.notice = { type: 'warning', text: err }; return; }
    state.start = pt;
  } else {
    if (state.destinations.length >= MAX_DEST) {
      state.notice = { type: 'warning', text: `Maksimal ${MAX_DEST} tujuan. Hapus salah satu untuk menambah.` };
      return;
    }
    const label = [...LABELS].find((c) => !state.destinations.some((d) => d.label === c));
    const pt = { id: `d${state.nextId}`, label, lat, lng };
    const err = checkTooClose(pt, null);
    if (err) { state.notice = { type: 'warning', text: err }; return; }
    state.nextId += 1;
    state.destinations.push(pt);
  }
  markChanged();
}

function resetAll() {
  Object.assign(state, {
    status: 'EMPTY', start: null, destinations: [], nextId: 1, result: null, compare: null,
    labels: {}, snapped: {}, isStale: false, notice: null, error: null, lastAction: null, confirmReset: false,
  });
  renderSearchResults([]);
}

// ---------- API & Nominatim ----------
async function postApi(url, extra = {}) {
  const body = {
    start: { lat: state.start.lat, lng: state.start.lng },
    destinations: state.destinations.map(({ id, label, lat, lng }) => ({ id, label, lat, lng })),
    profile: state.profile,
    ...extra,
  };
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('Tidak dapat terhubung ke server MultiRoute.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = Array.isArray(data.detail) ? data.detail.map((e) => e.msg).join('; ') : data.detail;
    throw new Error(msg || `Terjadi kesalahan (HTTP ${res.status}).`);
  }
  return data;
}

const searchCache = new Map();
let searchTimer = null;
let searchAbort = null;

async function searchLocation(query, { silent = false } = {}) {
  const q = query.trim();
  if (!q) {
    if (!silent) throw new Error('Masukkan nama tempat terlebih dahulu.');
    return [];
  }
  const key = q.toLowerCase();
  if (searchCache.has(key)) return searchCache.get(key);

  searchAbort?.abort();
  searchAbort = new AbortController();
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&viewbox=${getViewbox()}&q=${encodeURIComponent(q)}`;
  let res;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json' }, signal: searchAbort.signal });
  } catch (err) {
    if (err.name === 'AbortError') return null;
    if (silent) return [];
    throw new Error('Pencarian gagal terhubung. Gunakan klik langsung pada peta.');
  }
  if (!res.ok) {
    if (silent) return [];
    throw new Error('Layanan pencarian sedang sibuk. Gunakan klik langsung pada peta.');
  }
  const items = (await res.json()).map((x) => ({ name: x.display_name, lat: Number(x.lat), lng: Number(x.lon) }));
  if (!items.length && !silent) throw new Error('Lokasi tidak ditemukan. Coba kata kunci lain atau klik peta.');
  searchCache.set(key, items);
  return items;
}

async function runAction(action) {
  if (!canCalc()) return;
  renderSearchResults([]);
  Object.assign(state, { status: 'LOADING', lastAction: action, notice: null, error: null, confirmReset: false });
  render();
  try {
    const data = action === 'compare' ? await postApi('/api/compare') : await postApi('/api/route', { mode: action });
    state.labels = data.labels;
    state.snapped = data.snapped;
    state.compare = action === 'compare' ? data : null;
    state.result = action === 'compare' ? data.greedy : data;
    state.isStale = false;
    state.status = 'SUCCESS';
    render();
    fitAll();
  } catch (err) {
    state.error = err.message;
    state.status = 'ERROR';
    render();
  }
}

// ---------- Render UI ----------
function renderSearchResults(items) {
  const ul = $('search-results');
  ul.innerHTML = '';
  ul.hidden = !items.length;
  items.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = item.name;
    btn.onclick = () => { $('search-input').value = ''; renderSearchResults([]); panToLocation(item.lat, item.lng); handleMapClick(item.lat, item.lng); render(); };
    const li = document.createElement('li');
    li.appendChild(btn);
    ul.appendChild(li);
  });
}

function renderNotice() {
  const box = $('notice');
  box.innerHTML = '';
  box.hidden = true;
  if (state.confirmReset) {
    box.hidden = false;
    box.className = 'notice warning';
    box.innerHTML = '<span>Hapus semua titik dan rute saat ini?</span><div class="row"><button id="btn-confirm-reset" class="btn small danger" type="button">Ya, Reset</button><button id="btn-cancel-reset" class="btn small" type="button">Batal</button></div>';
    $('btn-confirm-reset').onclick = () => { resetAll(); render(); };
    $('btn-cancel-reset').onclick = () => { state.confirmReset = false; render(); };
  } else if (state.status === 'ERROR' && state.error) {
    box.hidden = false;
    box.className = 'notice error';
    const span = Object.assign(document.createElement('span'), { textContent: state.error });
    const btn = Object.assign(document.createElement('button'), { id: 'btn-retry', type: 'button', className: 'btn small', textContent: 'Coba Lagi', onclick: () => runAction(state.lastAction || 'greedy') });
    box.append(span, btn);
  } else if (state.notice) {
    box.hidden = false;
    box.className = `notice ${state.notice.type}`;
    box.textContent = state.notice.text;
  } else if (!state.isStale) {
    const far = Object.entries(state.snapped).filter(([, m]) => m > 200);
    if (far.length) {
      box.hidden = false;
      box.className = 'notice warning';
      box.textContent = `Catatan: titik digeser ke jalur terdekat (> 200 m): ${far.map(([id, m]) => `${labelOf(id)} (${Math.round(m)} m)`).join(', ')}.`;
    }
  }
}

function diffSentence(a, b, labelA, labelB) {
  const diff = a - b;
  if (Math.abs(diff) < 1) return `${labelA} dan ${labelB} menghasilkan jarak yang sama.`;
  const pct = a > 0 ? ` (${(Math.abs(diff) / a * 100).toFixed(1)}%)` : '';
  return diff > 0 ? `${labelB} lebih pendek ${fmtDist(diff)}${pct} dibanding ${labelA}.` : `${labelA} lebih pendek ${fmtDist(-diff)}${pct} dibanding ${labelB}.`;
}

function renderResult() {
  const el = $('result-panel');
  if (!state.result) { el.innerHTML = ''; return; }
  const seq = (r) => ['S', ...r.visit_order.map(labelOf)].join(' → ');
  const profileTag = state.result.profile === 'foot' ? 'Pejalan Kaki' : 'Motor / Sepeda';
  const stale = state.isStale ? '<div class="stale-banner">Titik atau moda berubah — hitung ulang rute</div>' : '';
  const legsHtml = `<ul class="leg-list">${state.result.legs.map((leg, i) => `
    <li class="leg-item">
      <span class="leg-swatch" style="background:${LEG_COLORS[i % LEG_COLORS.length]}"></span>
      <span class="leg-name">${labelOf(leg.from_id)} → ${labelOf(leg.to_id)}</span>
      <span class="leg-val">${fmtDist(leg.distance_m)}</span>
      <span class="leg-dur">${fmtDur(leg.duration_s)}</span>
    </li>`).join('')}</ul>`;

  if (state.compare) {
    const c = state.compare;
    const cards = ['ordered', 'greedy', 'optimal'].map((k) => `
      <button type="button" class="cmp-card ${state.result.mode === k ? 'active' : ''}" data-method="${k}">
        <div><div class="cmp-title">${METHODS[k]}</div><div class="cmp-seq">${seq(c[k])}</div></div>
        <div class="cmp-right"><div class="cmp-dist">${fmtDist(c[k].total_distance_m)}</div><div class="cmp-dur">${fmtDur(c[k].total_duration_s)}</div></div>
      </button>`).join('');
    const gap = c.greedy.total_distance_m - c.optimal.total_distance_m;
    const gapTxt = Math.abs(gap) < 1 ? 'Greedy sudah menyamai rute terpendek (Optimal).' : `Greedy lebih panjang ${fmtDist(gap)} (${(gap / c.optimal.total_distance_m * 100).toFixed(1)}%) dari Optimal.`;
    el.innerHTML = `${stale}<div class="cmp-list">${cards}</div><div class="notice info"><div>${diffSentence(c.ordered.total_distance_m, c.greedy.total_distance_m, 'Sesuai Urutan', 'Greedy')}</div><div>${gapTxt}</div></div><div class="hero-tag">Rincian ruas (${METHODS[state.result.mode]} · ${profileTag})</div>${legsHtml}<p class="small-note">Durasi adalah estimasi (tanpa data lalu lintas real-time).</p>`;
    el.querySelectorAll('.cmp-card').forEach((btn) => { btn.onclick = () => { state.result = c[btn.dataset.method]; render(); fitAll(); }; });
    return;
  }

  el.innerHTML = `${stale}<div class="summary-hero"><div class="hero-tag">${METHODS[state.result.mode]} · ${profileTag}</div><div class="hero-metrics"><span class="hero-dist">${fmtDist(state.result.total_distance_m)}</span><span class="hero-dur">(${fmtDur(state.result.total_duration_s)})</span></div><div class="visit-order">${seq(state.result)}</div></div>${legsHtml}<p class="small-note">Durasi adalah estimasi (tanpa data lalu lintas real-time).</p>`;
}

function render() {
  const busy = state.status === 'LOADING';
  $('hint').textContent = HINTS[state.status] ?? '';
  renderNotice();

  document.querySelectorAll('.pill[data-profile]').forEach((b) => { b.classList.toggle('active', b.dataset.profile === state.profile); b.disabled = busy; });
  $('start-info').textContent = state.start ? fmtCoord(state.start) : 'Klik peta untuk memilih';
  $('btn-change-start').classList.toggle('active', state.status === 'SELECTING_START');
  $('btn-change-start').disabled = $('btn-search').disabled = busy;
  $('counter').textContent = `${state.destinations.length}/${MAX_DEST}`;

  const list = $('dest-list');
  list.innerHTML = state.destinations.length ? '' : '<li class="empty-row">Belum ada tujuan.</li>';
  const order = state.result && !state.isStale ? state.result.visit_order : null;
  state.destinations.forEach((d, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<span class="dot">${order ? order.indexOf(d.id) + 1 : i + 1}</span><strong>${d.label}</strong><span class="coord">${fmtCoord(d)}</span><button type="button" class="icon-btn" ${busy || i === 0 ? 'disabled' : ''}>↑</button><button type="button" class="icon-btn" ${busy || i === state.destinations.length - 1 ? 'disabled' : ''}>↓</button><button type="button" class="icon-btn" ${busy ? 'disabled' : ''}>×</button>`;
    const [up, down, del] = li.querySelectorAll('button');
    up.onclick = () => { [state.destinations[i - 1], state.destinations[i]] = [state.destinations[i], state.destinations[i - 1]]; markChanged(); render(); };
    down.onclick = () => { [state.destinations[i + 1], state.destinations[i]] = [state.destinations[i], state.destinations[i + 1]]; markChanged(); render(); };
    del.onclick = () => { state.destinations.splice(i, 1); markChanged(); render(); };
    list.appendChild(li);
  });

  renderMarkers(state);
  renderRoute(state);
  renderResult();

  const can = canCalc();
  $('btn-ordered').disabled = $('btn-greedy').disabled = $('btn-compare').disabled = !can;
  $('btn-fit').disabled = !state.start && !state.destinations.length;
  $('btn-reset').disabled = busy;
  const active = !state.isStale && state.result ? state.result.mode : null;
  $('btn-ordered').classList.toggle('active-action', !state.compare && active === 'ordered');
  $('btn-greedy').classList.toggle('active-action', !state.compare && active === 'greedy');
  $('btn-compare').classList.toggle('active-action', Boolean(state.compare && !state.isStale));
}

// ---------- Event bindings ----------
initMap((lat, lng) => { handleMapClick(lat, lng); render(); });
$('btn-change-start').onclick = () => { if (state.status !== 'LOADING') { state.status = 'SELECTING_START'; state.notice = null; render(); } };
$('btn-ordered').onclick = () => runAction('ordered');
$('btn-greedy').onclick = () => runAction('greedy');
$('btn-compare').onclick = () => runAction('compare');
$('btn-fit').onclick = fitAll;
$('btn-reset').onclick = () => { if (state.result || state.compare) state.confirmReset = true; else resetAll(); render(); };
$('btn-toggle-panel').onclick = () => { $('btn-toggle-panel').textContent = $('panel-shell').classList.toggle('collapsed') ? '›' : '‹'; };

document.querySelectorAll('.pill[data-profile]').forEach((btn) => {
  btn.onclick = () => {
    if (state.profile === btn.dataset.profile) return;
    const rerun = Boolean((state.result || state.compare) && !state.isStale) ? state.lastAction : null;
    state.profile = btn.dataset.profile;
    if (state.result || state.compare) markChanged();
    render();
    if (rerun && canCalc()) runAction(rerun);
  };
});

// Saran pencarian otomatis saat mengetik (debounce 400 ms, minimal 3 huruf) ala Google Maps.
$('search-input').oninput = () => {
  clearTimeout(searchTimer);
  const q = $('search-input').value.trim();
  if (q.length < 3) { searchAbort?.abort(); renderSearchResults([]); return; }
  searchTimer = setTimeout(async () => {
    const items = await searchLocation(q, { silent: true });
    if (items) renderSearchResults(items);
  }, 400);
};

// Klik di luar kotak pencarian menutup daftar saran.
document.addEventListener('click', (e) => {
  if (!e.target.closest('#search-form, #search-results')) renderSearchResults([]);
});

$('search-form').onsubmit = async (e) => {
  e.preventDefault();
  clearTimeout(searchTimer);
  if (state.status === 'LOADING') return;
  $('btn-search').disabled = true;
  state.notice = null;
  try {
    const items = await searchLocation($('search-input').value);
    if (items) renderSearchResults(items);
  } catch (err) {
    renderSearchResults([]);
    state.notice = { type: 'warning', text: err.message };
    render();
  } finally {
    $('btn-search').disabled = state.status === 'LOADING';
  }
};

render();
