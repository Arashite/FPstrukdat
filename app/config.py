"""Konfigurasi aplikasi dibaca dari file .env (atau environment variable)."""

import os

from dotenv import load_dotenv

load_dotenv()

# URL server OSRM hanya berasal dari konfigurasi backend, TIDAK PERNAH dari input pengguna.
OSRM_BASE_URL: str = os.getenv("OSRM_BASE_URL", "https://router.project-osrm.org").rstrip("/")
OSRM_PROFILE: str = os.getenv("OSRM_PROFILE", "driving")
OSRM_TIMEOUT_S: float = float(os.getenv("OSRM_TIMEOUT_S", "8"))
