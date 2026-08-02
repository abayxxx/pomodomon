"""Procedural renderer for the pet — signed distance fields, computed shading.

The pet is not drawn pixel by pixel. Its body is a signed distance field, which
is resolution independent (so a 16px icon is composed for 16px rather than
downscaled from a bigger bitmap) and gives a genuinely round silhouette instead
of a hand-stepped one. Everything else falls out of arithmetic:

  * **Silhouette** is a dome: an ellipse smoothly intersected with the ground
    line, so it sits flat and reads as something soft resting on a surface.
  * **Shading** is a glow from the middle outward rather than a side light —
    brightest at the centre, deepening toward the rim, the way light scatters
    through something translucent. The bright core is nudged up and left so the
    form still reads as lit from somewhere.
  * **Colour** is an OKLCH ramp whose hue rotates as it darkens: a pale
    yellow-green core through to a deep green rim. Perceptual steps, so the
    bands look evenly spaced.
  * **Squash preserves volume**: the body widens as it flattens, so it reads as
    soft rather than as a rectangle changing height.

Proportions follow the character reference: a wide low dome, eyes about a third
of the body's width carrying several catchlights, a small coral mouth, coral
blush, and a soft contact shadow.

Poses are parameters, so animation is easing functions over those parameters
rather than 192 separate drawings.

Build-time only; the extension ships PNGs.
"""
import math

# Source grid. Everything below is in these units; the sheet upscales 2x.
GRID = 32

# The line the pet sits on.
GROUND = 25.0


# --- colour ------------------------------------------------------------------

def _linear_to_srgb(c):
    c = max(0.0, min(1.0, c))
    return 12.92 * c if c <= 0.0031308 else 1.055 * (c ** (1 / 2.4)) - 0.055


def oklch(lightness, chroma, hue_deg, alpha=255):
    """OKLCH -> sRGB. Perceptual steps, so a ramp reads as evenly spaced."""
    hue = math.radians(hue_deg)
    a = chroma * math.cos(hue)
    b = chroma * math.sin(hue)

    l_ = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m_ = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s_ = (lightness - 0.0894841775 * a - 1.2914855480 * b) ** 3

    r = 4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_
    g = -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_
    bl = -0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_

    return (
        round(_linear_to_srgb(r) * 255),
        round(_linear_to_srgb(g) * 255),
        round(_linear_to_srgb(bl) * 255),
        alpha,
    )


# Body ramp: pale yellow-green core (hue 118) deepening to a saturated green rim
# (hue 154). Warm in the light, cool at the edge.
RAMP = {
    "core": oklch(0.960, 0.115, 118),
    "light": oklch(0.910, 0.145, 128),
    "base": oklch(0.855, 0.155, 138),
    "shade": oklch(0.780, 0.150, 148),
    "deep": oklch(0.690, 0.135, 154),
    "outline": oklch(0.300, 0.055, 158),
}

INK = {
    "eye": oklch(0.250, 0.060, 265),
    "eye_hi": (255, 255, 255, 255),
    "blush": oklch(0.760, 0.130, 32),
    "mouth": oklch(0.640, 0.190, 28),
    "paper": oklch(0.965, 0.030, 92),
    "paper_sh": oklch(0.860, 0.045, 84),
    "accent": oklch(0.850, 0.150, 85),
    "accent_sh": oklch(0.700, 0.140, 68),
    "mark": oklch(0.450, 0.060, 250),
    # Propeller beanie, in the toy-primary colours those actually come in.
    "cap_red": oklch(0.620, 0.200, 28),
    "cap_yellow": oklch(0.860, 0.170, 95),
    "cap_blue": oklch(0.560, 0.160, 255),
    "cap_green": oklch(0.720, 0.180, 145),
    "cap_brim": oklch(0.640, 0.170, 145),
    # Baseball cap.
    "ball_cap": oklch(0.560, 0.150, 255),
    "ball_brim": oklch(0.430, 0.120, 258),
    # Soft contact shadow on the ground.
    "shadow": oklch(0.780, 0.090, 150, alpha=90),
}

