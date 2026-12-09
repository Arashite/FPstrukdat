// panels.js — Render seluruh panel sidebar dari `state` (input, hasil rute, perbandingan, simulasi, matriks/graf).

import { MAX_DESTINATIONS, greedyTrace, labelOf } from './state.js';

const $ = (id) => document.getElementById(id);
const fmtCoord = (p) => `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;

/** FR-10: < 1000 m dalam meter, >= 1000 m dalam km (2 desimal). */
export function fmtDistance(m) {
  if (m == null) return '—';
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`;
}

/** FR-19: Format estimasi durasi tempuh dalam Bahasa Indonesia. */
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
  optimal: 'Optimal',
};

const HINTS = {
  EMPTY: 'Klik peta untuk menentukan titik awal.',
  SELECTING_START: 'Klik peta untuk menetapkan/mengganti titik awal.',
  SELECTING_DESTINATION: 'Klik peta untuk menambah tujuan (maks 10).',
  READY: 'Siap. Pilih cara menjalankan rute lalu tekan Hitung Rute atau Bandingkan.',
  LOADING: 'Menghubungi OSRM dan menghitung rute...',
  SUCCESS: 'Rute berhasil dihitung. Klik peta lagi jika ingin menambah tujuan.',
  STALE: 'Titik berubah — hitung ulang rute agar hasil sesuai.',
  ERROR: 'Gagal menghitung rute. Periksa pesan di bawah lalu coba lagi.',
  SIMULATING: 'Mode simulasi Greedy aktif. Gunakan tombol Sebelumnya / Langkah Berikutnya di panel Rute.',
};

