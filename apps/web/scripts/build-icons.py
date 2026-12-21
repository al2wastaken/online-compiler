"""Yüklenebilir uygulama (PWA) ikonlarını static/favicon.svg'deki çizimden PNG olarak üretir.

Kullanım:  python apps/web/scripts/build-icons.py apps/web/static
Gerekli:   Pillow

Üretilenler:
  icon-192.png, icon-512.png    : köşeleri yuvarlatılmış ikon (favicon.svg ile aynı; "any")
  icon-maskable-512.png         : tam kare mavi zemin, çizim ortadaki güvenli alanda (Android kırpması için "maskable")
Çizim 32x32'lik favicon ölçüsünde tanımlıdır; kenarlar yumuşak olsun diye 4 kat büyük çizilip küçültülür.
"""

import os
import sys

from PIL import Image, ImageDraw

BLUE = (36, 86, 214, 255)  # #2456d6 (favicon.svg)
WHITE = (255, 255, 255, 255)
SUPERSAMPLE = 4


def draw_icon(size: int, maskable: bool) -> Image.Image:
    big = size * SUPERSAMPLE
    image = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    if maskable:
        draw.rectangle((0, 0, big, big), fill=BLUE)
        # Güvenli alan: merkezdeki %80'lik daire; çizim biraz küçültülüp ortalanır.
        scale = big / 32 * 0.72
        offset = (big - 32 * scale) / 2
    else:
        scale = big / 32
        offset = 0.0
        draw.rounded_rectangle((0, 0, big - 1, big - 1), radius=7 * scale, fill=BLUE)

    def point(x: float, y: float) -> tuple[float, float]:
        return (offset + x * scale, offset + y * scale)

    width = round(3 * scale)
    radius = width / 2

    def stroke(points: list[tuple[float, float]]) -> None:
        draw.line(points, fill=WHITE, width=width, joint="curve")
        for x, y in points:  # stroke-linecap: round
            draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=WHITE)

    stroke([point(8.5, 10), point(14.5, 16), point(8.5, 22)])
    stroke([point(17.5, 22), point(24, 22)])

    return image.resize((size, size), Image.LANCZOS)


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("Kullanım: python build-icons.py <static klasörü>")
    target = sys.argv[1]
    outputs = {
        "icon-192.png": draw_icon(192, maskable=False),
        "icon-512.png": draw_icon(512, maskable=False),
        "icon-maskable-512.png": draw_icon(512, maskable=True),
    }
    for name, image in outputs.items():
        path = os.path.join(target, name)
        image.save(path, optimize=True)
        print(f"{path}: {os.path.getsize(path)} bayt")


if __name__ == "__main__":
    main()
