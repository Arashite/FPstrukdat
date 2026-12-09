"""Algoritma rute MultiRoute — fungsi murni (tanpa HTTP/FastAPI/UI).

Struktur data: Directed Weighted Graph yang direpresentasikan sebagai Distance Matrix.
- Vertex 0 = titik awal (Start), vertex 1..n = tujuan sesuai urutan input.
- matrix[i][j] = jarak jalan (meter) dari i ke j, atau None jika tidak terjangkau.
- Graf ASIMETRIS (jalan satu arah): matrix[i][j] bisa berbeda dengan matrix[j][i].
- Bentuk rute: open path (Start → ... → tujuan terakhir), tidak kembali ke Start.
"""

from itertools import permutations

Matrix = list[list[float | None]]


class UnreachableDestinationError(Exception):
    """Dilempar jika ada tujuan yang tidak bisa dicapai (jarak None)."""

    def __init__(self, from_index: int, to_indices: list[int]) -> None:
        super().__init__(f"Tidak ada jalan dari vertex {from_index} ke {to_indices}")
        self.from_index = from_index
        self.to_indices = to_indices


def route_distance(matrix: Matrix, order: list[int]) -> float:
    """Total jarak Start(0) → order[0] → order[1] → ... menurut matrix.

    Melempar UnreachableDestinationError jika ada ruas bernilai None.
    """
    total = 0.0
    current = 0
    for nxt in order:
        d = matrix[current][nxt]
        if d is None:
            raise UnreachableDestinationError(current, [nxt])
        total += d
        current = nxt
    return total


def ordered_route(n: int) -> list[int]:
    """Mode Sesuai Urutan: kunjungi tujuan persis sesuai input → [1, 2, ..., n].

    Waktu O(n), memori O(n).
    """
    return list(range(1, n + 1))


def greedy_route(matrix: Matrix) -> tuple[list[int], list[dict]]:
    """Mode Otomatis (Greedy Nearest Neighbor).

    Dari posisi saat ini, selalu pilih tujuan BELUM dikunjungi dengan
    matrix[current][kandidat] terkecil, ulangi sampai semua tujuan dikunjungi.
    Tie-break: kandidat diperiksa berurutan dari indeks terkecil dan memakai
    perbandingan '<' ketat, sehingga saat jarak seri indeks input terkecil yang menang.

    Waktu O(n²) (n langkah × n kandidat), memori matriks O(n²).

    Returns:
        (order, trace) — trace berisi tiap langkah:
        {"current": int, "candidates": [(kandidat, jarak | None)], "chosen": int}
    """
    n = len(matrix) - 1
    unvisited = list(range(1, n + 1))  # selalu terurut berdasarkan indeks
    current = 0
    order: list[int] = []
    trace: list[dict] = []

    while unvisited:
        candidates = [(j, matrix[current][j]) for j in unvisited]
        best, best_dist = None, None
        for j, d in candidates:
            if d is None:  # tidak terjangkau → lewati
                continue
            if best_dist is None or d < best_dist:  # '<' ketat → indeks kecil menang saat seri
                best, best_dist = j, d
        if best is None:
            raise UnreachableDestinationError(current, unvisited)

        trace.append({"current": current, "candidates": candidates, "chosen": best})
        order.append(best)
        unvisited.remove(best)
        current = best

    return order, trace


def brute_force_route(matrix: Matrix) -> tuple[list[int], float]:
    """Rute optimal dengan mencoba semua permutasi tujuan.

    Waktu O(n! · n), memori O(n). Dipakai untuk n ≤ 8.
    """
    n = len(matrix) - 1
    best_order: list[int] | None = None
    best_total = float("inf")
    for perm in permutations(range(1, n + 1)):
        try:
            total = route_distance(matrix, list(perm))
        except UnreachableDestinationError:
            continue
        if total < best_total:
            best_order, best_total = list(perm), total
    if best_order is None:
        raise UnreachableDestinationError(0, list(range(1, n + 1)))
    return best_order, best_total


def held_karp_route(matrix: Matrix) -> tuple[list[int], float]:
    """Rute optimal dengan Dynamic Programming Held-Karp (versi open path).

    dp[mask][j] = jarak terpendek berangkat dari Start, mengunjungi tepat himpunan
    tujuan `mask` (bit j-1 menyala = tujuan j sudah dikunjungi), dan berakhir di j.
    Transisi: dp[mask | bit(k)][k] = min(dp[mask][j] + matrix[j][k]).

    Waktu O(n² · 2ⁿ), memori O(n · 2ⁿ). Dipakai untuk n = 9–10.
    """
    n = len(matrix) - 1
    full = (1 << n) - 1
    inf = float("inf")
    dp = [[inf] * (n + 1) for _ in range(1 << n)]
    parent = [[-1] * (n + 1) for _ in range(1 << n)]

    for j in range(1, n + 1):
        if matrix[0][j] is not None:
            dp[1 << (j - 1)][j] = matrix[0][j]
            parent[1 << (j - 1)][j] = 0

    for mask in range(1, full + 1):
        for j in range(1, n + 1):
            cost = dp[mask][j]
            if cost == inf:
                continue
            for k in range(1, n + 1):
                bit = 1 << (k - 1)
                d = matrix[j][k]
                if mask & bit or d is None:
                    continue
                if cost + d < dp[mask | bit][k]:
                    dp[mask | bit][k] = cost + d
                    parent[mask | bit][k] = j

    last = min(range(1, n + 1), key=lambda j: dp[full][j])
    best_total = dp[full][last]
    if best_total == inf:
        raise UnreachableDestinationError(0, list(range(1, n + 1)))

    # Rekonstruksi urutan dengan menelusuri parent mundur.
    order: list[int] = []
    mask, j = full, last
    while j != 0:
        order.append(j)
        mask, j = mask ^ (1 << (j - 1)), parent[mask][j]
    order.reverse()
    return order, best_total


def optimal_route(matrix: Matrix) -> tuple[list[int], float, str]:
    """Rute optimal global sebagai pembanding akademik untuk Greedy.

    n ≤ 8 → Brute Force, n = 9–10 → Held-Karp DP.

    Returns:
        (order, total, metode) dengan metode "brute_force" atau "held_karp".
    """
    n = len(matrix) - 1
    if n <= 8:
        order, total = brute_force_route(matrix)
        return order, total, "brute_force"
    order, total = held_karp_route(matrix)
    return order, total, "held_karp"


def compare_summary(ordered_total_m: float, greedy_total_m: float, optimal_total_m: float) -> dict:
    """Hitung selisih antar metode (rumus PRD §7). Pembagi nol → persentase None."""
    difference_m = ordered_total_m - greedy_total_m
    gap_m = greedy_total_m - optimal_total_m
    totals = {"ordered": ordered_total_m, "greedy": greedy_total_m, "optimal": optimal_total_m}
    return {
        "difference_m": difference_m,
        "difference_pct": (difference_m / ordered_total_m * 100) if ordered_total_m > 0 else None,
        "greedy_vs_optimal_m": gap_m,
        "greedy_vs_optimal_pct": (gap_m / optimal_total_m * 100) if optimal_total_m > 0 else None,
        "shortest_method": min(totals, key=totals.get),
    }
