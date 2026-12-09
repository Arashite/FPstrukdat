"""Algoritma rute MultiRoute — fungsi murni (tanpa HTTP/FastAPI/UI).

Struktur data: Directed Weighted Graph dalam bentuk Distance Matrix.
- Vertex 0 = titik awal (Start), vertex 1..n = tujuan sesuai urutan input.
- matrix[i][j] = jarak jalan (meter) dari i ke j, atau None jika tidak terjangkau.
- Graf ASIMETRIS (jalan satu arah): matrix[i][j] bisa berbeda dengan matrix[j][i].
- Rute terbuka: Start → ... → tujuan terakhir (tidak kembali ke Start).
"""

Matrix = list[list[float | None]]


class UnreachableDestinationError(Exception):
    """Dilempar jika ada tujuan yang tidak bisa dicapai (jarak None)."""

    def __init__(self, from_index: int, to_indices: list[int]) -> None:
        super().__init__(f"Tidak ada jalan dari vertex {from_index} ke {to_indices}")
        self.from_index = from_index
        self.to_indices = to_indices


def route_distance(matrix: Matrix, order: list[int]) -> float:
    """Total jarak Start → order[0] → order[1] → ...; error jika ada ruas None."""
    total, current = 0.0, 0
    for nxt in order:
        if matrix[current][nxt] is None:
            raise UnreachableDestinationError(current, [nxt])
        total += matrix[current][nxt]
        current = nxt
    return total


def ordered_route(n: int) -> list[int]:
    """Sesuai Urutan: kunjungi tujuan persis sesuai input → [1, 2, ..., n]. O(n)."""
    return list(range(1, n + 1))


def greedy_route(matrix: Matrix) -> list[int]:
    """Otomatis (Greedy Nearest Neighbor). Waktu O(n²).

    Dari posisi saat ini, pilih tujuan BELUM dikunjungi dengan matrix[current][j]
    terkecil, lalu ulangi dari tujuan tersebut sampai semua dikunjungi.
    Saat jarak seri, min() mengambil kandidat pertama → indeks input terkecil menang.
    """
    unvisited = list(range(1, len(matrix)))
    current, order = 0, []
    while unvisited:
        reachable = [j for j in unvisited if matrix[current][j] is not None]
        if not reachable:
            raise UnreachableDestinationError(current, unvisited)
        current = min(reachable, key=lambda j: matrix[current][j])
        order.append(current)
        unvisited.remove(current)
    return order


def optimal_route(matrix: Matrix) -> tuple[list[int], float]:
    """Rute terpendek global (pembanding Greedy) dengan DP Held-Karp. Waktu O(n² · 2ⁿ).

    dp[mask][j] = jarak terpendek dari Start yang sudah mengunjungi himpunan tujuan
    `mask` (bit j-1 menyala = tujuan j sudah dikunjungi) dan sedang berada di j.
    """
    n = len(matrix) - 1
    inf, full = float("inf"), (1 << n) - 1
    dp = [[inf] * (n + 1) for _ in range(1 << n)]
    parent = [[0] * (n + 1) for _ in range(1 << n)]  # 0 = datang dari Start

    for j in range(1, n + 1):
        if matrix[0][j] is not None:
            dp[1 << (j - 1)][j] = matrix[0][j]

    for mask in range(1, full + 1):
        for j in range(1, n + 1):
            if dp[mask][j] == inf:
                continue
            for k in range(1, n + 1):
                bit, d = 1 << (k - 1), matrix[j][k]
                if not mask & bit and d is not None and dp[mask][j] + d < dp[mask | bit][k]:
                    dp[mask | bit][k] = dp[mask][j] + d
                    parent[mask | bit][k] = j

    last = min(range(1, n + 1), key=lambda j: dp[full][j])
    if dp[full][last] == inf:
        raise UnreachableDestinationError(0, list(range(1, n + 1)))

    order, mask, j = [], full, last  # telusuri parent mundur untuk menyusun urutan
    while j:
        order.append(j)
        mask, j = mask ^ (1 << (j - 1)), parent[mask][j]
    return order[::-1], dp[full][last]
