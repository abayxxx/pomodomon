#!/usr/bin/env python3
"""Generate the images used in README.md, straight from the real sprite sheet.

No mock-ups: every pixel here is what the extension actually renders, so the
README can't drift from the art.

Usage:  python3 tools/make_showcase.py
"""
import os
import shutil

from pixels import upscale, write_png
from render import render_pose
from species import BY_ID, SPECIES

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(REPO_ROOT, "docs")

TRANSPARENT = (0, 0, 0, 0)


def compose(frames, scale, gap):
    """Lay rendered frames out in a row with transparent gutters."""
    tiles = [upscale(frame, scale) for frame in frames]
    height = len(tiles[0])
    width = sum(len(t[0]) for t in tiles) + gap * (len(tiles) - 1)

    rows = []
    for y in range(height):
        line = []
        for index, tile in enumerate(tiles):
            if index:
                line.extend([TRANSPARENT] * gap)
            line.extend(tile[y])
        rows.append(line)
    return rows, width, height


def main():
    os.makedirs(OUT_DIR, exist_ok=True)

    # The landing page animates the live sheets, so it needs its own copies —
    # GitHub Pages serves docs/ as the site root and can't reach assets/.
    os.makedirs(os.path.join(OUT_DIR, "pets"), exist_ok=True)
    for species in SPECIES:
        name = f"{species.id}-sheet.png"
        shutil.copyfile(
            os.path.join(REPO_ROOT, "assets", "pets", name),
            os.path.join(OUT_DIR, "pets", name),
        )
    print(f"copied docs/pets/*.png ({len(SPECIES)} sheets)")

    # The five creatures, side by side at their grown stage — the choice is the
    # headline feature, so the README leads with all of them.
    line_up = [
        render_pose({"eyes": "open", "mouth": "smile"}, species.stages[2], species)
        for species in SPECIES
    ]
    rows, w, h = compose(line_up, scale=4, gap=14)
    write_png(os.path.join(OUT_DIR, "species.png"), rows, w, h)
    print(f"wrote docs/species.png ({w}x{h})")

    # The growth arc — the hook the whole product is built on.
    sprout = BY_ID["sprout"]
    stages = [
        render_pose({"eyes": "open", "mouth": "smile"}, stage, sprout)
        for stage in sprout.stages
    ]
    rows, w, h = compose(stages, scale=4, gap=16)
    write_png(os.path.join(OUT_DIR, "stages.png"), rows, w, h)
    print(f"wrote docs/stages.png ({w}x{h})")

    # A few of the moods, at the mid stage.
    mid = sprout.stages[1]
    moods = [
        {"eyes": "closed", "book": True},                                   # studying
        {"eyes": "happy", "mouth": "smile", "blush": True, "sparkle": 0},   # celebrating
        {"eyes": "sad", "mouth": "frown", "dy": 2.2, "squash": 0.07},       # sad
        {"eyes": "closed", "zzz": 1, "dy": 1.4},                            # sleeping
        {"eyes": "closed", "mug": True, "dy": 1.8, "lean": 1.2},            # sipping
        {"gaze_y": -0.9, "gaze": 0.35, "lean": 0.8, "mouth": None, "think": 1},
    ]
    rows, w, h = compose([render_pose(pose, mid, sprout) for pose in moods], scale=3, gap=12)
    write_png(os.path.join(OUT_DIR, "moods.png"), rows, w, h)
    print(f"wrote docs/moods.png ({w}x{h})")


if __name__ == "__main__":
    main()
