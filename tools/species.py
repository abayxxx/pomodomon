"""The five creatures.

render.py knows how to draw *a* pet; this file says what each one is. A species
is a palette, a silhouette, a face position, and a handful of parts drawn behind
, on, and in front of the body. Nothing here knows anything about animation —
the pose vocabulary is shared, which is what lets one set of curves in
make_sprites.py drive all five.

They are deliberately spread across shape, not colour. Five recolours of the
same dome would be worthless: the point of choosing is that the choice shows.

  sprout  a soft green dome            the original
  ember   snout, spines, tail, wings   horizontal, reptilian
  volt    upright, tall ears, zigzag   mammal proportions
  wisp    floats, hem dissolves        no ground contact at all
  bolt    rounded box, one visor       hard edges, barely squashes

Wisp and bolt are the two that prove the abstraction holds: one has no ground
line, the other has no squash. Anything else can be built on the same bones.
"""
import math

from render import (
    Stage,
    dome,
    ellipse_sdf,
    oklch,
    paint_inside,
    round_box_sdf,
    smooth_min,
)


class Species:
    """One creature: how it is coloured, shaped, faced, and decorated."""

    def __init__(
        self,
        id,
        label,
        blurb,
        ramp,
        ink,
        *,
        rx,
        ry,
        seat=0.52,
        depth=7.4,
        hover=0.0,
        squash=1.0,
        grounded=True,
        glossy=True,
        has_mouth=True,
        face_style="eyes",
        eye_size=0.25,
        eye_spread=0.40,
        eye_lift=-0.02,
        face_dx=0.0,
        mouth_drop=0.32,
        mouth_dx=0.0,
        blush_spread=0.60,
        blush_drop=0.24,
        silhouette=None,
        behind=(),
        over=(),
        front=(),
        stages=(),
    ):
        self.id = id
        self.label = label
        self.blurb = blurb
        self.ramp = ramp
        self.ink = ink
        self.rx = rx
        self.ry = ry
        self.seat = seat
        self.depth = depth
        self.hover = hover
        self.squash = squash
        self.grounded = grounded
        self.glossy = glossy
        self.has_mouth = has_mouth
        self.face_style = face_style
        self.eye_size = eye_size
        self.eye_spread = eye_spread
        self.eye_lift = eye_lift
        self.face_dx = face_dx
        self.mouth_drop = mouth_drop
        self.mouth_dx = mouth_dx
        self.blush_spread = blush_spread
        self.blush_drop = blush_drop
        self._silhouette = silhouette or _dome_body
        self.behind = list(behind)
        self.over = list(over)
        self.front = list(front)
        self.stages = list(stages)

    def silhouette(self, body, px, py):
        return self._silhouette(body, px, py)


def _dome_body(body, px, py):
    """The default: one ellipse, sat flat on the ground line."""
    return body.cut_to_ground(
        ellipse_sdf(px, py, body.cx, body.cy, body.rx, body.ry), py
    )


# Growth is the same arc for everyone: a smaller body with proportionally
# larger eyes grows into a bigger body with smaller ones. Only the props differ.
GROWTH = ((0.76, 1.12), (0.89, 1.00), (1.00, 0.92))


def _stages(*props):
    return [
        Stage(name, GROWTH[i][0], GROWTH[i][1], **props[i])
        for i, name in enumerate(("baby", "mid", "grown"))
    ]


# =============================================================== sprout =======
# The original. Left exactly as it was drawn, so an existing pet does not
# silently change shape when its owner updates.

SPROUT_RAMP = {
    "core": oklch(0.960, 0.115, 118),
    "light": oklch(0.910, 0.145, 128),
    "base": oklch(0.855, 0.155, 138),
    "shade": oklch(0.780, 0.150, 148),
    "deep": oklch(0.690, 0.135, 154),
    "outline": oklch(0.300, 0.055, 158),
}

SPROUT_INK = {
    "eye": oklch(0.250, 0.060, 265),
    "blush": oklch(0.760, 0.130, 32),
    "mouth": oklch(0.640, 0.190, 28),
    "accent": oklch(0.850, 0.150, 85),
    "accent_sh": oklch(0.700, 0.140, 68),
    "shadow": oklch(0.780, 0.090, 150, alpha=90),
    "cap_red": oklch(0.620, 0.200, 28),
    "cap_yellow": oklch(0.860, 0.170, 95),
    "cap_blue": oklch(0.560, 0.160, 255),
    "cap_green": oklch(0.720, 0.180, 145),
    "cap_brim": oklch(0.640, 0.170, 145),
    "ball_cap": oklch(0.560, 0.150, 255),
    "ball_brim": oklch(0.430, 0.120, 258),
}


