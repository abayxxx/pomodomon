"""Procedural renderer for the pets — signed distance fields, computed shading.

A pet is not drawn pixel by pixel. Its body is a signed distance field, which is
resolution independent (so a 16px icon is composed for 16px rather than
downscaled from a bigger bitmap) and gives genuinely round silhouettes instead
of hand-stepped ones. Everything else falls out of arithmetic:

  * **Silhouette** is a union of a few primitives, smoothly blended, and usually
    cut flat against the ground line so the creature sits on a surface.
  * **Shading** is a glow from the middle outward rather than a side light —
    brightest at the centre, deepening toward the rim, the way light scatters
    through something soft. The bright core is nudged up and left so the form
    still reads as lit from somewhere.
  * **Colour** is an OKLCH ramp whose hue rotates as it darkens. Perceptual
    steps, so the bands look evenly spaced.
  * **Squash preserves volume**: the body widens as it flattens, so it reads as
    soft rather than as a rectangle changing height.

Poses are parameters, so animation is easing functions over those parameters
rather than hundreds of separate drawings. Crucially the *pose vocabulary is
shared*: `squash`, `lean`, `dy`, `narrow`, `gaze`, `eyes`, `mouth` mean the same
thing to every creature, which is why one set of animation curves in
make_sprites.py drives all five without knowing which one it is drawing.

What varies between creatures lives in tools/species.py: the palette, the
silhouette, where the face sits, and the parts drawn behind and in front of the
body. This file knows how to render *a* creature; it does not know what any of
them look like.

Build-time only; the extension ships PNGs.
"""
import math

# Source grid. Everything below is in these units; the sheet upscales 2x.
GRID = 32

# The line a grounded pet sits on.
GROUND = 25.0

TRANSPARENT = (0, 0, 0, 0)

# Tone bands by normalised depth: the middle of the body is deepest in the field
# and brightest in colour, the rim shallowest and deepest in colour.
BANDS = [(0.74, "core"), (0.52, "light"), (0.32, "base"), (0.15, "shade"), (0.0, "deep")]

# The glow's centre is nudged up and left so the form still reads as lit.
GLOW_OFFSET = (-1.5, -2.0)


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


# Ink shared by every creature: paper, pencil marks, and the props they hold.
# A book looks like a book whoever is reading it.
SHARED_INK = {
    "eye_hi": (255, 255, 255, 255),
    "paper": oklch(0.965, 0.030, 92),
    "paper_sh": oklch(0.860, 0.045, 84),
    "mark": oklch(0.450, 0.060, 250),
}


# --- signed distance fields --------------------------------------------------

def ellipse_sdf(px, py, cx, cy, rx, ry):
    """Approximate signed distance to an ellipse. Exact enough at this size."""
    dx = (px - cx) / max(rx, 0.001)
    dy = (py - cy) / max(ry, 0.001)
    return (math.hypot(dx, dy) - 1.0) * min(rx, ry)


def round_box_sdf(px, py, cx, cy, hw, hh, r):
    """Signed distance to a rounded rectangle — the machine silhouette."""
    qx = abs(px - cx) - hw + r
    qy = abs(py - cy) - hh + r
    return math.hypot(max(qx, 0.0), max(qy, 0.0)) + min(max(qx, qy), 0.0) - r


def smooth_max(a, b, k):
    """Intersection with a fillet, so a cut against the ground stays soft."""
    h = max(0.0, min(1.0, 0.5 - 0.5 * (b - a) / k))
    return b * (1 - h) + a * h + k * h * (1 - h)


def smooth_min(a, b, k):
    """Union with a fillet — two blobs melting into one creature."""
    h = max(0.0, min(1.0, 0.5 + 0.5 * (b - a) / k))
    return b * (1 - h) + a * h - k * h * (1 - h)


# --- growth stages -----------------------------------------------------------

class Stage:
    """One creature at one point in its life.

    Younger reads as younger through proportion: a smaller body carrying
    proportionally larger eyes. Beyond that it's `props`, a free-form dict each
    species reads however it likes — a hat, a horn length, an ear shape. Size
    alone is far too subtle at 64px when you only ever see one stage at a time,
    so every species has to give each stage something visibly its own.
    """

    def __init__(self, name, scale, eye_scale, **props):
        self.name = name
        self.scale = scale
        self.eye_scale = eye_scale
        self.props = props

    def prop(self, key, default=None):
        return self.props.get(key, default)


