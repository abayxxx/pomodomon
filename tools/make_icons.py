#!/usr/bin/env python3
"""Generate the toolbar and notification icons.

The pet is a distance field rather than a bitmap, so each icon is rendered
natively at its own resolution — the 16px icon is composed for 16px instead of
being a mushy downscale of a bigger one. 128 is the exception: it upscales the
32px render 4x so it keeps the chunky look the rest of the UI has, rather than
turning smooth.

Two sets come out of this:

  assets/pet-*.png         the default, and the only icons manifest.json can
                           name — a manifest is static, so this is what a fresh
                           install shows before anyone chooses anything.
  assets/pets/<id>-*.png   one set per creature, swapped in at runtime with
                           chrome.action.setIcon when a species is picked.

Build-time helper; nothing here ships in the extension.

Usage:  python3 tools/make_icons.py
"""
import os

from pixels import upscale, write_png
from render import GRID, render_pose
from species import DEFAULT_ID, SPECIES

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
        if species.id == DEFAULT_ID:
            # manifest.json can only name static paths, so the default creature
            # also lands at the top level under the names the manifest uses.
            icon_set(species, OUT_DIR, "pet")
            print("wrote assets/pet-{16,32,48,128}.png (manifest default)")


if __name__ == "__main__":
    main()