def sprout_scarf(canvas, body, species, stage, pose):
    """A band following the body, so it reads as worn rather than pasted on."""
    if not stage.prop("scarf") or pose.get("hide_scarf"):
        return
    y0 = body.cy + body.ry * 0.42
    thickness = max(2, round(3 * body.unit))
    for y in range(int(y0), int(y0 + thickness)):
        for x in range(canvas.size):
            px, py = x + 0.5, y + 0.5
            d = body.sdf(px, py)
            if d > 0:
                continue
            if d > -1.15 * body.unit:
                canvas.put(x, y, species.ink["accent_sh"])
            else:
                top = y < y0 + thickness * 0.5
                canvas.put(x, y, species.ink["accent"] if top else species.ink["accent_sh"])


def sprout_hat(canvas, body, species, stage, pose):
    kind = stage.prop("hat")
    ink = species.ink
    u = body.unit

    if kind == "beanie":
        # Segments run out from the centre, as they do on the real thing, so the
        # stripes stay symmetrical however wide the hat gets.
        half = body.rx * 0.62
        base = body.cy - body.ry + 1.7 * u

        def segment(x):
            d = abs(x + 0.5 - body.cx) / max(half, 0.001)
            if d < 0.28:
                return ink["cap_green"]
            if d < 0.55:
                return ink["cap_blue"]
            if d < 0.80:
                return ink["cap_yellow"]
            return ink["cap_red"]

        dome(canvas, body, base, 4.4 * u, half, segment)
        canvas.rect(body.cx - half - u, base, body.cx + half + u, base + 1.2 * u, ink["cap_brim"])
        apex = base - 4.4 * u
        canvas.rect(body.cx - 0.5 * u, apex - 1.6 * u, body.cx + 0.5 * u, apex, ink["cap_green"])
        canvas.rect(body.cx - 3.4 * u, apex - 2.4 * u, body.cx + 3.4 * u, apex - 1.4 * u, ink["cap_blue"])
        canvas.rect(body.cx - 0.8 * u, apex - 2.6 * u, body.cx + 0.8 * u, apex - 1.2 * u, ink["cap_green"])

    elif kind == "ballcap":
        half = body.rx * 0.66
        base = body.cy - body.ry + 1.9 * u
        dome(canvas, body, base, 4.2 * u, half, lambda _x: ink["ball_cap"])
        # A long brim jutting right: that overhang is the whole silhouette of a
        # baseball cap, and without it the crown just reads as a bowl.
        canvas.rect(body.cx - half * 0.1, base, body.cx + half + 4.2 * u, base + 1.6 * u, ink["ball_brim"])
        canvas.rect(body.cx - 0.6 * u, base - 4.7 * u, body.cx + 0.6 * u, base - 3.8 * u, ink["ball_brim"])

    elif kind == "mortarboard":
        top = body.cy - body.ry
        edge = species.ramp["outline"]
        # Widths follow the body, so the cap turns with it on a spin instead of
        # hovering at full width over a sliver.
        crown = body.rx * 0.30
        board = body.rx * 0.56
        canvas.rect(body.cx - crown, top - 1.6 * u, body.cx + crown, top + 1.2 * u, edge)
        canvas.rect(body.cx - board, top - 3 * u, body.cx + board, top - 1.6 * u, edge)
        canvas.rect(body.cx + board - u, top - 1.6 * u, body.cx + board, top + 1.4 * u, ink["accent"])
        canvas.rect(
            body.cx + board - 1.5 * u, top + 1.4 * u,
            body.cx + board + 0.5 * u, top + 2.6 * u, ink["accent_sh"],
        )


SPROUT = Species(
    "sprout", "Sprout",
    "A soft green thing that likes books and quiet afternoons.",
    SPROUT_RAMP, SPROUT_INK,
    rx=12.0, ry=10.6,
    over=(sprout_scarf,),
    front=(sprout_hat,),
    stages=_stages(
        {"hat": "beanie"},
        {"hat": "ballcap"},
        {"hat": "mortarboard", "scarf": True},
    ),
)


# ================================================================ ember =======
# A dragon. Horizontal where sprout is round: a snout pushes the silhouette
# sideways, a tail balances it, and the spines break the smooth top edge.

