#!/usr/bin/env python3
"""Generate the toolbar/notification icons in assets/.

The pet is a distance field rather than a bitmap, so each icon is rendered
natively at its own resolution — the 16px icon is composed for 16px instead of
being a mushy downscale of a bigger one. 128 is the exception: it upscales the
32px render 4x so it keeps the chunky look the rest of the UI has, rather than
turning smooth.

Build-time helper; nothing here ships in the extension.

Usage:  python3 tools/make_icons.py
"""
import os

from pixels import upscale, write_png
from render import GRID, STAGES, render_pose

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(REPO_ROOT, "assets")

# The mid stage — the most recognisable silhouette of the three.
ICON_STAGE = STAGES[1]
ICON_POSE = {"eyes": "open", "mouth": "smile"}

NATIVE_SIZES = [16, 32, 48]


def main():
    os.makedirs(OUT_DIR, exist_ok=True)

    for size in NATIVE_SIZES:
        pixels = render_pose(ICON_POSE, ICON_STAGE, size=size)
        write_png(os.path.join(OUT_DIR, f"pet-{size}.png"), pixels, size, size)
        print(f"wrote assets/pet-{size}.png (rendered natively)")

    large = upscale(render_pose(ICON_POSE, ICON_STAGE, size=GRID), 4)
    write_png(os.path.join(OUT_DIR, "pet-128.png"), large, 128, 128)
    print("wrote assets/pet-128.png (4x of the 32px render)")


if __name__ == "__main__":
    main()