# --- the body ----------------------------------------------------------------

class Body:
    """A creature's silhouette for one pose, as a field that can be queried.

    Geometry is written in 32px units and multiplied by `unit`, so the same
    drawing renders natively at any canvas size. The pose is applied here — once
    — and the species only has to answer "is this point inside me".
    """

    def __init__(self, pose, stage, species, unit=1.0):
        self.pose = pose
        self.stage = stage
        self.species = species
        self.unit = unit
        self.scale = stage.scale

        # A machine doesn't wobble like a jelly, so each species scales how much
        # of the shared squash curve it actually takes.
        squash = pose.get("squash", 0.0) * species.squash
        narrow = pose.get("narrow", 0.0)

        # Volume preservation: what it loses in height it gains in width.
        self.rx = species.rx * self.scale * (1 + squash) * (1 - narrow) * unit
        self.ry = species.ry * self.scale * (1 - squash) * unit

        ground = GROUND + pose.get("dy", 0.0)
        self.ground = ground * unit
        # A floater never touches the line it would otherwise sit on.
        self.hover = species.hover * self.scale * unit
        self.cx = (GRID / 2 + pose.get("lean", 0.0)) * unit
        self.cy = self.ground - self.hover - self.ry * species.seat
        self.blend = 1.8 * self.scale * unit

    def sdf(self, px, py):
        return self.species.silhouette(self, px, py)

    def cut_to_ground(self, d, py):
        """Flatten the base against the ground line, softly."""
        return smooth_max(d, py - self.ground, self.blend)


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

    def tri(self, ax, ay, bx, by, cx, cy, colour):
        """A filled triangle — horns, ears, spines, fins."""
        xs, ys = [ax, bx, cx], [ay, by, cy]
        for y in range(int(min(ys)), int(max(ys)) + 1):
            for x in range(int(min(xs)), int(max(xs)) + 1):
                px, py = x + 0.5, y + 0.5
                d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by)
                d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy)
                d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay)
                has_neg = d1 < 0 or d2 < 0 or d3 < 0
                has_pos = d1 > 0 or d2 > 0 or d3 > 0
                if not (has_neg and has_pos):
                    self.put(x, y, colour)


# --- shading -----------------------------------------------------------------

def draw_shadow(canvas, body, species):
    """A soft ellipse under the pet, so it rests rather than floats.

    A floating species passes this by — a hard contact shadow under something
    that never touches the ground is the fastest way to break the illusion.
    """
    if not species.grounded:
        return
    for y in range(canvas.size):
        for x in range(canvas.size):
            px, py = x + 0.5, y + 0.5
            if py < body.ground - 0.5 * body.unit:
                continue
            d = ellipse_sdf(
                px, py, body.cx, body.ground + 0.8 * body.unit,
                body.rx * 1.02, 1.7 * body.unit,
            )
            if d < 0:
                canvas.put(x, y, species.ink["shadow"])


def shade_body(canvas, body, species):
    """Fill the silhouette, banding it by depth so it glows from the middle."""
    ox, oy = GLOW_OFFSET
    unit = body.unit
    ox *= body.scale * unit
    oy *= body.scale * unit
    max_depth = species.depth * body.scale * unit
    outline_w = max(1.0, 1.15 * body.scale * unit)
    ramp = species.ramp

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
            canvas.put(x, y, ramp[tone])


def draw_gloss(canvas, body, species):
    """Specks on the upper left — the wet highlight that reads as squishy."""
    if not species.glossy:
        return
    for dx, dy, big in ((-0.42, -0.50, True), (-0.26, -0.30, False)):
        cx = body.cx + body.rx * dx
        cy = body.cy + body.ry * dy
        if not canvas.opaque(cx, cy):
            continue
        canvas.put(cx, cy, SHARED_INK["eye_hi"])
        if big and body.unit >= 1:
            canvas.put(cx + 1, cy, SHARED_INK["eye_hi"])
            canvas.put(cx, cy + 1, SHARED_INK["eye_hi"])


# --- the face ----------------------------------------------------------------