EMBER_RAMP = {
    "core": oklch(0.955, 0.095, 88),
    "light": oklch(0.895, 0.145, 70),
    "base": oklch(0.820, 0.175, 50),
    "shade": oklch(0.720, 0.185, 38),
    "deep": oklch(0.610, 0.165, 30),
    "outline": oklch(0.300, 0.080, 28),
}

EMBER_INK = {
    "eye": oklch(0.250, 0.070, 60),
    "blush": oklch(0.720, 0.150, 30),
    "mouth": oklch(0.450, 0.150, 25),
    "accent": oklch(0.880, 0.165, 92),
    "accent_sh": oklch(0.740, 0.170, 70),
    "shadow": oklch(0.760, 0.090, 45, alpha=90),
}


def _ember_snout(body):
    return (
        body.cx + body.rx * 0.78,
        body.cy + body.ry * 0.36,
        body.rx * 0.44,
        body.ry * 0.31,
    )


def ember_body(body, px, py):
    """Head and muzzle, joined but not merged.

    The blend radius is the whole trick. Melt them together generously and you
    get one wide blob; keep it tight and the muzzle stays a muzzle, which is
    the single feature doing the work of "this is a reptile, not a slime".
    """
    head = ellipse_sdf(px, py, body.cx, body.cy, body.rx, body.ry)
    sx, sy, srx, sry = _ember_snout(body)
    snout = ellipse_sdf(px, py, sx, sy, srx, sry)
    return body.cut_to_ground(smooth_min(head, snout, 0.85 * body.scale * body.unit), py)


def ember_tail(canvas, body, species, stage, pose):
    """Discs of decreasing size, curling up and away behind the body."""
    u = body.unit
    steps = 5
    for i in range(steps):
        t = i / (steps - 1)
        # Starts at the flank and climbs away from it — a tail tucked against
        # the body is a tail nobody can see.
        x = body.cx - body.rx * (0.80 + 0.68 * t)
        y = body.ground - (1.4 + 6.4 * t * t) * body.scale * u
        r = (2.4 - 1.6 * t) * body.scale * u
        canvas.disc(x, y, r, species.ramp["shade"] if t < 0.5 else species.ramp["deep"])
    canvas.disc(
        body.cx - body.rx * 1.52, body.ground - 8.4 * body.scale * u,
        1.6 * body.scale * u, species.ink["accent"],
    )


def ember_wings(canvas, body, species, stage, pose):
    """Only the grown one flies. Behind the body, so they read as far wings."""
    if not stage.prop("wings"):
        return
    u = body.unit
    # Rooted high on the back and sweeping up and out, so they read as wings
    # raised behind the creature rather than limbs sticking out of its sides.
    root_y = body.cy - body.ry * 0.30
    for side in (-1, 1):
        root_x = body.cx + side * body.rx * 0.18
        tip_x = body.cx + side * body.rx * 1.12
        canvas.tri(
            root_x, root_y,
            tip_x, body.cy - body.ry * 1.62,
            root_x + side * body.rx * 0.62, body.cy - body.ry * 0.30 + 3.0 * u,
            species.ramp["deep"],
        )
        # A lit leading edge stops the membrane reading as a flat shard.
        canvas.tri(
            root_x, root_y,
            tip_x, body.cy - body.ry * 1.62,
            root_x + side * body.rx * 0.30, body.cy - body.ry * 0.86,
            species.ink["accent_sh"],
        )


def ember_ridge(canvas, body, species, stage, pose):
    """Spines along the back. The broken top edge is most of "reptile"."""
    u = body.unit
    size = (1.7 + 0.5 * stage.prop("horn", 0)) * body.scale * u
    for i in range(3):
        f = -0.72 + i * 0.24
        bx = body.cx + body.rx * f
        by = body.cy - body.ry * math.sqrt(max(0.0, 1 - f * f)) + 0.8 * u
        # Outline dark, not accent: an orange spine on an orange back is a
        # spine nobody sees.
        canvas.tri(bx - size * 0.85, by, bx + size * 0.85, by,
                   bx - size * 0.35, by - size * 1.9, species.ramp["outline"])


