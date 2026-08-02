#!/usr/bin/env python3
"""Generate the images used in README.md, straight from the real sprite sheet.

No mock-ups: every pixel here is what the extension actually renders, so the
README can't drift from the art.

Usage:  python3 tools/make_showcase.py
"""
import os
import shutil

from pixels import upscale, write_png
from render import STAGES, render_pose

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

    # The landing page animates the live sheet, so it needs its own copy —
    # GitHub Pages serves docs/ as the site root and can't reach assets/.
    sheet = os.path.join(REPO_ROOT, "assets", "pet-sheet.png")
    shutil.copyfile(sheet, os.path.join(OUT_DIR, "pet-sheet.png"))
    print("copied docs/pet-sheet.png")

    # The growth arc — the hook the whole product is built on.
    stages = [render_pose({"eyes": "open", "mouth": "smile"}, stage) for stage in STAGES]
    rows, w, h = compose(stages, scale=4, gap=16)
    write_png(os.path.join(OUT_DIR, "stages.png"), rows, w, h)
    print(f"wrote docs/stages.png ({w}x{h})")

    # A few of the moods, at the mid stage.
    mid = STAGES[1]
    moods = [
        {"eyes": "closed", "book": True},                                   # studying
        {"eyes": "happy", "mouth": "smile", "blush": True, "sparkle": 0},   # celebrating
        {"eyes": "sad", "mouth": "frown", "dy": 2.2, "squash": 0.07},       # sad
        {"eyes": "closed", "zzz": 1, "dy": 1.4},                            # sleeping
        {"eyes": "closed", "mug": True, "dy": 1.8, "lean": 1.2},            # sipping
        {"gaze_y": -0.9, "gaze": 0.35, "lean": 0.8, "mouth": None, "think": 1},
    ]
    rows, w, h = compose([render_pose(pose, mid) for pose in moods], scale=3, gap=12)
    write_png(os.path.join(OUT_DIR, "moods.png"), rows, w, h)
    print(f"wrote docs/moods.png ({w}x{h})")


if __name__ == "__main__":
    main()
