"""Klien OSRM: Table API (matriks jarak) & Route API (jalur per ruas).

Profil jalur kampus: 'bike' (motor/sepeda) dan 'foot' (pejalan kaki).
Tanpa fallback garis lurus: jika OSRM gagal, dilempar OSRMError apa adanya.
"""

import os

import httpx
from dotenv import load_dotenv

load_dotenv()

# URL OSRM hanya dari konfigurasi backend (.env), TIDAK PERNAH dari input pengguna.
OSRM_URLS = {
    "bike": os.getenv("OSRM_BIKE_URL", "https://routing.openstreetmap.de/routed-bike"),
    "foot": os.getenv("OSRM_FOOT_URL", "https://routing.openstreetmap.de/routed-foot"),
}
TIMEOUT_S = float(os.getenv("OSRM_TIMEOUT_S", "8"))

LatLng = tuple[float, float]  # (lat, lng)
_cache: dict[tuple, dict] = {}


class OSRMError(Exception):
    """Kegagalan OSRM. status_code: 502 = respons buruk, 504 = timeout."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.message, self.status_code = message, status_code


def to_osrm_coords(points: list[LatLng]) -> str:
    """KONVERSI KOORDINAT (satu-satunya di backend):
    aplikasi memakai (lat, lng), sedangkan OSRM memakai "lng,lat".
    """
    return ";".join(f"{lng:.6f},{lat:.6f}" for lat, lng in points)


def _request(service: str, points: list[LatLng], profile: str, params: dict) -> dict:
    """GET ke OSRM dengan cache in-memory, timeout, dan 1× retry jika jaringan gagal."""
    key = (service, profile, tuple(points))
    if key in _cache:
        return _cache[key]

    url = f"{OSRM_URLS[profile].rstrip('/')}/{service}/v1/{profile}/{to_osrm_coords(points)}"
    for attempt in range(2):
        try:
            res = httpx.get(url, params=params, timeout=TIMEOUT_S, headers={"User-Agent": "MultiRoute/1.0"})
            break
        except httpx.TimeoutException:
            if attempt:
                raise OSRMError("Server OSRM tidak merespons (timeout). Coba lagi.", 504)
        except httpx.TransportError:
            if attempt:
                raise OSRMError("Tidak dapat terhubung ke server OSRM. Periksa koneksi lalu coba lagi.")

    if res.status_code == 429:
        raise OSRMError("Server OSRM sedang sibuk (rate limit). Tunggu sebentar lalu coba lagi.")
    try:
        data = res.json()
    except ValueError:
        raise OSRMError(f"Respons OSRM tidak valid (HTTP {res.status_code}).")
    if data.get("code") != "Ok":
        raise OSRMError(f"OSRM gagal menghitung: {data.get('code')} {data.get('message', '')}".strip())

    if len(_cache) > 256:
        _cache.clear()
    _cache[key] = data
    return data


def get_table(points: list[LatLng], profile: str) -> dict:
    """Matriks jarak (meter) semua pasangan titik dalam 1 request.

    null dari OSRM tetap None (tak terjangkau), TIDAK PERNAH dianggap 0.
    snapped_m = jarak geser tiap titik ke jalan terdekat.
    """
    data = _request("table", points, profile, {"annotations": "distance"})
    return {"distances": data["distances"], "snapped_m": [wp["distance"] for wp in data["sources"]]}


def get_route(points: list[LatLng], profile: str) -> list[dict]:
    """Rute sesuai urutan titik. Tiap ruas: jarak, durasi, dan koordinat GeoJSON [lng, lat]."""
    data = _request("route", points, profile, {"overview": "false", "geometries": "geojson", "steps": "true"})
    legs = []
    for leg in data["routes"][0]["legs"]:
        coords = [pt for step in leg["steps"] for pt in step["geometry"]["coordinates"]]
        legs.append({"distance_m": leg["distance"], "duration_s": leg["duration"], "coordinates": coords})
    return legs
