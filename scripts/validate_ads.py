import sys

headlines = [
    "Download Video TikTok Jernih",
    "TikTok Tanpa Watermark HD",
    "Simpan TikTok Kualitas Asli",
    "Download TikTok FHD 1080p",
    "Video TikTok 60fps & HDR",
    "Unduh TikTok Bebas Watermark",
    "Backup Konten TikTok Akun",
    "Download Audio MP3 TikTok",
    "Download Foto Slide TikTok",
    "Unduh Cepat Tanpa Aplikasi",
    "Tiksavegram Downloader Asli",
    "Simpan Video Milik Sendiri",
]

descriptions = [
    "Unduh video TikTok kualitas asli hingga FHD 1080p tanpa watermark. Format jernih & instan!",
    "Backup video TikTok milik Anda dalam resolusi tertinggi asli. Proses cepat, aman & gratis!",
    "Ambil audio MP3 jernih dan foto slide carousel TikTok secara utuh tanpa kompresi buram.",
    "Unduh seluruh postingan TikTok Anda dalam file ZIP rapi. Praktis, cepat & bebas watermark!",
]

sitelinks = [
    {
        "title": "TikTok Kualitas Asli",
        "desc1": "Unduh resolusi hingga FHD 1080p",
        "desc2": "Video jernih 60fps tanpa watermark",
    },
    {
        "title": "Download MP3 TikTok",
        "desc1": "Ekstrak lagu audio TikTok jernih",
        "desc2": "Simpan suara original format MP3",
    },
    {
        "title": "Unduh Foto & Slide",
        "desc1": "Simpan foto carousel TikTok utuh",
        "desc2": "Download semua gambar dalam ZIP",
    },
    {
        "title": "Backup Akun Media Pack",
        "desc1": "Arsipkan postingan akun profil",
        "desc2": "Paket ZIP rapi langsung tersimpan",
    },
]

print("### VALIDASI HEADLINES (Maks 30 Karakter)")
print("| No | Headline | Karakter | Batas | Status |")
print("|---|---|:---:|:---:|:---:|")
all_h_pass = True
for idx, h in enumerate(headlines, 1):
    c = len(h)
    ok = c <= 30
    if not ok:
        all_h_pass = False
    print(f"| H{idx:02d} | `{h}` | {c} | 30 | {'PASS' if ok else 'FAIL'} |")

print("\n### VALIDASI DESCRIPTIONS (Maks 90 Karakter)")
print("| No | Deskripsi | Karakter | Batas | Status |")
print("|---|---|:---:|:---:|:---:|")
all_d_pass = True
for idx, d in enumerate(descriptions, 1):
    c = len(d)
    ok = c <= 90
    if not ok:
        all_d_pass = False
    print(f"| D{idx:02d} | `{d}` | {c} | 90 | {'PASS' if ok else 'FAIL'} |")

print("\n### VALIDASI SITELINKS (Judul Maks 25, Baris 1 & 2 Maks 35)")
print("| No | Elemen | Teks | Karakter | Batas | Status |")
print("|---|---|---|:---:|:---:|:---:|")
all_s_pass = True
for idx, s in enumerate(sitelinks, 1):
    t_len = len(s["title"])
    d1_len = len(s["desc1"])
    d2_len = len(s["desc2"])
    t_ok = t_len <= 25
    d1_ok = d1_len <= 35
    d2_ok = d2_len <= 35
    if not (t_ok and d1_ok and d2_ok):
        all_s_pass = False
    print(f"| S{idx} | Judul | `{s['title']}` | {t_len} | 25 | {'PASS' if t_ok else 'FAIL'} |")
    print(f"| S{idx} | Baris 1 | `{s['desc1']}` | {d1_len} | 35 | {'PASS' if d1_ok else 'FAIL'} |")
    print(f"| S{idx} | Baris 2 | `{s['desc2']}` | {d2_len} | 35 | {'PASS' if d2_ok else 'FAIL'} |")

total_ok = all_h_pass and all_d_pass and all_s_pass
print(f"\n**Hasil Keseluruhan Validasi Karakter**: {'100% PASS' if total_ok else 'FAIL'}")
if not total_ok:
    sys.exit(1)
