"""Unit test algoritma (tanpa jaringan). Jalankan: python -m pytest -v"""

from itertools import permutations
import random
import time

import pytest

from app.algorithms import (
    UnreachableDestinationError,
    greedy_route,
    optimal_route,
    ordered_route,
    route_distance,
)


def random_matrix(n: int, seed: int) -> list[list[float]]:
    rng = random.Random(seed)
    return [[0.0 if i == j else float(rng.randint(100, 5000)) for j in range(n + 1)] for i in range(n + 1)]


def test_ut01_symmetric_three_destinations():
    m = [
        [0, 300, 200, 800],
        [300, 0, 200, 500],
        [200, 200, 0, 900],
        [800, 500, 900, 0],
    ]
    assert ordered_route(3) == [1, 2, 3]
    assert route_distance(m, [1, 2, 3]) == 1400
    assert greedy_route(m) == [2, 1, 3]
    assert route_distance(m, [2, 1, 3]) == 900
    assert optimal_route(m) == ([2, 1, 3], 900)


def test_ut02_greedy_not_optimal_1d():
    # Start=0, A=100, B=-110, C=250 → Greedy A,C,B (610) vs Optimal B,A,C (470)
    pts = [0, 100, -110, 250]
    m = [[abs(a - b) for b in pts] for a in pts]
    assert greedy_route(m) == [1, 3, 2]
    assert route_distance(m, [1, 3, 2]) == 610
    assert optimal_route(m) == ([2, 1, 3], 470)


def test_ut03_single_destination():
    m = [[0, 750], [700, 0]]
    assert ordered_route(1) == [1]
    assert greedy_route(m) == [1]
    assert optimal_route(m) == ([1], 750)


def test_ut04_tie_break_smallest_index():
    m = [
        [0, 400, 100, 100],
        [400, 0, 50, 50],
        [100, 50, 0, 70],
        [100, 50, 70, 0],
    ]
    assert greedy_route(m) == [2, 1, 3]  # seri 100 vs 100 → indeks 2 menang


def test_ut05_asymmetric_uses_current_to_candidate():
    m = [[0, 500, 300], [100, 0, 50], [900, 400, 0]]
    assert greedy_route(m) == [2, 1]  # baca baris 0 (300 < 500), bukan kolom
    assert route_distance(m, [2, 1]) == 700
    assert optimal_route(m) == ([1, 2], 550)


def test_ut06_unreachable_none():
    m = [[0, None, 500], [300, 0, 200], [400, 300, 0]]
    assert greedy_route(m) == [2, 1]
    assert optimal_route(m) == ([2, 1], 800)

    dead_end = [[0, 100, 900], [100, 0, None], [None, None, 0]]
    with pytest.raises(UnreachableDestinationError) as exc:
        greedy_route(dead_end)
    assert exc.value.from_index == 1 and exc.value.to_indices == [2]
    with pytest.raises(UnreachableDestinationError):
        route_distance(dead_end, [1, 2])
    with pytest.raises(UnreachableDestinationError):
        optimal_route([[0, None], [None, 0]])


def test_ut07_ten_destinations_fast_and_optimal_not_worse():
    for seed in range(5):
        m = random_matrix(10, seed)
        t0 = time.perf_counter()
        g_order = greedy_route(m)
        o_order, o_total = optimal_route(m)
        assert time.perf_counter() - t0 < 2.0
        assert sorted(g_order) == sorted(o_order) == list(range(1, 11))
        assert o_total == route_distance(m, o_order) <= route_distance(m, g_order)


@pytest.mark.parametrize("n", [2, 4, 6])
def test_optimal_matches_brute_force(n):
    m = random_matrix(n, seed=n)
    brute = min(route_distance(m, list(p)) for p in permutations(range(1, n + 1)))
    assert optimal_route(m)[1] == brute