def ember_horns(canvas, body, species, stage, pose):
    """Nubs, then horns, then a proper pair — the growth tell."""
    u = body.unit
    horn = stage.prop("horn", 0)
    size = (1.3 + 1.0 * horn) * body.scale * u
    top = body.cy - body.ry
    for side in (-1, 1):
        bx = body.cx + side * body.rx * 0.34
        canvas.tri(
            bx - size * 0.55, top + 1.1 * u,
            bx + size * 0.55, top + 1.1 * u,
            bx - size * 0.75, top - size * 1.5,
            species.ramp["outline"],
        )


def ember_nostril(canvas, body, species, stage, pose):
    if pose.get("narrow", 0.0) >= 0.55:
        return
    sx, sy, srx, _ = _ember_snout(body)
    canvas.put(sx + srx * 0.55, sy - 0.6 * body.unit, species.ramp["outline"])


EMBER = Species(
    "ember", "Ember",
    "A small dragon. Hoards bookmarks instead of gold.",
    EMBER_RAMP, EMBER_INK,
    rx=11.0, ry=9.4, seat=0.50, depth=6.8,
    eye_size=0.22, eye_spread=0.31, eye_lift=-0.14, face_dx=0.04,
    mouth_drop=0.40, mouth_dx=0.74,
    blush_spread=0.0,
    silhouette=ember_body,
    behind=(ember_tail, ember_wings),
    front=(ember_ridge, ember_horns, ember_nostril),
    stages=_stages(
        {"horn": 0},
        {"horn": 1},
        {"horn": 2, "wings": True},
    ),
)


# ================================================================= volt =======
# Upright and tall where the others are wide, with ears that carry the whole
# silhouette and cheek patches doing the work a hat does elsewhere.

VOLT_RAMP = {
    "core": oklch(0.975, 0.075, 105),
    "light": oklch(0.935, 0.135, 98),
    "base": oklch(0.885, 0.170, 90),
    "shade": oklch(0.800, 0.170, 80),
    "deep": oklch(0.690, 0.150, 70),
    "outline": oklch(0.320, 0.070, 68),
}

VOLT_INK = {
    "eye": oklch(0.230, 0.055, 60),
    "blush": oklch(0.680, 0.190, 32),
    "mouth": oklch(0.400, 0.120, 30),
    "accent": oklch(0.870, 0.160, 80),
    "accent_sh": oklch(0.700, 0.150, 55),
    "shadow": oklch(0.780, 0.080, 85, alpha=90),
}


def volt_ears(canvas, body, species, stage, pose):
    """Behind the body, so the base is hidden and they read as attached."""
    u = body.unit
    kind = stage.prop("ears", "round")
    height = {"round": 3.2, "point": 5.4, "long": 7.4}[kind] * body.scale * u
    width = 2.3 * body.scale * u
    top = body.cy - body.ry + 1.4 * u
    for side in (-1, 1):
        bx = body.cx + side * body.rx * 0.48
        apex_x = bx + side * width * 0.8
        apex_y = top - height
        canvas.tri(bx - width * 0.7, top + 2.0 * u, bx + width * 0.7, top + 2.0 * u,
                   apex_x, apex_y, species.ramp["base"])
        if kind != "round":
            # A dark tip is what stops a long ear reading as a horn.
            canvas.tri(apex_x - side * width * 0.5, apex_y + height * 0.34,
                       apex_x + side * width * 0.1, apex_y + height * 0.34,
                       apex_x, apex_y, species.ramp["outline"])


def volt_tail(canvas, body, species, stage, pose):
    """A blocky zigzag. Straight lines beside a round body read as electric."""
    u = body.unit
    seg = 2.2 * body.scale * u
    # Starts past the flank: drawn behind the body, anything inside the
    # silhouette is simply painted over.
    x = body.cx + body.rx * 1.02
    y = body.ground - 2.2 * u
    c = species.ramp["base"]
    edge = species.ramp["deep"]
    canvas.rect(x, y, x + seg * 1.7, y + seg * 0.75, c)
    canvas.rect(x + seg * 1.1, y - seg * 0.85, x + seg * 1.85, y + seg * 0.1, c)
    canvas.rect(x + seg * 1.6, y - seg * 1.9, x + seg * 2.5, y - seg * 0.95, edge)


def volt_cheeks(canvas, body, species, stage, pose):
    """The signature marking. Clipped to the body so it never spills."""
    if pose.get("narrow", 0.0) >= 0.55:
        return
    r = body.rx * 0.21
    for side in (-1, 1):
        paint_inside(
            canvas, species,
            body.cx + side * body.rx * 0.64,
            body.cy + body.ry * 0.18,
            r, species.ink["blush"],
        )


