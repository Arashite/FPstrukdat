"""Aplikasi FastAPI MultiRoute: endpoint API + penyaji file statis (frontend)."""

from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app import osrm_client
from app.algorithms import (
    UnreachableDestinationError,
    compare_summary,
    greedy_route,
    optimal_route,
    ordered_route,
    route_distance,
)
from app.schemas import CompareRequest, RouteRequest

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"

app = FastAPI(title="MultiRoute API")


@app.exception_handler(osrm_client.OSRMError)
def osrm_error_handler(_: Request, exc: osrm_client.OSRMError) -> JSONResponse:
    """Error OSRM diteruskan jujur ke UI (502/504) — tanpa fallback jarak garis lurus."""
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.message})


@app.get("/api/health")
def health() -> dict:
    """Cek kesehatan server."""
    return {"status": "ok", "service": "MultiRoute API"}


def _prepare(req: CompareRequest) -> tuple[list[osrm_client.LatLng], list[str], list[str], dict]:
    """Susun titik (indeks 0 = Start, 1..n = tujuan), lalu ambil matriks jarak dari OSRM Table API."""
    points = [(req.start.lat, req.start.lng)] + [(d.lat, d.lng) for d in req.destinations]
    ids = ["S"] + [d.id for d in req.destinations]
    labels = ["S"] + [d.label for d in req.destinations]
    table = osrm_client.get_table(points, profile=req.profile)
    return points, ids, labels, table


def _unreachable(exc: UnreachableDestinationError, labels: list[str]) -> HTTPException:
    """Ubah error algoritma menjadi pesan yang menyebut pasangan titik yang gagal."""
    targets = ", ".join(labels[i] for i in exc.to_indices)
    return HTTPException(
        status_code=422,
        detail=f"Tidak ada jalur yang bisa dilalui dari {labels[exc.from_index]} ke {targets}. "
        "Rute dihentikan (tidak memakai garis lurus pengganti). Pindahkan titik tersebut lalu coba lagi.",
    )


def _build_route(mode: str, order: list[int], points: list, ids: list[str], profile: str) -> dict:
    """Panggil OSRM Route API sesuai urutan kunjungan.

    Jarak ruas & total yang tampil di UI SELALU dari Route API (sama persis dengan polyline),
    bukan dari matriks Table (matriks hanya untuk memilih urutan).
    """
    seq = [0] + order  # Start selalu di depan
    route = osrm_client.get_route([points[i] for i in seq], profile=profile)
    legs = [
        {"from_id": ids[seq[k]], "to_id": ids[seq[k + 1]], **route["legs"][k]}
        for k in range(len(order))
    ]
    return {
        "mode": mode,
        "profile": profile,
        "visit_order": [ids[i] for i in order],
        "legs": legs,
        "total_distance_m": sum(leg["distance_m"] for leg in legs),
        "total_duration_s": sum(leg["duration_s"] for leg in legs),
        "geometry": route["geometry"],
    }


def _common(ids: list[str], labels: list[str], table: dict) -> dict:
    """Data matriks & snapping yang dikirim bersama hasil rute."""
    return {
        "matrix": {"ids": ids, "labels": labels, "distances": table["distances"]},
        "snapped": [{"id": i, "distance_m": d} for i, d in zip(ids, table["snapped_m"])],
    }


def _trace_with_ids(trace: list[dict], ids: list[str]) -> list[dict]:
    """Ubah indeks pada trace Greedy menjadi ID titik agar mudah dipakai frontend."""
    return [
        {
            "current": ids[step["current"]],
            "candidates": [{"id": ids[j], "distance_m": d} for j, d in step["candidates"]],
            "chosen": ids[step["chosen"]],
        }
        for step in trace
    ]


@app.post("/api/route")
def route(req: RouteRequest) -> dict:
    """Hitung rute mode Sesuai Urutan atau Otomatis (Greedy)."""
    points, ids, labels, table = _prepare(req)
    matrix = table["distances"]
    trace = None
    try:
        if req.mode == "ordered":
            order = ordered_route(len(req.destinations))
            route_distance(matrix, order)  # pastikan setiap ruas terjangkau
        else:
            order, trace = greedy_route(matrix)
    except UnreachableDestinationError as exc:
        raise _unreachable(exc, labels)

    result = _build_route(req.mode, order, points, ids, req.profile) | _common(ids, labels, table)
    if trace is not None:
        result["trace"] = _trace_with_ids(trace, ids)
    return result


@app.post("/api/compare")
def compare(req: CompareRequest) -> dict:
    """Bandingkan Sesuai Urutan vs Greedy vs Optimal pada matriks jarak yang sama."""
    points, ids, labels, table = _prepare(req)
    matrix = table["distances"]
    try:
        ordered_order = ordered_route(len(req.destinations))
        route_distance(matrix, ordered_order)
        greedy_order, trace = greedy_route(matrix)
        optimal_order, _, method = optimal_route(matrix)
    except UnreachableDestinationError as exc:
        raise _unreachable(exc, labels)

    ordered = _build_route("ordered", ordered_order, points, ids, req.profile)
    greedy = _build_route("greedy", greedy_order, points, ids, req.profile) | {"trace": _trace_with_ids(trace, ids)}
    optimal = _build_route("optimal", optimal_order, points, ids, req.profile) | {"method": method}
    summary = compare_summary(ordered["total_distance_m"], greedy["total_distance_m"], optimal["total_distance_m"])
    return {"ordered": ordered, "greedy": greedy, "optimal": optimal, "summary": summary} | _common(ids, labels, table)


# Mount static PALING AKHIR agar tidak menutupi rute /api/*.
app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
