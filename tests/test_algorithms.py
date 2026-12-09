"""Unit test algoritma (tanpa jaringan). Jalankan: pytest -v"""

import random
import time

import pytest

from app.algorithms import (
    UnreachableDestinationError,
    brute_force_route,
    compare_summary,
    greedy_route,
    held_karp_route,
    optimal_route,
    ordered_route,
    route_distance,
)


def line_matrix(positions: list[float]) -> list[list[float]]:
    """Matriks jarak untuk titik-titik di satu garis lurus (1D)."""
    return [[abs(a - b) for b in positions] for a in positions]


def random_matrix(n: int, seed: int) -> list[list[float]]:
    """Matriks asimetris acak (n tujuan + Start)."""
    rng = random.Random(seed)
    return [[0.0 if i == j else float(rng.randint(100, 5000)) for j in range(n + 1)] for i in range(n + 1)]


def test_ut01_symmetric_three_destinations():
    # indeks: 0=S, 1=A, 2=B, 3=C
    m = [
        [0, 300, 200, 800],
        [300, 0, 200, 500],
        [200, 200, 0, 900],
        [800, 500, 900, 0],
    ]
    assert ordered_route(3) == [1, 2, 3]
    assert route_distance(m, ordered_route(3)) == 1400
    order, trace = greedy_route(m)
    assert order == [2, 1, 3]  # B, A, C
    assert route_distance(m, order) == 900
    assert [t["chosen"] for t in trace] == [2, 1, 3]
    assert trace[0]["current"] == 0 and trace[0]["candidates"] == [(1, 300), (2, 200), (3, 800)]
    opt_order, opt_total, method = optimal_route(m)
    assert (opt_order, opt_total, method) == ([2, 1, 3], 900, "brute_force")


def test_ut02_greedy_not_optimal_1d():
    # Start 0, A=100, B=-110, C=250
    m = line_matrix([0, 100, -110, 250])
    order, _ = greedy_route(m)
    assert order == [1, 3, 2]  # A, C, B
    assert route_distance(m, order) == 610
    opt_order, opt_total, _ = optimal_route(m)
    assert opt_order == [2, 1, 3]  # B, A, C
    assert opt_total == 470


def test_ut03_single_destination():
    m = [[0, 750], [700, 0]]
    assert ordered_route(1) == [1]
    assert greedy_route(m)[0] == [1]
    assert optimal_route(m)[0] == [1]
    assert held_karp_route(m)[0] == [1]


def test_ut04_tie_break_smallest_index():
    m = [
        [0, 400, 100, 100],
        [400, 0, 50, 50],
        [100, 50, 0, 70],
        [100, 50, 70, 0],
    ]
    order, trace = greedy_route(m)
    assert order[0] == 2  # seri 100 vs 100 → indeks 2 (lebih kecil) menang
    assert order == [2, 1, 3]  # dari 2: ke 1 = 50 < 70; dari 1: tersisa 3
    assert trace[0]["chosen"] == 2


def test_ut05_asymmetric_uses_current_to_candidate():
    m = [
        [0, 500, 300],
        [100, 0, 50],  # 1→0 kecil, tapi tidak relevan
        [900, 400, 0],
    ]
    order, _ = greedy_route(m)
    # Baris 0 (Start → kandidat): ke 2 = 300 < ke 1 = 500 → pilih 2.
    # Jika salah membaca kolom (kandidat → Start) pasti memilih 1 (100 < 900).
    assert order == [2, 1]
    assert route_distance(m, order) == 700
    assert route_distance(m, [1, 2]) == 550  # 500 + 50 (arah berbeda, jarak berbeda)
    assert optimal_route(m)[0] == [1, 2]


def test_ut06_unreachable_none():
    m = [
        [0, None, 500],
        [300, 0, 200],
        [400, 300, 0],
    ]
    order, trace = greedy_route(m)
    assert order == [2, 1]  # kandidat None dilewati
    assert trace[0]["candidates"] == [(1, None), (2, 500)]
    assert optimal_route(m)[0] == [2, 1]  # permutasi [1, 2] tidak layak

    dead_end = [
        [0, 100, 900],
        [100, 0, None],
        [None, None, 0],
    ]
    with pytest.raises(UnreachableDestinationError) as exc:
        greedy_route(dead_end)
    assert exc.value.from_index == 1 and exc.value.to_indices == [2]
    with pytest.raises(UnreachableDestinationError):
        route_distance(dead_end, [1, 2])
    with pytest.raises(UnreachableDestinationError):
        optimal_route([[0, None], [None, 0]])
    with pytest.raises(UnreachableDestinationError):
        held_karp_route([[0, None], [None, 0]])


def test_ut07_ten_destinations_fast_and_optimal_not_worse():
    for seed in range(5):
        m = random_matrix(10, seed)
        t0 = time.perf_counter()
        g_order, _ = greedy_route(m)
        o_order, o_total, method = optimal_route(m)
        elapsed = time.perf_counter() - t0
        assert method == "held_karp"
        assert elapsed < 2.0
        assert sorted(g_order) == sorted(o_order) == list(range(1, 11))
        assert o_total == route_distance(m, o_order)
        assert o_total <= route_distance(m, g_order)


@pytest.mark.parametrize("n", [2, 4, 6, 8])
def test_held_karp_matches_brute_force(n):
    for seed in range(3):
        m = random_matrix(n, seed)
        assert held_karp_route(m)[1] == brute_force_route(m)[1]


def test_ut08_compare_summary():
    s = compare_summary(1400, 900, 900)
    assert s["difference_m"] == 500
    assert s["difference_pct"] == pytest.approx(35.714, abs=1e-3)
    assert s["greedy_vs_optimal_m"] == 0
    assert s["greedy_vs_optimal_pct"] == 0
    assert s["shortest_method"] in ("greedy", "optimal")

    s2 = compare_summary(470, 610, 470)
    assert s2["difference_m"] == -140  # negatif = Sesuai Urutan lebih pendek
    assert s2["greedy_vs_optimal_pct"] == pytest.approx(29.787, abs=1e-3)

    zero = compare_summary(0, 0, 0)
    assert zero["difference_pct"] is None and zero["greedy_vs_optimal_pct"] is None
