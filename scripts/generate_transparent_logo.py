"""
Tiksavegram Transparent Logo Generator
Converts the official source animation 'Tiksavegram Neon Shimmer Animation (2x).gif'
into crystal-clear transparent Animated WebP (8-bit alpha) and transparent fallback GIF (1-bit alpha),
completely removing baked-in dark backgrounds and boundary waves while preserving
liquid glass neon blue-to-purple shimmer and glow reflections.
"""

import os
from PIL import Image, ImageSequence

SOURCE_GIF = r"C:\Users\ASUS\Videos\j\Tiksavegram Neon Shimmer Animation (2x).gif"
ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS_DIR = os.path.join(ROOT_DIR, "public", "assets")
PUBLIC_DIR = os.path.join(ROOT_DIR, "public")

def main():
    if not os.path.exists(SOURCE_GIF):
        print(f"[ERROR] Source GIF not found at {SOURCE_GIF}")
        return

    im = Image.open(SOURCE_GIF)
    frames_raw = [f.convert("RGB") for f in ImageSequence.Iterator(im)]
    durations = [f.info.get("duration", 250) for f in ImageSequence.Iterator(im)]
    if not durations or durations[0] == 0:
        durations = [250] * len(frames_raw)

    print(f"Loaded {len(frames_raw)} frames from source GIF. Durations: {durations}ms")

    # Text bounding window: letters are strictly located inside [154..568, 52..152]
    x_min, x_max = 154, 568
    y_min, y_max = 52, 152
    black_floor = 24
    knee = 85

    processed_rgba = []

    for idx, f in enumerate(frames_raw):
        w, h = f.size
        out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        pin = f.load()
        pout = out.load()

        for y in range(y_min, y_max + 1):
            for x in range(x_min, x_max + 1):
                r, g, b = pin[x, y]
                v = max(r, g, b)

                if v <= black_floor:
                    continue

                if v >= knee:
                    alpha = 255
                else:
                    t = (v - black_floor) / (knee - black_floor)
                    st = t * t * (3.0 - 2.0 * t)
                    alpha = int(st * 255)

                if alpha <= 0:
                    continue

                # Soft spatial edge fade for window perimeter
                edge_dist = min(x - x_min, x_max - x, y - y_min, y_max - y)
                if edge_dist < 4:
                    alpha = int(alpha * (edge_dist / 4.0))

                if alpha <= 0:
                    continue

                a_norm = alpha / 255.0
                scale = 1.0 / (a_norm ** 0.55)
                r_out = min(255, int(r * scale))
                g_out = min(255, int(g * scale))
                b_out = min(255, int(b * scale))

                pout[x, y] = (r_out, g_out, b_out, alpha)

        processed_rgba.append(out)

    os.makedirs(ASSETS_DIR, exist_ok=True)

    # 1. Save Animated WebP (8-bit alpha)
    webp_assets_path = os.path.join(ASSETS_DIR, "tiksavegram-logo.webp")
    webp_public_path = os.path.join(PUBLIC_DIR, "tiksavegram-logo.webp")

    processed_rgba[0].save(
        webp_assets_path,
        "WEBP",
        save_all=True,
        append_images=processed_rgba[1:],
        duration=durations,
        loop=0,
        lossless=True,
        quality=100,
        method=6,
    )
    processed_rgba[0].save(
        webp_public_path,
        "WEBP",
        save_all=True,
        append_images=processed_rgba[1:],
        duration=durations,
        loop=0,
        lossless=True,
        quality=100,
        method=6,
    )
    print(f"[OK] Generated {webp_assets_path} ({os.path.getsize(webp_assets_path)} bytes)")

    # 2. Save Fallback GIF (transparent background palette index 0)
    frames_p = []
    for rgba in processed_rgba:
        alpha = rgba.split()[3]
        mask = Image.eval(alpha, lambda a: 255 if a >= 60 else 0)
        rgb = rgba.convert("RGB")
        p_img = rgb.quantize(colors=255, method=Image.MEDIANCUT)
        palette = p_img.getpalette()[: 255 * 3]
        new_palette = [0, 0, 0] + palette[: 254 * 3]
        p_data = list(p_img.getdata())
        m_data = list(mask.getdata())
        new_data = [
            (p + 1 if p < 254 else 254) if m > 0 else 0
            for p, m in zip(p_data, m_data)
        ]
        gif_frame = Image.new("P", rgba.size, 0)
        gif_frame.putpalette(new_palette)
        gif_frame.putdata(new_data)
        frames_p.append(gif_frame)

    gif_assets_path = os.path.join(ASSETS_DIR, "tiksavegram-logo.gif")
    gif_public_path = os.path.join(PUBLIC_DIR, "tiksavegram-logo.gif")

    frames_p[0].save(
        gif_assets_path,
        "GIF",
        save_all=True,
        append_images=frames_p[1:],
        duration=durations,
        loop=0,
        transparency=0,
        disposal=2,
    )
    frames_p[0].save(
        gif_public_path,
        "GIF",
        save_all=True,
        append_images=frames_p[1:],
        duration=durations,
        loop=0,
        transparency=0,
        disposal=2,
    )
    print(f"[OK] Generated {gif_assets_path} ({os.path.getsize(gif_assets_path)} bytes)")

if __name__ == "__main__":
    main()