def eye_radius(body, species):
    """Tied to the body's width, so the proportion holds at every stage."""
    return body.rx * species.eye_size * body.stage.eye_scale


def eye_centres(body, species, gaze=0.0, gaze_y=0.0):
    """`gaze`/`gaze_y` slide both eyes, -1 to 1, for looking about the room."""
    ex = body.rx * species.eye_spread
    face_x = body.cx + body.rx * species.face_dx
    ey = body.cy + body.ry * species.eye_lift + gaze_y * body.ry * 0.14
    shift = gaze * body.rx * 0.12
    return (face_x - ex + shift, ey), (face_x + ex + shift, ey)


def assert_eyes_fit(species, stage):
    """Guard the proportion that broke once: merged eyes read as a single bar."""
    if species.face_style != "eyes":
        return
    body = Body({}, stage, species)
    (lx, _), (rx_, _) = eye_centres(body, species)
    gap = rx_ - lx
    radius = eye_radius(body, species)
    assert gap > 2 * radius + 0.4, (
        f"{species.id}/{stage.name}: eyes overlap "
        f"(gap {gap:.2f}, needs > {2 * radius + 0.4:.2f})"
    )


def draw_eyes(canvas, body, species, kind, gaze=0.0, gaze_y=0.0):
    radius = eye_radius(body, species)
    reach = max(1, round(radius * 0.8))
    ink = species.ink["eye"]

    for cx, cy in eye_centres(body, species, gaze, gaze_y):
        if kind == "closed":
            # A lash line that dips in the middle — a lid, not a dash.
            for i in range(-reach, reach + 1):
                dip = radius * 0.35 if abs(i) < reach else 0.0
                canvas.put(cx + i, cy + dip, ink)
        elif kind == "happy":
            # ^ arc: ends low, middle high.
            for i in range(-reach, reach + 1):
                lift = 0.0 if abs(i) == reach else radius * 0.45
                canvas.put(cx + i, cy - lift + 0.5, ink)
        elif kind == "sad":
            # Small and downcast, with a brow above. Clipping a full-size eye to
            # a lid just read as sunglasses at this scale.
            canvas.disc(cx, cy + radius * 0.5, radius * 0.55, ink)
            for i in range(-reach, reach + 1):
                droop = radius * 0.3 if abs(i) == reach else 0.0
                canvas.put(cx + i, cy - radius * 0.55 + droop, species.ramp["deep"])
        else:
            canvas.disc(cx, cy, radius, ink)
            # Several catchlights, not one: that starry glint is most of the
            # character's charm.
            hx, hy = cx - radius * 0.38, cy - radius * 0.45
            canvas.put(hx, hy, SHARED_INK["eye_hi"])
            canvas.put(hx + 1, hy, SHARED_INK["eye_hi"])
            canvas.put(hx, hy + 1, SHARED_INK["eye_hi"])
            canvas.put(cx + radius * 0.34, cy + radius * 0.32, SHARED_INK["eye_hi"])
            if radius > 2.6:
                canvas.put(cx + radius * 0.12, cy - radius * 0.64, SHARED_INK["eye_hi"])


def draw_visor(canvas, body, species, kind, gaze=0.0, gaze_y=0.0):
    """One lit bar instead of two eyes — the machine's whole face.

    Expressions become light rather than lids: a full bar is awake, a short one
    is closed down, a pair of blocks is pleased.
    """
    u = body.unit
    dark = species.ink["eye"]
    lit = species.ink["visor"]
    cx = body.cx + body.rx * species.face_dx + gaze * body.rx * 0.10
    cy = body.cy + body.ry * species.eye_lift + gaze_y * body.ry * 0.12
    half = body.rx * 0.62
    h = max(1.0, 2.2 * body.scale * u)

    canvas.rect(cx - half, cy - h / 2, cx + half, cy + h / 2, dark)

    if kind == "closed":
        canvas.rect(cx - half * 0.22, cy - h / 2 + u * 0.4, cx + half * 0.22, cy + h / 2 - u * 0.4, lit)
    elif kind == "happy":
        for side in (-1, 1):
            canvas.rect(
                cx + side * half * 0.30 - half * 0.18, cy - h / 2 + u * 0.3,
                cx + side * half * 0.30 + half * 0.18, cy + h / 2 - u * 0.3, lit,
            )
    elif kind == "sad":
        canvas.rect(cx - half * 0.62, cy + u * 0.2, cx - half * 0.10, cy + h / 2 - u * 0.3, lit)
    else:
        canvas.rect(cx - half * 0.74, cy - h / 2 + u * 0.4, cx + half * 0.74, cy + h / 2 - u * 0.4, lit)


