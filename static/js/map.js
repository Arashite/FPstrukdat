// map.js — Leaflet full-screen ala Google Maps: marker, garis berwarna per ruas,
// label jarak langsung di peta, dan animasi titik kurir otomatis seperti Contoh.gif.

import { labelOf } from './state.js';

const ITS_CENTER = [-7.2819, 112.7951]; // Kampus ITS Sukolilo [lat, lng]

// Palet warna per ruas (dipakai bersama oleh peta dan daftar ruas di sidebar, mirip Contoh.gif).
export const LEG_COLORS = [
  '#2563EB', // biru
  '#DB2777', // pink
  '#16A34A', // hijau
  '#EA580C', // oranye
  '#7C3AED', // ungu
  '#0D9488', // teal
  '#DC2626', // merah
  '#4F46E5', // indigo
  '#CA8A04', // kuning tua
  '#0284C7', // biru muda
];

let map;
const routeLayer = L.layerGroup();
const labelLayer = L.layerGroup();
const markerLayer = L.layerGroup();
const courierLayer = L.layerGroup();

// State internal animasi titik kurir ala Contoh.gif (otomatis berjalan saat rute tampil).
const courier = {
  pts: [],
  segLens: [],
  totalLen: 0,
  dist: 0,
  pauseLeft: 0,
  lastTs: null,
  rafId: null,
  marker: null,
  routeKey: '',
};

/**
 * KONVERSI KOORDINAT (satu-satunya di frontend):
 * GeoJSON/OSRM memakai [lng, lat], sedangkan Leaflet memakai [lat, lng].
 */
function geojsonToLatLngs(coordinates) {
  return coordinates.map(([lng, lat]) => [lat, lng]);
}

