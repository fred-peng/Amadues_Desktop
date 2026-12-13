"""把 Amadeus 标志合成成方形应用图标（PNG + ICO）。

标志来源：vendor/amadeus-for-dsh/assets/img/amadeus-logo.webp（原作 logo，版权归 MAGES./Nitroplus）
只用于个人自用，不对外分发。
"""

from pathlib import Path

import base64
import io

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "vendor" / "amadeus-for-dsh" / "assets" / "img" / "amadeus-logo.webp"
OUT_DIR = ROOT / "build"
SIZE = 1024


def make_canvas() -> Image.Image:
    """深色径向底 + 暗红描边，衬出橙色的标志。"""
    img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    grad = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(grad)

    cx = cy = SIZE / 2
    max_r = SIZE * 0.72
    for r in range(int(max_r), 0, -4):
        t = r / max_r
        # 中心偏暖，边缘接近纯黑
        color = (
            int(38 * (1 - t) + 12 * t),
            int(22 * (1 - t) + 9 * t),
            int(18 * (1 - t) + 8 * t),
            int(255 * (1 - t * 0.15)),
        )
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=color)

    img.alpha_composite(grad)

    # 圆角遮罩
    mask = Image.new("L", (SIZE, SIZE), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, SIZE - 1, SIZE - 1], radius=int(SIZE * 0.22), fill=255
    )
    out = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)

    # 细边
    border = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ImageDraw.Draw(border).rounded_rectangle(
        [6, 6, SIZE - 7, SIZE - 7],
        radius=int(SIZE * 0.21),
        outline=(185, 75, 67, 200),
        width=8,
    )
    out.alpha_composite(border)
    return out


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    canvas = make_canvas()

    logo = Image.open(SRC).convert("RGBA")
    target_w = int(SIZE * 0.78)
    target_h = int(logo.height * target_w / logo.width)
    logo = logo.resize((target_w, target_h), Image.LANCZOS)

    # 给标志加一点暖光，避免在深底上显得发灰
    glow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    glow.paste(logo, ((SIZE - target_w) // 2, (SIZE - target_h) // 2), logo)
    glow = glow.filter(ImageFilter.GaussianBlur(18))
    canvas.alpha_composite(glow)
    canvas.alpha_composite(logo, ((SIZE - target_w) // 2, (SIZE - target_h) // 2))

    png = OUT_DIR / "icon.png"
    canvas.save(png)

    ico = OUT_DIR / "icon.ico"
    canvas.save(ico, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])

    # 托盘图标：从 1024 缩到 64 再交给 Electron 缩到 16，比直接 1024→16 清楚
    tray = canvas.resize((64, 64), Image.LANCZOS)
    buf = io.BytesIO()
    tray.save(buf, format="PNG", optimize=True)
    tray_b64 = ROOT / "src" / "main" / "assets" / "tray-icon.b64"
    tray_b64.parent.mkdir(parents=True, exist_ok=True)
    tray_b64.write_text(base64.b64encode(buf.getvalue()).decode("ascii"), encoding="ascii")

    print(f"icon.png {png.stat().st_size // 1024} KB")
    print(f"icon.ico {ico.stat().st_size // 1024} KB")
    print(f"tray-icon.b64 {tray_b64.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