def draw_mouth(canvas, body, species, kind):
    if not kind or not species.has_mouth:
        return
    mx = body.cx + body.rx * species.face_dx + body.rx * species.mouth_dx
    my = body.cy + body.ry * species.mouth_drop
    reach = max(1, round(body.rx * 0.11))
    curve = max(1.0, body.ry * 0.11)
    ink = species.ink["mouth"]

    if kind == "smile":
        # Small and open, coral like the reference — not a dark line.
        for i in range(-reach, reach + 1):
            canvas.put(mx + i, my, ink)
        for i in range(-reach + 1, reach):
            canvas.put(mx + i, my + 1, ink)
    elif kind == "frown":
        for i in range(-reach - 1, reach + 2):
            canvas.put(mx + i, my - curve * (1 - (i / (reach + 1.6)) ** 2) + curve, ink)
    elif kind == "open":
        canvas.disc(mx, my + 0.4, curve, ink)


def paint_inside(canvas, species, cx, cy, r, colour):
    """Tint a disc, but only where the body already is.

    Cheek patches and markings have to stop at the silhouette. Drawing a plain
    disc lets colour spill past the outline, which at 32px reads as a mistake
    rather than a marking.
    """
    tones = {species.ramp[name] for name in ("core", "light", "base", "shade", "deep")}
    for y in range(int(cy - r - 1), int(cy + r + 2)):
        for x in range(int(cx - r - 1), int(cx + r + 2)):
            if math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r and canvas.get(x, y) in tones:
                canvas.put(x, y, colour)


def draw_blush(canvas, body, species):
    """Cheek patches — inside the silhouette only, never over the outline."""
    if not species.blush_spread:
        return
    body_tones = {species.ramp[name] for name in ("core", "light", "base", "shade", "deep")}
    face_x = body.cx + body.rx * species.face_dx
    for side in (-1, 1):
        cx = face_x + side * body.rx * species.blush_spread
        cy = body.cy + body.ry * species.blush_drop
        for dx in range(-1, 2):
            for dy in range(0, 2):
                if canvas.get(cx + dx, cy + dy) in body_tones:
                    canvas.put(cx + dx, cy + dy, species.ink["blush"])


# --- shared hat helper -------------------------------------------------------

def dome(canvas, body, base_y, height, half, colour_at):
    """A filled half-ellipse sitting on the head — the crown of a hat."""
    for y in range(int(base_y - height), int(base_y) + 1):
        t = (base_y - y) / max(height, 0.001)
        width = half * math.sqrt(max(0.0, 1 - t * t))
        for x in range(int(body.cx - width), int(body.cx + width) + 1):
            canvas.put(x, y, colour_at(x))


# --- props -------------------------------------------------------------------

def draw_book(canvas, body, species, marks=0):
    u = body.unit
    top = 26 * u
    outline = species.ramp["outline"]
    canvas.rect(9 * u, top, 23 * u, top + 4 * u, SHARED_INK["paper"])
    canvas.rect(9 * u, top + 3 * u, 23 * u, top + 4 * u, SHARED_INK["paper_sh"])
    for x in (9 * u, 22 * u):
        canvas.rect(x, top, x + u, top + 4 * u, outline)
    canvas.rect(9 * u, top + 4 * u, 23 * u, top + 5 * u, outline)
    for i in range(marks):
        canvas.rect(11 * u + i * 3 * u, top + u, 13 * u + i * 3 * u, top + 2 * u, SHARED_INK["mark"])