TRANSPARENT = (0, 0, 0, 0)

# Tone bands by normalised depth: the middle of the body is deepest in the field
# and brightest in colour, the rim shallowest and deepest in colour.
BANDS = [(0.74, "core"), (0.52, "light"), (0.32, "base"), (0.15, "shade"), (0.0, "deep")]

# The glow's centre is nudged up and left so the form still reads as lit.
GLOW_OFFSET = (-1.5, -2.0)


# --- growth stages -----------------------------------------------------------

class Stage:
    """A stage is the same creature at a different size, not a new drawing.

    Younger reads as younger through proportion: a smaller body carrying
    proportionally larger eyes. The scarf is the one added prop.
    """

    def __init__(self, name, scale, eye_scale, **props):
        self.name = name
        self.scale = scale
        self.eye_scale = eye_scale
        # Props do most of the work of telling the stages apart. Size alone is
        # too subtle at 64px, especially when you only ever see one at a time.
        # One hat each: the clearest way to tell three sizes of the same
        # creature apart when you only ever see one of them at a time.
        self.beanie = props.get("beanie", False)
        self.ballcap = props.get("ballcap", False)
        self.mortarboard = props.get("mortarboard", False)
        self.scarf = props.get("scarf", False)


STAGES = [
    Stage("baby", 0.76, 1.12, beanie=True),
    Stage("mid", 0.89, 1.0, ballcap=True),
    Stage("grown", 1.0, 0.92, scarf=True, mortarboard=True),
]


# --- signed distance fields --------------------------------------------------

def _ellipse(px, py, cx, cy, rx, ry):
    """Approximate signed distance to an ellipse. Exact enough at this size."""
    dx = (px - cx) / rx
    dy = (py - cy) / ry
    return (math.hypot(dx, dy) - 1.0) * min(rx, ry)


def _smooth_max(a, b, k):
    """Intersection with a fillet, so the dome's base corners stay soft."""
    h = max(0.0, min(1.0, 0.5 - 0.5 * (b - a) / k))
    return b * (1 - h) + a * h + k * h * (1 - h)


class Body:
    """The pet's silhouette for one pose, as a field that can be queried.

    Geometry is written in 32px units and multiplied by `unit`, so the same
    drawing renders natively at any canvas size.
    """

    def __init__(self, pose, stage, unit=1.0):
        scale = stage.scale
        squash = pose.get("squash", 0.0)

        # Volume preservation: what it loses in height it gains in width.
        rx = 12.0 * scale * (1 + squash) * (1 - pose.get("narrow", 0.0))
        ry = 10.6 * scale * (1 - squash)
        ground = GROUND + pose.get("dy", 0.0)

        self.unit = unit
        self.scale = scale
        self.cx = (GRID / 2 + pose.get("lean", 0.0)) * unit
        self.cy = (ground - ry * 0.52) * unit
        self.rx = rx * unit
        self.ry = ry * unit
        self.ground = ground * unit

    def sdf(self, px, py):
        dome = _ellipse(px, py, self.cx, self.cy, self.rx, self.ry)
        # Intersect with the ground so it sits flat instead of floating.
        return _smooth_max(dome, py - self.ground, 1.8 * self.scale * self.unit)


# --- canvas ------------------------------------------------------------------

class Canvas:
    def __init__(self, size=GRID):
        self.size = size
        self.px = [[TRANSPARENT for _ in range(size)] for _ in range(size)]

    def put(self, x, y, colour):
        x, y = int(x), int(y)
        if 0 <= x < self.size and 0 <= y < self.size:
            self.px[y][x] = colour

    def get(self, x, y):
        x, y = int(x), int(y)
        if 0 <= x < self.size and 0 <= y < self.size:
            return self.px[y][x]
        return TRANSPARENT

    def opaque(self, x, y):
        return self.get(x, y)[3] > 0

    def disc(self, cx, cy, r, colour):
        for y in range(int(cy - r - 1), int(cy + r + 2)):
            for x in range(int(cx - r - 1), int(cx + r + 2)):
                if math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r:
                    self.put(x, y, colour)

    def rect(self, x0, y0, x1, y1, colour):
        for y in range(int(y0), int(y1)):
            for x in range(int(x0), int(x1)):
                self.put(x, y, colour)


