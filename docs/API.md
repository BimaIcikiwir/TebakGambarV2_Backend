# Kontrak API v2

Base URL `/api`. Semua POST/PATCH/DELETE wajib header `X-Requested-With: TebakGambar`; origin harus allowlisted. Gunakan credentials include/withCredentials. Cookie HttpOnly dikelola browser, bukan bearer token. ID adalah UUID. Server menentukan userId/role/model.

| Method | Path | Input | Respons |
| --- | --- | --- | --- |
| POST | /auth/register | JSON name (2–80), email, password (10–128) | 201 user + cookie |
| POST | /auth/login | JSON email,password | user + cookie |
| POST | /auth/logout | — | 204, sesi dicabut |
| GET | /auth/me | — | user atau 401 |
| GET | /conversations | q max100, offset default0 | items,hasMore, 30 per halaman |
| POST | /conversations | {} | 201 conversation |
| GET | /conversations/:id | before sequence opsional | conversation,messages,hasMore,processing; 50 terakhir urut naik |
| PATCH | /conversations/:id | title 1–120 | conversation |
| DELETE | /conversations/:id | — | 204; 409 bila sedang streaming |
| POST | /conversations/:id/messages | multipart | SSE |
| GET | /images/:id | — | byte WebP, sesi pemilik diperlukan |

Message multipart: `content` max6000; `requestId` UUID untuk idempotency; `imageIds` JSON string array max2 UUID dari conversation sama; `image` satu file opsional. Jika upload file, referensi lama maksimal1. Content boleh kosong jika ada upload/reference. Jangan menetapkan multipart Content-Type manual agar boundary benar.

SSE normal: `meta` dengan conversation/userMessage/assistant, kemudian `delta` dengan `{text}`, lalu `done` dengan `{messageId,status,finishReason}`. Heartbeat adalah comment `: heartbeat`. Native EventSource tidak dipakai karena POST/multipart; FE menggunakan Fetch ReadableStream.

`meta` memastikan message sudah tersimpan; `done` memastikan hasil dipersist. `finishReason:length` memakai status interrupted. Setelah headers, kegagalan memakai event `error` dengan code/message/status. Sebelum headers, error JSON `{error:{code,message},requestId}` menggunakan HTTP status sesuai masalah.

Kode penting: UNAUTHENTICATED 401, CSRF_REJECTED/CORS_REJECTED 403, NOT_FOUND 404 (juga untuk data pengguna lain), CONVERSATION_BUSY/DUPLICATE_REQUEST 409, UPLOAD_ERROR/STORAGE_LIMIT 413, DAILY_LIMIT/RATE_LIMIT 429.

EOF tanpa done/error bukan sukses. Buka GET conversation setelah transport putus. Kiriman identik dengan hasil belum diketahui memakai requestId yang sama; tidak ada auto-regenerate berbayar. Stop/unmount abort request, server abort upstream dan simpan partial.

Message JSON menyertakan sequence, role, content, status, contextImageIds, finishReason, createdAt dan metadata images. Byte gambar tidak dibawa di JSON history. Upload legacy tidak dilayani publik.
