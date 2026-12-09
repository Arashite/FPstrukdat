# MultiRoute — Aplikasi Navigasi Multi-Lokasi Kampus

Aplikasi web navigasi multi-destinasi (seperti fitur multi-tujuan pada Grab/Gojek) yang dibangun untuk tugas **Struktur Data dan Analisa Algoritma (EC234303)**. Pengguna menentukan **1 titik awal (`S`)** dan **1–10 titik tujuan** di peta OpenStreetMap (default area Kampus ITS Sukolilo), lalu membandingkan rute **Sesuai Urutan**, **Otomatis (Greedy Nearest Neighbor)**, dan **Optimal** secara langsung di atas jaringan jalan nyata.

---

## Fitur Utama

- **Peta Interaktif Full-Screen (Gaya Google Maps):** Panel mengambang yang bisa dilipat/dibuka, pencarian tempat (Nominatim), tombol fokus seluruh rute (`⌖`), serta atribusi OpenStreetMap.
- **Moda Jalur Kampus:** Mendukung **Motor / Sepeda (`bike`)** dan **Pejalan Kaki (`foot`)** menggunakan server OSRM yang mengikuti jaringan jalan dan jalur dalam kampus (bukan garis lurus).
- **Dua Metode Wajib + Pembanding Optimal:**
  1. **Sesuai Urutan (`ordered`):** mengunjungi tujuan persis sesuai urutan daftar pengguna (`S → T1 → T2 → ... → Tn`).
  2. **Otomatis — Greedy Nearest Neighbor (`greedy`):** mengabaikan urutan input; dari posisi saat ini selalu menuju tujuan tersisa dengan jarak jalan terdekat hingga seluruh tujuan dikunjungi.
  3. **Bandingkan (`compare`):** menjalankan **Sesuai Urutan**, **Greedy**, dan **Optimal** pada matriks jarak yang sama untuk melihat selisih jarak dan kapan Greedy optimal atau tidak optimal.
- **Visualisasi Rute & Animasi:**
  - Garis rute mengikuti geometri jalan nyata OSRM dengan **warna berbeda untuk tiap ruas**.
  - **Label jarak langsung di atas garis setiap ruas pada peta** (contoh: `793 m`, `2.05 km`).
  - **Animasi titik kurir otomatis** yang meluncur halus menyusuri rute dari titik awal hingga tujuan terakhir.
  - Nomor marker diperbarui mengikuti urutan kunjungan aktual, disertai rincian jarak per ruas, jarak total, dan estimasi durasi tempuh.
- **Integritas Data & Penanganan Edge Case:**
  - **Tanpa fallback Haversine / garis lurus:** jika OSRM gagal atau ada titik yang tidak terjangkau (`None`), aplikasi menampilkan pesan error secara jujur.
  - Validasi jarak titik terlalu dekat (`< 20 m`), batas maksimal 10 tujuan, peringatan *snapping* (`> 200 m`), penanda *stale* saat titik diubah, dan konfirmasi reset.

---

## Simulasi Video Interaktif

> _Bagian simulasi video interaktif / demo aplikasi akan ditambahkan kemudian._

---

## Cara Menjalankan Proyek (Lokal)

Cukup **2 perintah** (membutuhkan Python 3.10+):

```bash
# 1. Instal dependensi
pip install -r requirements.txt

# 2. Jalankan server FastAPI (melayani API + frontend)
uvicorn app.main:app --reload
```

Setelah server aktif, buka browser ke:

```text
http://127.0.0.1:8000
```

### Konfigurasi Opsional (`.env`)

Aplikasi sudah memiliki konfigurasi default tanpa perlu membuat `.env`. Jika ingin mengubah URL server OSRM atau timeout, salin [`.env.example`](.env.example) menjadi `.env`:

```env
OSRM_BIKE_URL=https://routing.openstreetmap.de/routed-bike
OSRM_FOOT_URL=https://routing.openstreetmap.de/routed-foot
OSRM_DEFAULT_PROFILE=bike
OSRM_TIMEOUT_S=8
```

---

## Arsitektur Sistem

Aplikasi menggunakan arsitektur **single-server Python (FastAPI)** yang sekaligus melayani endpoint API dan file statis frontend (`HTML + CSS + Vanilla JS ES Modules + Leaflet CDN`), tanpa memerlukan Node.js, bundler, atau database.

