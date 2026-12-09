// panels.js — Render isi panel mengambang ala Google Maps (sederhana, tanpa jargon/kompleksitas).

import { LEG_COLORS } from './map.js';
import { MAX_DESTINATIONS, labelOf } from './state.js';

const $ = (id) => document.getElementById(id);
const fmtCoord = (p) => `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;

export function fmtDistance(m) {
  if (m == null) return '—';
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`;
}

export function fmtDuration(seconds) {
  if (seconds == null) return '—';
  const total = Math.round(seconds);
  if (total < 60) return `${total} dtk`;
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (mins < 60) return secs > 0 ? `${mins} mnt ${secs} dtk` : `${mins} mnt`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs} jam ${remMins} mnt` : `${hrs} jam`;
}

const METHOD_NAMES = {
  ordered: 'Sesuai Urutan',
  greedy: 'Otomatis (Greedy)',
  optimal: 'Terpendek (Optimal)',
};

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

function renderNotice(state, handlers) {
  const box = $('notice');
  box.innerHTML = '';
  box.hidden = true;

  if (state.confirmReset) {
    box.hidden = false;
    box.className = 'notice warning';
    box.innerHTML = `
      <span>Hapus semua titik dan rute saat ini?</span>
      <div class="row">
        <button id="btn-confirm-reset" class="btn small danger" type="button">Ya, Reset</button>
        <button id="btn-cancel-reset" class="btn small" type="button">Batal</button>
      </div>`;
    $('btn-confirm-reset').onclick = handlers.onConfirmReset;
    $('btn-cancel-reset').onclick = handlers.onCancelReset;
    return;
  }

  if (state.status === 'ERROR' && state.error) {
    box.hidden = false;
    box.className = 'notice error';
    const msg = document.createElement('span');
    msg.textContent = state.error;
    const retry = document.createElement('button');
    retry.id = 'btn-retry';
    retry.type = 'button';
    retry.className = 'btn small';
    retry.textContent = 'Coba Lagi';
    retry.onclick = handlers.onRetry;
    box.append(msg, retry);
    return;
  }

  if (state.notice) {
    box.hidden = false;
    box.className = `notice ${state.notice.type}`;
    box.textContent = state.notice.text;
    return;
  }

  const farSnaps = (state.snapped || []).filter((s) => s.distance_m > 200);
  if (farSnaps.length > 0 && !state.isStale) {
    box.hidden = false;
    box.className = 'notice warning';
    const detail = farSnaps.map((s) => `${labelOf(s.id)} (${Math.round(s.distance_m)} m)`).join(', ');
    box.textContent = `Catatan: titik berikut digeser ke jalur terdekat (> 200 m): ${detail}.`;
  }
}

export function renderSearchResults(results, onPick) {
  const ul = $('search-results');
  ul.innerHTML = '';
  ul.hidden = !results || results.length === 0;
  if (!results) return;
  results.forEach((item) => {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = item.name;
    btn.onclick = () => onPick(item);
    li.appendChild(btn);
    ul.appendChild(li);
  });
}

/** Render status, pill moda, titik awal, dan daftar tujuan. */
export function renderInputs(state, handlers) {
  $('hint').textContent = HINTS[state.status] ?? '';
  renderNotice(state, handlers);

  const busy = state.status === 'LOADING';
  document.querySelectorAll('.pill[data-profile]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.profile === state.profile);
    btn.disabled = busy;
  });

  $('start-info').textContent = state.start ? fmtCoord(state.start) : 'Klik peta untuk memilih';
  $('btn-change-start').classList.toggle('active', state.status === 'SELECTING_START');
  $('btn-change-start').disabled = busy;
  $('btn-search').disabled = busy;

  $('counter').textContent = `${state.destinations.length}/${MAX_DESTINATIONS}`;
  const list = $('dest-list');
  list.innerHTML = '';
  if (state.destinations.length === 0) {
    list.innerHTML = '<li class="empty-row">Belum ada tujuan.</li>';
  }
  const visitOrder = state.result && !state.isStale ? state.result.visit_order : null;
  state.destinations.forEach((d, i) => {
    const num = visitOrder ? visitOrder.indexOf(d.id) + 1 : i + 1;
    const li = document.createElement('li');
    li.innerHTML = `
      <span class="dot">${num}</span>
      <strong>${d.label}</strong>
      <span class="coord">${fmtCoord(d)}</span>
      <button type="button" class="icon-btn" title="Naikkan" aria-label="Naikkan ${d.label}" ${busy || i === 0 ? 'disabled' : ''}>↑</button>
      <button type="button" class="icon-btn" title="Turunkan" aria-label="Turunkan ${d.label}" ${busy || i === state.destinations.length - 1 ? 'disabled' : ''}>↓</button>
      <button type="button" class="icon-btn" title="Hapus" aria-label="Hapus ${d.label}" ${busy ? 'disabled' : ''}>×</button>`;
    const [up, down, del] = li.querySelectorAll('button');
    up.onclick = () => handlers.onMove(d.id, -1);
    down.onclick = () => handlers.onMove(d.id, 1);
    del.onclick = () => handlers.onRemove(d.id);
    list.appendChild(li);
  });
}

function visitSequenceText(visitOrder) {
  return ['S', ...visitOrder.map(labelOf)].join(' → ');
}

function neutralDiffText(diffM, diffPct) {
  const absText = fmtDistance(Math.abs(diffM));
  const pctText = diffPct == null ? '' : ` (${Math.abs(diffPct).toFixed(1)}%)`;
  if (Math.abs(diffM) < 1) return 'Sesuai Urutan dan Greedy menghasilkan jarak yang sama.';
  if (diffM > 0) return `Greedy lebih pendek ${absText}${pctText} dibanding Sesuai Urutan.`;
  return `Sesuai Urutan lebih pendek ${absText}${pctText} dibanding Greedy.`;
}

function greedyGapText(gapM, gapPct) {
  const absText = fmtDistance(Math.abs(gapM));
  const pctText = gapPct == null ? '' : ` (${Math.abs(gapPct).toFixed(1)}%)`;
  if (Math.abs(gapM) < 1) return 'Greedy sudah menyamai rute terpendek (Optimal).';
  return `Greedy lebih panjang ${absText}${pctText} dari rute Optimal.`;
}

function renderLegsHtml(legs) {
  const items = legs.map((leg, i) => `
    <li class="leg-item">
      <span class="leg-swatch" style="background:${LEG_COLORS[i % LEG_COLORS.length]}"></span>
      <span class="leg-name">${labelOf(leg.from_id)} → ${labelOf(leg.to_id)}</span>
      <span class="leg-val">${fmtDistance(leg.distance_m)}</span>
      <span class="leg-dur">${fmtDuration(leg.duration_s)}</span>
    </li>`).join('');
  return `<ul class="leg-list">${items}</ul>`;
}

/** Render ringkasan hasil rute tunggal atau hasil perbandingan langsung di panel. */
export function renderResultPanel(state, handlers) {
  const el = $('result-panel');
  if (!state.result) {
    el.innerHTML = '';
    return;
  }

  const staleHtml = state.isStale
    ? '<div class="stale-banner">Titik atau moda berubah — hitung ulang rute</div>'
    : '';
  const profileTag = state.result.profile === 'foot' ? 'Pejalan Kaki' : 'Motor / Sepeda';

  if (state.compare) {
    const c = state.compare;
    const cards = [
      { key: 'ordered', title: 'Sesuai Urutan', data: c.ordered },
      { key: 'greedy', title: 'Otomatis (Greedy)', data: c.greedy },
      { key: 'optimal', title: 'Terpendek (Optimal)', data: c.optimal },
    ].map(({ key, title, data }) => {
      const active = state.result.method === key;
      return `
        <button type="button" class="cmp-card ${active ? 'active' : ''}" data-method="${key}">
          <div>
            <div class="cmp-title">${title}</div>
            <div class="cmp-seq">${visitSequenceText(data.visit_order)}</div>
          </div>
          <div class="cmp-right">
            <div class="cmp-dist">${fmtDistance(data.total_distance_m)}</div>
            <div class="cmp-dur">${fmtDuration(data.total_duration_s)}</div>
          </div>
        </button>`;
    }).join('');

    el.innerHTML = `
      ${staleHtml}
      <div class="cmp-list">${cards}</div>
      <div class="notice info">
        <div>${neutralDiffText(c.summary.difference_m, c.summary.difference_pct)}</div>
        <div>${greedyGapText(c.summary.greedy_vs_optimal_m, c.summary.greedy_vs_optimal_pct)}</div>
      </div>
      <div class="hero-tag">Rincian ruas (${METHOD_NAMES[state.result.method]} · ${profileTag})</div>
      ${renderLegsHtml(state.result.legs)}
      <p class="small-note">Durasi adalah estimasi (tanpa data lalu lintas real-time).</p>`;

    el.querySelectorAll('.cmp-card[data-method]').forEach((btn) => {
      btn.onclick = () => handlers.onShowMethod(btn.dataset.method);
    });
    return;
  }

  const r = state.result;
  el.innerHTML = `
    ${staleHtml}
    <div class="summary-hero">
      <div class="hero-tag">${METHOD_NAMES[r.method] ?? r.method} · ${profileTag}</div>
      <div class="hero-metrics">
        <span class="hero-dist">${fmtDistance(r.total_distance_m)}</span>
        <span class="hero-dur">(${fmtDuration(r.total_duration_s)})</span>
      </div>
      <div class="visit-order">${visitSequenceText(r.visit_order)}</div>
    </div>
    ${renderLegsHtml(r.legs)}
    <p class="small-note">Durasi adalah estimasi (tanpa data lalu lintas real-time).</p>`;
}
