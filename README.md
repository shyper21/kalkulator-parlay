# Kalkulator Mix Parlay + Auto OCR Bill & Cek Skor Real-Time

Aplikasi web **Kalkulator Mix Parlay** berbasis **Next.js (App Router)** yang siap di-deploy ke **Vercel**, dirancang jauh lebih mudah dipahami dan dilengkapi fitur **Scan Foto Bill Tiket Parlay (OCR)** serta **Cek Skor Real-Time** untuk tiket yang masih berstatus `Berjalan`.

## Fitur Utama

- **Kalkulator Mix Parlay Lengkap**:
  - Mendukung status: **Berjalan (Live)**, **Menang Full**, **Menang ½**, **Seri**, **Kalah ½**, dan **Kalah Full**.
  - Rincian perkalian odds dan rumus `(Total Odds × Nilai Bet) − Nilai Bet` ditampilkan transparan secara real-time.
  - Dua mode nominal: **Rupiah (`Rp 100.000`)** dan **Kredit Situs (`50.00`)**.
  - Salin ringkasan hasil 1 klik & dukungan **Mode Terang / Gelap**.
- **Scan Foto Bill Tiket Parlay (Hybrid OCR)**:
  - Upload gambar, tarik-lepas (drag & drop), atau tempel screenshot (`Ctrl+V`).
  - **Gratis tanpa API Key**: Otomatis meningkatkan ketajaman gambar (3x upscale + kontras tinggi) dan membaca teks menggunakan `Tesseract.js` di browser dengan parser khusus format tiket parlay Indonesia (SBOBET/SABA/CMD/dll.).
  - **Opsional AI Vision (Akurasi Maksimal)**: Jika `GEMINI_API_KEY` atau `OPENAI_API_KEY` ditambahkan di Environment Variables Vercel, API route `/api/ocr` otomatis menggunakan Vision AI untuk membaca foto buram/miring sekalipun.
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
3. Klik **Deploy** (tidak ada konfigurasi tambahan yang wajib diisi — OCR lokal & cek skor gratis langsung aktif!).

### Environment Variables Opsional (di Vercel Project Settings)

Tambahkan jika ingin meningkatkan akurasi OCR foto kamera atau cakupan liga & statistik Corner:

| Variable | Fungsi |
|---|---|
| `GEMINI_API_KEY` | Mengaktifkan AI Vision (Gemini 2.5 Flash — tersedia free tier) pada `/api/ocr` untuk pembacaan bill yang jauh lebih akurat. |
| `OPENAI_API_KEY` | Alternatif AI Vision (`gpt-4o-mini`) jika tidak memakai Gemini. |
| `API_FOOTBALL_KEY` | Mengaktifkan API-Football di `/api/live-check` untuk cakupan liga lebih luas serta skor babak pertama (HT). |