# --- shading -----------------------------------------------------------------

def draw_shadow(canvas, body):
    """A soft ellipse under the pet, so it rests rather than floats."""
    for y in range(canvas.size):
        for x in range(canvas.size):
            px, py = x + 0.5, y + 0.5
            if py < body.ground - 0.5 * body.unit:
                continue
            d = _ellipse(
                px, py, body.cx, body.ground + 0.8 * body.unit,
                body.rx * 1.02, 1.7 * body.unit,
            )
            if d < 0:
                canvas.put(x, y, INK["shadow"])


def shade_body(canvas, body):
    """Fill the silhouette, banding it by depth so it glows from the middle."""
    ox, oy = GLOW_OFFSET
    unit = body.unit
    ox *= body.scale * unit
    oy *= body.scale * unit
    max_depth = 7.4 * body.scale * unit
    outline_w = max(1.0, 1.15 * body.scale * unit)

    for y in range(canvas.size):
        for x in range(canvas.size):
            px, py = x + 0.5, y + 0.5
            d = body.sdf(px, py)
            if d > 0:
                continue

            # Depth from a displaced centre: the glow sits high and left, so the
            # form still reads as lit from up there.
            depth = -body.sdf(px - ox, py - oy)
            t = max(0.0, min(1.0, depth / max_depth))

            tone = "outline" if d > -outline_w else next(
                name for edge, name in BANDS if t >= edge
            )
            canvas.put(x, y, RAMP[tone])


def draw_gloss(canvas, body):
    """Specks on the upper left — the wet highlight that reads as squishy."""
    for dx, dy, big in ((-0.42, -0.50, True), (-0.26, -0.30, False)):
        cx = body.cx + body.rx * dx
        cy = body.cy + body.ry * dy
        if not canvas.opaque(cx, cy):
            continue
        canvas.put(cx, cy, INK["eye_hi"])
        if big and body.unit >= 1:
            canvas.put(cx + 1, cy, INK["eye_hi"])
            canvas.put(cx, cy + 1, INK["eye_hi"])


# --- features ----------------------------------------------------------------

def eye_radius(body, stage):
    """Tied to the body's width, so the proportion holds at every stage."""
    return body.rx * 0.25 * stage.eye_scale


def _eye_centres(body, stage, gaze=0.0, gaze_y=0.0):
    """`gaze`/`gaze_y` slide both eyes, -1 to 1, for looking about the room."""
    ex = body.rx * 0.40
    ey = body.cy - body.ry * 0.02 + gaze_y * body.ry * 0.14
    shift = gaze * body.rx * 0.12
    return (body.cx - ex + shift, ey), (body.cx + ex + shift, ey)


def assert_eyes_fit(stage):
    """Guard the proportion that broke once: merged eyes read as a single bar."""
    body = Body({}, stage)
    (lx, _), (rx_, _) = _eye_centres(body, stage)
    gap = rx_ - lx
    radius = eye_radius(body, stage)
    assert gap > 2 * radius + 0.4, (
        f"{stage.name}: eyes overlap (gap {gap:.2f}, needs > {2 * radius + 0.4:.2f})"
    )