def draw_mug(canvas, body, species):
    u = body.unit
    left = 22 * u
    top = 25 * u
    outline = species.ramp["outline"]
    canvas.rect(left, top, left + 6 * u, top + 5 * u, SHARED_INK["paper"])
    canvas.rect(left, top + 3 * u, left + 6 * u, top + 5 * u, SHARED_INK["paper_sh"])
    canvas.rect(left, top, left + 6 * u, top + u, species.ink["accent"])
    for x in (left - u, left + 6 * u):
        canvas.rect(x, top, x + u, top + 5 * u, outline)
    canvas.rect(left, top + 5 * u, left + 6 * u, top + 6 * u, outline)
    canvas.rect(left + 6 * u, top + u, left + 7 * u, top + 3 * u, outline)


def draw_sparkles(canvas, species, phase):
    spots = [(4, 7), (27, 10), (5, 17), (26, 19)]
    for index, (cx, cy) in enumerate(spots):
        size = 2 if (index + phase) % 2 == 0 else 1
        for i in range(-size, size + 1):
            canvas.put(cx + i, cy, species.ink["accent"])
            canvas.put(cx, cy + i, species.ink["accent"])


def draw_think_mark(canvas, body, species, lift=0):
    """A '?' above the head. A tilt alone doesn't read as thinking at 64px."""
    u = body.unit
    x = body.cx + body.rx * 0.55
    y = body.cy - body.ry * 1.05 - lift * u
    c = species.ink["accent"]
    canvas.rect(x, y, x + 3 * u, y + u, c)
    canvas.rect(x + 2 * u, y + u, x + 3 * u, y + 2 * u, c)
    canvas.rect(x + u, y + 2 * u, x + 2 * u, y + 3 * u, c)
    canvas.rect(x + u, y + 4 * u, x + 2 * u, y + 5 * u, c)


def draw_zzz(canvas, species, rise):
    """Two z's drifting up and out of the frame."""
    for index, (size, lift) in enumerate(((3, 0), (2, 4))):
        y = 8 - lift - rise
        x = 24 + index * 2
        if y < 0:
            continue
        c = species.ink["accent"]
        canvas.rect(x, y, x + size, y + 1, c)
        canvas.rect(x, y + size - 1, x + size, y + size, c)
        for i in range(size):
            canvas.put(x + size - 1 - i, y + i, c)


# --- one frame ---------------------------------------------------------------

def render_pose(pose, stage, species, size=GRID):
    """Draw one creature, in one pose, at one stage, at one resolution."""
    canvas = Canvas(size)
    body = Body(pose, stage, species, unit=size / GRID)

    if pose.get("sparkle") is not None:
        draw_sparkles(canvas, species, pose["sparkle"])
    if pose.get("zzz") is not None:
        draw_zzz(canvas, species, pose["zzz"])

    # Anything that belongs behind the creature: a tail, a far wing, a hem.
    for part in species.behind:
        part(canvas, body, species, stage, pose)

    draw_shadow(canvas, body, species)
    shade_body(canvas, body, species)
    draw_gloss(canvas, body, species)

    # Markings and worn things that sit on the body but under the face — a
    # scarf, a pair of cheek patches. The face goes on last so nothing can
    # cover an expression.
    for part in species.over:
        part(canvas, body, species, stage, pose)

    # Past a certain narrowness the pet has turned away; drawing a face on its
    # edge would look like a mistake.
    if pose.get("narrow", 0.0) < 0.55:
        eyes = pose.get("eyes", "open")
        gaze, gaze_y = pose.get("gaze", 0.0), pose.get("gaze_y", 0.0)
        if species.face_style == "visor":
            draw_visor(canvas, body, species, eyes, gaze, gaze_y)
        else:
            draw_eyes(canvas, body, species, eyes, gaze, gaze_y)
        draw_mouth(canvas, body, species, pose.get("mouth", "smile"))
        if pose.get("blush", True):
            draw_blush(canvas, body, species)

    # Hats, horns, ears, antennae — over everything.
    for part in species.front:
        part(canvas, body, species, stage, pose)

    if pose.get("book"):
        draw_book(canvas, body, species, pose.get("marks", 0))
    if pose.get("mug"):
        draw_mug(canvas, body, species)
    if pose.get("think") is not None:
        draw_think_mark(canvas, body, species, pose["think"])

    return canvas.px


# --- easing ------------------------------------------------------------------

def ease_in_out(t):
    return -(math.cos(math.pi * t) - 1) / 2


def bounce(t):
    """One arc up and back down, with the hang time weighted toward the top."""
    return math.sin(math.pi * t) ** 0.7
