# Hasil pengembangan dan pengujian TebakGambar

Validasi terakhir: 4 Desember 2026. Versi aplikasi: 2.0.0.

## Perubahan

- Project existing dikembangkan dengan stack React/Vite/Tailwind dan Express ESM/Prisma/PostgreSQL. Integrasi OpenAI Chat Completions existing menjadi percakapan multimodal dengan model dari environment variable.
- Register, login, logout, sesi cookie HttpOnly, hashing password scrypt, pemeriksaan pemilik untuk seluruh conversation dan gambar, CSRF/CORS, rate limiting serta validasi input/file.
- Riwayat privat: cari judul/isi, buka kembali, lanjutkan, rename, hapus, dan pagination. Data legacy tetap ada dan tidak diberikan kepada akun baru.
- Gambar persisten di PostgreSQL, normalisasi/kompresi, drag and drop dan preview; konteks gambar dapat dipakai lagi atau ditambah gambar baru dalam percakapan yang sama.
- SSE menampilkan jawaban bertahap, mendukung pembatalan dan menyimpan jawaban terputus. UUID requestId, transaksi/lease dan kuota mengurangi risiko panggilan AI ganda.
- Konteks dan output dibatasi, gambar aktif dikirim sekali per request, judul tidak membutuhkan panggilan AI tambahan. Lihat PANDUAN untuk batas memori percakapan dan penyimpanan.
- UI biru responsif, sidebar dapat disembunyikan, halaman auth, empty/loading/error state. FE terhubung ke API nyata; tidak ada mode dummy pada aplikasi production.

## Hasil otomatis

| Pemeriksaan | Hasil | Lingkungan |
| --- | --- | --- |
| Unit dan integrasi backend | 30 lulus, 0 gagal | Node.js 24.22.3, PostgreSQL 17.12 lokal, Prisma dan OpenAI SDK asli |
| Parser SSE frontend | 3 lulus, 0 gagal | Node test runner |
| Alur browser FE–BE | 12 lulus, 0 gagal; tanpa browser error | Chromium/Playwright, Vite + Express + PostgreSQL lokal |
| Build frontend | Lulus | Vite production build |
| Lint frontend | Lulus | Oxlint |
| Generate/validate Prisma Client | Lulus | Schema terbaru |
| SQL dibanding schema Prisma | Tidak ada drift | Setelah migration diterapkan ke DB lokal sementara |
| Dependency audit FE dan BE | 0 vulnerability yang dilaporkan | Snapshot npm audit saat pengujian; bukan jaminan bebas semua celah |

## Fitur yang diuji

| Area | Cakupan |
| --- | --- |
| Migration | Data legacy tetap utuh, tabel/FK terbentuk, pengulangan SQL gagal atomik, schema SQL konsisten dengan Prisma. |
| Authentication | Register, duplicate email, input tidak valid, password salah, hashing password/token, login/rotasi sesi, reload, logout, sesi kedaluwarsa, cookie HttpOnly. |
| Authorization | Akses tanpa login ditolak; pengguna lain tidak dapat membaca, mengirim pesan, rename, delete, atau mengambil gambar milik pengguna pertama. CSRF dan CORS diperiksa. |
| Upload | Gambar valid, resize dan metadata, file palsu/rusak/terlalu besar, pesan kosong, gambar tetap dapat diambil setelah aplikasi dibuat ulang. |
| Percakapan | Follow-up tanpa upload, gambar baru dalam thread sama, pemilihan gambar lama, penolakan gambar dari thread lain, batas konteks, pencarian judul/isi dan pagination. |
| Streaming | Delta sampai sebelum upstream selesai, penyimpanan hasil dan usage, UTF-8/frame terpotong/CRLF/heartbeat, respons gagal atau malformed, timeout, stop, putus koneksi dan penyimpanan jawaban parsial. |
| Konsistensi/biaya | Retry requestId tidak membuat panggilan AI kedua, dua request bersamaan hanya memperoleh satu lease, kuota harian atomik, rate limit, stale lease pulih, delete cascade tidak menyentuh data lama. |
| Browser | Register/protected route, streaming, reload/sesi/gambar privat, follow-up, drag and drop gambar kedua, pilih gambar lama, rename/search, stop/recovery, buka kembali, retry setelah respons hilang, login/logout/delete. |
| Responsif | Desktop 1440×1000 dan mobile 390×844, sidebar mobile dan layout tanpa overflow horizontal. |

## Yang belum diuji dengan layanan production

- **OpenAI live belum dipanggil.** Tes memakai OpenAI SDK asli menuju server HTTP upstream simulasi di fixture test. Ini menguji payload multimodal, streaming, persistensi, error dan abort; tidak membuktikan akurasi identifikasi, OCR, kualitas jawaban atau token/biaya model yang akan dipilih.
- **Neon milik pengguna tidak diakses atau diubah.** Migration diuji pada PostgreSQL lokal dengan schema awal dan data legacy contoh. Terapkan manual sesuai panduan setelah memeriksa database/branch tujuan.
- **Render dan Vercel belum dideploy/diperiksa secara live.** Perlu verifikasi domain, TLS, forwarding cookie, cold start, timeout dan buffering SSE setelah pengguna menerapkan konfigurasi. URL Render pada vercel.json masih placeholder yang harus diganti.
- Tidak dilakukan load test berskala besar, audit keamanan eksternal, atau pengujian semua browser. Burst rate limiter masih per proses; gunakan satu instance pada konfigurasi ini.

## Menjalankan ulang

Backend: `npm ci`, `npm run prisma:generate`, lalu `npm test`. Fixture menyiapkan PostgreSQL lokal sementara dan tidak memakai URL Neon di .env. Jalankan sebagai pengguna OS biasa.

Frontend: `npm ci`, `npm test`, `npm run lint`, `npm run build`. Untuk browser integration, tempatkan folder FE dan BE sejajar, pasang dependency keduanya, lalu dari FE jalankan `npx playwright install chromium` dan `npm run test:browser`.

Tidak ada migration hosting atau deployment otomatis yang dijalankan. ZIP tidak berisi node_modules, .env asli, credential asli, generated Prisma Client atau build output.