def draw_eyes(canvas, body, stage, kind, gaze=0.0, gaze_y=0.0):
    radius = eye_radius(body, stage)
    reach = max(1, round(radius * 0.8))

    for cx, cy in _eye_centres(body, stage, gaze, gaze_y):
        if kind == "closed":
            # A lash line that dips in the middle — a lid, not a dash.
            for i in range(-reach, reach + 1):
                dip = radius * 0.35 if abs(i) < reach else 0.0
                canvas.put(cx + i, cy + dip, INK["eye"])
        elif kind == "happy":
            # ^ arc: ends low, middle high.
            for i in range(-reach, reach + 1):
                lift = 0.0 if abs(i) == reach else radius * 0.45
                canvas.put(cx + i, cy - lift + 0.5, INK["eye"])
        elif kind == "sad":
            # Small and downcast, with a brow above. Clipping a full-size eye to
            # a lid just read as sunglasses at this scale.
            canvas.disc(cx, cy + radius * 0.5, radius * 0.55, INK["eye"])
            for i in range(-reach, reach + 1):
                droop = radius * 0.3 if abs(i) == reach else 0.0
                canvas.put(cx + i, cy - radius * 0.55 + droop, RAMP["deep"])
        else:
            canvas.disc(cx, cy, radius, INK["eye"])
            # Several catchlights, not one: that starry glint is most of the
            # character's charm.
            hx, hy = cx - radius * 0.38, cy - radius * 0.45
            canvas.put(hx, hy, INK["eye_hi"])
            canvas.put(hx + 1, hy, INK["eye_hi"])
            canvas.put(hx, hy + 1, INK["eye_hi"])
            canvas.put(cx + radius * 0.34, cy + radius * 0.32, INK["eye_hi"])
            if radius > 2.6:
                canvas.put(cx + radius * 0.12, cy - radius * 0.64, INK["eye_hi"])


def draw_mouth(canvas, body, kind):
    if not kind:
        return
    mx = body.cx
    my = body.cy + body.ry * 0.32
    reach = max(1, round(body.rx * 0.11))
    curve = max(1.0, body.ry * 0.11)

    if kind == "smile":
        # Small and open, coral like the reference — not a dark line.
        for i in range(-reach, reach + 1):
            canvas.put(mx + i, my, INK["mouth"])
        for i in range(-reach + 1, reach):
            canvas.put(mx + i, my + 1, INK["mouth"])
    elif kind == "frown":
        for i in range(-reach - 1, reach + 2):
            canvas.put(
                mx + i, my - curve * (1 - (i / (reach + 1.6)) ** 2) + curve, INK["mouth"]
            )
    elif kind == "open":
        canvas.disc(mx, my + 0.4, curve, INK["mouth"])


def draw_blush(canvas, body, stage):
    """Cheek patches — inside the silhouette only, never over the outline."""
    body_tones = {RAMP[name] for name in ("core", "light", "base", "shade", "deep")}
    for side in (-1, 1):
        cx = body.cx + side * body.rx * 0.60
        cy = body.cy + body.ry * 0.24
        for dx in range(-1, 2):
            for dy in range(0, 2):
                if canvas.get(cx + dx, cy + dy) in body_tones:
                    canvas.put(cx + dx, cy + dy, INK["blush"])


def _dome(canvas, body, base_y, height, half, colour_at):
    """A filled half-ellipse sitting on the head — the crown of a hat."""
    for y in range(int(base_y - height), int(base_y) + 1):
        t = (base_y - y) / height
        width = half * math.sqrt(max(0.0, 1 - t * t))
        for x in range(int(body.cx - width), int(body.cx + width) + 1):
            canvas.put(x, y, colour_at(x))


def draw_beanie(canvas, body):
    """A propeller beanie. Segments run out from the centre, as they do on the
    real thing, so the stripes stay symmetrical however wide the hat gets."""
    u = body.unit
    half = body.rx * 0.62
    base = body.cy - body.ry + 1.7 * u

    def segment(x):
        d = abs(x + 0.5 - body.cx) / max(half, 0.001)
        if d < 0.28:
            return INK["cap_green"]
        if d < 0.55:
            return INK["cap_blue"]
        if d < 0.80:
            return INK["cap_yellow"]
        return INK["cap_red"]

    _dome(canvas, body, base, 4.4 * u, half, segment)
    # Brim, a touch wider than the crown.
    canvas.rect(body.cx - half - u, base, body.cx + half + u, base + 1.2 * u, INK["cap_brim"])

    # Propeller: stalk, blades, hub.
    apex = base - 4.4 * u
    canvas.rect(body.cx - 0.5 * u, apex - 1.6 * u, body.cx + 0.5 * u, apex, INK["cap_green"])
    canvas.rect(
        body.cx - 3.4 * u, apex - 2.4 * u, body.cx + 3.4 * u, apex - 1.4 * u, INK["cap_blue"]
    )
    canvas.rect(
        body.cx - 0.8 * u, apex - 2.6 * u, body.cx + 0.8 * u, apex - 1.2 * u, INK["cap_green"]
    )


