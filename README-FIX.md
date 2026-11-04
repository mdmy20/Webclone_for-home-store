
# FIX: Pisah yt-dlp vs SaveTik (Argon)

Masalah kamu: worker.js lama manggil `downloadWithYtDlp` untuk SEMUA source termasuk TikTok.

Fix:
1. Jangan panggil yt-dlp kalau source == tiktok
2. Gunakan router `getWorkerForSource()`
3. TikTok: pakai `downloadDirectStream(targetUrl)` dari savetikProvider
4. YouTube dll: baru boleh `downloadWithYtDlp()`

Contoh di worker.js utama:

```js
const { getWorkerForSource } = require('./adapters/router');

if (getWorkerForSource(job.source) === 'tiktok'){
  rawPath = await tiktokWorker.downloadTikTokDirect(job, selector, jobDir);
} else {
  rawPath = await youtubeWorker.downloadWithYtDlp(job, selector, jobDir, tools);
}
```

- Hapus KNOWN_SEC_UIDS dari cf-worker.mjs, pindah ke .env
- Rename file.gitignore -> .gitignore sudah aku benerin di sini
- wrangler.toml main sudah bener -> cf-worker.mjs
- docker-compose sudah pakai .env bukan .env.example
