"""MultiRoute: FastAPI yang melayani API rute + file statis frontend."""

from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from app import osrm_client
from app.algorithms import UnreachableDestinationError, greedy_route, optimal_route, ordered_route, route_distance

app = FastAPI(title="MultiRoute API")


# ---------- Validasi input (Pydantic) ----------
class Point(BaseModel):
    lat: float = Field(ge=-90, le=90, allow_inf_nan=False)
    lng: float = Field(ge=-180, le=180, allow_inf_nan=False)


class Destination(Point):
    id: str = Field(min_length=1, max_length=20)
    label: str = Field(min_length=1, max_length=20)


class CompareRequest(BaseModel):
    start: Point
    destinations: list[Destination] = Field(min_length=1, max_length=10)
    profile: Literal["bike", "foot"] = "bike"

    @field_validator("destinations")
    @classmethod
    def unique_ids(cls, dests: list[Destination]) -> list[Destination]:
        ids = [d.id for d in dests]
        if len(set(ids)) != len(ids) or "S" in ids:
            raise ValueError("ID tujuan harus unik dan bukan 'S'")
        return dests


class RouteRequest(CompareRequest):
    mode: Literal["ordered", "greedy"]


# ---------- Logika endpoint ----------
@app.exception_handler(osrm_client.OSRMError)
def osrm_error_handler(_: Request, exc: osrm_client.OSRMError) -> JSONResponse:
    """Error OSRM diteruskan jujur ke UI (502/504) — tanpa fallback garis lurus."""
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.message})


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "service": "MultiRoute API"}


def _plan(req: CompareRequest, modes: list[str]) -> dict:
    """Ambil matriks (Table API) → tentukan urutan tiap mode → ambil jalur (Route API).

    Matriks hanya dipakai MEMILIH urutan; jarak yang tampil selalu dari Route API
    sehingga angka di panel sama persis dengan garis di peta.
    """
    points = [(req.start.lat, req.start.lng)] + [(d.lat, d.lng) for d in req.destinations]
    ids = ["S"] + [d.id for d in req.destinations]
    labels = dict(zip(ids, ["S"] + [d.label for d in req.destinations]))
    table = osrm_client.get_table(points, req.profile)
    matrix = table["distances"]

    try:
        orders = {}
        for mode in modes:
            if mode == "ordered":
                orders[mode] = ordered_route(len(req.destinations))
                route_distance(matrix, orders[mode])  # pastikan semua ruas terjangkau
            elif mode == "greedy":
                orders[mode] = greedy_route(matrix)
            else:
                orders[mode] = optimal_route(matrix)[0]
    except UnreachableDestinationError as exc:
        targets = ", ".join(labels[ids[i]] for i in exc.to_indices)
        raise HTTPException(422, f"Tidak ada jalur dari {labels[ids[exc.from_index]]} ke {targets}. "
                                 "Rute dihentikan (tanpa garis lurus pengganti). Pindahkan titik lalu coba lagi.")

    results = {}
    for mode, order in orders.items():
        seq = [0] + order
        legs = osrm_client.get_route([points[i] for i in seq], req.profile)
        for k, leg in enumerate(legs):
            leg.update(from_id=ids[seq[k]], to_id=ids[seq[k + 1]])
        results[mode] = {
            "mode": mode,
            "profile": req.profile,
            "visit_order": [ids[i] for i in order],
            "legs": legs,
            "total_distance_m": sum(leg["distance_m"] for leg in legs),
            "total_duration_s": sum(leg["duration_s"] for leg in legs),
        }
    results["labels"] = labels
    results["snapped"] = dict(zip(ids, table["snapped_m"]))
    return results


@app.post("/api/route")
def route(req: RouteRequest) -> dict:
    """Satu rute: Sesuai Urutan atau Otomatis (Greedy)."""
    res = _plan(req, [req.mode])
    return res.pop(req.mode) | res


@app.post("/api/compare")
def compare(req: CompareRequest) -> dict:
    """Sesuai Urutan vs Greedy vs Optimal pada matriks jarak yang sama."""
    return _plan(req, ["ordered", "greedy", "optimal"])


# Mount static PALING AKHIR agar tidak menutupi rute /api/*.
app.mount("/", StaticFiles(directory=Path(__file__).parent.parent / "static", html=True), name="static")
