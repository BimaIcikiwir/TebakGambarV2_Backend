# TebakGambar Backend

**Multimodal AI Chat Assistant — Upload, Discover, and Ask.**

Pengembangan backend existing Express ESM + Prisma/PostgreSQL + OpenAI Chat Completions. Mulai dari [PANDUAN.md](PANDUAN.md). Kontrak API: [docs/API.md](docs/API.md). Hasil validasi: [HASIL_PENGUJIAN.md](HASIL_PENGUJIAN.md).

| Lokasi | Tanggung jawab |
| --- | --- |
| server.js / src/app.js | Lifecycle proses, konfigurasi Express, dependency injection test |
| src/routes | Route, auth guard, rate limit, upload middleware |
| src/validation | Validasi body/query/UUID dengan Zod |
| src/controllers | HTTP, cookie, protokol SSE |
| src/services/authService.js | Scrypt, token sesi, expiry dan logout |
| src/services/conversationService.js | Ownership, transaksi, kuota, lease, riwayat |
| src/services/contextService.js | Jendela teks dan gambar aktif |
| src/services/openaiService.js | Integrasi existing: gambar data URI + Chat Completions, streaming/abort |
| src/services/imageService.js | Decode/kompresi, penyimpanan dan akses gambar privat |
| src/middleware | CSRF, auth, upload, centralized error handling |
| src/lib/prisma.js | Adapter PostgreSQL dengan connectionString |
| prisma/schema.prisma / migration.sql | Schema dan SQL additive manual |

Alur pesan memeriksa sesi dan pemilik sebelum buffering/decode. Transaksi menyimpan user message, placeholder assistant, quota dan lease. Setelah commit, konteks disusun dan OpenAI dipanggil. Delta diteruskan melalui SSE, hasil dipersist sebelum done. Tidak menahan transaksi selama menunggu model.

User mempunyai Session/Conversation/DailyUsage; Conversation mempunyai Message; Message mempunyai ImageAsset. ImagePrediction lama dipertahankan tanpa akses publik atau owner otomatis. Semua konten diakses dengan identitas dari sesi, bukan userId dari client.

Lock baris user menggunakan urutan konsisten, unique requestId mencegah duplikasi, dan token lease mencegah stream lama menimpa stream baru. Context dibatasi, gambar dikompresi, quota harian persisten, output dibatasi, SDK retry dimatikan.

File dan layer existing dipertahankan/dikembangkan, bukan mengganti framework. Endpoint prediksi/history anonim digantikan chat privat; uploads tidak lagi static. Adapter MariaDB dan service OpenAI alternatif yang tidak digunakan dibuang. OpenAI SDK/Multer/Sharp dan patch Prisma ditingkatkan karena advisory dependency; tetap menggunakan API Chat Completions yang sama. Override effect 3.22.6 memperbaiki dependency toolchain Prisma tanpa mengganti Prisma major.

ZIP tidak memuat generated Prisma Client, dist, node_modules, .env asli atau koleksi upload legacy. Data database lama serta arsip original tetap utuh.

Rujukan: [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create), [Prisma driver adapters](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/database-drivers).
