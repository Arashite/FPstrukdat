// map.js — Semua urusan Leaflet: peta, marker, polyline, sorotan simulasi, dan animasi kendaraan.

import { greedyTrace } from './state.js';

const ITS_CENTER = [-7.2819, 112.7951]; // Kampus ITS Sukolilo [lat, lng]

let map;
const markerLayer = L.layerGroup();
const routeLayer = L.layerGroup();
const simLayer = L.layerGroup();
const animLayer = L.layerGroup();
const ROUTE_COLORS = { ordered: '#1D4ED8', greedy: '#1D4ED8', optimal: '#7C3AED' };

// State internal animasi kendaraan (simulasi visual, bukan GPS real-time).
const anim = {
  pts: [],        // daftar [lat, lng] sepanjang polyline
  segLens: [],    // panjang tiap segmen untuk gerak konstan
  totalLen: 0,
  dist: 0,        // jarak tempuh animasi saat ini
  speed: 1,       // pengali kecepatan: 1, 2, 4
  playing: false,
  rafId: null,
  lastTs: null,
  marker: null,
  routeKey: '',
  onChange: null,
};

/**
 * KONVERSI KOORDINAT (satu-satunya di frontend):
 * GeoJSON/OSRM memakai [lng, lat], sedangkan Leaflet memakai [lat, lng].
 */
function geojsonToLatLngs(coordinates) {
  return coordinates.map(([lng, lat]) => [lat, lng]);
}

/** Buat peta Leaflet + tile OpenStreetMap, panggil onClick(lat, lng) saat peta diklik. */
export function initMap(onClick, onAnimChange) {
  anim.onChange = onAnimChange;
  map = L.map('map').setView(ITS_CENTER, 16);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors',
  }).addTo(map);
  routeLayer.addTo(map);
  simLayer.addTo(map);
  markerLayer.addTo(map);
  animLayer.addTo(map);
  map.on('click', (e) => onClick(e.latlng.lat, e.latlng.lng));
}