def volt_collar(canvas, body, species, stage, pose):
    if not stage.prop("collar"):
        return
    u = body.unit
    y0 = body.cy + body.ry * 0.56
    for y in range(int(y0), int(y0 + max(2, round(2.4 * u)))):
        for x in range(canvas.size):
            if body.sdf(x + 0.5, y + 0.5) <= 0:
                canvas.put(x, y, species.ink["accent_sh"])


VOLT = Species(
    "volt", "Volt",
    "All ears and enthusiasm. Sparks when it gets excited.",
    VOLT_RAMP, VOLT_INK,
    rx=9.2, ry=11.2, seat=0.55, depth=6.6,
    eye_size=0.30, eye_spread=0.42, eye_lift=-0.12,
    mouth_drop=0.28,
    blush_spread=0.0,
    behind=(volt_ears, volt_tail),
    over=(volt_cheeks, volt_collar),
    stages=_stages(
        {"ears": "round"},
        {"ears": "point"},
        {"ears": "long", "collar": True},
    ),
)


# ================================================================= wisp =======
# The one that never touches the ground. No contact shadow, and the bottom edge
# dissolves into a wave instead of sitting flat — everything the other four do
# to look planted, this one does in reverse.

WISP_RAMP = {
    "core": oklch(0.975, 0.045, 305),
    "light": oklch(0.930, 0.085, 300),
    "base": oklch(0.870, 0.115, 293),
    "shade": oklch(0.765, 0.125, 288),
    "deep": oklch(0.650, 0.125, 283, alpha=242),
    "outline": oklch(0.345, 0.075, 285, alpha=225),
}

WISP_INK = {
    "eye": oklch(0.270, 0.070, 290),
    "blush": oklch(0.820, 0.090, 320),
    "mouth": oklch(0.520, 0.130, 300),
    "accent": oklch(0.900, 0.090, 300),
    "accent_sh": oklch(0.740, 0.110, 295),
    "shadow": oklch(0.800, 0.060, 295, alpha=0),
}


def wisp_body(body, px, py):
    """An ellipse whose hem is a wave rather than a ground line."""
    d = ellipse_sdf(px, py, body.cx, body.cy, body.rx, body.ry)
    u = body.unit
    hem = body.ground - body.hover * 0.35 + 1.5 * body.scale * u * math.sin(
        (px / max(u, 0.001)) * 1.15
    )
    # A hard max, not the soft one every grounded species uses: the hem should
    # cut cleanly rather than fillet into a flat base.
    return max(d, py - hem)


def wisp_motes(canvas, body, species, stage, pose):
    if not stage.prop("motes"):
        return
    u = body.unit
    for dx, dy, r in ((-1.35, -0.35, 1.3), (1.28, 0.15, 1.0)):
        canvas.disc(
            body.cx + body.rx * dx, body.cy + body.ry * dy,
            r * body.scale * u, species.ramp["shade"],
        )


def wisp_hood(canvas, body, species, stage, pose):
    if not stage.prop("hood"):
        return
    u = body.unit
    # Sits well clear of the eyes. A hood low enough to touch them turns the
    # whole creature into an anonymous lump.
    base = body.cy - body.ry * 0.56
    dome(canvas, body, base, body.ry * 0.62, body.rx * 0.80,
         lambda _x: species.ramp["shade"])
    canvas.rect(body.cx - body.rx * 0.80, base, body.cx + body.rx * 0.80,
                base + 1.0 * u, species.ramp["deep"])


def wisp_halo(canvas, body, species, stage, pose):
    """A ring above the head — drawn as a flat ellipse outline, not a disc."""
    if not stage.prop("halo"):
        return
    u = body.unit
    cy = body.cy - body.ry - 3.2 * u
    rx = body.rx * 0.60
    ry = 1.5 * body.scale * u
    for y in range(int(cy - ry - 1), int(cy + ry + 2)):
        for x in range(int(body.cx - rx - 1), int(body.cx + rx + 2)):
            d = ellipse_sdf(x + 0.5, y + 0.5, body.cx, cy, rx, ry)
            if -0.9 * u <= d <= 0.15 * u:
                canvas.put(x, y, species.ink["accent"])


