// state.js — Satu sumber kebenaran (single source of truth) untuk seluruh data UI.
// DOM hanya menampilkan isi `state`, tidak pernah menyimpan data sendiri.

export const MAX_DESTINATIONS = 10;
export const MIN_GAP_M = 20; // FR-05: titik berjarak < 20 m ditolak
const LABELS = 'ABCDEFGHIJ';

/**
 * Status (state machine):
 * EMPTY → SELECTING_START → SELECTING_DESTINATION → READY → LOADING → SUCCESS
 * SUCCESS → STALE (input berubah) | SIMULATING (simulasi Greedy) ; LOADING → ERROR
 */
export const state = {
  status: 'EMPTY',
  start: null,          // { id: 'S', label: 'S', lat, lng }
  destinations: [],     // [{ id, label, lat, lng }] sesuai urutan input
  nextId: 1,            // penghitung ID stabil (tidak dipakai ulang)
  mode: 'ordered',
  notice: null,         // { type: 'error' | 'warning' | 'info', text }
  tab: 'route',         // tab aktif: 'route' | 'compare' | 'algo'
  result: null,         // hasil rute yang sedang tampil di peta (+ field `method`)
  compare: null,        // respons /api/compare
  matrix: null,         // { ids, labels, distances } dari respons terakhir
  snapped: [],          // [{ id, distance_m }] jarak geser titik ke jalan
  isStale: false,       // true jika titik berubah setelah hasil dihitung
  error: null,          // pesan error API (status ERROR)
  lastAction: null,     // 'route' | 'compare' untuk tombol Coba Lagi
  confirmReset: false,  // konfirmasi inline saat reset setelah ada hasil
  simStep: null,        // null jika tidak simulasi, atau 0..trace.length-1
};

/** Status dasar berdasarkan kelengkapan input. */
function baseStatus() {
  if (!state.start) return 'EMPTY';
  if (state.destinations.length === 0) return 'SELECTING_DESTINATION';
  return 'READY';
}

/** Dipanggil setiap kali titik berubah: hasil lama ditandai STALE. */
function onInputChanged() {
  state.error = null;
  state.confirmReset = false;
  state.simStep = null;
  const hasResult = Boolean(state.result || state.compare);
  if (hasResult) state.isStale = true;
  state.status = hasResult && baseStatus() === 'READY' ? 'STALE' : baseStatus();
}

/** Jarak (meter) antar dua titik HANYA untuk validasi duplikat di klien, bukan untuk rute. */
function gapMeters(a, b) {
  return L.latLng(a.lat, a.lng).distanceTo(L.latLng(b.lat, b.lng));
}

/** Cek apakah titik baru terlalu dekat dengan titik lain. Kembalikan pesan error atau null. */
function tooCloseMessage(point, ignoreId) {
  const others = [state.start, ...state.destinations].filter((p) => p && p.id !== ignoreId);
  const near = others.find((p) => gapMeters(p, point) < MIN_GAP_M);
  return near ? `Titik terlalu dekat (< ${MIN_GAP_M} m) dengan titik ${near.label}. Pilih lokasi lain.` : null;
}

export function beginSelectStart() {
  state.status = 'SELECTING_START';
  state.notice = null;
}

/** Proses klik peta sesuai status saat ini. */
export function handleMapClick(lat, lng) {
  if (state.status === 'LOADING' || state.status === 'SIMULATING') return;
  state.notice = null;
  if (state.status === 'EMPTY' || state.status === 'SELECTING_START') return setStart(lat, lng);
  return addDestination(lat, lng);
}

function setStart(lat, lng) {
  const point = { id: 'S', label: 'S', lat, lng };
  const err = tooCloseMessage(point, 'S');
  if (err) { state.notice = { type: 'warning', text: err }; return; }
  state.start = point;
  onInputChanged();
}

function addDestination(lat, lng) {
  if (state.destinations.length >= MAX_DESTINATIONS) {
    state.notice = { type: 'warning', text: `Maksimal ${MAX_DESTINATIONS} tujuan. Hapus salah satu tujuan untuk menambah yang baru.` };
    return;
  }
  const label = [...LABELS].find((c) => !state.destinations.some((d) => d.label === c));
  const point = { id: `d${state.nextId}`, label, lat, lng };
  const err = tooCloseMessage(point, null);
  if (err) { state.notice = { type: 'warning', text: err }; return; }
  state.nextId += 1;
  state.destinations.push(point);
  onInputChanged();
}

