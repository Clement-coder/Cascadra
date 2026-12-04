#!/usr/bin/env python3
"""Generate the tileable grain textures used by the web dashboard.

The images are procedurally generated (no third-party source), pre-blended
onto each theme's background colour so the browser can tile a plain bitmap.

Usage: python3 scripts/generate-noise.py
"""

from pathlib import Path
import random

from PIL import Image

SIZE = 236
OUT = Path(__file__).resolve().parent.parent / "web" / "public" / "images"

# (file name, base RGB, noise amplitude)
THEMES = [
    ("noise-dark.webp", (16, 18, 20), 10),
    ("noise-light.webp", (235, 236, 238), 4),
]


def generate(name: str, base: tuple[int, int, int], amplitude: int) -> None:
    rng = random.Random(0xC5CA)
    image = Image.new("RGB", (SIZE, SIZE))
    pixels = image.load()
    for y in range(SIZE):
        for x in range(SIZE):
            # A small per-pixel delta plus a hint of per-channel variation.
            delta = rng.uniform(-amplitude, amplitude)
            pixels[x, y] = tuple(
                max(0, min(255, round(channel + delta + rng.uniform(-1.5, 1.5))))
                for channel in base
            )
    OUT.mkdir(parents=True, exist_ok=True)
    image.save(OUT / name, "WEBP", quality=90, method=6)


if __name__ == "__main__":
    for name, base, amplitude in THEMES:
        generate(name, base, amplitude)
        print(f"wrote {OUT / name}")
