#!/usr/bin/env python3
"""Generate assets/pet-sheet.png — the pet's animation sheet.

Animations are easing curves over pose parameters rather than hand-drawn
frames; tools/render.py turns one pose into one image. That is what makes 8
frames per animation affordable: the in-betweens are computed, so motion can
ease instead of stepping linearly.

Layout: one animation per row, frames left to right, rows in stage-major order
(every animation for the baby, then the mid stage, then the grown one).
src/common/sprite.js mirrors ANIMATION_NAMES and finds a row at
stage * len(ANIMATION_NAMES) + index.

Usage:  python3 tools/make_sprites.py
"""
import math
import os

from pixels import tile, write_png
from render import GRID, STAGES, assert_eyes_fit, bounce, ease_in_out, render_pose

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(REPO_ROOT, "assets")

FRAMES = 8
# Each 32px frame becomes 64px on the sheet, which is how it's displayed.
SCALE = 2

# Order is load-bearing: ROW in src/common/sprite.js mirrors it.
ANIMATION_NAMES = [
    "idle",
    "study",
    "celebrate",
    "sad",
    "sleep",
    "wave",
    "doodle",
    "sip",
    "stretch",
    "peek",
    "bounce",
    "think",
    "wobble",
    "shake",
    "nap",
    "cheer",
    "spin",
]


def _phase(index):
    """Frame index as a 0..1 position around the loop."""
    return index / FRAMES


def idle(i):
    t = _phase(i)
    # A full breath per loop, with the blink on the last beat.
    return {
        "squash": 0.055 * math.sin(2 * math.pi * t),
        "eyes": "closed" if i == FRAMES - 2 else "open",
    }


def study(i):
    t = _phase(i)
    return {
        "dy": 0.9 * math.sin(2 * math.pi * t),
        "squash": 0.03 * math.sin(2 * math.pi * t),
        "eyes": "closed",
        "book": True,
    }