export function removeDestination(id) {
  state.destinations = state.destinations.filter((d) => d.id !== id);
  state.notice = null;
  onInputChanged();
}

/** Geser tujuan naik (dir = -1) atau turun (dir = +1) di urutan input. */
export function moveDestination(id, dir) {
  const i = state.destinations.findIndex((d) => d.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= state.destinations.length) return;
  const list = state.destinations;
  [list[i], list[j]] = [list[j], list[i]];
  state.notice = null;
  onInputChanged();
}

export function setMode(mode) {
  state.mode = mode;
  state.confirmReset = false;
}

export function setTab(tab) {
  state.tab = tab;
}

export function requestReset() {
  if (state.result || state.compare) {
    state.confirmReset = true;
    return false;
  }
  reset();
  return true;
}

export function cancelReset() {
  state.confirmReset = false;
}

export function reset() {
  state.status = 'EMPTY';
  state.start = null;
  state.destinations = [];
  state.nextId = 1;
  state.notice = null;
  state.result = null;
  state.compare = null;
  state.matrix = null;
  state.snapped = [];
  state.isStale = false;
  state.error = null;
  state.lastAction = null;
  state.confirmReset = false;
  state.simStep = null;
}

export function startLoading(action) {
  state.status = 'LOADING';
  state.lastAction = action;
  state.notice = null;
  state.error = null;
  state.confirmReset = false;
  state.simStep = null;
}

/** Simpan hasil /api/route. */
export function setRouteResult(data) {
  state.result = { ...data, method: data.mode };
  state.compare = null;
  applyCommon(data, 'route');
}

/** Simpan hasil /api/compare; peta menampilkan rute Greedy lebih dulu. */
export function setCompareResult(data) {
  state.compare = data;
  state.result = { ...data.greedy, method: 'greedy' };
  applyCommon(data, 'compare');
}

function applyCommon(data, tab) {
  state.matrix = data.matrix;
  state.snapped = data.snapped;
  state.isStale = false;
  state.status = 'SUCCESS';
  state.tab = tab;
}

/** Tampilkan salah satu rute hasil perbandingan di peta. */
export function showCompareMethod(method) {
  state.simStep = null;
  if (!state.isStale) state.status = 'SUCCESS';
  state.result = { ...state.compare[method], method };
}

/** Ambil trace Greedy dari hasil rute atau hasil perbandingan yang masih berlaku. */
export function greedyTrace() {
  if (state.isStale) return null;
  if (state.result?.trace) return state.result.trace;
  return state.compare?.greedy?.trace ?? null;
}

export function setNotice(type, text) {
  state.notice = text ? { type, text } : null;
}

export function startSimulation() {
  const trace = greedyTrace();
  if (!trace || trace.length === 0) return;
  // Pastikan polyline di peta menampilkan rute Greedy saat simulasi berjalan.
  if (state.compare && state.result?.method !== 'greedy') {
    state.result = { ...state.compare.greedy, method: 'greedy' };
  }
  state.simStep = 0;
  state.status = 'SIMULATING';
  state.tab = 'route';
}

export function stepSimulation(delta) {
  const trace = greedyTrace();
  if (!trace || state.simStep == null) return;
  state.simStep = Math.max(0, Math.min(trace.length - 1, state.simStep + delta));
}

export function stopSimulation() {
  state.simStep = null;
  state.status = state.isStale ? 'STALE' : baseStatus();
  if (state.result && !state.isStale) state.status = 'SUCCESS';
}

export function setError(message) {
  state.error = message;
  state.status = 'ERROR';
}

/** Label titik (S, A, B, ...) dari ID, berdasarkan matriks hasil terakhir. */
export function labelOf(id) {
  const i = state.matrix ? state.matrix.ids.indexOf(id) : -1;
  return i >= 0 ? state.matrix.labels[i] : id;
}

export function canCalculate() {
  return Boolean(state.start) && state.destinations.length > 0 && state.status !== 'LOADING' && state.status !== 'SIMULATING';
}
