// api.js — Pembungkus fetch ke backend FastAPI.

/** Ubah titik di state menjadi body request API. */
function payload(state) {
  return {
    start: { lat: state.start.lat, lng: state.start.lng },
    destinations: state.destinations.map((d) => ({ id: d.id, label: d.label, lat: d.lat, lng: d.lng })),
  };
}

async function post(url, body) {
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('Tidak dapat terhubung ke server MultiRoute. Pastikan server berjalan.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // 422 dari Pydantic berupa list; dari OSRM/algoritma berupa string.
    const detail = Array.isArray(data.detail)
      ? `Input tidak valid: ${data.detail.map((e) => e.msg).join('; ')}`
      : data.detail || `Terjadi kesalahan (HTTP ${res.status}).`;
    throw new Error(detail);
  }
  return data;
}

export const fetchRoute = (state) => post('/api/route', { ...payload(state), mode: state.mode });
export const fetchCompare = (state) => post('/api/compare', payload(state));

/** FR-20: Cari lokasi via Nominatim hanya saat tombol Cari ditekan (bukan on-keypress). */
export async function searchLocation(query) {
  const q = query.trim();
  if (!q) throw new Error('Masukkan nama tempat atau alamat terlebih dahulu.');
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`;
  let res;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json' } });
  } catch {
    throw new Error('Pencarian lokasi gagal terhubung. Gunakan klik langsung pada peta.');
  }
  if (!res.ok) throw new Error('Layanan pencarian sedang sibuk. Gunakan klik langsung pada peta.');
  const items = await res.json();
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Lokasi tidak ditemukan. Coba kata kunci lain atau klik langsung pada peta.');
  }
  return items.map((x) => ({ name: x.display_name, lat: Number(x.lat), lng: Number(x.lon) }));
}

