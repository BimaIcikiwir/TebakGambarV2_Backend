# Panduan TebakGambar

**Multimodal AI Chat Assistant — Upload, Discover, and Ask.**

Project existing tetap memakai React + Vite + Tailwind + React Router + Axios di FE, serta Express ESM + Prisma + Neon PostgreSQL + OpenAI Chat Completions di BE. Tidak ada deployment atau perubahan langsung pada Neon pengguna.

## Setup singkat

1. Ekstrak `TebakGambar-FE.zip` dan `TebakGambar-BE.zip` sebagai dua folder sejajar. Gunakan Node.js 22.12+ atau 24.x.
2. Pada kedua folder, salin `.env.example` menjadi `.env`. Windows: `copy .env.example .env`. Git Bash/Linux: `cp .env.example .env`.
3. Isi BE `DATABASE_URL`, `OPENAI_API_KEY`, dan `OPENAI_MODEL`. API key hanya di BE.
4. Jalankan seluruh `migration.sql` secara manual di SQL Editor Neon (lihat bagian berikut).
5. Jalankan BE dan FE di terminal berbeda.

Backend:

```bash
cd TebakGambar-BE
npm ci
npm run prisma:generate
npm run prisma:validate
npm run dev
```

Frontend:

```bash
cd TebakGambar-FE
npm ci
npm run dev
```

Buka `http://localhost:5173`, daftar akun, lalu mulai chat. Backend memakai port 3000. `/health` mengecek proses, tanpa memanggil OpenAI; bukan pemeriksaan kelengkapan schema database.

**Credential source awal:** `.env.example` pada ZIP backend awal berisi connection string dengan password pada komentar. Nilai itu sudah dibuang dari hasil akhir. Jika password tersebut masih aktif, ganti di Neon dan perbarui konfigurasi deployment kamu.

## SQL migration Neon

- Pilih project, branch, dan database yang tepat; pastikan `public.image_predictions` ada. Siapkan backup/branch sebelum penerapan.
- Tempel **seluruh** `migration.sql` ke SQL Editor dan jalankan **sekali**. Transaksi `BEGIN`/`COMMIT` menjaga penerapan atomik. Jika gagal, jangan menjalankan statement sisanya secara terpisah.
- SQL menambah users, sessions, conversations, messages, image_assets, daily_usage, enum, indexes, unique constraints dan foreign keys. Tabel/kolom/baris `image_predictions` tidak diubah atau dihapus.
- Riwayat lama tidak dikaitkan otomatis dengan akun baru. Endpoint history/predict anonim dan static uploads lama ditutup; data lama tetap tersimpan di DB.
- Jika database benar-benar kosong, terapkan SQL initial di `prisma/migrations/20261018115609_init_ke_neon/migration.sql` terlebih dahulu, baru migration baru.
- Setelah SQL selesai, `npm run prisma:generate` menghasilkan Prisma Client tanpa mengubah database. Jangan menjalankan `prisma db push`, `migrate reset`, atau `migrate dev` pada Neon.
- Eksekusi SQL kedua akan gagal secara atomik, bukan mengabaikan schema berbeda secara diam-diam.

Salinan SQL yang identik ada di `prisma/migrations/20261204000000_multimodal_chat/migration.sql`. Untuk pengguna tracking Prisma Migrate, **setelah** SQL manual berhasil dan schema diperiksa, migration dapat dicatat applied dengan:

```bash
npx prisma migrate resolve --applied 20261204000000_multimodal_chat
```

Ini hanya mencatat status. Jika database belum memiliki history Prisma, baseline migration initial hanya setelah memastikan schema initial memang diterapkan. Jangan menjalankan `migrate deploy` dengan history yang tidak konsisten. Alur manual SQL Editor + Prisma Client tidak mewajibkan resolve. Tidak ada migration otomatis dalam start/build.

## Environment backend

```dotenv
DATABASE_URL=postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require
OPENAI_API_KEY=ISI_API_KEY_KAMU
OPENAI_MODEL=ISI_MODEL_VISION_YANG_TERSEDIA
PORT=3000
NODE_ENV=development
TRUST_PROXY=0
COOKIE_SAME_SITE=lax
```