function renderNotice(state, handlers) {
  const box = $('notice');
  box.innerHTML = '';
  box.hidden = true;

  if (state.confirmReset) {
    box.hidden = false;
    box.className = 'notice warning';
    box.innerHTML = `
      <span>Yakin ingin menghapus semua titik dan hasil rute?</span>
      <div class="row">
        <button id="btn-confirm-reset" class="btn small danger">Ya, Reset</button>
        <button id="btn-cancel-reset" class="btn small">Batal</button>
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

  // Peringatan snapping > 200 m (PRD §6.4).
  const farSnaps = (state.snapped || []).filter((s) => s.distance_m > 200);
  if (farSnaps.length > 0 && !state.isStale) {
    box.hidden = false;
    box.className = 'notice warning';
    const detail = farSnaps.map((s) => `${labelOf(s.id)} (${Math.round(s.distance_m)} m)`).join(', ');
    box.textContent = `Peringatan: titik berikut jauh dari jalan (> 200 m) dan digeser ke jalan terdekat: ${detail}.`;
  }
}

/** Render daftar hasil pencarian Nominatim (FR-20). */
export function renderSearchResults(results, onPick) {
  const ul = $('search-results');
  ul.innerHTML = '';
  ul.hidden = !results || results.length === 0;
  if (!results) return;
  results.forEach((item) => {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn';
    btn.textContent = item.name;
    btn.onclick = () => onPick(item);
    li.appendChild(btn);
    ul.appendChild(li);
  });
}

/** Render petunjuk, notifikasi, titik awal, dan daftar tujuan. */
export function renderInputs(state, handlers) {
  $('hint').textContent = HINTS[state.status] ?? '';
  renderNotice(state, handlers);

  const locked = state.status === 'LOADING' || state.status === 'SIMULATING';
  $('start-info').innerHTML = state.start
    ? `<span class="dot start">S</span> ${fmtCoord(state.start)}`
    : 'Belum dipilih';
  $('btn-change-start').classList.toggle('active', state.status === 'SELECTING_START');
  $('btn-change-start').disabled = locked;
  $('btn-search').disabled = locked;

  $('counter').textContent = `${state.destinations.length}/${MAX_DESTINATIONS}`;
  const list = $('dest-list');
  list.innerHTML = '';
  if (state.destinations.length === 0) {
    list.innerHTML = '<li class="muted">Belum ada tujuan.</li>';
  }
  const visitOrder = state.result && !state.isStale ? state.result.visit_order : null;
  state.destinations.forEach((d, i) => {
    const num = visitOrder ? visitOrder.indexOf(d.id) + 1 : i + 1;
    const li = document.createElement('li');
    li.innerHTML = `
      <span class="dot">${num}</span>
      <strong>${d.label}</strong>
      <span class="coord">${fmtCoord(d)}</span>
      <button class="icon-btn" title="Naikkan" aria-label="Naikkan ${d.label}" ${locked || i === 0 ? 'disabled' : ''}>↑</button>
      <button class="icon-btn" title="Turunkan" aria-label="Turunkan ${d.label}" ${locked || i === state.destinations.length - 1 ? 'disabled' : ''}>↓</button>
      <button class="icon-btn" title="Hapus" aria-label="Hapus ${d.label}" ${locked ? 'disabled' : ''}>×</button>`;
    const [up, down, del] = li.querySelectorAll('button');
    up.onclick = () => handlers.onMove(d.id, -1);
    down.onclick = () => handlers.onMove(d.id, 1);
    del.onclick = () => handlers.onRemove(d.id);
    list.appendChild(li);
  });
}

/** Atur tab aktif dan visibilitas panelnya. */
export function renderTabs(state) {
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.tab);
  });
  $('tab-route').hidden = state.tab !== 'route';
  $('tab-compare').hidden = state.tab !== 'compare';
  $('tab-algo').hidden = state.tab !== 'algo';
}

function staleBannerHtml(state) {
  return state.isStale ? '<div class="stale-banner">Titik berubah — hitung ulang rute</div>' : '';
}

function visitSequenceText(visitOrder) {
  return ['S', ...visitOrder.map(labelOf)].join(' → ');
}

/** FR-15: Render kotak Simulasi Greedy Langkah demi Langkah dari trace backend. */
function renderSimulationHtml(state) {
  const trace = greedyTrace();
  if (state.status !== 'SIMULATING' || !trace || state.simStep == null) return '';

  const step = trace[state.simStep];
  const curLabel = labelOf(step.current);
  const chosenLabel = labelOf(step.chosen);
  const rows = step.candidates.map((c) => {
    const isChosen = c.id === step.chosen;
    const distTxt = c.distance_m == null ? 'Tidak terjangkau' : fmtDistance(c.distance_m);
    return `
      <tr class="${isChosen ? 'chosen' : ''}">
        <td>${curLabel} → ${labelOf(c.id)}</td>
        <td class="num">${distTxt}</td>
        <td>${isChosen ? 'Terpilih (terdekat)' : 'Kandidat'}</td>
      </tr>`;
  }).join('');

  return `
    <div class="sim-box" id="sim-box">
      <div class="row between">
        <strong>Simulasi Greedy — Langkah ${state.simStep + 1} dari ${trace.length}</strong>
        <button id="btn-sim-stop" class="btn small">Selesai</button>
      </div>
      <div>Posisi saat ini: <strong>${curLabel}</strong> → memilih <strong>${chosenLabel}</strong></div>
      <table>
        <thead><tr><th>Kandidat Tersisa</th><th class="num">Jarak Jalan</th><th>Status</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <p class="small-note">Alasan: jarak jalan dari <strong>${curLabel}</strong> ke <strong>${chosenLabel}</strong> paling pendek di antara kandidat tersisa (jika seri, indeks input terkecil menang).</p>
      <div class="row between">
        <button id="btn-sim-prev" class="btn small" ${state.simStep === 0 ? 'disabled' : ''}>← Sebelumnya</button>
        <button id="btn-sim-next" class="btn small primary" ${state.simStep === trace.length - 1 ? 'disabled' : ''}>Langkah Berikutnya →</button>
      </div>
    </div>`;
}

/** FR-18: Render kontrol animasi kendaraan di dalam #anim-controls (ringan, tanpa render ulang peta). */
export function renderAnimControls(state, animState, handlers) {
  const box = $('anim-controls');
  if (!box) return;
  if (!animState?.available || state.isStale || state.status === 'SIMULATING') {
    box.innerHTML = '';
    return;
  }
  const speeds = [1, 2, 4].map((sp) => (
    `<button class="btn small ${animState.speed === sp ? 'active' : ''}" data-speed="${sp}">${sp}×</button>`
  )).join('');

  box.innerHTML = `
    <div class="anim-box">
      <div class="row between">
        <strong>Animasi Kendaraan</strong>
        <span class="small-note">Kecepatan: ${animState.speed}×</span>
      </div>
      <div class="row wrap">
        <button id="btn-anim-toggle" class="btn small primary">${animState.playing ? 'Pause' : 'Play'}</button>
        <button id="btn-anim-reset" class="btn small">Reset</button>
        ${speeds}
      </div>
      <p class="small-note">Simulasi visual mengikuti polyline rute — bukan pelacakan GPS real-time.</p>
    </div>`;

  $('btn-anim-toggle').onclick = animState.playing ? handlers.onPause : handlers.onPlay;
  $('btn-anim-reset').onclick = handlers.onResetAnim;
  box.querySelectorAll('button[data-speed]').forEach((btn) => {
    btn.onclick = () => handlers.onSpeed(Number(btn.dataset.speed));
  });
}

/** Render tab Rute: urutan kunjungan aktual, tabel ruas + durasi, animasi kendaraan, dan simulasi Greedy. */
export function renderRoutePanel(state, animState, handlers) {
  const el = $('tab-route');
  if (!state.result) {
    el.innerHTML = '<p class="muted">Pilih titik awal dan minimal 1 tujuan, lalu tekan <strong>Hitung Rute</strong>.</p>';
    return;
  }
  const r = state.result;
  const label = r.method === 'optimal'
    ? `Optimal (${state.compare?.optimal?.method === 'held_karp' ? 'Held-Karp DP' : 'Brute Force'})`
    : (METHOD_NAMES[r.method] ?? r.method);

  const rows = r.legs.map((leg) => `
    <tr>
      <td>${labelOf(leg.from_id)} → ${labelOf(leg.to_id)}</td>
      <td class="num">${fmtDistance(leg.distance_m)}</td>
      <td class="num">${fmtDuration(leg.duration_s)}</td>
    </tr>`).join('');

  const canSimulate = Boolean(greedyTrace()) && state.status !== 'SIMULATING';

  el.innerHTML = `
    ${staleBannerHtml(state)}
    ${renderSimulationHtml(state)}
    <div class="row between">
      <div><strong>Metode aktif:</strong> ${label}</div>
      ${canSimulate ? '<button id="btn-sim-start" class="btn small">Simulasi Greedy</button>' : ''}
    </div>
    <div class="visit-order">Urutan kunjungan: ${visitSequenceText(r.visit_order)}</div>
    <table>
      <thead>
        <tr>
          <th>Ruas (Dari → Ke)</th>
          <th class="num">Jarak</th>
          <th class="num">Estimasi Durasi</th>
        </tr>
      </thead>
      <tbody>
        ${rows}
        <tr class="total">
          <td>Total</td>
          <td class="num">${fmtDistance(r.total_distance_m)}</td>
          <td class="num">${fmtDuration(r.total_duration_s)}</td>
        </tr>
      </tbody>
    </table>
    <p class="small-note">Durasi: Estimasi (tanpa data lalu lintas real-time).</p>
    <div id="anim-controls"></div>`;

  if ($('btn-sim-start')) $('btn-sim-start').onclick = handlers.onStartSim;
  if ($('btn-sim-prev')) $('btn-sim-prev').onclick = () => handlers.onStepSim(-1);
  if ($('btn-sim-next')) $('btn-sim-next').onclick = () => handlers.onStepSim(1);
  if ($('btn-sim-stop')) $('btn-sim-stop').onclick = handlers.onStopSim;

  renderAnimControls(state, animState, handlers);
}

function neutralDiffText(diffM, diffPct) {
  const absText = fmtDistance(Math.abs(diffM));
  const pctText = diffPct == null ? '' : ` (${Math.abs(diffPct).toFixed(1)}%)`;
  if (Math.abs(diffM) < 1) return 'Keduanya menghasilkan total jarak yang sama pada skenario ini.';
  if (diffM > 0) return `Greedy lebih pendek ${absText}${pctText} dibanding Sesuai Urutan pada skenario ini.`;
  return `Sesuai Urutan lebih pendek ${absText}${pctText} dibanding Greedy pada skenario ini.`;
}

function greedyGapText(gapM, gapPct) {
  const absText = fmtDistance(Math.abs(gapM));
  const pctText = gapPct == null ? '' : ` (${Math.abs(gapPct).toFixed(1)}%)`;
  if (Math.abs(gapM) < 1) return 'Pada skenario ini, Greedy mencapai jarak yang sama dengan Optimal.';
  return `Greedy lebih panjang ${absText}${pctText} dibanding solusi Optimal.`;
}

/** Render tab Perbandingan: Ordered vs Greedy vs Optimal pada matriks yang sama. */
export function renderComparePanel(state, handlers) {
  const el = $('tab-compare');
  if (!state.compare) {
    el.innerHTML = '<p class="muted">Tekan <strong>Bandingkan</strong> untuk membandingkan Sesuai Urutan, Greedy, dan Optimal.</p>';
    return;
  }
  const c = state.compare;
  const optAlgo = c.optimal.method === 'held_karp' ? 'Held-Karp DP' : 'Brute Force';
  const items = [
    { key: 'ordered', title: 'Sesuai Urutan', data: c.ordered },
    { key: 'greedy', title: 'Otomatis (Greedy)', data: c.greedy },
    { key: 'optimal', title: `Optimal (${optAlgo})`, data: c.optimal },
  ];

  const rows = items.map(({ key, title, data }) => {
    const active = state.result?.method === key;
    return `
      <tr class="${active ? 'chosen' : ''}">
        <td><strong>${title}</strong><br><span class="small-note">${visitSequenceText(data.visit_order)}</span></td>
        <td class="num">${fmtDistance(data.total_distance_m)}<br><span class="small-note">${fmtDuration(data.total_duration_s)}</span></td>
        <td class="num"><button class="btn small ${active ? 'active' : ''}" data-method="${key}">${active ? 'Ditampilkan' : 'Tampilkan'}</button></td>
      </tr>`;
  }).join('');

  el.innerHTML = `
    ${staleBannerHtml(state)}
    <table>
      <thead><tr><th>Metode &amp; Urutan</th><th class="num">Total / Durasi</th><th class="num">Peta</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <p class="small-note">Durasi: Estimasi (tanpa data lalu lintas real-time).</p>
    <div class="notice info">
      <div>${neutralDiffText(c.summary.difference_m, c.summary.difference_pct)}</div>
      <div>${greedyGapText(c.summary.greedy_vs_optimal_m, c.summary.greedy_vs_optimal_pct)}</div>
    </div>
    ${greedyTrace() ? '<button id="btn-cmp-sim" class="btn small">Simulasi Greedy Langkah demi Langkah</button>' : ''}`;

  el.querySelectorAll('button[data-method]').forEach((btn) => {
    btn.onclick = () => handlers.onShowMethod(btn.dataset.method);
  });
  if ($('btn-cmp-sim')) $('btn-cmp-sim').onclick = handlers.onStartSim;
}

/** Bangun SVG Directed Weighted Graph ringan dengan simpul melingkar & panah rute aktif. */
function buildGraphSvg(state) {
  const { ids, labels, distances } = state.matrix;
  const count = ids.length;
  const cx = 170;
  const cy = 130;
  const radius = count <= 4 ? 85 : 100;
  const nodeR = 14;

  const coords = ids.map((_, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / count;
    return { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) };
  });

  // Sisi latar belakang tipis untuk semua pasangan terjangkau (representasi graf lengkap berarah).
  const bgEdges = [];
  for (let i = 0; i < count; i += 1) {
    for (let j = i + 1; j < count; j += 1) {
      if (distances[i][j] != null || distances[j][i] != null) {
        bgEdges.push(`<line x1="${coords[i].x.toFixed(1)}" y1="${coords[i].y.toFixed(1)}" x2="${coords[j].x.toFixed(1)}" y2="${coords[j].y.toFixed(1)}" stroke="#E2E8F0" stroke-width="1" />`);
      }
    }
  }

  // Sisi berarah rute aktif dengan panah dan bobot jarak dari Distance Matrix.
  const routeColor = state.result?.method === 'optimal' ? '#7C3AED' : '#1D4ED8';
  const activeEdges = [];
  if (state.result && !state.isStale) {
    const seq = ['S', ...state.result.visit_order].map((id) => ids.indexOf(id)).filter((idx) => idx >= 0);
    for (let k = 0; k < seq.length - 1; k += 1) {
      const a = coords[seq[k]];
      const b = coords[seq[k + 1]];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const x1 = a.x + (dx / len) * nodeR;
      const y1 = a.y + (dy / len) * nodeR;
      const x2 = b.x - (dx / len) * (nodeR + 4);
      const y2 = b.y - (dy / len) * (nodeR + 4);
      const mx = (x1 + x2) / 2 - (dy / len) * 9;
      const my = (y1 + y2) / 2 + (dx / len) * 9;
      const w = distances[seq[k]][seq[k + 1]];
      activeEdges.push(`
        <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"
              stroke="${routeColor}" stroke-width="2.2" marker-end="url(#arrow)" />
        <text x="${mx.toFixed(1)}" y="${my.toFixed(1)}" font-size="9" font-weight="600" fill="#1E293B"
              text-anchor="middle" paint-order="stroke" stroke="#FFFFFF" stroke-width="3">${fmtDistance(w)}</text>`);
    }
  }

  const nodes = labels.map((lbl, i) => `
    <g>
      <circle cx="${coords[i].x.toFixed(1)}" cy="${coords[i].y.toFixed(1)}" r="${nodeR}"
              fill="${i === 0 ? '#16A34A' : '#2563EB'}" stroke="#FFFFFF" stroke-width="2" />
      <text x="${coords[i].x.toFixed(1)}" y="${(coords[i].y + 4).toFixed(1)}" font-size="11" font-weight="700"
            fill="#FFFFFF" text-anchor="middle">${lbl}</text>
    </g>`).join('');

  return `
    <svg class="graph" viewBox="0 0 340 260" role="img" aria-label="Diagram Directed Weighted Graph">
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="${routeColor}" />
        </marker>
      </defs>
      ${bgEdges.join('')}
      ${activeEdges.join('')}
      ${nodes}
    </svg>`;
}

/** FR-16: Render tab Algoritma & Matriks (Distance Matrix + sorotan asimetri + Directed Graph + kompleksitas). */
export function renderAlgoPanel(state) {
  const el = $('tab-algo');
  if (!state.matrix) {
    el.innerHTML = '<p class="muted">Hitung rute atau bandingkan terlebih dahulu untuk melihat Distance Matrix dan graf.</p>';
    return;
  }

  const { labels, distances } = state.matrix;
  const k = labels.length;
  let asymPairs = 0;
  for (let i = 0; i < k; i += 1) {
    for (let j = i + 1; j < k; j += 1) {
      const a = distances[i][j];
      const b = distances[j][i];
      if ((a == null) !== (b == null) || (a != null && b != null && Math.abs(a - b) > 0.05)) {
        asymPairs += 1;
      }
    }
  }

  const head = `<tr><th>Dari \\ Ke</th>${labels.map((l) => `<th>${l}</th>`).join('')}</tr>`;
  const body = labels.map((rowLbl, i) => {
    const cells = distances[i].map((d, j) => {
      if (i === j) return '<td class="diag">0</td>';
      if (d == null) return '<td class="na" title="Tidak terjangkau">∞</td>';
      const rev = distances[j][i];
      const asym = rev == null || Math.abs(d - rev) > 0.05;
      const tip = asym
        ? `${rowLbl}→${labels[j]}: ${fmtDistance(d)} ≠ ${labels[j]}→${rowLbl}: ${rev == null ? '∞' : fmtDistance(rev)}`
        : `${rowLbl}→${labels[j]}: ${fmtDistance(d)}`;
      return `<td class="${asym ? 'asym' : ''}" title="${tip}">${fmtDistance(d)}</td>`;
    }).join('');
    return `<tr><th>${rowLbl}</th>${cells}</tr>`;
  }).join('');

  el.innerHTML = `
    ${staleBannerHtml(state)}
    <h3>Distance Matrix (${k} × ${k})</h3>
    <div class="matrix-wrap">
      <table class="matrix">
        <thead>${head}</thead>
        <tbody>${body}</tbody>
      </table>
    </div>
    <p class="small-note">
      <span class="legend-asym"></span> Pasangan asimetris (A → B ≠ B → A): <strong>${asymPairs}</strong> pasangan
      (dipengaruhi jalan satu arah/putar balik).
    </p>
    <h3>Directed Weighted Graph</h3>
    ${buildGraphSvg(state)}
    <p class="small-note">Panah tebal menampilkan urutan kunjungan metode aktif; garis tipis menunjukkan konektivitas graf.</p>
    <h3>Kompleksitas Algoritma (n = jumlah tujuan)</h3>
    <table>
      <thead><tr><th>Algoritma</th><th>Waktu</th><th>Memori</th></tr></thead>
      <tbody>
        <tr><td>Sesuai Urutan</td><td>O(n)</td><td>O(n)</td></tr>
        <tr><td>Greedy Nearest Neighbor</td><td>O(n²)</td><td>O(n²)</td></tr>
        <tr><td>Optimal — Brute Force (n ≤ 8)</td><td>O(n! · n)</td><td>O(n)</td></tr>
        <tr><td>Optimal — Held-Karp DP (n = 9–10)</td><td>O(n² · 2ⁿ)</td><td>O(n · 2ⁿ)</td></tr>
      </tbody>
    </table>`;
}