def draw_ballcap(canvas, body):
    """A baseball cap: crown plus a brim out to one side."""
    u = body.unit
    half = body.rx * 0.66
    base = body.cy - body.ry + 1.9 * u

    _dome(canvas, body, base, 4.2 * u, half, lambda _x: INK["ball_cap"])
    # A long brim jutting right: that overhang is the whole silhouette of a
    # baseball cap, and without it the crown just reads as a bowl.
    canvas.rect(
        body.cx - half * 0.1, base, body.cx + half + 4.2 * u, base + 1.6 * u, INK["ball_brim"]
    )
    # Button on top.
    canvas.rect(
        body.cx - 0.6 * u, base - 4.7 * u, body.cx + 0.6 * u, base - 3.8 * u, INK["ball_brim"]
    )


def draw_cap(canvas, body):
    """A mortarboard — the clearest possible "this one graduated"."""
    u = body.unit
    top = body.cy - body.ry
    ink = RAMP["outline"]

    # Widths follow the body, so the cap turns with it on a spin instead of
    # hovering at full width over a sliver.
    crown = body.rx * 0.30
    board = body.rx * 0.56

    canvas.rect(body.cx - crown, top - 1.6 * u, body.cx + crown, top + 1.2 * u, ink)
    canvas.rect(body.cx - board, top - 3 * u, body.cx + board, top - 1.6 * u, ink)
    # Tassel, hanging off the right corner.
    canvas.rect(body.cx + board - u, top - 1.6 * u, body.cx + board, top + 1.4 * u, INK["accent"])
    canvas.rect(
        body.cx + board - 1.5 * u, top + 1.4 * u,
        body.cx + board + 0.5 * u, top + 2.6 * u, INK["accent_sh"],
    )


def draw_scarf(canvas, body):
    """A band following the body, so it reads as worn rather than pasted on."""
    y0 = body.cy + body.ry * 0.42
    thickness = max(2, round(3 * body.unit))
    for y in range(int(y0), int(y0 + thickness)):
        for x in range(canvas.size):
            px, py = x + 0.5, y + 0.5
            d = body.sdf(px, py)
            if d > 0:
                continue
            if d > -1.15 * body.unit:
                canvas.put(x, y, INK["accent_sh"])
            else:
                top = y < y0 + thickness * 0.5
                canvas.put(x, y, INK["accent"] if top else INK["accent_sh"])


# --- props -------------------------------------------------------------------

def draw_book(canvas, body, marks=0):
    u = body.unit
    top = 26 * u
    canvas.rect(9 * u, top, 23 * u, top + 4 * u, INK["paper"])
    canvas.rect(9 * u, top + 3 * u, 23 * u, top + 4 * u, INK["paper_sh"])
    for x in (9 * u, 22 * u):
        canvas.rect(x, top, x + u, top + 4 * u, RAMP["outline"])
    canvas.rect(9 * u, top + 4 * u, 23 * u, top + 5 * u, RAMP["outline"])
    for i in range(marks):
        canvas.rect(11 * u + i * 3 * u, top + u, 13 * u + i * 3 * u, top + 2 * u, INK["mark"])