Model wajib mendukung gambar, Chat Completions, streaming dan `max_completion_tokens`. Tidak ada model hardcoded. `OPENAI_VISION_MODEL` existing masih diterima sebagai fallback bila `OPENAI_MODEL` kosong. Untuk model reasoning, budget token output juga dapat dipakai reasoning.

| Variabel | Fungsi/default |
| --- | --- |
| `DATABASE_URL` | Connection string Neon runtime/pooled. Pertahankan parameter TLS yang diberikan Neon. |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | Wajib; hanya di backend. |
| `CORS_ORIGINS` | Origin FE dipisahkan koma, tanpa path/trailing slash; default mencakup localhost dan kedua domain FE existing. |
| `COOKIE_SAME_SITE` | `lax` untuk proxy same-origin. `none` hanya untuk API lintas situs dengan HTTPS production. |
| `SESSION_DAYS` | 7 hari, maksimum 5 sesi aktif per akun. |
| `TRUST_PROXY` | 0 lokal; 1 untuk konfigurasi Render yang disiapkan. Verifikasi jumlah trusted proxy pada hosting. |
| `AI_DAILY_LIMIT` | 60 request generasi/pengguna/hari, reset 00:00 UTC / 07:00 WIB. Request diterima yang gagal upstream tetap dihitung. |
| `AI_MAX_OUTPUT_TOKENS` | 1200, dapat diubah sesuai model/budget. |
| `AI_CONTEXT_MESSAGES` / `AI_CONTEXT_CHARS` | 20 pesan terbaru / 24.000 karakter teks histori. Bukan token counter presisi. |
| `AI_IMAGE_DETAIL` | `auto`; `high` untuk detail/OCR atau `low` jika cukup. |
| `AI_TIMEOUT_MS` | 90.000 ms, batas konfigurasi maksimum 120.000 ms. |
| `USER_STORAGE_MB` | 50 MB gambar terkompresi per pengguna. |

Autentikasi menggunakan token acak 256-bit dalam cookie HttpOnly, dengan hash SHA-256 token di database. Password memakai scrypt + salt. Tidak membutuhkan JWT secret. Token tidak disimpan dalam localStorage atau dikirim melalui query URL.

Variabel lama `DATABASE_HOST`, `DATABASE_USERNAME`, `DATABASE_PASSWORD`, `DATABASE_NAME` dihapus karena runtime PostgreSQL existing sudah memakai DATABASE_URL. Adapter MariaDB yang tidak digunakan juga dihapus.

## Environment frontend dan deployment

```dotenv
VITE_API_URL=
API_PROXY_TARGET=http://localhost:3000
```

Biarkan `VITE_API_URL` kosong. Browser memakai `/api` melalui proxy same-origin. `API_PROXY_TARGET` hanya untuk Vite development dan tidak masuk bundle client. Jangan menaruh API key pada `VITE_*`.

**Render backend:** build `npm ci --include=dev && npm run build`, start `npm start`, health `/health`. Atur `NODE_ENV=production`, `TRUST_PROXY=1`, `COOKIE_SAME_SITE=lax`, dan tiga environment wajib. Render mengatur PORT. `render.yaml` tersedia sebagai referensi, tidak dijalankan otomatis.

**Vercel frontend:** framework Vite, build `npm run build`, output `dist`. Ganti placeholder `https://YOUR-RENDER-SERVICE.onrender.com` dalam **`vercel.json`** dengan URL Render BE kamu. Pertahankan `VITE_API_URL` kosong. Rewrite `/api` harus sebelum fallback SPA. Tanpa mengganti placeholder, API production belum dapat diakses.

Pertahankan domain **projects.tebakgambar.ariabimadarmawan.my.id** pada project Vercel existing dan masukkan origin HTTPS itu dalam CORS. Origin Vercel preview perlu diizinkan eksplisit jika dipakai login. Tidak ada perubahan DNS/domain/deployment yang sudah dilakukan.