```mermaid
flowchart LR
    User["Pengguna (Browser + Leaflet)"] -->|"POST /api/route atau /api/compare"| API["FastAPI (app/main.py)"]
    API -->|"Validasi input"| Schema["Pydantic (app/schemas.py)"]
    API -->|"1. Table API (matriks jarak)"| OSRM["OSRM Server (bike / foot)"]
    OSRM -->|"Distance Matrix (n+1)x(n+1)"| Algo["Algoritma Murni (app/algorithms.py)"]
    Algo -->|"Urutan kunjungan"| API
    API -->|"2. Route API (geometri + legs)"| OSRM
    OSRM -->|"Polyline tiap ruas, jarak & durasi"| User
```

### Alur Data Utama

1. **Table API OSRM** dipanggil sekali untuk seluruh `n + 1` titik (`0 = Start`, `1..n = tujuan`) guna membentuk **Distance Matrix** `(n+1) × (n+1)`. Nilai `null` dipetakan menjadi `None` (tidak terjangkau), tidak pernah dianggap `0`.
2. **Algoritma Python murni** (`app/algorithms.py`) menghitung urutan kunjungan (Ordered, Greedy, atau Optimal) menggunakan matriks tersebut — **tidak** memakai OSRM Trip API.
3. **Route API OSRM** dipanggil mengikuti urutan kunjungan terpilih untuk mengambil geometri polyline tiap ruas (`steps=true&geometries=geojson`), jarak tiap ruas, dan estimasi durasi. Jarak yang tampil di UI dan peta selalu bersumber dari Route API sehingga 100% konsisten (`total_distance_m == sum(legs)`).
4. **Konversi koordinat eksplisit:** Leaflet memakai `[lat, lng]`, sedangkan OSRM/GeoJSON memakai `[lng, lat]`. Konversi dilakukan hanya di satu tempat pada backend (`to_osrm_coords` di `app/osrm_client.py`) dan satu tempat pada frontend (`geojsonToLatLngs` di `static/js/map.js`).

---

## Struktur Folder

```text
FPstrukdat/
├── app/
│   ├── __init__.py
│   ├── main.py            # Aplikasi FastAPI, endpoint API, dan penyaji file statis
│   ├── config.py          # Konfigurasi URL OSRM & timeout dari .env
│   ├── schemas.py         # Model Pydantic & validasi koordinat/input
│   ├── osrm_client.py     # Klien OSRM (Table API, Route API, cache, retry, snapping)
│   └── algorithms.py      # Fungsi murni: Ordered, Greedy (+trace), Optimal (Brute Force & Held-Karp)
├── static/
│   ├── index.html         # Antarmuka peta full-screen & panel mengambang gaya Google Maps
│   ├── style.css          # Styling responsif, marker, label jarak peta, & animasi titik kurir
│   └── js/
│       ├── app.js         # Entry point & pengikat event UI
│       ├── state.js       # State machine & validasi sisi klien (< 20 m, maks 10 tujuan)
│       ├── api.js         # Pembungkus fetch API & pencarian lokasi Nominatim
│       ├── map.js         # Leaflet map, garis berwarna per ruas, label jarak, & animasi kurir
│       └── panels.js      # Render daftar titik, hasil rute, & perbandingan
├── tests/
│   ├── test_algorithms.py # Unit test deterministik algoritma (tanpa jaringan)
│   └── test_api.py        # Uji validasi Pydantic & endpoint FastAPI (mock OSRM)
├── .env.example
├── .gitignore
├── requirements.txt
└── README.md
```

---

## Penjelasan Struktur Data & Algoritma

### Struktur Data: Directed Weighted Graph (Distance Matrix)

Masalah navigasi multi-tujuan dimodelkan sebagai **Graf Berarah Berbobot** (*Directed Weighted Graph*) untuk rute terbuka (*open-path TSP*, tidak wajib kembali ke titik awal):

- **Vertex `0`** merepresentasikan titik awal (`S`), sedangkan **vertex `1..n`** merepresentasikan tujuan sesuai urutan input.
- **Bobot sisi `matrix[i][j]`** adalah jarak jalan nyata (meter) dari simpul `i` ke `j`, atau `None` jika tidak ada jalur yang bisa dilalui.
- **Asimetris:** karena jaringan jalan memiliki jalan satu arah atau putar balik, `matrix[i][j]` bisa berbeda dengan `matrix[j][i]`. Oleh karena itu, algoritma selalu membaca arah `matrix[current][candidate]`.

### Algoritma di `app/algorithms.py`

