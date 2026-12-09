"""Klien OSRM: Table API (matriks jarak) dan Route API (geometri per ruas + jarak/durasi).

Mendukung profil jalur kampus: 'bike' (motor/sepeda) dan 'foot' (pejalan kaki).
Tidak ada fallback Haversine/garis lurus: jika OSRM gagal, fungsi melempar OSRMError.
"""

import httpx

from app import config

LatLng = tuple[float, float]  # (lat, lng) — format yang dipakai di seluruh backend & Leaflet

_cache: dict[tuple, dict] = {}
_CACHE_MAX = 256


class OSRMError(Exception):
    """Kegagalan dari OSRM (error jaringan, respons tidak OK, rate limit)."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code  # 502 = respons buruk, 504 = timeout


def to_osrm_coords(points: list[LatLng]) -> str:
    """KONVERSI KOORDINAT (satu-satunya di backend):
    Leaflet/aplikasi memakai [lat, lng], sedangkan OSRM memakai urutan lng,lat.
    Contoh: (-7.2819, 112.7951) → "112.795100,-7.281900".
    """
    return ";".join(f"{lng:.6f},{lat:.6f}" for lat, lng in points)


def _request(service: str, points: list[LatLng], params: dict, profile: str) -> dict:
    """Kirim GET ke OSRM dengan cache in-memory, timeout, dan 1× retry jaringan."""
    key = (profile, service, tuple(points), tuple(sorted(params.items())))
    if key in _cache:
        return _cache[key]

    base_url = config.OSRM_URLS[profile]
    url = f"{base_url}/{service}/v1/{profile}/{to_osrm_coords(points)}"
    headers = {"User-Agent": config.OSRM_USER_AGENT}
    response = None
    for attempt in range(2):  # percobaan awal + 1× retry
        try:
            response = httpx.get(url, params=params, headers=headers, timeout=config.OSRM_TIMEOUT_S)
            break
        except httpx.TimeoutException:
            if attempt == 1:
                raise OSRMError("Server OSRM tidak merespons (timeout). Coba lagi.", 504)
        except httpx.TransportError:
            if attempt == 1:
                raise OSRMError("Tidak dapat terhubung ke server OSRM. Periksa koneksi lalu coba lagi.")

    if response.status_code == 429:
        raise OSRMError("Server OSRM membatasi jumlah permintaan (rate limit). Tunggu sebentar lalu coba lagi.")
    try:
        data = response.json()
    except ValueError:
        raise OSRMError(f"Respons OSRM tidak valid (HTTP {response.status_code}).")
    if data.get("code") != "Ok":
        raise OSRMError(f"OSRM gagal menghitung: {data.get('code')} — {data.get('message', '')}".strip(" —"))

    if len(_cache) >= _CACHE_MAX:
        _cache.clear()
    _cache[key] = data
    return data


def _extract_leg_coords(leg: dict) -> list[list[float]]:
    """Gabungkan koordinat GeoJSON [lng, lat] dari seluruh step dalam satu ruas (leg)."""
    coords: list[list[float]] = []
    for step in leg.get("steps") or []:
        step_coords = (step.get("geometry") or {}).get("coordinates") or []
        for pt in step_coords:
            if not coords or coords[-1] != pt:
                coords.append(pt)
    return coords


def get_table(points: list[LatLng], profile: str = "bike") -> dict:
    """Matriks jarak jalan (meter) untuk semua pasangan titik dalam 1 request.

    Indeks 0 = titik awal, 1..n = tujuan. Nilai null dari OSRM menjadi None (tak terjangkau),
    TIDAK PERNAH dianggap 0.
    """
    data = _request("table", points, {"annotations": "distance"}, profile)
    distances = [[None if d is None else float(d) for d in row] for row in data["distances"]]
    snapped_m = [float(wp.get("distance") or 0.0) for wp in data["sources"]]
    return {"distances": distances, "snapped_m": snapped_m}


def get_route(points: list[LatLng], profile: str = "bike") -> dict:
    """Rute jalan untuk titik-titik sesuai urutan kunjungan.

    Menyertakan koordinat per ruas (`coordinates` dalam format GeoJSON [lng, lat])
    agar peta dapat mewarnai setiap ruas dan menaruh label jarak di tengah ruas.
    """
    data = _request("route", points, {"overview": "full", "geometries": "geojson", "steps": "true"}, profile)
    route = data["routes"][0]
    legs = [
        {
            "distance_m": float(leg["distance"]),
            "duration_s": float(leg["duration"]),
            "coordinates": _extract_leg_coords(leg),
        }
        for leg in route["legs"]
    ]
    return {"geometry": route["geometry"], "legs": legs}