WISP = Species(
    "wisp", "Wisp",
    "Drifts a little above everything. Very calm, slightly translucent.",
    WISP_RAMP, WISP_INK,
    rx=10.2, ry=10.0, seat=0.44, depth=6.9,
    hover=2.6, grounded=False,
    eye_size=0.26, eye_spread=0.38, eye_lift=-0.08,
    mouth_drop=0.26,
    blush_spread=0.58, blush_drop=0.20,
    silhouette=wisp_body,
    behind=(wisp_motes,),
    front=(wisp_hood, wisp_halo),
    stages=_stages(
        {},
        {"hood": True, "motes": True},
        {"hood": True, "motes": True, "halo": True},
    ),
)


# ================================================================= bolt =======
# A machine. Square where everything else is round, one lit visor instead of two
# eyes, and it barely takes the squash curve at all — it bobs on its suspension
# rather than wobbling like a jelly.

BOLT_RAMP = {
    "core": oklch(0.960, 0.018, 230),
    "light": oklch(0.905, 0.028, 235),
    "base": oklch(0.835, 0.038, 240),
    "shade": oklch(0.720, 0.045, 245),
    "deep": oklch(0.600, 0.048, 250),
    "outline": oklch(0.285, 0.035, 250),
}

BOLT_INK = {
    "eye": oklch(0.220, 0.030, 250),
    "visor": oklch(0.860, 0.135, 205),
    "blush": oklch(0.780, 0.090, 210),
    "mouth": oklch(0.400, 0.060, 240),
    "accent": oklch(0.860, 0.135, 205),
    "accent_sh": oklch(0.660, 0.120, 215),
    "shadow": oklch(0.760, 0.030, 250, alpha=90),
}


def bolt_body(body, px, py):
    """A rounded box. The corners are the entire character."""
    r = 2.6 * body.scale * body.unit
    d = round_box_sdf(px, py, body.cx, body.cy, body.rx, body.ry, r)
    return body.cut_to_ground(d, py)


def bolt_rivets(canvas, body, species, stage, pose):
    if pose.get("narrow", 0.0) >= 0.55:
        return
    u = body.unit
    for side in (-1, 1):
        canvas.disc(
            body.cx + side * body.rx * 0.78, body.cy + body.ry * 0.58,
            max(0.9, 1.0 * body.scale * u), species.ramp["deep"],
        )


def bolt_antenna(canvas, body, species, stage, pose):
    if not stage.prop("antenna"):
        return
    u = body.unit
    top = body.cy - body.ry
    height = 3.4 * body.scale * u
    canvas.rect(body.cx - 0.5 * u, top - height, body.cx + 0.5 * u, top, species.ramp["shade"])
    canvas.disc(body.cx, top - height - 1.2 * u, 1.9 * body.scale * u, species.ramp["outline"])
    canvas.disc(body.cx, top - height - 1.2 * u, 1.2 * body.scale * u, species.ink["accent"])


def bolt_fins(canvas, body, species, stage, pose):
    if not stage.prop("fins"):
        return
    u = body.unit
    # Low and stubby: side vents, not wings. Anything that sweeps upward off a
    # box reads as flight, which is the wrong idea entirely.
    for side in (-1, 1):
        x = body.cx + side * body.rx
        depth = 2.6 * body.scale * u
        canvas.rect(
            min(x, x + side * depth), body.cy + body.ry * 0.08,
            max(x, x + side * depth), body.cy + body.ry * 0.62,
            species.ramp["shade"],
        )
        canvas.rect(
            min(x, x + side * depth), body.cy + body.ry * 0.50,
            max(x, x + side * depth), body.cy + body.ry * 0.62,
            species.ramp["deep"],
        )


BOLT = Species(
    "bolt", "Bolt",
    "A small study machine. Runs a clean, quiet loop.",
    BOLT_RAMP, BOLT_INK,
    rx=10.4, ry=9.8, seat=0.50, depth=7.0,
    squash=0.28, glossy=False, has_mouth=False,
    face_style="visor", eye_lift=-0.06,
    blush_spread=0.0,
    silhouette=bolt_body,
    over=(bolt_rivets,),
    front=(bolt_fins, bolt_antenna),
    stages=_stages(
        {},
        {"antenna": True},
        {"antenna": True, "fins": True},
    ),
)


# --- the registry ------------------------------------------------------------
# Order is load-bearing: src/common/species.js mirrors it, and sprout must stay
# first because it is the default every existing profile falls back to.

SPECIES = [SPROUT, EMBER, VOLT, WISP, BOLT]

BY_ID = {species.id: species for species in SPECIES}
DEFAULT_ID = SPROUT.id
