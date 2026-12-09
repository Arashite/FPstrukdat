# MultiRoute — Aplikasi Navigasi Multi-Lokasi Kampus

Aplikasi web navigasi multi-destinasi (seperti fitur multi-tujuan pada Grab/Gojek) yang dibangun untuk tugas **Struktur Data dan Analisa Algoritma (EC234303)**. Pengguna menentukan **1 titik awal (`S`)** dan **1–10 titik tujuan** di peta OpenStreetMap (default area Kampus ITS Sukolilo), lalu membandingkan rute **Sesuai Urutan**, **Otomatis (Greedy Nearest Neighbor)**, dan **Optimal** secara langsung di atas jaringan jalan nyata.

**Live Demo (Vercel):** [https://fpstrukdat.vercel.app/](https://fpstrukdat.vercel.app/)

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
  - Validasi jarak titik terlalu dekat (`< 20 m`), batas maksimal 10 tujuan, peringatan _snapping_ (`> 200 m`), penanda _stale_ saat titik diubah, dan konfirmasi reset.

---

## Cara Pakai

1. **Buka aplikasi** di [https://fpstrukdat.vercel.app/](https://fpstrukdat.vercel.app/).
2. **Pilih moda perjalanan** di bagian atas panel: **Motor / Sepeda** atau **Pejalan Kaki** (bisa diganti kapan saja; jika rute sudah tampil, rute otomatis diperbarui).
3. **Tentukan Titik Awal (`S`):** klik satu lokasi di peta, atau ketik nama tempat di kotak pencarian lalu tekan **🔍** dan pilih hasilnya. Tekan **Ganti** bila ingin memindahkan titik awal.
4. **Tambahkan Titik Tujuan (1–10 titik):** klik lokasi-lokasi tujuan di peta. Gunakan tombol **`↑`** / **`↓`** untuk mengubah urutan daftar atau **`×`** untuk menghapus tujuan.
5. **Jalankan perhitungan rute:**
   - **Sesuai Urutan** — rute mengikuti urutan tujuan yang kamu masukkan.
   - **Otomatis (Greedy)** — rute otomatis menuju tujuan terdekat berikutnya dari posisi saat ini.
   - **Bandingkan** — membandingkan **Sesuai Urutan**, **Otomatis (Greedy)**, dan **Terpendek (Optimal)** sekaligus; klik salah satu kartu hasil untuk menampilkan rutenya di peta.
6. **Lihat hasil di peta & panel:** tiap ruas ditampilkan dengan warna berbeda beserta label jaraknya langsung di peta, titik kurir bergerak mengikuti alur rute, dan panel kiri menampilkan total jarak, estimasi durasi, serta rincian tiap ruas.
7. **Kontrol tambahan:** tekan **`⌖`** (kanan bawah) untuk memfokuskan ulang seluruh rute, **`‹`** untuk melipat/membuka panel agar peta lebih luas, dan **Reset** untuk menghapus semua titik.

---

## Simulasi Video Interaktif

---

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

Masalah navigasi multi-tujuan dimodelkan sebagai **Graf Berarah Berbobot** (_Directed Weighted Graph_) untuk rute terbuka (_open-path TSP_, tidak wajib kembali ke titik awal):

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

## Teknologi yang Digunakan

- **Backend:** Python 3, FastAPI, Uvicorn, Pydantic, HTTPX, python-dotenv
- **Frontend:** HTML5, CSS3, Vanilla JavaScript (Native ES Modules), Leaflet.js
- **Peta & Routing:** OpenStreetMap Tiles, OSRM (`routing.openstreetmap.de/routed-bike` & `routed-foot`), Nominatim
- **Pengujian:** Pytest
