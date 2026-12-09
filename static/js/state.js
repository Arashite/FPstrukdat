// state.js — Satu sumber kebenaran (single source of truth) untuk seluruh data UI.
// DOM hanya menampilkan isi `state`, tidak pernah menyimpan data sendiri.

export const MAX_DESTINATIONS = 10;
export const MIN_GAP_M = 20; // FR-05: titik berjarak < 20 m ditolak
const LABELS = 'ABCDEFGHIJ';

/**
 * Status (state machine):
 * EMPTY → SELECTING_START → SELECTING_DESTINATION → READY → LOADING → SUCCESS
 * SUCCESS → STALE (input berubah) ; LOADING → ERROR
 */
export const state = {
  status: 'EMPTY',
  profile: 'bike',      // 'bike' (Motor/Sepeda) | 'foot' (Pejalan Kaki)
  start: null,          // { id: 'S', label: 'S', lat, lng }
  destinations: [],     // [{ id, label, lat, lng }] sesuai urutan input
  nextId: 1,            // penghitung ID stabil (tidak dipakai ulang)
  notice: null,         // { type: 'error' | 'warning' | 'info', text }
  result: null,         // hasil rute yang sedang tampil di peta (+ field `method`)
  compare: null,        // respons /api/compare
  matrix: null,         // { ids, labels, distances } dari respons terakhir
  snapped: [],          // [{ id, distance_m }] jarak geser titik ke jalan
  isStale: false,       // true jika titik/moda berubah setelah hasil dihitung
  error: null,          // pesan error API (status ERROR)
  lastAction: null,     // 'ordered' | 'greedy' | 'compare' untuk tombol Coba Lagi
  confirmReset: false,  // konfirmasi inline saat reset setelah ada hasil
};

function baseStatus() {
  if (!state.start) return 'EMPTY';
  if (state.destinations.length === 0) return 'SELECTING_DESTINATION';
  return 'READY';
}

function onInputChanged() {
  state.error = null;
  state.confirmReset = false;
  const hasResult = Boolean(state.result || state.compare);
  if (hasResult) state.isStale = true;
  state.status = hasResult && baseStatus() === 'READY' ? 'STALE' : baseStatus();
}

/** Jarak (meter) antar dua titik HANYA untuk validasi duplikat di klien, bukan untuk rute. */
function gapMeters(a, b) {
  return L.latLng(a.lat, a.lng).distanceTo(L.latLng(b.lat, b.lng));
}

function tooCloseMessage(point, ignoreId) {
  const others = [state.start, ...state.destinations].filter((p) => p && p.id !== ignoreId);
  const near = others.find((p) => gapMeters(p, point) < MIN_GAP_M);
  return near ? `Titik terlalu dekat (< ${MIN_GAP_M} m) dengan titik ${near.label}. Pilih lokasi lain.` : null;
}

export function setProfile(profile) {
  if (state.profile === profile) return false;
  state.profile = profile;
  if (state.result || state.compare) onInputChanged();
  return true;
}

export function beginSelectStart() {
  if (state.status === 'LOADING') return;
  state.status = 'SELECTING_START';
  state.notice = null;
}

export function handleMapClick(lat, lng) {
  if (state.status === 'LOADING') return;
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
    state.notice = { type: 'warning', text: `Maksimal ${MAX_DESTINATIONS} tujuan. Hapus salah satu untuk menambah.` };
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

export function moveDestination(id, dir) {
  const i = state.destinations.findIndex((d) => d.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= state.destinations.length) return;
  const list = state.destinations;
  [list[i], list[j]] = [list[j], list[i]];
  state.notice = null;
  onInputChanged();
}

export function setNotice(type, text) {
  state.notice = text ? { type, text } : null;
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
}

export function startLoading(action) {
  state.status = 'LOADING';
  state.lastAction = action;
  state.notice = null;
  state.error = null;
  state.confirmReset = false;
}

export function setRouteResult(data) {
  state.result = { ...data, method: data.mode };
  state.compare = null;
  applyCommon(data);
}

export function setCompareResult(data) {
  state.compare = data;
  state.result = { ...data.greedy, method: 'greedy' };
  applyCommon(data);
}

function applyCommon(data) {
  state.matrix = data.matrix;
  state.snapped = data.snapped;
  state.isStale = false;
  state.status = 'SUCCESS';
}

export function showCompareMethod(method) {
  state.result = { ...state.compare[method], method };
}

export function setError(message) {
  state.error = message;
  state.status = 'ERROR';
}

export function labelOf(id) {
  const i = state.matrix ? state.matrix.ids.indexOf(id) : -1;
  return i >= 0 ? state.matrix.labels[i] : id;
}

export function canCalculate() {
  return Boolean(state.start) && state.destinations.length > 0 && state.status !== 'LOADING';
}
