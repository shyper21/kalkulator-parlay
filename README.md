# Kalkulator Mix Parlay + Auto OCR Bill & Cek Skor Real-Time

Aplikasi web **Kalkulator Mix Parlay** berbasis **Next.js (App Router)** yang siap di-deploy ke **Vercel**, dirancang jauh lebih mudah dipahami dan dilengkapi fitur **Scan Foto Bill & Tempel Teks Tiket Parlay (Mode Hybrid + OpenRouter Gratis)** serta **Cek Skor Real-Time**.

## Fitur Utama

- **Kalkulator Mix Parlay Lengkap**:
  - Mendukung status: **Berjalan (Live)**, **Menang Full**, **Menang ½**, **Seri**, **Kalah ½**, dan **Kalah Full**.
  - Rincian perkalian odds dan rumus `(Total Odds × Nilai Bet) − Nilai Bet` ditampilkan transparan secara real-time.
  - Dua mode nominal: **Rupiah (`Rp 100.000`)** dan **Kredit Situs (`50.00`)**.
  - Salin ringkasan hasil 1 klik & dukungan **Mode Terang / Gelap**.
- **Scan Foto Bill & Tempel Teks Parlay (Mode Hybrid)**:
  - **Parser Lokal Instan (0 ms, tanpa kuota):** Langsung mengenali format screenshot/bill Indonesia (`Sepak Bola / ... @2.95 Berjalan`) maupun format teks Inggris (`Parlay Ref No / h 2.25 @ 1.45 / OverUnder / WON / HALF WON / DRAW`).
  - **OpenRouter Gratis (`openrouter/free` — $0):** Jika `OPENROUTER_API_KEY` diset di Vercel, aplikasi otomatis menggunakan **Free Models Router** OpenRouter untuk memindai **foto/screenshot bill** dan **teks dengan format baru** tanpa biaya (dengan fallback ke model `:free` lain dan OCR lokal `Tesseract.js` di browser jika sedang rate-limit).
  - **Notifikasi Nilai Bet Kosong:** Jika tiket tidak mencantumkan nominal taruhan, aplikasi otomatis menampilkan pengingat agar Anda mengisi Nilai Bet secara manual.
- **Cek Skor Real-Time (`/api/live-check`)**:
  - Memeriksa skor live & hasil akhir pertandingan sepak bola via feed skor publik (tanpa API key untuk liga-liga utama seperti EPL, LaLiga, Serie A, MLS, Liga Turki, dll.) dan mengevaluasi otomatis pasaran **1X2**, **Handicap (termasuk voor ¼ / ¾)**, dan **Besar/Kecil (Over/Under)**.
  - Mendukung **Auto-Refresh 60 detik** saat masih ada partai berstatus `Berjalan`.
  - Dilengkapi fitur **Hitung dari Skor** (input skor manual) di tiap kartu partai untuk pasaran khusus seperti **Corners (Tendangan Sudut)** atau liga kecil.

## Menjalankan Secara Lokal

```bash
npm install
npm run dev
```

Buka `http://localhost:3000`.

## Deploy ke Vercel

1. Push repository ini ke GitHub (`shyper21/kalkulator-parlay`).
2. Masuk ke [Vercel](https://vercel.com/new) dan import repository `shyper21/kalkulator-parlay`.
3. Klik **Deploy** (OCR lokal & cek skor gratis langsung aktif tanpa setting wajib).

### Environment Variables Opsional (di Vercel Project Settings)

Tambahkan di **Vercel → Settings → Environment Variables** lalu klik **Redeploy**:

| Variable | Fungsi |
|---|---|
| `OPENROUTER_API_KEY` | **(Disarankan — Gratis $0)** Mengaktifkan Mode Hybrid AI Vision & parser teks format baru menggunakan **`openrouter/free`** (Free Models Router OpenRouter yang otomatis memilih model gratis aktif). |
| `OPENROUTER_MODEL` | *(Opsional)* Override model OpenRouter, default `openrouter/free`. Aplikasi hanya mengizinkan `openrouter/free` atau model berakhiran `:free` agar tidak pernah terkena biaya. |
| `GEMINI_API_KEY` | Alternatif AI Vision (Gemini 2.5 Flash — tersedia free tier) jika tidak memakai OpenRouter. |
| `OPENAI_API_KEY` | Alternatif AI Vision (`gpt-4o-mini`). |
| `API_FOOTBALL_KEY` | Mengaktifkan API-Football di `/api/live-check` untuk cakupan liga lebih luas serta skor babak pertama (HT). |