1. **Sesuai Urutan (`ordered_route`)**
   - Mengembalikan urutan `[1, 2, ..., n]` persis sesuai daftar input pengguna.
   - Kompleksitas: waktu $O(n)$, memori $O(n)$.

2. **Otomatis — Greedy Nearest Neighbor (`greedy_route`)**
   - Mulai dari `current = 0` dengan daftar `unvisited = [1, 2, ..., n]`.
   - Selama `unvisited` belum kosong, pilih kandidat `j` dengan nilai `matrix[current][j]` terkecil (mengabaikan entri `None`).
   - **Tie-break deterministik:** karena kandidat diperiksa berurutan berdasarkan indeks input dengan perbandingan `<` ketat, apabila terjadi jarak seri maka indeks input terkecil yang dipilih.
   - Jika tidak ada kandidat yang terjangkau, melempar `UnreachableDestinationError`.
   - Kompleksitas: waktu $O(n^2)$, memori matriks $O(n^2)$.

3. **Pembanding Optimal (`optimal_route`)**
   - Untuk $n \le 8$: **Brute Force** (`itertools.permutations`) — waktu $O(n! \cdot n)$, memori $O(n)$.
   - Untuk $n = 9\text{–}10$: **Held-Karp Dynamic Programming** (`dp[mask][j]` = jarak terpendek mengunjungi himpunan tujuan `mask` yang berakhir di `j`) — waktu $O(n^2 \cdot 2^n)$, memori $O(n \cdot 2^n)$.
   - **Catatan Analisa:** Algoritma Greedy cepat ($O(n^2)$) dan sering menghasilkan rute lebih pendek daripada urutan acak pengguna, tetapi **tidak selalu optimal secara global** karena hanya mengambil keputusan terbaik secara lokal pada tiap langkah (dibuktikan pada uji kasus 1D `UT-02`: Greedy `610 m` vs Optimal `470 m`).

---

## Kontrak API

| Endpoint | Metode | Ringkasan Request | Ringkasan Response |
|---|---|---|---|
| `/api/health` | `GET` | — | `{"status": "ok", "service": "MultiRoute API"}` |
| `/api/route` | `POST` | `start`, `destinations` (1–10), `mode` (`ordered` / `greedy`), `profile` (`bike` / `foot`) | `mode`, `profile`, `visit_order`, `legs` (jarak, durasi, koordinat per ruas), `total_distance_m`, `total_duration_s`, `geometry`, `snapped`, `matrix`, `trace` (khusus `greedy`) |
| `/api/compare` | `POST` | `start`, `destinations` (1–10), `profile` (`bike` / `foot`) | `ordered`, `greedy`, `optimal`, `matrix`, `snapped`, `summary` (`difference_m`, `difference_pct`, `greedy_vs_optimal_m`, `greedy_vs_optimal_pct`, `shortest_method`) |

---

## Pengujian (`pytest`)

Seluruh pengujian berjalan deterministik tanpa ketergantungan jaringan (OSRM di-mock pada uji API):

```bash
python -m pytest -v
```

Cakupan **28 pengujian**:
- **`tests/test_algorithms.py` (12 test):** matriks simetris 3 tujuan, bukti 1D Greedy ≠ Optimal, kasus 1 tujuan, tie-break jarak seri, matriks asimetris (jalan satu arah), penanganan `None`/unreachable, performa & keakuratan 10 tujuan (Held-Karp DP), verifikasi silang Held-Karp vs Brute Force ($n = 2, 4, 6, 8$), serta rumus perbandingan & pembagi nol.
- **`tests/test_api.py` (16 test):** cek `/api/health`, penolakan koordinat invalid / tujuan kosong / >10 tujuan / mode invalid / profil invalid / ID duplikat (`422`), respons `/api/route` (`ordered` & `greedy`, profil `bike` & `foot`), respons `/api/compare`, error unreachable (`422`), serta propagasi error OSRM (`502`/`504`) tanpa fallback garis lurus.

---

## Teknologi yang Digunakan

- **Backend:** Python 3, FastAPI, Uvicorn, Pydantic, HTTPX, python-dotenv
- **Frontend:** HTML5, CSS3, Vanilla JavaScript (Native ES Modules), Leaflet.js
- **Peta & Routing:** OpenStreetMap Tiles, OSRM (`routing.openstreetmap.de/routed-bike` & `routed-foot`), Nominatim
- **Pengujian:** Pytest