function pinIcon(text, extraClass = '') {
  return L.divIcon({
    className: '',
    html: `<div class="pin ${extraClass}">${text}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function pointById(state, id) {
  if (id === 'S') return state.start;
  return state.destinations.find((d) => d.id === id) ?? null;
}

/**
 * Gambar ulang semua marker.
 * Nomor tujuan = urutan kunjungan aktual jika ada hasil yang masih berlaku,
 * selain itu = urutan input. Saat simulasi Greedy, sorot posisi saat ini & kandidat terpilih.
 */
export function renderMarkers(state) {
  markerLayer.clearLayers();
  const step = state.status === 'SIMULATING' ? greedyTrace()?.[state.simStep] : null;

  if (state.start) {
    const cls = step?.current === 'S' ? 'start sim-current' : 'start';
    L.marker([state.start.lat, state.start.lng], { icon: pinIcon('S', cls), title: 'Titik awal (S)' }).addTo(markerLayer);
  }
  const visitOrder = state.result && !state.isStale ? state.result.visit_order : null;
  state.destinations.forEach((d, i) => {
    const number = visitOrder ? visitOrder.indexOf(d.id) + 1 : i + 1;
    let cls = '';
    if (step?.current === d.id) cls = 'sim-current';
    else if (step?.chosen === d.id) cls = 'sim-chosen';
    L.marker([d.lat, d.lng], { icon: pinIcon(number, cls), title: `Tujuan ${d.label}` }).addTo(markerLayer);
  });
}

/** Gambar polyline rute jalan dari geometri OSRM & garis kandidat simulasi bila aktif. */
export function renderRoute(state) {
  routeLayer.clearLayers();
  simLayer.clearLayers();

  if (!state.result) {
    anim.routeKey = '';
    resetAnimation(false);
    return;
  }

  const latLngs = geojsonToLatLngs(state.result.geometry.coordinates);
  const style = state.isStale
    ? { color: '#94A3B8', weight: 4, dashArray: '6 8' }
    : { color: ROUTE_COLORS[state.result.method], weight: 5, opacity: 0.85 };
  L.polyline(latLngs, style).addTo(routeLayer);

  const key = `${state.result.method}:${state.result.total_distance_m}:${state.isStale}`;
  if (key !== anim.routeKey) {
    anim.routeKey = key;
    prepareAnimation(state.isStale ? [] : latLngs);
  }

  // Gambar garis indikasi kandidat & pilihan saat simulasi langkah demi langkah.
  if (state.status === 'SIMULATING') {
    const step = greedyTrace()?.[state.simStep];
    const from = step ? pointById(state, step.current) : null;
    if (from) {
      step.candidates.forEach((c) => {
        const to = pointById(state, c.id);
        if (!to || c.distance_m == null) return;
        const isChosen = c.id === step.chosen;
        L.polyline([[from.lat, from.lng], [to.lat, to.lng]], {
          color: isChosen ? '#DC2626' : '#F59E0B',
          weight: isChosen ? 4 : 2,
          dashArray: isChosen ? null : '5 6',
          opacity: 0.85,
        }).addTo(simLayer);
      });
    }
  }
}

/** FR-01/FR-17: atur viewport agar seluruh marker & polyline terlihat. */
export function fitAll() {
  const bounds = L.featureGroup([...markerLayer.getLayers(), ...routeLayer.getLayers()]).getBounds();
  if (bounds.isValid()) map.fitBounds(bounds, { padding: [40, 40] });
}

export function panToLocation(lat, lng) {
  map.setView([lat, lng], 16);
}

// --- Animasi Kendaraan (FR-18: simulasi visual sepanjang polyline, bukan GPS real-time) ---

function prepareAnimation(latLngs) {
  pauseAnimation(false);
  animLayer.clearLayers();
  anim.pts = latLngs;
  anim.segLens = [];
  anim.totalLen = 0;
  anim.dist = 0;
  anim.marker = null;
  for (let i = 1; i < latLngs.length; i += 1) {
    const len = Math.hypot(latLngs[i][0] - latLngs[i - 1][0], latLngs[i][1] - latLngs[i - 1][1]);
    anim.segLens.push(len);
    anim.totalLen += len;
  }
}

function positionAtDistance(dist) {
  if (anim.pts.length === 0) return null;
  let acc = 0;
  for (let i = 0; i < anim.segLens.length; i += 1) {
    const seg = anim.segLens[i];
    if (acc + seg >= dist && seg > 0) {
      const t = (dist - acc) / seg;
      const [aLat, aLng] = anim.pts[i];
      const [bLat, bLng] = anim.pts[i + 1];
      return [aLat + (bLat - aLat) * t, aLng + (bLng - aLng) * t];
    }
    acc += seg;
  }
  return anim.pts[anim.pts.length - 1];
}

function showCarAt(pos) {
  if (!pos) return;
  if (!anim.marker) {
    const icon = L.divIcon({ className: '', html: '<div class="car" title="Simulasi kendaraan">🚗</div>', iconSize: [24, 24], iconAnchor: [12, 12] });
    anim.marker = L.marker(pos, { icon, zIndexOffset: 1000 }).addTo(animLayer);
  } else {
    anim.marker.setLatLng(pos);
  }
}

function tick(ts) {
  if (!anim.playing) return;
  if (anim.lastTs != null) {
    const dt = (ts - anim.lastTs) / 1000;
    // Tempuh seluruh rute ~12 detik pada kecepatan 1×
    anim.dist += (anim.totalLen / 12) * anim.speed * dt;
  }
  anim.lastTs = ts;
  if (anim.dist >= anim.totalLen) {
    anim.dist = anim.totalLen;
    showCarAt(positionAtDistance(anim.dist));
    pauseAnimation(true);
    return;
  }
  showCarAt(positionAtDistance(anim.dist));
  anim.rafId = requestAnimationFrame(tick);
}

export function playAnimation() {
  if (anim.totalLen <= 0) return;
  if (anim.dist >= anim.totalLen) anim.dist = 0;
  anim.playing = true;
  anim.lastTs = null;
  showCarAt(positionAtDistance(anim.dist));
  anim.rafId = requestAnimationFrame(tick);
  anim.onChange?.();
}

export function pauseAnimation(notify = true) {
  anim.playing = false;
  anim.lastTs = null;
  if (anim.rafId != null) cancelAnimationFrame(anim.rafId);
  anim.rafId = null;
  if (notify) anim.onChange?.();
}

export function resetAnimation(notify = true) {
  pauseAnimation(false);
  anim.dist = 0;
  animLayer.clearLayers();
  anim.marker = null;
  if (notify) anim.onChange?.();
}

export function setAnimSpeed(speed) {
  anim.speed = speed;
  anim.onChange?.();
}

export function getAnimState() {
  return {
    available: anim.totalLen > 0,
    playing: anim.playing,
    speed: anim.speed,
    progressPct: anim.totalLen > 0 ? Math.round((anim.dist / anim.totalLen) * 100) : 0,
  };
}
