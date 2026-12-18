#!/usr/bin/env python3
"""Generate the toolbar and notification icons.

The manifest and toolbar use the pixel-exact Study Slime brand assets.
Notifications keep the user's chosen creature.

Build-time helper; nothing here ships in the extension.

Usage:  python3 tools/make_icons.py
"""
import os
import shutil

from pixels import upscale, write_png
from render import GRID, render_pose
from species import SPECIES

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(REPO_ROOT, "assets")
PETS_DIR = os.path.join(OUT_DIR, "pets")

ICON_POSE = {"eyes": "open", "mouth": "smile"}

NATIVE_SIZES = [16, 32, 48]


def icon_set(species, folder, prefix):
    """One creature at every icon size, each composed for its own resolution."""
    # The mid stage — the most recognisable silhouette of the three.
    stage = species.stages[1]
    for size in NATIVE_SIZES:
        pixels = render_pose(ICON_POSE, stage, species, size=size)
        write_png(os.path.join(folder, f"{prefix}-{size}.png"), pixels, size, size)
    large = upscale(render_pose(ICON_POSE, stage, species, size=GRID), 4)
    write_png(os.path.join(folder, f"{prefix}-128.png"), large, 128, 128)


def main():
    os.makedirs(PETS_DIR, exist_ok=True)

    for species in SPECIES:
        icon_set(species, PETS_DIR, species.id)
        print(f"wrote assets/pets/{species.id}-{{16,32,48,128}}.png")

    for size in [*NATIVE_SIZES, 128]:
        name = "store-icon-128.png" if size == 128 else f"symbol-{size}.png"
        shutil.copyfile(os.path.join(REPO_ROOT, "brand", "png", name),
                        os.path.join(OUT_DIR, f"pet-{size}.png"))
    print("copied Study Slime to assets/pet-{16,32,48,128}.png")


if __name__ == "__main__":
    main()