function fmtShortDist(m) {
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`;
}

/** Buat peta full-screen + kontrol zoom di kanan bawah (ala Google Maps). */
export function initMap(onClick) {
  map = L.map('map', { zoomControl: false }).setView(ITS_CENTER, 16);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors',
  }).addTo(map);

  routeLayer.addTo(map);
  labelLayer.addTo(map);
  markerLayer.addTo(map);
  courierLayer.addTo(map);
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

/** Gambar ulang marker Start (S) dan tujuan bernomor sesuai urutan kunjungan aktual. */
export function renderMarkers(state) {
  markerLayer.clearLayers();
  if (state.start) {
    L.marker([state.start.lat, state.start.lng], {
      icon: pinIcon('S', 'start'),
      title: 'Titik awal (S)',
      zIndexOffset: 200,
    }).addTo(markerLayer);
  }
  const visitOrder = state.result && !state.isStale ? state.result.visit_order : null;
  state.destinations.forEach((d, i) => {
    const number = visitOrder ? visitOrder.indexOf(d.id) + 1 : i + 1;
    L.marker([d.lat, d.lng], {
      icon: pinIcon(number),
      title: `Tujuan ${d.label}`,
      zIndexOffset: 150,
    }).addTo(markerLayer);
  });
}

/** Hitung titik tengah (berdasarkan panjang garis) untuk menaruh label jarak di tengah ruas. */
function midpointAlong(latLngs) {
  if (latLngs.length === 0) return null;
  if (latLngs.length === 1) return latLngs[0];
  let total = 0;
  const lens = [];
  for (let i = 1; i < latLngs.length; i += 1) {
    const d = Math.hypot(latLngs[i][0] - latLngs[i - 1][0], latLngs[i][1] - latLngs[i - 1][1]);
    lens.push(d);
    total += d;
  }
  const half = total / 2;
  let acc = 0;
  for (let i = 0; i < lens.length; i += 1) {
    if (acc + lens[i] >= half && lens[i] > 0) {
      const t = (half - acc) / lens[i];
      return [
        latLngs[i][0] + (latLngs[i + 1][0] - latLngs[i][0]) * t,
        latLngs[i][1] + (latLngs[i + 1][1] - latLngs[i][1]) * t,
      ];
    }
    acc += lens[i];
  }
  return latLngs[Math.floor(latLngs.length / 2)];
}

/** Gambar polyline berwarna per ruas + label jarak di peta + jalankan animasi kurir ala Contoh.gif. */
export function renderRoute(state) {
  routeLayer.clearLayers();
  labelLayer.clearLayers();

  if (!state.result) {
    stopCourier();
    courier.routeKey = '';
    return;
  }

  const fullLatLngs = geojsonToLatLngs(state.result.geometry.coordinates);

  if (state.isStale) {
    L.polyline(fullLatLngs, { color: '#94A3B8', weight: 4, dashArray: '6 8' }).addTo(routeLayer);
    stopCourier();
    courier.routeKey = '';
    return;
  }

  // Gambar tiap ruas dengan warna berbeda + label jarak di tengah ruas (seperti Contoh.gif).
  const hasPerLegCoords = state.result.legs.every((leg) => leg.coordinates && leg.coordinates.length >= 2);
  if (hasPerLegCoords) {
    state.result.legs.forEach((leg, i) => {
      const pts = geojsonToLatLngs(leg.coordinates);
      const color = LEG_COLORS[i % LEG_COLORS.length];
      L.polyline(pts, { color: '#FFFFFF', weight: 8, opacity: 0.9, lineCap: 'round' }).addTo(routeLayer);
      L.polyline(pts, { color, weight: 5, opacity: 0.92, lineCap: 'round' }).addTo(routeLayer);

      const mid = midpointAlong(pts);
      if (mid) {
        const tag = `${fmtShortDist(leg.distance_m)}`;
        const tip = `${labelOf(leg.from_id)} → ${labelOf(leg.to_id)}: ${tag}`;
        const icon = L.divIcon({
          className: '',
          html: `<span class="dist-tag" title="${tip}">${tag}</span>`,
          iconSize: [0, 0],
        });
        L.marker(mid, { icon, interactive: false, zIndexOffset: 50 }).addTo(labelLayer);
      }
    });
  } else {
    L.polyline(fullLatLngs, { color: '#FFFFFF', weight: 8, opacity: 0.9 }).addTo(routeLayer);
    L.polyline(fullLatLngs, { color: LEG_COLORS[0], weight: 5, opacity: 0.92 }).addTo(routeLayer);
  }

  const key = `${state.result.method}:${state.result.profile}:${state.result.total_distance_m}:${state.result.visit_order.join(',')}`;
  if (key !== courier.routeKey) {
    courier.routeKey = key;
    startCourier(fullLatLngs);
  }
}

/** Atur viewport agar seluruh marker & polyline terlihat rapi (memperhitungkan panel kiri). */
export function fitAll() {
  const bounds = L.featureGroup([...markerLayer.getLayers(), ...routeLayer.getLayers()]).getBounds();
  if (!bounds.isValid()) return;
  const shell = document.getElementById('panel-shell');
  const panelOpen = window.innerWidth > 720 && shell && !shell.classList.contains('collapsed');
  map.fitBounds(bounds, {
    paddingTopLeft: [panelOpen ? 405 : 40, 40],
    paddingBottomRight: [56, 40],
  });
}

export function panToLocation(lat, lng) {
  map.setView([lat, lng], 16);
}

// --- Animasi Titik Kurir Otomatis (ala Contoh.gif) ---

function stopCourier() {
  if (courier.rafId != null) cancelAnimationFrame(courier.rafId);
  courier.rafId = null;
  courier.lastTs = null;
  courier.marker = null;
  courierLayer.clearLayers();
}

function posAt(dist) {
  let acc = 0;
  for (let i = 0; i < courier.segLens.length; i += 1) {
    const seg = courier.segLens[i];
    if (acc + seg >= dist && seg > 0) {
      const t = (dist - acc) / seg;
      const [aLat, aLng] = courier.pts[i];
      const [bLat, bLng] = courier.pts[i + 1];
      return [aLat + (bLat - aLat) * t, aLng + (bLng - aLng) * t];
    }
    acc += seg;
  }
  return courier.pts[courier.pts.length - 1];
}

function tickCourier(ts) {
  if (courier.lastTs != null) {
    const dt = Math.min((ts - courier.lastTs) / 1000, 0.1);
    if (courier.pauseLeft > 0) {
      courier.pauseLeft -= dt;
      if (courier.pauseLeft <= 0) courier.dist = 0;
    } else {
      // Menyelesaikan seluruh rute ~8 detik lalu jeda 1 detik sebelum mengulang halus.
      courier.dist += (courier.totalLen / 8) * dt;
      if (courier.dist >= courier.totalLen) {
        courier.dist = courier.totalLen;
        courier.pauseLeft = 1.0;
      }
    }
    courier.marker?.setLatLng(posAt(courier.dist));
  }
  courier.lastTs = ts;
  courier.rafId = requestAnimationFrame(tickCourier);
}

function startCourier(latLngs) {
  stopCourier();
  if (latLngs.length < 2) return;
  courier.pts = latLngs;
  courier.segLens = [];
  courier.totalLen = 0;
  for (let i = 1; i < latLngs.length; i += 1) {
    const len = Math.hypot(latLngs[i][0] - latLngs[i - 1][0], latLngs[i][1] - latLngs[i - 1][1]);
    courier.segLens.push(len);
    courier.totalLen += len;
  }
  if (courier.totalLen <= 0) return;

  courier.dist = 0;
  courier.pauseLeft = 0;
  const icon = L.divIcon({
    className: '',
    html: '<div class="courier-dot"></div>',
    iconSize: [14, 14],
    iconAnchor: [7, 7],
  });
  courier.marker = L.marker(latLngs[0], { icon, interactive: false, zIndexOffset: 900 }).addTo(courierLayer);
  courier.rafId = requestAnimationFrame(tickCourier);
}
