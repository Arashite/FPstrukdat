"""Uji validasi & endpoint FastAPI dengan OSRM tiruan (mock) — tanpa jaringan."""

import pytest
from fastapi.testclient import TestClient

from app import main, osrm_client

client = TestClient(main.app)

START = {"lat": -7.2819, "lng": 112.7951}
# Kasus 1D (UT-02): posisi Start=0, A=100, B=-110, C=250 meter.
POSITIONS = [0, 100, -110, 250]
POINTS = [(-7.2819, 112.7951), (-7.2795, 112.7970), (-7.2860, 112.7960), (-7.2840, 112.7905)]
DESTS = [{"id": f"d{i}", "label": "ABC"[i - 1], "lat": POINTS[i][0], "lng": POINTS[i][1]} for i in (1, 2, 3)]


def fake_table(points, profile="bike"):
    idx = [POINTS.index(p) for p in points]
    return {
        "distances": [[float(abs(POSITIONS[a] - POSITIONS[b])) for b in idx] for a in idx],
        "snapped_m": [5.0] * len(points),
    }


def fake_route(points, profile="bike"):
    idx = [POINTS.index(p) for p in points]
    legs = [
        {
            "distance_m": float(abs(POSITIONS[a] - POSITIONS[b])),
            "duration_s": 10.0,
            "coordinates": [[POINTS[a][1], POINTS[a][0]], [POINTS[b][1], POINTS[b][0]]],
        }
        for a, b in zip(idx, idx[1:])
    ]
    coords = [[lng, lat] for lat, lng in points]
    return {"geometry": {"type": "LineString", "coordinates": coords}, "legs": legs}


@pytest.fixture
def mock_osrm(monkeypatch):
    monkeypatch.setattr(osrm_client, "get_table", fake_table)
    monkeypatch.setattr(osrm_client, "get_route", fake_route)


def body(**overrides):
    return {"start": START, "destinations": DESTS, "mode": "greedy"} | overrides


def test_health():
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "service": "MultiRoute API"}


@pytest.mark.parametrize(
    "payload",
    [
        body(start={"lat": 91, "lng": 112.7}),
        body(start={"lat": -7.2, "lng": 181}),
        body(destinations=[]),
        body(destinations=[{"id": f"d{i}", "label": "X", "lat": -7.28, "lng": 112.79 + i / 1000} for i in range(11)]),
        body(mode="trip"),
        body(profile="plane"),
        body(destinations=[DESTS[0], DESTS[0]]),  # ID duplikat
        body(start={"lat": "abc", "lng": 112.7}),
    ],
)
def test_validation_rejects_invalid_input(payload, mock_osrm):
    assert client.post("/api/route", json=payload).status_code == 422


def test_compare_rejects_empty_destinations(mock_osrm):
    assert client.post("/api/compare", json={"start": START, "destinations": []}).status_code == 422


def test_route_ordered(mock_osrm):
    r = client.post("/api/route", json=body(mode="ordered"))
    assert r.status_code == 200
    data = r.json()
    assert data["visit_order"] == ["d1", "d2", "d3"]
    assert [(leg["from_id"], leg["to_id"]) for leg in data["legs"]] == [("S", "d1"), ("d1", "d2"), ("d2", "d3")]
    assert data["total_distance_m"] == pytest.approx(sum(leg["distance_m"] for leg in data["legs"]))
    assert data["geometry"]["type"] == "LineString"
    assert len(data["snapped"]) == 4 and len(data["matrix"]["distances"]) == 4
    assert "trace" not in data


def test_route_greedy(mock_osrm):
    data = client.post("/api/route", json=body(profile="foot")).json()
    assert data["profile"] == "foot"
    assert data["visit_order"] == ["d1", "d3", "d2"]  # A, C, B
    assert data["total_distance_m"] == 610
    assert len(data["legs"][0]["coordinates"]) == 2
    assert len(data["trace"]) == 3
    assert data["trace"][0]["current"] == "S" and data["trace"][0]["chosen"] == "d1"


def test_compare(mock_osrm):
    r = client.post("/api/compare", json={"start": START, "destinations": DESTS})
    assert r.status_code == 200
    data = r.json()
    assert set(data) >= {"ordered", "greedy", "optimal", "matrix", "summary", "snapped"}
    assert data["greedy"]["total_distance_m"] == 610
    assert data["optimal"]["visit_order"] == ["d2", "d1", "d3"]
    assert data["optimal"]["total_distance_m"] == 470
    assert data["optimal"]["method"] == "brute_force"
    s = data["summary"]
    assert s["difference_m"] == data["ordered"]["total_distance_m"] - 610
    assert s["greedy_vs_optimal_m"] == 140
    assert s["shortest_method"] == "optimal"


def test_unreachable_returns_422_without_fallback(monkeypatch):
    def table_with_none(points, profile="bike"):
        t = fake_table(points, profile=profile)
        for row in t["distances"]:
            row[2] = None  # tujuan B tidak terjangkau dari mana pun
        t["distances"][2][2] = 0.0
        return t

    monkeypatch.setattr(osrm_client, "get_table", table_with_none)
    monkeypatch.setattr(osrm_client, "get_route", fake_route)
    for mode in ("ordered", "greedy"):
        r = client.post("/api/route", json=body(mode=mode))
        assert r.status_code == 422
        assert "B" in r.json()["detail"]


@pytest.mark.parametrize("status", [502, 504])
def test_osrm_errors_propagate(monkeypatch, status):
    def failing(points, profile="bike"):
        raise osrm_client.OSRMError("OSRM gagal", status)

    monkeypatch.setattr(osrm_client, "get_table", failing)
    r = client.post("/api/route", json=body())
    assert r.status_code == status
    assert r.json() == {"detail": "OSRM gagal"}
    r = client.post("/api/compare", json={"start": START, "destinations": DESTS})
    assert r.status_code == status