def celebrate(i):
    # Two hops a loop. Squash on landing is what sells the weight.
    t = (i % (FRAMES // 2)) / (FRAMES // 2)
    lift = bounce(t)
    return {
        "dy": -7.0 * lift,
        "squash": 0.14 * (1 - lift) - 0.06 * lift,
        "eyes": "happy",
        "mouth": "smile",
        "blush": True,
        "sparkle": i % 2,
    }


def sad(i):
    t = _phase(i)
    # Slumped and barely moving — the point is that it looks deflated.
    return {
        "dy": 2.2 + 0.35 * math.sin(2 * math.pi * t),
        "squash": 0.07,
        "eyes": "sad",
        "mouth": "frown",
    }


def sleep(i):
    t = _phase(i)
    return {
        "dy": 1.4,
        "squash": 0.06 * math.sin(2 * math.pi * t),
        "eyes": "closed",
        # The z's drift up over the loop and leave the frame.
        "zzz": int(ease_in_out(t) * 6),
    }


def wave(i):
    t = _phase(i)
    # Eased so it slows at each extreme, the way a real wave does.
    return {
        "lean": 2.6 * math.sin(2 * math.pi * t),
        "squash": -0.04 * abs(math.sin(2 * math.pi * t)),
        "eyes": "happy",
        "mouth": "smile",
        "blush": True,
    }


def doodle(i):
    t = _phase(i)
    # The page fills up, then turns over and starts again.
    return {
        "dy": 0.7 * math.sin(4 * math.pi * t),
        "eyes": "closed",
        "book": True,
        "marks": min(3, i // 2),
    }


def sip(i):
    t = _phase(i)
    # Lean down to the mug, hold, come back up.
    dip = ease_in_out(min(1.0, abs(math.sin(math.pi * t)) * 1.3))
    return {
        "dy": 1.8 * dip,
        "lean": 1.2 * dip,
        "squash": 0.05 * dip,
        "eyes": "closed",
        "mug": True,
    }


def stretch(i):
    t = _phase(i)
    # One long yawn: tall and narrow at the peak, mouth open, eyes shut.
    lift = math.sin(math.pi * t)
    peak = lift > 0.55
    return {
        "dy": -1.8 * lift,
        # Negative squash is a stretch — taller, narrower, same volume.
        "squash": -0.13 * lift,
        "eyes": "closed" if peak else "open",
        "mouth": "open" if peak else "smile",
    }


def peek(i):
    t = _phase(i)
    # Looking about the room: eyes lead, body follows a little late.
    swing = math.sin(2 * math.pi * t)
    return {
        "gaze": swing,
        "lean": 0.9 * math.sin(2 * math.pi * t - 0.6),
        "eyes": "open",
        "mouth": "smile",
    }


def bounce_pose(i):
    # Two small delighted hops — celebrate's little cousin, minus the sparkles.
    t = (i % (FRAMES // 2)) / (FRAMES // 2)
    lift = bounce(t)
    return {
        "dy": -4.0 * lift,
        "squash": 0.10 * (1 - lift) - 0.04 * lift,
        "eyes": "happy",
        "mouth": "smile",
        "blush": True,
    }


def think(i):
    t = _phase(i)
    # Eyes up, head tilted, and a "?" drifting above — the prop is what makes
    # this legible; a tilt on its own reads as nothing at 64px.
    return {
        "gaze_y": -0.9,
        "gaze": 0.35 * math.sin(2 * math.pi * t),
        "lean": 0.8,
        "eyes": "open",
        "mouth": None,
        "think": int(ease_in_out(t) * 2),
    }


def wobble(i):
    t = _phase(i)
    # Pure jelly: two full squash cycles a loop, nothing else moving.
    return {
        "squash": 0.13 * math.sin(4 * math.pi * t),
        "eyes": "open",
        "mouth": "smile",
    }


def shake(i):
    t = _phase(i)
    # A quick "no" — fast enough to read as a shake rather than a lean.
    return {
        "lean": 2.4 * math.sin(4 * math.pi * t),
        "squash": 0.04,
        "eyes": "closed",
        "mouth": "frown",
    }


def nap(i):
    t = _phase(i)
    # Collapsed almost flat and breathing slowly. Distinct from `sleep`, which
    # sits upright with z's — this one has given up entirely.
    return {
        "squash": 0.30 + 0.04 * math.sin(2 * math.pi * t),
        "dy": 0.6,
        "eyes": "closed",
        "mouth": None,
    }


def cheer(i):
    t = _phase(i)
    # Reaching up on the spot, sparkles included. Celebrate hops; this one
    # stays planted, so the two don't read as the same animation.
    lift = math.sin(math.pi * t)
    return {
        "squash": -0.16 * lift,
        "dy": -1.2 * lift,
        "eyes": "happy",
        "mouth": "open",
        "blush": True,
        "sparkle": i % 2,
    }


def spin(i):
    t = _phase(i)
    # A turn on the spot: width collapses to nothing and comes back, which at
    # this size reads as rotation. The face hides while it's edge-on.
    return {
        "narrow": abs(math.sin(math.pi * t * 2)) * 0.92,
        "eyes": "happy",
        "mouth": "smile",
    }


BUILDERS = {
    "idle": idle,
    "study": study,
    "celebrate": celebrate,
    "sad": sad,
    "sleep": sleep,
    "wave": wave,
    "doodle": doodle,
    "sip": sip,
    "stretch": stretch,
    "peek": peek,
    "bounce": bounce_pose,
    "think": think,
    "wobble": wobble,
    "shake": shake,
    "nap": nap,
    "cheer": cheer,
    "spin": spin,
}


def main():
    sheet_rows = []
    labels = []
    for stage in STAGES:
        assert_eyes_fit(stage)
        for name in ANIMATION_NAMES:
            build = BUILDERS[name]
            frames = [render_pose(build(i), stage) for i in range(FRAMES)]
            sheet_rows.append(frames)
            labels.append(f"{stage.name} {name}")

    os.makedirs(OUT_DIR, exist_ok=True)
    rows, width, height = tile(sheet_rows, SCALE, frame_px=GRID)
    write_png(os.path.join(OUT_DIR, "pet-sheet.png"), rows, width, height)

    print(f"wrote assets/pet-sheet.png ({width}x{height})")
    print(f"  {len(STAGES)} stages x {len(ANIMATION_NAMES)} animations = {len(labels)} rows")
    print(f"  {FRAMES} frames of {GRID * SCALE}px")


if __name__ == "__main__":
    main()