Cookie production: `__Host-tebakgambar`, HttpOnly, Secure, Path `/`, tanpa Domain. Proxy same-origin menghindari ketergantungan cookie pihak ketiga. Jika memakai VITE_API_URL langsung ke Render, perlu `COOKIE_SAME_SITE=none` dan HTTPS; browser masih dapat memblokir cookie lintas situs.

SSE memakai `text/event-stream`, `no-cache, no-transform`, `X-Accel-Buffering: no`, flush headers dan heartbeat 15 detik. Endpoint tidak memakai compression. Timeout, buffering, forwarding cookie, TLS, cold start serta custom domain pada Render/Vercel asli masih harus diperiksa setelah deployment kamu.

## Penyimpanan, konteks, dan biaya

- Satu PNG/JPEG/WebP statis per pesan, maksimum 5 MB dan 25 megapiksel. MIME dan isi file diperiksa dengan decoder; file palsu/rusak ditolak.
- Gambar dirotasi sesuai orientasi, metadata dibuang, sisi maksimal 2048 px, WebP kualitas 85, maksimal hasil 1.500.000 byte. Hasil terlalu besar ditolak dengan instruksi mengurangi ukuran gambar.
- Gambar disimpan sebagai BYTEA pada PostgreSQL; tidak bergantung filesystem Render dan tidak perlu credential storage lain. Endpoint gambar memerlukan sesi pemilik. Object storage privat lebih cocok untuk skala besar; versi ini memakai kuota agar ukuran DB terkendali.
- Batas: 100 conversation/pengguna, 500 message/conversation (user + assistant), 12 gambar/conversation. Hapus conversation menghapus message/gambar terkait, tanpa memengaruhi legacy.
- Default konteks gambar memakai dua gambar terbaru. **Bahas gambar ini** memilih gambar lama tanpa reupload; maksimal dua gambar aktif, atau satu gambar lama ditambah satu unggahan baru.
- Histori disimpan lengkap. Model menerima jendela pesan/karakter terbaru dan gambar aktif; bukan memori tanpa batas. Jika detail teks lama keluar jendela, pengguna perlu mengingatkan. Tidak ada summarization berbayar tersembunyi.
- Gambar aktif dikirim sekali per request, bukan pada setiap pesan lama. Satu panggilan OpenAI per generasi; judul otomatis berasal dari teks, tanpa model tambahan. Tidak ada retry otomatis SDK.
- SSE `meta` dikirim setelah message disimpan; `done` setelah jawaban dipersist. Jawaban terputus disimpan sebagai interrupted/failed. Checkpoint kira-kira 1,5 detik ketika token datang; crash dapat kehilangan token setelah checkpoint terakhir. Lease kedaluwarsa dipulihkan saat chat dibuka/dilanjutkan.
- UUID requestId mencegah request identik memanggil AI dua kali. Retry dengan isi sama mempertahankan ID; 409 DUPLICATE_REQUEST membuka pesan yang telah tersimpan.
- Kuota harian, storage, dan lease berada di DB. Rate limit IP/auth dan burst masih in-memory; konfigurasi yang diuji satu instance. Multi-instance memerlukan shared rate-limit store. Batas per akun tidak menahan pendaftaran banyak akun; CAPTCHA/verifikasi email tidak ditambahkan di luar scope.

## Pengujian

BE: `npm ci`, `npm run prisma:generate`, `npm test`. Fixture membuat PostgreSQL 17 lokal sementara; tidak membaca URL Neon dari `.env`. Jalankan sebagai user biasa, bukan root. Embedded PostgreSQL hanya dev dependency.

FE: `npm test`, `npm run lint`, `npm run build`. Browser integration: FE dan BE harus sejajar, dependency keduanya terpasang, lalu `npx playwright install chromium` dan `npm run test:browser` dari FE. Script menyalakan Vite, Express dan PostgreSQL pada port localhost sementara. Hanya HTTP upstream OpenAI disimulasikan. Production tidak memiliki mode mock.

Lihat `HASIL_PENGUJIAN.md`. OpenAI dengan credential nyata (termasuk akurasi OCR/identifikasi), Neon production, dan hosting production belum diuji. Tidak ada klaim bahwa hasil model simulasi membuktikan akurasi AI.