def draw_mug(canvas, body):
    u = body.unit
    left = 22 * u
    top = 25 * u
    canvas.rect(left, top, left + 6 * u, top + 5 * u, INK["paper"])
    canvas.rect(left, top + 3 * u, left + 6 * u, top + 5 * u, INK["paper_sh"])
    canvas.rect(left, top, left + 6 * u, top + u, INK["accent"])
    for x in (left - u, left + 6 * u):
        canvas.rect(x, top, x + u, top + 5 * u, RAMP["outline"])
    canvas.rect(left, top + 5 * u, left + 6 * u, top + 6 * u, RAMP["outline"])
    canvas.rect(left + 6 * u, top + u, left + 7 * u, top + 3 * u, RAMP["outline"])


def draw_sparkles(canvas, phase):
    spots = [(4, 7), (27, 10), (5, 17), (26, 19)]
    for index, (cx, cy) in enumerate(spots):
        size = 2 if (index + phase) % 2 == 0 else 1
        for i in range(-size, size + 1):
            canvas.put(cx + i, cy, INK["accent"])
            canvas.put(cx, cy + i, INK["accent"])


def draw_think_mark(canvas, body, lift=0):
    """A '?' above the head. A tilt alone doesn't read as thinking at 64px."""
    u = body.unit
    x = body.cx + body.rx * 0.55
    y = body.cy - body.ry * 1.05 - lift * u
    c = INK["accent"]
    canvas.rect(x, y, x + 3 * u, y + u, c)
    canvas.rect(x + 2 * u, y + u, x + 3 * u, y + 2 * u, c)
    canvas.rect(x + u, y + 2 * u, x + 2 * u, y + 3 * u, c)
    canvas.rect(x + u, y + 4 * u, x + 2 * u, y + 5 * u, c)


def draw_zzz(canvas, rise):
    """Two z's drifting up and out of the frame."""
    for index, (size, lift) in enumerate(((3, 0), (2, 4))):
        y = 8 - lift - rise
        x = 24 + index * 2
        if y < 0:
            continue
        canvas.rect(x, y, x + size, y + 1, INK["accent"])
        canvas.rect(x, y + size - 1, x + size, y + size, INK["accent"])
        for i in range(size):
            canvas.put(x + size - 1 - i, y + i, INK["accent"])


# --- one frame ---------------------------------------------------------------

def render_pose(pose, stage, size=GRID):
    canvas = Canvas(size)
    body = Body(pose, stage, unit=size / GRID)

    if pose.get("sparkle") is not None:
        draw_sparkles(canvas, pose["sparkle"])
    if pose.get("zzz") is not None:
        draw_zzz(canvas, pose["zzz"])

    draw_shadow(canvas, body)
    shade_body(canvas, body)
    draw_gloss(canvas, body)

    if stage.scarf and not pose.get("hide_scarf"):
        draw_scarf(canvas, body)

    # Past a certain narrowness the pet has turned away; drawing a face on its
    # edge would look like a mistake.
    if pose.get("narrow", 0.0) < 0.55:
        draw_eyes(
            canvas, body, stage,
            pose.get("eyes", "open"), pose.get("gaze", 0.0), pose.get("gaze_y", 0.0),
        )
        draw_mouth(canvas, body, pose.get("mouth", "smile"))
        if pose.get("blush", True):
            draw_blush(canvas, body, stage)

    # Hats last, over everything.
    if stage.beanie:
        draw_beanie(canvas, body)
    if stage.ballcap:
        draw_ballcap(canvas, body)
    if stage.mortarboard:
        draw_cap(canvas, body)

    if pose.get("book"):
        draw_book(canvas, body, pose.get("marks", 0))
    if pose.get("mug"):
        draw_mug(canvas, body)
    if pose.get("think") is not None:
        draw_think_mark(canvas, body, pose["think"])

    return canvas.px


# --- easing ------------------------------------------------------------------

def ease_in_out(t):
    return -(math.cos(math.pi * t) - 1) / 2


def bounce(t):
    """One arc up and back down, with the hang time weighted toward the top."""
    return math.sin(math.pi * t) ** 0.7
