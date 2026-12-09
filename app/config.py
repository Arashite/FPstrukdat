"""Konfigurasi aplikasi dibaca dari file .env (atau environment variable)."""

import os

from dotenv import load_dotenv

load_dotenv()

# URL server OSRM hanya berasal dari konfigurasi backend, TIDAK PERNAH dari input pengguna.
OSRM_URLS: dict[str, str] = {
    "bike": os.getenv("OSRM_BIKE_URL", "https://routing.openstreetmap.de/routed-bike").rstrip("/"),
    "foot": os.getenv("OSRM_FOOT_URL", "https://routing.openstreetmap.de/routed-foot").rstrip("/"),
}
OSRM_DEFAULT_PROFILE: str = os.getenv("OSRM_DEFAULT_PROFILE", "bike")
OSRM_TIMEOUT_S: float = float(os.getenv("OSRM_TIMEOUT_S", "8"))
OSRM_USER_AGENT: str = "MultiRoute-AcademicApp/1.0"
