"""The /per4max-catalog models: PER4MAX's wheelchairs and the Batec handbikes
they sell, built in Blender from one set of parts.

    blender -b --factory-startup --python-exit-code 1 \
      --python assets/3d/per4max-catalog/build_catalog.py -- HANDLE OUT.glb [--draft]

Our own illustrations, not PER4MAX or Batec CAD files. Each was modeled by eye
and by proportion from the photos on per4max.com and the choices on the October
2026 order forms (camber, seat height, axle to caster, caster size), with the
rear wheel as the ruler. The photos belong to PER4MAX and stay out of this repo.
The Thunder Pickleball has its own, measured, model: ../pickleball-chair.

One object per moving piece, with its pivot in the object's own properties
("at", "tilt"), and beside each a "<piece>__lines" object holding only edges: the
drawn lines. public/js/per4max-catalog-stage.js reads both. Ambient occlusion of
the finished chair is baked into the vertex colors. Units: see shapes.py.
"""
import math
import os
import sys
from types import SimpleNamespace

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shapes import (  # noqa: E402
    MATS, Piece, V, around, bent, block, bolt, drum, even, globe, lathe, lerp, mark, on_tube, pad, pipe, plate,
    post_bvh, ribbon, ring, rounded, skin, smooth, spline, strap, sweep, tube, weld)

if "--" in sys.argv:
    ARGS = sys.argv[sys.argv.index("--") + 1:]
    HANDLE = ARGS[0] if len(ARGS) > 0 else ""
    OUT = ARGS[1] if len(ARGS) > 1 else ""
    DRAFT = "--draft" in ARGS  # no baked shading: quick, for checking shapes
else:
    ARGS, HANDLE, OUT, DRAFT = [], "", "", False
INCH = 0.0254
SIDES = ((-1, "r"), (1, "l"))
pieces = []


def piece(name, **kw):
    p = Piece(name, **kw)
    pieces.append(p)
    return p


# Measures -------------------------------------------------------------------
def chair(**kw):
    """The numbers one chair is built from. Rails are given by their height at the
    back (z = -5.6) and at the front bend."""
    c = SimpleNamespace(
        W=8.6, camber=17, R=13.0, rim=12.0, half=0.48, clear=2.9, knobs=0,
        rear=17.7, front=19.6, bend=13.4, leg_z=15.6,
        cx=8.8, cz=17.25, cr=1.66, cw=0.5, caster="solid", trail=1.16,
        top=28.6, bar=24.3, lean=0.0,
        spokes=24, laced=True, hub="black", rims="black", fork="black", tread="tread",
        guard="carbon", guard_lean=0.075, belt=True, colors={})
    c.__dict__.update(kw)
    th = c.th = math.radians(c.camber)
    c.hub_x = c.W + c.clear + c.R * math.sin(th)
    c.hub_y = (c.R - 0.5) * math.cos(th) + 0.5
    c.ax_x = c.hub_x - 2.95 * math.cos(th)
    c.ax_y = c.hub_y - 2.95 * math.sin(th) - 0.08
    c.barrel = 2 * c.cr + 2.64      # middle of the caster housing
    c.slope = (c.front - c.rear) / (c.bend + 5.6)
    c.rail = lambda z: c.rear + c.slope * (z + 5.6)
    return c


def at_z(path, z):
    """Where a path running front to back crosses z."""
    for a, b in zip(path, path[1:]):
        if (a.z - z) * (b.z - z) <= 0 and a.z != b.z:
            return a.lerp(b, (z - a.z) / (b.z - a.z))
    return min(path, key=lambda q: abs(q.z - z)).copy()


def mirror(s, pts):
    return [V(s * x, y, z) for x, y, z in pts]


# Wheels ---------------------------------------------------------------------
def tread_blocks(p, R, half, n, rows, high, mat="knob"):
    """Off-road tread: blocks standing off the tire, row by row across it.
    A row is (place across, -1 to 1; width; length; share of a step it is turned on)."""
    for across, wide, long_, shift in rows:
        x, drop = across * half * 0.94, (abs(across) ** 2.4) * half * 0.62
        tip = across * 0.75     # the outer blocks lean out over the shoulder
        for i in range(n):
            t = (i + shift) / n * math.tau
            d = long_ / R / 2
            low, top = [], []
            for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                w = around(R - drop - 0.12, x + a * wide / 2, t + b * d)
                low.append(w)
                top.append(around(R - drop + high * (1 - abs(tip) * 0.35), x + a * wide / 2 * 0.86 + tip * high, t + b * d * 0.84))
            block(p, low + top, mat)


def tire(p, R, rim, half, tread):
    h = R - rim
    wall = [(rim, 0.69), (rim + h * 0.14, 0.9), (rim + h * 0.36, 1.0), (rim + h * 0.58, 0.97), (rim + h * 0.73, 0.85)]
    for k in (-1, 1):
        lathe(p, "x", V(0, 0, 0), [(r, k * x * half) for r, x in wall] + [(R - 0.3 * h, k * 0.62 * half), (rim, k * 0.42 * half)], "rubber", 88, (4,))
    crown = [(0.71, -0.83), (0.86, -0.65), (0.96, -0.35), (1, 0), (0.96, 0.35), (0.86, 0.65), (0.71, 0.83)]
    lathe(p, "x", V(0, 0, 0), [(rim + h * r, x * half) for r, x in crown] + [(R - h * 0.5, 0.6 * half), (R - h * 0.5, -0.6 * half)], tread, 88, (3,))


def big_wheels(c):
    R, B = c.R, c.rim
    for s, side in SIDES:
        at, tilt = V(s * c.hub_x, c.hub_y, 0), s * c.th
        w = piece("wheel_" + side, at=at, tilt=tilt)
        tire(w, R, B, c.half, "rubber" if c.knobs else c.tread)
        if c.knobs:
            tread_blocks(w, R, c.half, c.knobs, ((-0.24, 0.44, 0.42, 0), (0.24, 0.44, 0.42, 0.5), (-0.62, 0.36, 0.5, 0.5),
                                                 (0.62, 0.36, 0.5, 0), (-0.94, 0.34, 0.62, 0), (0.94, 0.34, 0.62, 0.5)), 0.15)
        # A deep rim.
        lathe(w, "x", V(0, 0, 0),
              [(B + 0.07, -0.44), (B + 0.16, -0.42), (B - 0.05, -0.33), (B - 0.05, 0.33), (B + 0.16, 0.42), (B + 0.07, 0.44),
               (B - 0.35, 0.44), (B - 0.85, 0.33), (B - 1.12, 0.18), (B - 1.16, 0.0), (B - 1.12, -0.18), (B - 0.85, -0.33), (B - 0.35, -0.44)],
              c.rims, 88, (0, 5, 9))
        o = s
        prof = [(0.5, -2.62), (1.28, -2.62), (1.38, -2.56), (1.46, -2.42), (1.46, -2.2), (1.4, -2.1), (1.0, -1.35), (0.72, -0.75),
                (0.66, -0.1), (0.66, 0.72), (0.74, 0.86), (1.34, 0.98), (1.45, 1.04), (1.45, 1.18), (1.4, 1.24),
                (1.22, 1.24), (1.12, 1.16), (0.9, 1.0), (0.7, 0.96), (0.56, 1.02), (0.56, 1.22), (0.5, 1.26), (0.3, 1.26), (0.3, -2.62)]
        lathe(w, "x", V(0, 0, 0), [(r, o * x) for r, x in prof], c.hub, 40, (3, 4, 8, 12, 13, 17, 20))
        thick = 0.062 if c.laced else 0.085
        for i in range(c.spokes):
            t = i / c.spokes * math.tau + math.radians(5)
            outer = i % 2
            lean = (1 if i % 4 < 2 else -1) * (0.32 if c.laced else 0.0)
            a, b = around(1.3, o * (1.12 if outer else -2.3), t + lean), around(B - 1.08, 0, t)
            tube(w, [a, b], thick, "spoke", n=8, step=5, chamfer=0, marks=False)
            w.line(a, b)
            e = (b - a).normalized()
            tube(w, [b - e * 0.62, b + e * 0.1], 0.125, "black", n=8, step=2, chamfer=0, marks=False)
        v0 = around(B - 1.1, 0, math.pi + 0.226)
        tube(w, [v0, around(B - 1.95, 0, math.pi + 0.226)], 0.13, "rubber", n=10, step=2, marks=False)

        q = piece("pin_" + side, at=at, tilt=tilt)
        tube(q, [V(s * -4.6, 0, 0), V(s * 1.3, 0, 0)], 0.25, "alloy", n=16, step=1.2)
        lathe(q, "x", V(s * 1.26, 0, 0), [(0.4, -s * 0.1), (0.42, s * 0.06), (0.34, s * 0.12), (0.2, s * 0.13)], "black", 26, (1,), closed=False)
        drum(q, "x", V(s * 1.46, 0, 0), 0.19, 0.24, "alloy", 20, 0.05)

        h = piece("rim_" + side, at=at, tilt=tilt)
        far = 1.41 + max(0, c.half - 0.48)
        ring(h, B - 0.57, s * far, 0.42, "rim", 88, 16)
        for i in range(6):  # flat tabs, folded from the rim out to the handrim
            t = (i + 0.35) / 6 * math.tau
            rows = []
            for r_, x in ((B - 1.0, 0.44), (B - 0.62, 0.46), (B - 0.5, 0.62), (B - 0.46, far - 0.36), (B - 0.42, far - 0.11)):
                rows.append([V(s * (x + dx), *(around(r_ + dr, 0, t + dt * 0.21 / r_).yz))
                             for dt, dx, dr in ((-1, 0, 0), (1, 0, 0), (1, 0.05, -0.05), (-1, 0.05, -0.05))])
            v, fc = skin(rows)
            h.add(v, fc + [(0, 1, 2, 3), tuple(len(v) - 4 + k for k in (3, 2, 1, 0))], "plate")
            b = around(B - 0.86, 0, t)
            bolt(h, "x", V(s * 0.48, b.y, b.z), 0.17, s * 0.15)


# Casters --------------------------------------------------------------------
def caster(p, r, half_w, kind, fork, trail=1.16, stem=2.6, lift=0.0):
    """A small wheel trailing behind its stem, in a fork bent from one strap.
    Drawn round the stem, floor at 0."""
    c = V(0, r + lift, -trail)
    k = (r + 1.06) / 2.72
    top = c.y + 2.72 * k
    tube(p, [V(0, top - 0.35, 0), V(0, top + stem, 0)], 0.36, "alloy", n=18, step=1)
    w = half_w / 0.5
    if kind == "solid":
        lathe(p, "x", c, [(r * a, b * w) for a, b in ((0.6, -0.42), (0.74, -0.52), (0.86, -0.5), (0.95, -0.36), (0.99, -0.18), (1, 0), (0.99, 0.18),
                                                      (0.95, 0.36), (0.86, 0.5), (0.74, 0.52), (0.6, 0.42))], "urethane", 44, (3, 5, 7))
        lathe(p, "x", c, [(0.42, -0.34 * w), (r * 0.52, -0.34 * w), (r * 0.6, -0.44 * w), (r * 0.62, -0.4 * w), (r * 0.62, 0.4 * w),
                          (r * 0.6, 0.44 * w), (r * 0.52, 0.34 * w), (0.42, 0.34 * w)], "black", 32, (2, 5))
    elif kind == "alu":     # a soft roll tire on a spoked aluminum hub
        lathe(p, "x", c, [(r * a, b * w) for a, b in ((0.7, -0.4), (0.78, -0.5), (0.9, -0.48), (0.97, -0.33), (1, -0.12), (1, 0.12), (0.97, 0.33),
                                                      (0.9, 0.48), (0.78, 0.5), (0.7, 0.4))], "urethane", 48, (3, 6))
        lathe(p, "x", c, [(r * 0.6, -0.36 * w), (r * 0.7, -0.44 * w), (r * 0.73, -0.4 * w), (r * 0.73, 0.4 * w), (r * 0.7, 0.44 * w), (r * 0.6, 0.36 * w)],
              "accent", 40, (1, 4))
        for i in range(5):
            t = i / 5 * math.tau
            a, b = around(0.34, 0, t), around(r * 0.62, 0, t)
            u = V(0, -(b - a).normalized().z, (b - a).normalized().y)
            x_ = V(0.24 * w, 0, 0)
            block(p, [c + a - x_ - u * 0.24, c + a - x_ + u * 0.24, c + b - x_ + u * 0.17, c + b - x_ - u * 0.17,
                      c + a + x_ - u * 0.24, c + a + x_ + u * 0.24, c + b + x_ + u * 0.17, c + b + x_ - u * 0.17], "accent")
    else:                   # knobby: a fat air tire on a two piece hub
        with bent(p, lambda q: q + c):
            tire(p, r, r * 0.56, half_w, "rubber")
            tread_blocks(p, r, half_w, 26, ((-0.3, 0.36, 0.5, 0), (0.3, 0.36, 0.5, 0.5), (-0.86, 0.36, 0.46, 0.5), (0.86, 0.36, 0.46, 0)), 0.17)
        lathe(p, "x", c, [(0.42, -half_w * 0.6), (r * 0.5, -half_w * 0.6), (r * 0.58, -half_w * 0.75), (r * 0.6, -half_w * 0.6), (r * 0.6, half_w * 0.6),
                          (r * 0.58, half_w * 0.75), (r * 0.5, half_w * 0.6), (0.42, half_w * 0.6)], "black", 36, (2, 5))
        for sx in (-1, 1):
            for i in range(5):
                b = around(r * 0.36, 0, i / 5 * math.tau)
                bolt(p, "x", c + V(sx * half_w * 0.6, b.y, b.z), 0.15, sx * 0.14)
    lathe(p, "x", c, [(0.16, -0.36 * w), (0.4, -0.36 * w), (0.42, -0.3 * w), (0.42, 0.3 * w), (0.4, 0.36 * w), (0.16, 0.36 * w)], "alloy", 24, closed=True)
    half, thick, bend = half_w + 0.23, 0.19 if r < 3 else 0.24, 0.4
    ups = (0.0, 0.45, 0.9, 1.35, 1.8, 2.2)
    side_ = [(-half - 0.02 * (u == 0), u * k) for u in ups]
    side_ += [(-half + bend * (1 - math.cos(t)), 2.3 * k + (0.42 * k) * math.sin(t)) for t in (math.radians(a) for a in (0, 22, 45, 68, 90))]
    path = side_ + [(0, 2.72 * k)] + [(-a, b) for a, b in reversed(side_)]
    rows, wk = [], min(1.5, 0.7 + 0.18 * r)
    for i, (dx, up) in enumerate(path):
        u = up / k
        mid = lerp(-trail, -0.08, min(1, lerp(u / 2.6, smooth(u / 2.5), 0.25)))
        wide = lerp(0.42, 0.54, smooth(u / 2.4)) * wk
        a, b = path[max(0, i - 1)], path[min(len(path) - 1, i + 1)]
        e = Vector((b[0] - a[0], b[1] - a[1])).normalized()
        n = Vector((-e.y, e.x)) * thick / 2
        rows.append([V(dx + n.x * g, c.y + up + n.y * g, mid + q * wide)
                     for q, g in ((-1, 1), (-0.9, 1.0), (0.9, 1.0), (1, 1), (1, -1), (0.9, -1), (-0.9, -1), (-1, -1))])
    v, fc = skin(rows)
    m = len(rows) - 1
    p.add(v, fc + [tuple(range(8)), tuple(m * 8 + j for j in reversed(range(8)))], fork)
    for j in (0, 3):
        p.poly([row[j] for row in rows])
    for j in (-1, 1):
        drum(p, "x", c + V(j * (half + 0.02), 0, 0), 0.42 * wk, thick, fork, 24, 0.03)
        drum(p, "x", c + V(j * (half + 0.2), 0, 0), 0.27, 0.2, "alloy", 6, 0.04, marks=False)


def front_casters(c):
    for s, side in SIDES:
        caster(piece("caster_" + side, at=V(s * c.cx, 0, c.cz)), c.cr, c.cw, c.caster, c.fork, c.trail)


def housing(f, x, y, z, r=0.78, half=1.33):
    """The upright barrel a caster turns in, with its cap."""
    c = V(x, y, z)
    lathe(f, "y", c, [(0.5, -half), (r - 0.06, -half), (r, -half + 0.06), (r, half - 0.08), (r - 0.04, half - 0.03), (0.5, half - 0.03)], "frame", 36, (2, 3))
    lathe(f, "y", c + V(0, half - 0.03, 0), [(0.6, -0.1), (r - 0.08, 0.0), (r - 0.06, 0.05), (r - 0.06, 0.2), (r - 0.18, 0.33), (0.3, 0.38), (0.05, 0.38)], "cap", 32, (3,), closed=False)
    mark(f, "p4x", 0.62, lambda a, b, h: V(x - a, y + half + 0.33 + h, z + b), "alloy", 0.07, 0.2)
    return post_bvh(c, r, half)


# Seat, back, guards ---------------------------------------------------------
def seat(c, z0=-4.9, z1=12.35, high=3.0, soft=False):
    """A sling between the rails and a cushion on it, drawn for a flat 17 inch
    seat and moved to this one."""
    q = piece("seat")
    X, a0, a1 = 8.55, -4.9, 12.35
    mid, half_z = (a0 + a1) / 2, (a1 - a0) / 2
    kx, kz = c.W / 8.62, (z1 - z0) / (a1 - a0)

    def fit(v):
        z = z0 + (v.z - a0) * kz
        return V(v.x * kx, v.y - 18.5 + c.rail(z), z)

    def sling(w):
        return V(w.x, w.y - 0.3 * (1 - (w.x / 8.4) ** 2), w.z + mid)

    def cushion(w):
        u, v = w.x / X, w.z / half_z
        y = w.y
        if y > 0:
            y += (0.42 if soft else 0.26) * (1 - u ** 4) * (1 - v ** 4) - 0.16 * smooth(-v) * (1 - u * u)
        return V(w.x * (1 - 0.018 * (w.y > 0)), y + 19.42 + high * 0.4, w.z + mid)

    with bent(q, fit):
        pad(q, (8.0, 0.42, half_z - 0.95), 0.2, "net", lambda w: sling(w + V(0, 19.05, -0.75)), (10, 3, 8))
        for z in (-2.6, 1.8, 6.2, 10.0):
            pad(q, (8.0, 0.08, 0.95), 0.07, "net", lambda w, z=z: V(w.x, 18.2 - 0.22 * (1 - (w.x / 8.4) ** 2) + w.y, w.z + z), (8, 2, 3))
        pad(q, (X, high * 0.4, half_z), 0.5 if not soft else 0.8, "cover", cushion, (22, 10, 24))
        e = high * 0.4 - 0.25
        for yy in (-e, e):
            loop = []
            for k in range(4):
                cx_, cz_ = (1, -1, -1, 1)[k] * (X - 0.5), (1, 1, -1, -1)[k] * (half_z - 0.5)
                for i in range(7):
                    t = (k + i / 6) * math.pi / 2
                    loop.append(cushion(V(cx_ + math.cos(t) * 0.42, yy, cz_ + math.sin(t) * 0.42)))
            q.add(*skin(sweep(even(loop + loop[:1], 1.4)[:-1], 0.05, 6, True)[0], True), "leather")
            q.poly(loop, True)
        if c.belt:      # two padded wings and a buckle, resting on the cushion
            top = 19.42 + high * 0.8 + 0.2
            for s in (-1, 1):
                wing = spline([V(s * 8.0, top + 0.25, -3.2), V(s * 7.1, top + 0.3, -1.8), V(s * 5.2, top + 0.34, -0.5), V(s * 3.4, top + 0.36, 0.5), V(s * 1.6, top + 0.38, 1.1)], 5)
                strap(q, wing, V(0, 0.6, -1), 0.9, 0.34, "fabric")
                strap(q, [w + V(0, 0.22, 0.1) for w in wing], V(0, 0.6, -1), 0.62, 0.1, "net")
            pad(q, (1.5, 0.22, 0.86), 0.16, "cap", lambda w: V(w.x, top + 0.62 + w.y - w.z * 0.5, 1.35 + w.z), (8, 4, 8))
            pad(q, (0.62, 0.1, 0.5), 0.09, "black", lambda w: V(w.x, top + 0.86 + w.y - w.z * 0.5, 1.45 + w.z), (6, 3, 6))
    return fit


def backrest(c, bar_pad=False, mark_color=None):
    """Padded leather over the two posts and a fabric sling draped over them."""
    r = piece("back")
    kx = c.W / 8.62
    ky = (c.top - 18.5 - (c.rear - 18.5)) / (28.9 - 18.5)

    def fit(v):
        y = c.rear + (v.y - 18.5) * ky
        return V(v.x * kx, y, v.z - math.tan(c.lean) * (y - c.rear))
    with bent(r, fit):
        for s in (-1, 1):
            prof = spline([Vector(q) for q in ((-6.95, 25.15), (-7.0, 26.8), (-6.92, 27.85), (-6.4, 28.3), (-5.95, 27.75), (-5.6, 26.4), (-5.2, 24.2), (-4.75, 22.2), (-4.8, 20.6))], 4)
            xs = [s * lerp(6.95, 9.68, i / 13) for i in range(14)]

            def fat(t, x):
                return (1.36 - 0.04 * math.cos(t * 40) * smooth((abs(x) - 8.75) / 0.6)) * (1 - 0.3 * smooth((abs(x) - 9.2) / 0.47))

            def flare(x, z, y, t):
                return V(x - math.copysign(1.0 * smooth((26.6 - y) / 3) * smooth((abs(x) - 7) / 2.3) * smooth((z + 6.6) / 0.8), x), y, z)
            ribbon(r, [tuple(k) for k in prof], xs, fat, "leather", flare, 0.45, marks=(4, 9))
            cuff = [V(s * 8.48 + 1.22 * math.copysign(abs(math.cos(a)) ** 0.4, math.cos(a)), 25.42, -6.85 + 0.76 * math.copysign(abs(math.sin(a)) ** 0.4, math.sin(a)))
                    for a in (k / 28 * math.tau for k in range(28))]
            v = [q + V(0, dy, 0) for dy in (-0.28, 0.6) for q in cuff]
            r.add(v, [(i, (i + 1) % 28, 28 + (i + 1) % 28, 28 + i) for i in range(28)] + [tuple(range(28)), tuple(reversed(range(28, 56)))], "leather")
            r.poly(cuff, True)
        flap = spline([Vector(q) for q in ((-8.05, 19.4), (-7.98, 21.5), (-7.9, 24.5), (-7.82, 27.0), (-7.6, 28.65), (-6.9, 29.2), (-6.15, 29.1), (-5.5, 28.3),
                                           (-4.9, 26.8), (-4.25, 25.0), (-3.7, 23.2), (-3.7, 21.5), (-4.2, 20.0))], 4)

        def drape(x, z, y, t):
            u = x / 7.75
            hang = 1 - u * u
            if t < 0.42:
                low = smooth((0.42 - t) / 0.42)
                y -= 0.7 * hang * low
                x += 0.6 * u * low
                z -= (0.08 * math.sin(x * 1.7 + y * 0.45) + 0.05 * math.sin(x * 3.9 - y * 0.8)) * smooth((29 - y) / 3)
            else:
                z -= 0.3 * hang * smooth((t - 0.42) / 0.22)
            k = smooth((t - 0.33) / 0.1)
            x += 0.95 * u * k
            z += 0.62 * k * smooth((abs(u) - 0.7) / 0.2) * smooth((y - 23) / 3)
            return V(x, y, z)
        ribbon(r, [tuple(k) for k in flap], [lerp(-7.75, 7.75, i / 28) for i in range(29)], 0.16, "fabric", drape, 0.4, marks=(0, 14, 28))
    if mark_color:
        mark(r, "p4x", 2.5, lambda a, b, h: fit(V(-a, 26.9 + b, -8.18 - h)), mark_color, 0.05, 0.6)
    if bar_pad:         # foam over the bar, for hands and for knocks
        y, z, x = c.bar, -10.0, c.W * 0.86
        prof = [(0.5, -x), (0.86, -x), (0.95, -x + 0.12), (0.97, -x * 0.5), (0.97, x * 0.5), (0.95, x - 0.12), (0.86, x), (0.5, x)]
        lathe(r, "x", V(0, y, z - math.tan(c.lean) * (y - c.rear)), prof, "foam", 26, (2, 5))


GUARD = [(-4.55, 18.12), (-4.8, 18.2), (-4.92, 18.5), (-4.98, 19.4), (-5.15, 20.3), (-5.6, 21.3), (-6.3, 22.1), (-6.95, 22.6), (-7.25, 23.05), (-7.3, 23.6),
         (-7.1, 24.1), (-6.6, 24.45), (-5.4, 24.95), (-4.0, 25.32), (-2.5, 25.6), (-1.0, 25.74), (0.4, 25.68), (1.8, 25.45), (3.2, 25.08), (4.5, 24.55), (5.6, 23.9),
         (6.6, 23.0), (7.5, 21.85), (8.3, 20.7), (9.0, 19.6), (9.4, 18.95), (9.46, 18.55), (9.25, 18.24), (8.8, 18.12)]


def guards(c, mark_color="white", mat=None, words=False, logo=2.9, logo_y=20.9):
    mat = mat or c.guard
    over = c.hub_y + c.R * math.cos(c.th) - 0.35 + (0.8 if c.knobs else 0)
    ky, kz = (over - c.rail(0)) / 7.24, c.R / 13
    for s, side in SIDES:
        p = piece("guard_" + side)

        def fit(v, s=s):
            t = max(0, min(1, (v.y - 18.5) / 7.24))
            z = v.z * kz
            y = c.rail(0) + (v.y - 18.5) * ky + c.slope * z * (1 - t)
            return V(s * (c.W + 0.55 + c.guard_lean * (y - c.rail(0)) + v.x), y, z)
        outline = []
        round_ = [tuple(q) for q in spline([Vector(q) for q in GUARD], 4)]
        for a, b in zip(round_, round_[1:] + round_[:1]):
            n = max(1, round(math.dist(a, b) / 1.4))
            outline += [(lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n)) for i in range(n)]
        plate(p, outline, 0.13, mat, lambda a, b, h: fit(V(h, b, a)), 0.035)
        for z in (-4.0, 7.6):
            q = fit(V(0.07, 18.72, z))
            bolt(p, "x", q, 0.25, s * 0.17, "alloy")
        q = fit(V(0.07, 23.35, -6.4))
        bolt(p, "x", q, 0.31, s * 0.2)
        if mark_color:
            name, high = ("per4max", 1.5) if words else ("p4x", logo)
            where = (19.9, -0.2) if words else (logo_y, 0.3)
            mark(p, name, high, lambda a, b, h: fit(V(0.066 + h, where[0] + b / ky, where[1] - s * a / kz)), mark_color, 0.03, 0.7)


# Frames ---------------------------------------------------------------------
def axle_tube(f, c, words="mark", at=None, high=1.45):
    """The tube the wheels plug into, with the name on its back."""
    axle = tube(f, [V(-c.ax_x, c.ax_y, 0), V(c.ax_x, c.ax_y, 0)], 1.03, "frame", n=32, step=0.6)
    for s in (-1, 1):
        ring_ = [V(s * (c.ax_x - 0.43), c.ax_y + math.cos(k / 48 * math.tau) * 1.04, math.sin(k / 48 * math.tau) * 1.04) for k in range(48)]
        f.add(*skin(sweep(ring_, 0.1, 10, True)[0], True), "weld")
        d = V(s * math.cos(c.th), math.sin(c.th), 0)
        tube(f, [V(s * (c.ax_x - 0.25), c.ax_y, 0), V(s * (c.ax_x - 0.25), c.ax_y, 0) + d * 0.72], 0.88, "alloy", n=28, step=1)
    if words:
        x = at if at is not None else 3.05 if c.camber < 6 else 5.4
        mark(f, "per4max", high, on_tube(V(x, c.ax_y, 0), V(x - 6.1, c.ax_y, 0), 1.03, V(0, 0.34, -1)), words)
    return axle


def court_frame(c, words="mark", post=True, rail_cross=True, on_axle=True, at=None, high=1.45):
    """The Thunder: one tube a side makes the back post, the seat rail and the front
    leg; the legs land on lower tubes that run from the axle to the casters."""
    f = piece("frame")
    axle = axle_tube(f, c, words if on_axle else None, at, high)
    lean = lambda y: math.tan(c.lean) * (y - c.rear)
    W, low = c.W, {}
    post_top = c.top - 3.1
    for s in (-1, 1):
        knee = lerp(c.ax_y, c.barrel, 0.62) + 0.02
        path = rounded(mirror(s, [(c.ax_x - 2.1, c.ax_y - 0.3, 0.3), (W - 1.05, knee, c.cz * 0.62), (c.cx, c.barrel + 0.12, c.cz)]), 4)
        lower = pipe(f, path, 0.67, n=22)
        low[s] = path
        foot = at_z(path, min(c.leg_z, c.cz - 1.2))
        top = rounded([V(s * (W + 0.43), post_top, -6.75 - lean(post_top)), V(s * (W + 0.2), c.rear + 3.1, -6.6 - lean(c.rear + 3.1)), V(s * W, c.rear, -5.6),
                       V(s * W, c.front, c.bend), foot + V(0, 0.1, 0)], 3.3)
        body = pipe(f, top, 0.53, n=20, chamfer=0)
        d = (top[-1] - top[-3]).normalized()
        weld(f, top[-1] - d * 3.0, d, 0.53, lower)
        d = (path[1] - path[0]).normalized()
        weld(f, path[0] + d * 2.6, -d, 0.67, axle, 0.11)
        drum(f, "y", V(s * (W + 0.43), post_top + 0.03, -6.75 - lean(post_top)), 0.46, 0.08, "cap", 20, 0.02, marks=False)
        if post:
            a, b = V(s * (c.ax_x - 1.6), c.ax_y + 0.3, 0.1), V(s * (W + 0.05), c.rail(0) - 0.25, 0)
            pipe(f, [a, b], 0.5, n=18)
            weld(f, a.lerp(b, 0.45), a - b, 0.5, axle)
        bvh = housing(f, s * c.cx, c.barrel, c.cz)
        d = (path[-1] - path[-2]).normalized()
        weld(f, V(s * c.cx, c.barrel + 0.12, c.cz) - d * 2.3, d, 0.67, bvh, 0.09)
        lo_, hi_ = path[0].lerp(path[1], 0.3), path[0].lerp(path[1], 0.96)
        a, b = (hi_, lo_) if s > 0 else (lo_, hi_)
        if words:
            mark(f, "per4max", 1.16, on_tube(a, b, 0.67, V(s, 0.4, 0.15)), words, thick=0.05, cell=0.25)
        weld(f, V(s * (W + 0.36), c.bar, -8.4 - lean(c.bar)), V(0, 0, 1), 0.43, body, 0.09)
    z = -lean(c.bar)
    pipe(f, rounded([V(-W - 0.4, c.bar, -6.7 + z), V(-W - 0.3, c.bar, -10.0 + z), V(W + 0.3, c.bar, -10.0 + z), V(W + 0.4, c.bar, -6.7 + z)], 2.6), 0.43, n=18)
    if rail_cross:
        for z, sag in ((c.bend - 5.2, 0.9), (-3.4, 1.9)):
            y = c.rail(z) - 0.2
            pts = [V(-W + 0.2, y, z), V(-W * 0.8, y - sag * 0.6, z), V(-W * 0.55, y - sag, z), V(0, y - sag * 1.1, z), V(W * 0.55, y - sag, z), V(W * 0.8, y - sag * 0.6, z), V(W - 0.2, y, z)]
            pipe(f, spline(pts, 5), 0.4, n=16)
    return f, axle, low


def braces(f, c, axle, low):
    """A pair of thin tubes from the middle of the axle out to the lower tubes."""
    for s in (-1, 1):
        a, b = V(s * 1.7, c.ax_y - 0.35, 0.5), at_z(low[s], c.cz * 0.6)
        pipe(f, [a, b], 0.38, n=14)
        d = (a - b).normalized()
        weld(f, a - d * 2.2, d, 0.38, axle, 0.08)


def one_behind(f, c, axle, z=-15.0, adjustable=False):
    """The fifth wheel: one arm off the axle and a small wheel behind."""
    end = V(0, c.barrel + 0.42, z + 0.35)
    arm = [V(0, c.ax_y - 0.24, -0.2), end]
    bvh = pipe(f, arm, 0.76, n=28)
    d = (arm[1] - arm[0]).normalized()
    weld(f, arm[0] + d * 2.6, -d, 0.76, axle, 0.11)
    if adjustable:      # a split block with two bolts: loosen it and the wheel slides up or down
        q = V(0, c.barrel, z)
        lathe(f, "y", q, [(0.6, -1.4), (0.84, -1.4), (0.9, -1.34), (0.9, 1.34), (0.84, 1.4), (0.6, 1.4)], "frame", 36, (2, 3))
        ear = [(0.35, -1.36), (-1.2, -1.36), (-1.42, -1.26), (-1.52, -1.04), (-1.52, 1.04), (-1.42, 1.26), (-1.2, 1.36), (0.35, 1.36)]
        for k in (-1, 1):
            plate(f, ear, 0.78, "frame", lambda a, b, h, k=k: V(k * 0.44 + h, q.y + b, z + a), 0.08)
            for yy in (0.8, -0.8):
                drum(f, "x", V(k * 0.86, q.y + yy, z - 1.0), 0.24, 0.12, "alloy", 20, 0.03, marks=False)
        weld(f, q - d * 2.5 + V(0, 0.32, 0), d, 0.76, post_bvh(q, 0.9, 1.4), 0.1)
    else:
        weld(f, V(0, c.barrel + 0.3, z) - d * 2.5, d, 0.76, housing(f, 0, c.barrel, z), 0.1)
    g = piece("fifth", at=V(0, 0, z))
    caster(g, c.cr, c.cw, c.caster, c.fork, c.trail, 4.0 if adjustable else 2.6)
    if adjustable:
        lathe(g, "y", V(0, c.barrel + 0.1, 0), [(0.4, -1.66), (0.66, -1.66), (0.72, -1.6), (0.72, 1.9), (0.68, 1.96), (0.4, 1.96)], "alloy", 32, (2, 3))


def two_behind(f, c, axle, x=9.3, z=-13.6):
    """A fifth and a sixth wheel: an arm off each end of the axle."""
    for s, side in SIDES:
        a, b = V(s * (c.W - 3.0), c.ax_y - 0.2, -0.2), V(s * x, c.barrel + 0.35, z)
        pipe(f, rounded([a, a.lerp(b, 0.55) + V(-s * 0.5, 0.3, 0), b], 5), 0.72, n=22)
        d = (b - a).normalized()
        weld(f, a + d * 2.8, -d, 0.72, axle, 0.11)
        weld(f, b - d * 2.5, d, 0.72, housing(f, s * x, c.barrel, z), 0.1)
        caster(piece("tip_" + side, at=V(s * x, 0, z)), c.cr, c.cw, c.caster, c.fork, c.trail)


def wings(c, low):
    """The basketball front: one bent tube round the casters and back to the tires."""
    b = piece("bumper")
    y = 5.15
    drop = (c.hub_y - y) / math.cos(c.th)
    tip = V(c.hub_x + (c.hub_y - y) * math.tan(c.th) - 1.9, y, math.sqrt(max(1, c.R ** 2 - drop ** 2)) + 1.6)
    half = [tip, V(c.cx + 1.95, y, c.cz + 0.75), V(c.cx * 0.55, y, c.cz + 3.5)]
    path = rounded([V(-q.x, q.y, q.z) for q in half] + [q.copy() for q in reversed(half)], 3.4)
    bar = pipe(b, path, 0.56, n=22, step=0.8)
    for s in (-1, 1):
        m = V(s * tip.x, y, tip.z).lerp(V(s * half[1].x, y, half[1].z), 0.34)
        a = at_z(low[s], c.cz * 0.7)
        run = spline([a, a.lerp(m, 0.5) + V(0, -0.5, 0.5), m], 8)
        pipe(b, run, 0.46, n=18, chamfer=0)
        d = (run[-1] - run[-3]).normalized()
        weld(b, run[-1] - d * 2.4, d, 0.46, bar, 0.09)
        stub = V(s * c.cx, y, c.cz + 0.5)
        pipe(b, [stub, V(s * (c.cx - 0.1), y, c.cz + 1.7)], 0.42, n=14)


def front_bar(c):
    """The softball front: a plain bar from caster to caster, with no wings."""
    b = piece("bumper")
    y = c.barrel - 0.35
    pts = mirror(-1, [(c.cx - 0.2, y, c.cz + 0.5), (c.cx * 0.72, y, c.cz + 3.1)]) + mirror(1, [(c.cx * 0.72, y, c.cz + 3.1), (c.cx - 0.2, y, c.cz + 0.5)])
    pipe(b, rounded(pts, 2.6), 0.56, n=22)


def footrest(c, low, z=11.4, y=3.7, mat="frame", tray="carbon", x=None, sleeve=True):
    """A tube hung from two sleeves on the lower tubes, with a plate or a loop."""
    f, t = pieces[0], piece("foot")
    x = x or c.W - 2.3
    where = {s: at_z(low[s], z) for s in (-1, 1)}
    top = where[1].y + 3.0
    if sleeve:
        for s in (-1, 1):
            q = V(s * x, where[s].y + 0.25, z)
            lathe(f, "y", q, [(0.42, -0.86), (0.5, -0.86), (0.54, -0.8), (0.54, 0.8), (0.5, 0.86), (0.42, 0.86)], "frame", 28, (2, 3))
            pipe(f, [q + V(s * 0.3, 0, 0), where[s]], 0.42, n=14)
            bolt(f, "z", q + V(0, -0.35, -0.5), 0.17, -0.2)
    loop = tube(t, [V(-x, top, z), V(-x, y, z), V(x, y, z), V(x, top, z)], 0.41, mat, bend=2.0, n=20, step=0.6)
    for s in (-1, 1):
        lathe(t, "y", V(s * x, top, z), [(0.36, 0), (0.42, 0.02), (0.42, 0.08), (0.3, 0.12), (0.1, 0.12)], "black", 22, closed=False)
    w, far = x * 0.66, z + 5.1
    if tray == "loop":
        tube(t, [V(-w, y, z), V(-w, y, far), V(w, y, far), V(w, y, z)], 0.41, mat, bend=2.2, n=20, step=0.6)
        for s in (-1, 1):
            weld(t, V(s * w, y, z + 1.9), V(0, 0, -1), 0.41, loop, 0.08)
    else:
        for s in (-1, 1):
            pipe(t, [V(s * w * 0.55, y, z), V(s * w * 0.55, y, far - 0.8)], 0.3, mat, n=12)
        tread_plate(t, w, z - 0.5, far, y + 0.36, tray)
    return t


def tread_plate(t, w, z0, z1, y, mat, r=1.5):
    out = [(-w, z0), (w, z0)]
    out += [(w - r + math.cos(a) * r, z1 - r + math.sin(a) * r) for a in (k / 8 * math.pi / 2 for k in range(9))]
    out += [(-w + r - math.sin(a) * r, z1 - r + math.cos(a) * r) for a in (k / 8 * math.pi / 2 for k in range(9))]
    long_ = []
    for a, b in zip(out, out[1:] + out[:1]):
        n = max(1, round(math.dist(a, b) / 1.5))
        long_ += [(lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n)) for i in range(n)]
    plate(t, long_, 0.16, mat, lambda a, b, h: V(a, y + h, b), 0.04)
    for a, b in ((-w * 0.6, z0 + 1), (w * 0.6, z0 + 1), (0, z1 - 1)):
        bolt(t, "y", V(a, y + 0.08, b), 0.2, 0.07)


def everyday_frame(c, words="mark", struts=True, taper=0.8, cross=((9.4, 1.3), (-3.6, 0.9)), split=None, at=None):
    """PER4MAX's L: the seat rail turns down in front and becomes the leg. Nothing
    runs from the axle to the casters."""
    f = piece("frame")
    axle = axle_tube(f, c, words, at) if struts else None
    W, legs = c.W, {}
    lean = lambda y: math.tan(c.lean) * (y - c.rear)
    base = V(W - taper, 7.0, c.leg_z)
    for s in (-1, 1):
        path = rounded([V(s * W, c.rail(-6.6), -6.6), V(s * W, c.front, c.bend), V(s * (W - taper * 0.5), 12.2, lerp(c.bend, c.leg_z, 0.72)), V(s * base.x, base.y, base.z)], 3.0)
        if split:       # the rail is one tube, sliding into a wider one below
            cut = next(i for i, q in enumerate(path) if q.z > 8 and q.y < split)
            pipe(f, path[:cut + 1], 0.5, "alloy", n=20)
            body = pipe(f, path[cut - 1:], 0.62, "frame", n=20)
        else:
            body = pipe(f, path, 0.56, "frame", n=20)
        legs[s] = path
        # Caster arm and housing.
        a, h = V(s * (base.x + 0.05), c.barrel + 0.35, at_z_y(path, c.barrel + 0.35)), V(s * c.cx, c.barrel + 0.15, c.cz)
        pipe(f, [a, h], 0.6, n=18)
        d = (h - a).normalized()
        bvh = housing(f, s * c.cx, c.barrel, c.cz)
        weld(f, h - d * 2.0, d, 0.6, bvh, 0.09)
        weld(f, a + d * 1.6, -d, 0.6, body, 0.09)
        if struts:
            for z, r in ((3.9, 0.56), (-2.7, 0.5)):
                a, b = V(s * (c.ax_x - 0.75), c.ax_y + 0.3, 0.1 * (1 if z > 0 else -1)), V(s * W, c.rail(z) - 0.2, z)
                pipe(f, [a, b], r, n=18)
                weld(f, a.lerp(b, 0.5), a - b, r, axle)
        # The back post, on a drilled bracket that sets its angle.
        lo, hi = V(s * (W + 0.35), c.rail(-6.2) + 0.2, -6.3), V(s * (W + 0.43), c.top - 3.1, -6.75 - lean(c.top - 3.1))
        pipe(f, [lo, hi], 0.48, n=18)
        ear = [(-7.3, -0.9), (-5.2, -0.9), (-4.6, -0.3), (-4.8, 0.5), (-5.8, 1.7), (-6.6, 2.2), (-7.3, 1.6)]
        plate(f, ear, 0.2, "black", lambda a, b, h, s=s: V(s * (W + 0.92) + h, c.rail(-6) + b, a), 0.04)
        for zz, yy in ((-6.3, 0.0), (-5.4, 0.0), (-6.4, 1.3)):
            bolt(f, "x", V(s * (W + 1.02), c.rail(-6) + yy, zz), 0.2, s * 0.13)
    z = -lean(c.bar)
    pipe(f, rounded([V(-W - 0.4, c.bar, -6.7 + z), V(-W - 0.3, c.bar, -9.4 + z), V(W + 0.3, c.bar, -9.4 + z), V(W + 0.4, c.bar, -6.7 + z)], 2.2), 0.4, n=18)
    for z, sag in cross:
        y = c.rail(z) - 0.2
        pipe(f, spline([V(-W + 0.2, y, z), V(-W * 0.8, y - sag * 0.6, z), V(-W * 0.5, y - sag, z), V(0, y - sag * 1.05, z), V(W * 0.5, y - sag, z), V(W * 0.8, y - sag * 0.6, z), V(W - 0.2, y, z)], 5), 0.4, n=16)
    return f, axle, legs


def at_z_y(path, y):
    """The z of a leg at height y, on its way down."""
    for a, b in zip(path, path[1:]):
        if a.z > 6 and (a.y - y) * (b.y - y) <= 0 and a.y != b.y:
            return lerp(a.z, b.z, (y - a.y) / (b.y - a.y))
    return path[-1].z


def leg_footrest(c, legs, y=3.9, tray="carbon", strap_=False, mat="frame"):
    """The foot tube slides up inside both legs, and a clamp holds its height."""
    f, t = pieces[0], piece("foot")
    end = legs[1][-1]
    d = (legs[1][-1] - legs[1][-6]).normalized()
    low = end + d * (end.y - y) / abs(d.y)
    x = low.x
    tube(t, [V(-end.x + d.x * 2.5, end.y - d.y * 2.5, end.z - d.z * 2.5), V(-x, y, low.z), V(x, y, low.z), V(end.x - d.x * 2.5, end.y - d.y * 2.5, end.z - d.z * 2.5)], 0.44, mat, bend=1.7, n=20, step=0.6)
    for s in (-1, 1):
        q = V(s * end.x, end.y, end.z)
        e = V(s * d.x, d.y, d.z)
        tube(f, [q - e * 0.55, q + e * 0.15], 0.7, "alloy", n=24, step=1)
        bolt(f, "z", q - e * 0.2 + V(0, 0, -0.66), 0.17, -0.18)
    w = x * 0.68
    for s in (-1, 1):
        pipe(t, [V(s * w * 0.6, y + 0.1, low.z - 3.6), V(s * w * 0.6, y + 0.1, low.z)], 0.3, mat, n=12)
    tread_plate(t, w, low.z - 4.3, low.z + 0.7, y + 0.55, tray, 1.0)
    if strap_:          # a wide strap behind the calves
        yy = 9.6
        zz = at_z_y(legs[1], yy)
        xx = c.W - 0.75
        run = spline([V(-xx - 0.7, yy, zz + 0.2), V(-xx, yy, zz - 0.8), V(-xx * 0.5, yy - 0.2, zz - 1.7), V(0, yy - 0.3, zz - 2.0), V(xx * 0.5, yy - 0.2, zz - 1.7), V(xx, yy, zz - 0.8), V(xx + 0.7, yy, zz + 0.2)], 6)
        strap(t, run, V(0, 1, 0), 1.1, 0.14, "net")
    return t


def wheel_locks(c, z=10.4):
    """Scissor locks: tucked under the rail until the lever swings a pad to the tire."""
    for s, side in SIDES:
        p = piece("lock_" + side)
        y = c.rail(z) - 0.85
        x = s * (c.W + 0.1)
        tube(p, [V(x, c.rail(z - 0.45), z - 0.45), V(x, c.rail(z + 0.45), z + 0.45)], 0.72, "black", n=24, step=1)
        plate(p, [(-1.5, -0.45), (1.1, -0.45), (1.3, 0), (1.1, 0.45), (-1.5, 0.45), (-1.8, 0)], 0.24, "black", lambda a, b, h: V(x + s * (0.55 + b * 0.9), y - 0.1 + h, z + a), 0.04)
        for zz in (-1.1, 0.7):
            drum(p, "y", V(x + s * 0.55, y - 0.3, z + zz), 0.24, 0.3, "alloy", 18, 0.04)
        a = V(x + s * 0.55, y - 0.35, z - 1.1)
        tube(p, [a, a + V(s * 1.0, -0.15, -0.9)], 0.24, "alloy", n=14, step=1)
        b = V(x + s * 0.55, y - 0.35, z + 0.7)
        tube(p, [b, b + V(s * 0.35, -0.7, 1.5), b + V(s * 0.45, -1.0, 2.5)], 0.22, "black", n=12, step=0.7)
        globe(p, b + V(s * 0.45, -1.0, 2.6), 0.36, "black", 14, 8)


# The ball bag ---------------------------------------------------------------
def ball_bag(c):
    b_ = piece("bag")
    BALL_R = 1.32
    BALLS = [V(-2.6, 16.2, -9.4), V(0.3, 16.0, -9.9), V(3.0, 16.3, -9.4), V(-1.2, 18.3, -9.6), V(1.8, 18.3, -9.8)]
    dy = c.bar - 24.45

    def bag(t, a):
        """t runs from the collar's top edge to the bottom, a once around."""
        c_, n_ = math.cos(a), math.sin(a)
        cx, cz = (math.copysign(abs(q) ** 0.72, q) for q in (c_, n_))
        front = (1 - cz) / 2
        wide = lerp(6.1, 4.6, smooth(t * 1.3))
        near, far = lerp(-10.62, -8.0, smooth(t * 1.1)), lerp(-13.1, -11.6, smooth(t))
        y = lerp(lerp(24.45, 22.55, front), 14.6 + 0.2 * math.cos(a * 2) + 0.12 * math.sin(a * 5), t)
        p_ = V(wide * cx, y, lerp(near, far, front))
        for q in BALLS:
            d = p_ - q
            if d.length < BALL_R + 0.2:
                p_ = q + d.normalized() * (BALL_R + 0.2)
        return p_
    collar = 0.29
    with bent(b_, lambda v: v + V(0, dy, 0)):
        rows = [[bag(collar * i / 6, k / 48 * math.tau) for k in range(48)] for i in range(7)]
        inner = [[V(q.x * 0.985, q.y, lerp(q.z, -11.4, 0.03)) for q in row] for row in reversed(rows)]
        b_.add(*skin(rows + inner, True), "web")
        b_.poly(rows[0], True)
        b_.poly(rows[-1], True)
        for t, r in ((0.004, 0.1), (collar, 0.05), (0.99, 0.07)):
            b_.add(*skin(sweep([bag(t, k / 48 * math.tau) for k in range(48)], r, 8, True)[0], True), "fabric")
        for k, (hw, y) in enumerate(((4.3, 24.98), (3.9, 25.16))):
            pad(b_, (hw, 0.32, 0.05), 0.04, "net", lambda w, k=k, y=y: V(w.x + 0.2 * k, w.y + y, w.z - 10.56 + 0.12 * k), (10, 3, 2))
        # The net is one sheet with flat coordinates in inches; the stage cuts the holes.
        NX, NY = 72, 32
        rows = [[bag(lerp(collar - 0.01, 0.985, j / NY), (i / NX + 0.25) * math.tau) for i in range(NX + 1)] for j in range(NY + 1)]
        n0 = len(b_.v)
        b_.v += [q for row in rows for q in row]
        over = []
        for row in rows:
            run = [0]
            for i in range(NX):
                run.append(run[-1] + (row[i + 1] - row[i]).length)
            over.append([w - run[NX // 2] for w in run])
        for i in range(NX + 1):
            drop = 0
            for j in range(NY + 1):
                drop += (rows[j][i] - rows[max(0, j - 1)][i]).length
                b_.uv[n0 + j * (NX + 1) + i] = (over[j][i], drop)
        for j in range(NY):
            for i in range(NX):
                a = n0 + j * (NX + 1) + i
                b_.f.append((a, a + 1, a + NX + 2, a + NX + 1))
                b_.m.append("mesh")
        for j in range(0, NY, 4):
            for i in range(0, NX, 4):
                k = i + 2 * (j // 4 % 2)
                for d in (-2, 2):
                    b_.line(rows[j][k % NX], rows[min(NY, j + 4)][(k + d) % NX])
        for q in BALLS:
            globe(b_, q, BALL_R, "ball", 24, 14)
        mark(b_, "p4x", 1.5, lambda a, b, h: V(-a, 21.3 + b, bag((22.35 - 21.3 - b) / 7.75, -math.pi / 2 - a / 5.4).z - 0.09 - h), "white", 0.05)


# The chairs -----------------------------------------------------------------
def basketball(titanium=False):
    c = chair(camber=17, front=20.0, rear=17.7, hub="accent" if titanium else "black", rims="accent" if titanium else "black", fork="accent" if titanium else "black",
              colors={"accent": "#b98524", "spoke": "#1f5fb0"} if titanium else {"spoke": "#b3161b"})
    f, axle, low = court_frame(c, words=None if titanium else "red")
    if titanium:
        mark(f, "per4max", 1.45, on_tube(V(5.4, c.ax_y, 0), V(-0.7, c.ax_y, 0), 1.03, V(0, 0.34, -1)), "spoke")
    two_behind(f, c, axle)
    wings(c, low)
    footrest(c, low, z=11.6)
    seat(c, high=2.6)
    guards(c, "spoke")
    backrest(c, True, "accent" if titanium else "red")
    big_wheels(c)
    front_casters(c)


def tennis():
    c = chair(camber=20, front=20.2, rear=18.0, top=28.8, hub="accent", rims="accent", fork="accent", colors={"accent": "#d3dc1f"})
    f, axle, low = court_frame(c, at=7.3)
    one_behind(f, c, axle, adjustable=True)
    footrest(c, low, z=11.6)
    seat(c, high=2.4)
    guards(c, "accent")
    backrest(c)
    ball_bag(c)
    big_wheels(c)
    front_casters(c)


def softball():
    c = chair(camber=18, front=19.0, rear=17.0, top=28.2, bar=23.7, guard="plate")
    f, axle, low = court_frame(c, at=7.3)
    one_behind(f, c, axle)
    front_bar(c)
    footrest(c, low, z=11.6, tray="black")
    seat(c, high=2.6)
    guards(c, "mark")
    backrest(c)
    big_wheels(c)
    front_casters(c)


def adjustable():
    c = chair(camber=15, front=19.8, rear=18.6, top=29.4, bar=25.0, lean=math.radians(3), spokes=12, laced=False,
              hub="accent", rims="accent", fork="accent", colors={"accent": "#c48d22"})
    f, axle, low = court_frame(c, post=False, rail_cross=False, on_axle=False)
    braces(f, c, axle, low)
    two_behind(f, c, axle)
    wings(c, low)
    y = c.rail(-0.2) - 1.0
    # The socket through the axle, and the yoke that ties the rails to the post.
    lathe(f, "y", V(0, c.ax_y + 0.2, 0), [(0.75, -2.3), (1.0, -2.3), (1.05, -2.2), (1.05, 2.0), (1.0, 2.1), (0.75, 2.1)], "frame", 34, (2, 3))
    p = piece("mast")
    tube(p, [V(0, c.ax_y - 1.7, 0), V(0, y, 0)], 0.73, "alloy", n=28, step=0.8)
    for i in range(9):  # an inch between holes
        yy = c.ax_y + 3.9 - i * 0.5
        for sz in (-1, 1):
            drum(p, "z", V(0, yy, sz * 0.72), 0.17, 0.05, "cap", 14, 0.01, marks=False)
    yoke = spline([V(-c.W + 0.1, c.rail(0) - 0.3, 0), V(-c.W * 0.7, y - 0.05, 0), V(0, y - 0.1, 0), V(c.W * 0.7, y - 0.05, 0), V(c.W - 0.1, c.rail(0) - 0.3, 0)], 8)
    pipe(p, yoke, 0.62, "black", n=20)
    q = piece("collar")
    cy = c.ax_y + 2.75
    lathe(q, "y", V(0, cy, 0), [(0.75, -0.42), (1.22, -0.42), (1.32, -0.34), (1.32, 0.34), (1.22, 0.42), (0.75, 0.42)], "black", 34, (2, 3))
    pad(q, (0.36, 0.36, 0.55), 0.1, "black", lambda w: w + V(0, cy, 1.65), (4, 4, 4))
    lever = spline([V(0.45, cy, 1.8), V(1.4, cy, 1.95), V(2.1, cy, 1.4), V(2.3, cy, 0.4)], 6)
    strap(q, lever, V(0, 1, 0), 0.32, 0.16, "alloy")
    drum(q, "x", V(-0.5, cy, 1.8), 0.26, 0.3, "alloy", 18, 0.04)
    pipe(f, spline([V(-c.W + 0.2, c.rail(8) - 0.2, 8), V(-c.W * 0.7, c.rail(8) - 1.0, 8), V(0, c.rail(8) - 1.1, 8), V(c.W * 0.7, c.rail(8) - 1.0, 8), V(c.W - 0.2, c.rail(8) - 0.2, 8)], 6), 0.4, n=16)
    # Drilled plates where the back meets the seat: they set its angle.
    for s in (-1, 1):
        arc = [(-7.7, -0.8), (-4.4, -0.8), (-4.0, 0.0), (-4.5, 1.8), (-5.6, 3.4), (-6.6, 3.9), (-7.7, 3.6), (-8.1, 1.4)]
        plate(f, arc, 0.22, "black", lambda a, b, h, s=s: V(s * (c.W + 0.86) + h, c.rail(-6) + b, a), 0.05)
        for i in range(5):
            a = lerp(0.35, 1.35, i / 4)
            drum(f, "x", V(s * (c.W + 1.0), c.rail(-6) - 0.2 + math.sin(a) * 3.1, -7.3 + math.cos(a) * 3.1), 0.17, 0.06, "alloy", 14, 0.02, marks=False)
        bolt(f, "x", V(s * (c.W + 0.97), c.rail(-6) - 0.1, -7.2), 0.32, s * 0.2)
    t = footrest(c, low, z=11.6, mat="black")
    top = at_z(low[1], 11.6).y + 3.0
    for s in (-1, 1):   # it slides through its sleeves, a hole at a time
        x = s * (c.W - 2.3)
        tube(t, [V(x, top - 0.4, 11.6), V(x, top + 1.7, 11.6)], 0.41, "black", n=20, step=1)
        for i in range(4):
            drum(t, "z", V(x, top + 1.3 - i * 0.6, 12.0), 0.12, 0.05, "alloy", 12, 0.01, marks=False)
    seat(c, high=2.6)
    guards(c, "white")
    backrest(c, True, "accent")
    big_wheels(c)
    front_casters(c)


def xfit():
    c = chair(W=8.3, camber=4, R=12.4, rim=11.4, clear=2.2, front=19.4, rear=17.6, bend=13.4, leg_z=16.4, cx=9.2, cz=14.6, cr=2.0, cw=0.62, caster="alu",
              top=27.8, bar=23.6, spokes=18, laced=False, tread="rubber", guard="frame", guard_lean=0.0, belt=False, colors={"accent": "#d8d6d1", "spoke": "#d9d7d2"})
    f, axle, legs = everyday_frame(c, "white", split=13.4, at=7.2)
    box_lower(f, c, axle, legs)
    # The kettlebell loop, standing off the back of the axle.
    k = piece("loop")
    run = spline([V(0, c.ax_y + 0.95, -0.6), V(0, c.ax_y + 2.0, -3.2), V(0, c.ax_y + 2.0, -5.6), V(0, c.ax_y + 0.4, -7.3), V(0, c.ax_y - 1.6, -6.4), V(0, c.ax_y - 2.1, -4.0), V(0, c.ax_y - 1.0, -0.7)], 8)
    pipe(k, run, 0.45, "alloy", n=20)
    for yy in (0.95, -0.9):
        drum(k, "z", V(0, c.ax_y + yy, -1.0), 0.7, 0.35, "alloy", 26, 0.06)
    # The horns: a bar rests in them at the front of the seat.
    for s, side in SIDES:
        h = piece("horn_" + side)
        y = 14.6
        z = at_z_y(legs[1], y)
        x = s * (c.W - 0.3)
        tube(h, [V(x, y + 1.0, z - 0.02), V(x, y - 1.0, z + 0.1)], 0.74, "alloy", n=26, step=1)
        run = spline([V(x, y, z + 0.4), V(x, y - 0.55, z + 1.8), V(x, y - 0.35, z + 3.4), V(x, y + 0.75, z + 4.6), V(x, y + 2.3, z + 5.0)], 7)
        pipe(h, run, 0.42, "alloy", n=18)
        drum(h, "y", V(x, y + 2.36, z + 5.0), 0.4, 0.12, "black", 18, 0.04)
    leg_footrest(c, legs, tray="black")
    seat(c, high=2.4)
    guards(c, "white")
    backrest(c)
    big_wheels(c)
    front_casters(c)


def box_lower(f, c, axle, legs, front_y=9.3, bow=True):
    """The tube that closes the box: from the axle forward to the leg, low down."""
    low = {}
    for s in (-1, 1):
        a = V(s * (c.ax_x - 1.3), c.ax_y - 0.4, 0.4)
        z = at_z_y(legs[1], front_y)
        b = V(s * (c.W - 0.62), front_y, z)
        path = rounded([a, V(s * (c.W - 1.0), lerp(a.y, b.y, 0.45) - 0.55, z * 0.55), b], 5)
        t = pipe(f, path, 0.6, n=20)
        low[s] = path
        d = (path[1] - path[0]).normalized()
        weld(f, a + d * 2.4, -d, 0.6, axle, 0.1)
        d = (path[-1] - path[-2]).normalized()
        weld(f, b - d * 2.0, d, 0.6, BVHTree.FromPolygons(*skin(sweep([q for q in legs[s] if q.z > 8], 0.56, 18)[0])), 0.09)
    if bow:
        z = legs[1][-1].z * 0.62
        q = at_z(low[1], z)
        pipe(f, spline([V(-q.x, q.y, z), V(-q.x * 0.72, q.y + 1.5, z), V(-q.x * 0.35, q.y + 2.1, z), V(q.x * 0.35, q.y + 2.1, z), V(q.x * 0.72, q.y + 1.5, z), V(q.x, q.y, z)], 6), 0.42, n=16)
    return low


def everyday(**kw):
    base = dict(W=7.9, camber=2, R=12.4, rim=11.35, half=0.55, clear=2.05, front=19.2, rear=17.3, bend=13.6, leg_z=16.8, cx=9.1, cz=15.4, cr=2.0, cw=0.7,
                caster="alu", trail=1.25, top=29.0, bar=24.2, lean=math.radians(4), spokes=18, laced=False, tread="rubber", guard_lean=0.0, belt=False)
    base.update(kw)
    return chair(**base)


def skye(titanium=False):
    if titanium:
        c = everyday(camber=2, cr=2.5, spokes=24, laced=True, tread="tread", hub="accent", colors={"accent": "#e4e1da", "spoke": "#e4e1da"})
    else:
        c = everyday(hub="accent", rims="accent", colors={"accent": "#0f6fa3"})
    f, axle, legs = everyday_frame(c, "mark")
    leg_footrest(c, legs, tray="carbon", strap_=True)
    seat(c, high=2.6, soft=True)
    guards(c, "accent" if titanium else "alloy")
    backrest(c, mark_color="white")
    wheel_locks(c)
    big_wheels(c)
    front_casters(c)
    return c


def lightning():
    c = everyday(W=8.2, hub="accent", rims="accent", spokes=12, colors={"accent": "#c48d22"})
    f, axle, legs = everyday_frame(c, "accent")
    box_lower(f, c, axle, legs)
    leg_footrest(c, legs, tray="black", strap_=True)
    seat(c, high=2.8, soft=True)
    guards(c, "accent")
    backrest(c, mark_color="accent")
    wheel_locks(c)
    big_wheels(c)
    front_casters(c)


def shockwave():
    c = everyday(W=8.0, cw=0.7, hub="accent", rims="accent", spokes=12, colors={"accent": "#a3161b"})
    f, _, legs = everyday_frame(c, None, struts=False, cross=((-3.6, 0.9),))
    pivot = V(c.W - 1.5, c.ax_y + 0.35, 4.4)
    lows = {}
    for s in (-1, 1):
        z = at_z_y(legs[1], 9.2)
        path = rounded([V(s * (c.W - 0.62), 9.2, z), V(s * (c.W - 1.0), 9.9, z * 0.72), V(s * pivot.x, pivot.y, pivot.z + 2.6), V(s * pivot.x, pivot.y, pivot.z)], 3.2)
        t = pipe(f, path, 0.6, n=20)
        lows[s] = path
        d = (path[0] - path[1]).normalized()
        weld(f, path[0] - d * 2.0, d, 0.6, BVHTree.FromPolygons(*skin(sweep([q for q in legs[s] if q.z > 8], 0.56, 18)[0])), 0.09)
        a = V(s * (pivot.x + 0.05), pivot.y + 0.1, pivot.z + 2.2)
        run = spline([a, V(s * (c.W - 0.7), lerp(a.y, c.rail(2), 0.5), 5.0), V(s * c.W, c.rail(2.2) - 0.2, 2.2)], 8)
        pipe(f, run, 0.52, n=18)
        d = (run[0] - run[2]).normalized()
        weld(f, run[0] - d * 2.0, d, 0.52, t, 0.08)
        drum(f, "x", V(s * pivot.x, pivot.y, pivot.z), 0.72, 1.3, "frame", 26, 0.08)
        bolt(f, "x", V(s * (pivot.x + 0.66), pivot.y, pivot.z), 0.32, s * 0.2)
    # The tube under the seat that the shock pushes against.
    y, z = c.rail(6.6) - 1.5, 6.6
    pipe(f, spline([V(-c.W + 0.1, c.rail(z) - 0.2, z), V(-c.W * 0.8, y + 0.4, z), V(-c.W * 0.55, y, z), V(0, y, z), V(c.W * 0.55, y, z), V(c.W * 0.8, y + 0.4, z), V(c.W - 0.1, c.rail(z) - 0.2, z)], 6), 0.55, n=18)
    bow = at_z(lows[1], z + 4.4)
    pipe(f, spline([V(-bow.x, bow.y, bow.z), V(-bow.x * 0.6, bow.y + 0.9, bow.z), V(0, bow.y + 1.2, bow.z), V(bow.x * 0.6, bow.y + 0.9, bow.z), V(bow.x, bow.y, bow.z)], 6), 0.42, n=16)
    # The swingarm carries the axle, so the wheels can move without the seat.
    w = piece("swingarm", at=V(0, pivot.y, pivot.z))
    with bent(w, lambda v: v - V(0, pivot.y, pivot.z)):
        axle = axle_tube(w, c, "mark")
        for s in (-1, 1):
            a, b = V(s * pivot.x, c.ax_y, -0.2), V(s * pivot.x, pivot.y, pivot.z - 0.75)
            pipe(w, [a, b], 0.6, n=20)
            d = (b - a).normalized()
            weld(w, a + d * 2.4, -d, 0.6, axle, 0.1)
            tube(w, [a + d * 2.35, a + d * 3.1], 0.68, "black", n=24, step=1)
            plate(w, [(-0.9, -0.5), (0.35, -0.5), (0.62, 0), (0.35, 0.5), (-0.9, 0.5)], 0.6, "alloy", lambda q, r, h, s=s: V(s * (pivot.x - 0.98) + h, pivot.y + r, pivot.z + q), 0.06)
        for k in (-1, 1):   # the clevis for the shock
            plate(w, [(-0.75, 0.4), (0.75, 0.4), (0.62, 1.8), (0.25, 2.25), (-0.25, 2.25), (-0.62, 1.8)], 0.26, "alloy", lambda q, r, h, k=k: V(k * 0.62 + h, c.ax_y + r, q + 0.2), 0.04)
    # The shock: an air can on a coated shaft, an eye at each end.
    lo, hi = V(0, c.ax_y + 1.75, 0.2), V(0, y - 0.9, z - 0.2)
    h = piece("shock", at=lo)
    ax = (hi - lo).normalized()
    side = V(1, 0, 0)
    up = side.cross(ax).normalized()
    long_ = (hi - lo).length

    def turned(prof, mat, n=32, marks=()):
        rows = [[ax * t + (side * math.cos(k / n * math.tau) + up * math.sin(k / n * math.tau)) * r for k in range(n)] for r, t in prof]
        v, fc = skin(rows)
        h.add(v, fc + [tuple(range(n)), tuple(len(v) - n + k for k in reversed(range(n)))], mat)
        for i in marks:
            h.poly(rows[i], True)
    turned([(0.5, 0.35), (0.56, 0.4), (0.56, 0.75), (0.5, 0.8)], "alloy", marks=(1, 2))
    turned([(0.45, 0.7), (0.45, 2.3)], "stanchion")
    turned([(0.7, 2.1), (0.86, 2.16), (0.9, 2.3), (0.9, 2.75), (0.84, 2.85), (0.84, long_ - 1.6), (0.9, long_ - 1.5), (0.9, long_ - 1.15), (0.8, long_ - 1.05), (0.6, long_ - 0.7), (0.5, long_ - 0.35)],
           "shock", marks=(2, 3, 4, 5, 6, 7, 9))
    turned([(0.865, 3.05), (0.865, 3.2)], "red")
    turned([(0.865, long_ - 1.95), (0.865, long_ - 1.8)], "white")
    for t in (0, long_):
        drum(h, "x", ax * t, 0.44, 0.92, "alloy", 26, 0.05)
        drum(h, "x", ax * t, 0.2, 1.75, "black", 16, 0.04)
    knob = ax * (long_ - 0.9) + up * 0.8
    tube(h, [knob - up * 0.35, knob + up * 0.35], 0.26, "red", n=16, step=1)
    tube(h, [knob + up * 0.3, knob + up * 0.55], 0.34, "accent", n=16, step=1)
    tube(h, [knob + up * 0.42, knob + up * 0.5 + side * 0.85], 0.12, "accent", n=10, step=1)
    for k in (-1, 1):
        plate(f, [(-0.62, 0.35), (0.62, 0.35), (0.62, 1.1), (0.25, 1.95), (-0.25, 1.95), (-0.62, 1.1)], 0.24, "frame", lambda q, r, d, k=k: V(k * 0.62 + d, y + 0.65 - r, z - 0.2 + q), 0.04)
    leg_footrest(c, legs, tray="black")
    seat(c, high=2.8, soft=True)
    guards(c, "accent")
    backrest(c, mark_color="white")
    big_wheels(c)
    front_casters(c)


def xplorer():
    c = chair(W=8.3, camber=3, R=13.2, rim=11.1, half=1.12, clear=2.95, knobs=52, front=21.4, rear=19.6, bend=12.6, leg_z=15.2,
              cx=9.3, cz=22.4, cr=4.0, cw=0.98, caster="knobby", trail=2.1, top=30.6, bar=26.0, spokes=24, laced=True, guard="black", guard_lean=0.0,
              colors={"spoke": "#141413"})
    f = piece("frame")
    axle = axle_tube(f, c, "red")
    W, legs, low = c.W, {}, {}
    for s in (-1, 1):
        path = rounded([V(s * W, c.rail(-6.6), -6.6), V(s * W, c.front, c.bend), V(s * (W - 0.5), 14.0, c.leg_z), V(s * (W - 1.9), 8.8, c.leg_z + 0.6)], 3.2)
        leg = pipe(f, path, 0.62, n=20)
        legs[s] = path
        run = rounded([V(s * (c.ax_x - 1.4), c.ax_y - 0.2, 0.3), V(s * (W - 0.55), lerp(c.ax_y, c.barrel, 0.6), c.leg_z - 0.4), V(s * c.cx, c.barrel + 0.35, c.cz)], 5)
        lower = pipe(f, run, 0.74, n=22)
        low[s] = run
        d = (run[1] - run[0]).normalized()
        weld(f, run[0] + d * 2.6, -d, 0.74, axle, 0.12)
        d = (run[-1] - run[-2]).normalized()
        weld(f, run[-1] - d * 2.4, d, 0.74, housing(f, s * c.cx, c.barrel, c.cz, 0.9, 1.7), 0.11)
        for z, r in ((3.6, 0.58), (-2.8, 0.52)):
            a, b = V(s * (c.ax_x - 0.8), c.ax_y + 0.3, 0.1), V(s * W, c.rail(z) - 0.2, z)
            pipe(f, [a, b], r, n=18)
            weld(f, a.lerp(b, 0.5), a - b, r, axle)
        # A gusset in the corner between the leg and the lower tube.
        q = at_z(run, 11.0)
        pipe(f, spline([q, V(s * (W - 0.4), 15.2, 11.8), V(s * W, c.rail(9.4) - 0.3, 9.4)], 8), 0.46, n=16)
        lo, hi = V(s * (W + 0.35), c.rail(-6.2) + 0.2, -6.3), V(s * (W + 0.43), c.top - 3.1, -6.75)
        pipe(f, [lo, hi], 0.5, n=18)
        plate(f, [(-7.3, -0.9), (-5.2, -0.9), (-4.6, -0.3), (-4.8, 0.5), (-5.8, 1.7), (-6.6, 2.2), (-7.3, 1.6)], 0.2, "black", lambda a, b, h, s=s: V(s * (W + 0.92) + h, c.rail(-6) + b, a), 0.04)
        for zz, yy in ((-6.3, 0.0), (-5.4, 0.0), (-6.4, 1.3)):
            bolt(f, "x", V(s * (W + 1.02), c.rail(-6) + yy, zz), 0.2, s * 0.13)
        lo_, hi_ = at_z(run, 2.6), at_z(run, 10.4)
        a, b = (hi_, lo_) if s > 0 else (lo_, hi_)
        mark(f, "per4max", 1.3, on_tube(a, b, 0.74, V(s, 0.4, 0.15)), "red", thick=0.05, cell=0.25)
    pipe(f, rounded([V(-W - 0.4, c.bar, -6.7), V(-W - 0.3, c.bar, -9.4), V(W + 0.3, c.bar, -9.4), V(W + 0.4, c.bar, -6.7)], 2.2), 0.42, n=18)
    q = at_z(low[1], 12.2)
    pipe(f, spline([V(-q.x, q.y, 12.2), V(-q.x * 0.6, q.y + 0.9, 12.2), V(0, q.y + 1.2, 12.2), V(q.x * 0.6, q.y + 0.9, 12.2), V(q.x, q.y, 12.2)], 7), 0.55, n=18)
    for z in (8.6, -3.6):
        y = c.rail(z) - 0.2
        pipe(f, spline([V(-W + 0.2, y, z), V(-W * 0.75, y - 0.9, z), V(0, y - 1.1, z), V(W * 0.75, y - 0.9, z), V(W - 0.2, y, z)], 7), 0.42, n=16)
    leg_footrest(c, legs, y=5.6, tray="black")
    seat(c, high=3.0, soft=True)
    guards(c, "red", logo=2.1, logo_y=20.3)
    backrest(c)
    big_wheels(c)
    front_casters(c)


def thunder_mini():
    c = chair(W=6.5, camber=17, R=11.0, rim=10.05, half=0.46, clear=2.5, front=17.6, rear=16.0, bend=11.4, leg_z=13.0, cx=6.9, cz=14.6, top=25.0, bar=21.4,
              spokes=18, guard="accent", hub="black", colors={"accent": "#c6df1c", "spoke": "#ea5a12"})
    f, axle, low = court_frame(c, at=5.6, high=1.02)
    one_behind(f, c, axle, z=-12.4)
    wings(c, low)
    footrest(c, low, z=9.6, y=4.6, tray="loop", x=4.6)
    seat(c, z0=-4.7, z1=10.0, high=2.4)
    guards(c, "mark", words=True)
    backrest(c, True)
    big_wheels(c)
    front_casters(c)


def skye_mini():
    c = everyday(W=5.7, R=11.0, rim=10.0, half=0.55, clear=1.9, front=17.6, rear=16.4, bend=10.6, leg_z=13.0, cx=6.9, cz=11.9, cr=2.0, cw=0.62, top=26.2, bar=22.2,
                 spokes=14, belt=True, colors={"accent": "#e4e1da", "spoke": "#e4e1da"})
    f, axle, legs = everyday_frame(c, None, taper=0.6, cross=((7.0, 0.9), (-3.6, 0.9)))
    # The socket for the anti-tip wheel, and the wheel.
    lathe(f, "z", V(0, c.ax_y, 0), [(0.66, -1.5), (0.8, -1.5), (0.84, -1.42), (0.84, 1.42), (0.8, 1.5), (0.66, 1.5)], "frame", 30, (2, 3))
    g = piece("fifth")
    run = rounded([V(0, c.ax_y, -0.4), V(0, c.ax_y, -4.6), V(0, 4.1, -10.6)], 2.4)
    pipe(g, run, 0.56, "alloy", n=20)
    q = V(0, 2.0, -11.3)
    lathe(g, "x", q, [(0.5, -0.4), (1.0, -0.46), (1.3, -0.36), (1.42, 0), (1.3, 0.36), (1.0, 0.46), (0.5, 0.4)], "urethane", 32, (3,))
    drum(g, "x", q, 0.52, 0.84, "black", 22, 0.04)
    for s in (-1, 1):
        plate(g, [(-0.42, -0.4), (0.42, -0.4), (0.62, 2.2), (-0.35, 2.6)], 0.16, "black", lambda a, b, h, s=s: V(s * 0.62 + h, q.y + b, q.z + a), 0.03)
        drum(g, "x", q + V(s * 0.78, 0, 0), 0.26, 0.16, "alloy", 6, 0.03, marks=False)
    pad(g, (0.7, 0.42, 0.55), 0.15, "black", lambda w: w + V(0, q.y + 2.45, q.z + 0.2), (4, 4, 4))
    leg_footrest(c, legs, y=4.6, tray="carbon")
    seat(c, z0=-4.7, z1=9.2, high=2.6, soft=True)
    guards(c, None)
    backrest(c)
    wheel_locks(c, z=8.4)
    big_wheels(c)
    front_casters(c)


# Batec ----------------------------------------------------------------------
def batec(kind):
    """A Batec clamped to an everyday chair. The chair sits back a few degrees, so
    its casters are off the ground and the Batec's wheel does the steering."""
    c = skye()
    pitch = math.radians(5.5)
    hub = V(0, c.hub_y, 0)
    turn = Matrix.Translation(hub) @ Matrix.Rotation(-pitch, 4, "X") @ Matrix.Translation(-hub)
    keep = []
    for p in pieces:
        if p.name.startswith(("wheel", "pin", "rim")):
            keep.append(p)
            continue
        m = turn @ Matrix.Translation(p.at)
        p.v = [m @ v - p.at for v in p.v]
        p.segs = [(m @ a - p.at, m @ b - p.at) for a, b in p.segs]
        keep.append(p)
    pieces[:] = keep

    big = kind == "scrambler"
    R, half, zw = {"mini": (7.1, 1.3, 32.2), "electric": (9.6, 1.25, 34.5), "scrambler": (10.4, 1.45, 35.6)}[kind]
    hub_y = R
    H = V(0, hub_y, zw)

    # Drive wheel: tire, rim, hub motor, brake rotor.
    w = piece("drive", at=H)
    rim = R - {"mini": 2.2, "electric": 2.1, "scrambler": 2.45}[kind]
    tire(w, R, rim, half, "rubber")
    n = {"mini": 40, "electric": 48, "scrambler": 44}[kind]
    high = 0.3 if big else 0.16
    rows = ((-0.2, 0.5, 0.62, 0), (0.24, 0.5, 0.62, 0.5), (-0.62, 0.42, 0.56, 0.5), (0.62, 0.42, 0.56, 0), (-1.0, 0.46, 0.7, 0), (1.0, 0.46, 0.7, 0.5))
    if not big:
        rows = ((-0.2, 0.44, 0.78, 0), (0.22, 0.44, 0.78, 0.5), (-0.68, 0.46, 0.5, 0.5), (0.68, 0.46, 0.5, 0), (-1.0, 0.34, 0.44, 0), (1.0, 0.34, 0.44, 0.5))
    tread_blocks(w, R - 0.02, half, n, rows, high)
    lathe(w, "x", V(0, 0, 0), [(rim + 0.12, -half * 0.66), (rim + 0.2, -half * 0.6), (rim - 0.1, -half * 0.5), (rim - 0.1, half * 0.5), (rim + 0.2, half * 0.6), (rim + 0.12, half * 0.66),
                               (rim - 0.45, half * 0.6), (rim - 0.75, half * 0.3), (rim - 0.75, -half * 0.3), (rim - 0.45, -half * 0.6)], "black", 80, (0, 5, 7))
    mr = {"mini": 2.7, "electric": 3.7, "scrambler": 4.1}[kind]
    lathe(w, "x", V(0, 0, 0), [(0.5, -1.35), (mr * 0.45, -1.35), (mr * 0.8, -1.1), (mr, -0.75), (mr + 0.12, -0.6), (mr + 0.12, 0.6), (mr, 0.75), (mr * 0.8, 1.1), (mr * 0.45, 1.35), (0.5, 1.35)], "shell", 56, (2, 4, 5, 7))
    if kind == "mini":      # cast spokes
        for i in range(5):
            t = i / 5 * math.tau
            a, b = around(mr - 0.1, 0, t), around(rim - 0.5, 0, t)
            u = V(0, -(b - a).normalized().z, (b - a).normalized().y)
            x = V(0.42, 0, 0)
            block(w, [a - x - u * 0.62, a - x + u * 0.62, b - x + u * 0.42, b - x - u * 0.42, a + x - u * 0.62, a + x + u * 0.62, b + x + u * 0.42, b + x - u * 0.42], "black", True)
    else:
        for i in range(32):
            t = i / 32 * math.tau
            a, b = around(mr, 0.6 * (1 if i % 2 else -1), t + (0.3 if i % 4 < 2 else -0.3)), around(rim - 0.7, 0, t)
            tube(w, [a, b], 0.06, "steel", n=6, step=6, chamfer=0, marks=False)
            if i % 2:
                w.line(a, b)
    # The rotor: a ring with a ring of holes, on six arms.
    rr = 3.54 if kind != "mini" else 2.76
    lathe(w, "x", V(1.62, 0, 0), [(rr - 0.62, -0.05), (rr, -0.05), (rr, 0.05), (rr - 0.62, 0.05)], "steel", 60, (1,))
    for i in range(24):
        q = around(rr - 0.3, 1.68, i / 24 * math.tau)
        drum(w, "x", q, 0.1, 0.03, "cap", 8, 0.004, marks=False)
    for i in range(6):
        t = i / 6 * math.tau
        tube(w, [around(0.9, 1.62, t), around(rr - 0.5, 1.62, t + 0.35)], 0.11, "steel", n=6, step=4, chamfer=0, marks=False)
    drum(w, "x", V(0, 0, 0), 0.36, 4.7, "alloy", 20, 0.06)

    # Chassis: two fork blades from the wheel back to a pair of plates.
    k = 0.0 if kind != "mini" else 1.0
    base = V(0, lerp(16.6, 15.6, k), lerp(24.2, 24.0, k))      # middle of the plates
    st = V(0, math.cos(math.radians(27)), -math.sin(math.radians(27)))      # the way the column leans
    fw = V(0, st.z * -1, st.y)          # forward, square to it
    b = piece("chassis")
    for s in (-1, 1):
        x = s * 2.15
        top = base + fw * 1.6 + st * 3.0 + V(x, 0, 0)
        a = H + V(x, 0, 0)
        e = (top - a).normalized()
        out = V(1, 0, 0).cross(e)
        shape = [(-0.9, -0.75), (0.6, -0.95), (3.0, -0.62), ((top - a).length, -0.95), ((top - a).length + 0.7, 0), ((top - a).length, 0.95), (3.0, 0.62), (0.6, 0.95), (-0.9, 0.75)]
        plate(b, shape, 0.62, "graphite", lambda q, r, h, a=a, e=e, out=out: a + e * q + out * r + V(h, 0, 0), 0.1)
        drum(b, "x", a + V(s * 0.36, 0, 0), 0.55, 0.3, "alloy", 6, 0.05)
        if big:             # the scrambler's rubber bellows and a brace
            for i in range(7):
                q = a.lerp(top, 0.36 + i * 0.045)
                tube(b, [q - e * 0.13, q + e * 0.13], 0.92, "cap", n=20, step=1, chamfer=0.1, marks=False)
    pad(b, (2.5, 0.75, 1.0), 0.2, "graphite", lambda w_: base + fw * (2.0 + w_.z) + st * (3.2 + w_.y) + V(w_.x, 0, 0), (8, 5, 5))
    side_ = [(-2.6, -5.4), (0.6, -5.6), (2.3, -3.6), (2.6, 0.4), (2.2, 3.4), (0.6, 5.2), (-1.4, 5.0), (-2.4, 2.6), (-2.2, -1.0)]
    side_ = [tuple(q) for q in spline([Vector(q) for q in side_ + side_[:1]], 4)][:-1]
    for s in (-1, 1):
        plate(b, side_, 0.3, "black", lambda q, r, h, s=s: base + fw * q + st * r + V(s * 1.5 + h, 0, 0), 0.05)
        slot = [(-0.35, -3.6), (0.35, -3.6), (0.5, -3.2), (0.5, 0.2), (0.35, 0.6), (-0.35, 0.6), (-0.5, 0.2), (-0.5, -3.2)]
        plate(b, slot, 0.06, "graphite", lambda q, r, h, s=s: base + fw * (q - 0.5) + st * r + V(s * 1.67 + h, 0, 0), 0.01)
        for q, r in ((0.9, 2.6), (-1.2, 3.6), (-0.5, -4.4), (1.2, -3.9), (-0.5, -0.9)):
            c_ = base + fw * q + st * r
            bolt(b, "x", V(s * 1.66, c_.y, c_.z), 0.26, s * 0.18, "red" if r == 2.6 else "alloy")
    # Steering column.
    foot, crown = base + st * 3.2 - fw * 0.6, base + st * lerp(17.4, 16.4, k) - fw * 0.6
    tube(b, [foot, crown], 0.72, "black", n=24, step=1.2)
    m = foot.lerp(crown, 0.48)
    tube(b, [m - st * 0.8, m + st * 0.8], 1.02, "black", n=26, step=1)
    strap(b, spline([m - fw * 0.9 + V(0.5, 0, 0), m - fw * 1.3 + V(1.3, -0.4, 0), m - fw * 0.8 + V(1.7, -1.6, 0)], 5), st, 0.3, 0.16, "red")

    # The cradle the battery locks into, on the front of the column.
    rack = {"mini": 5.0, "electric": 5.6, "scrambler": 6.0}[kind]
    pad(b, (1.35, rack, 0.55), 0.16, "graphite", lambda w_: base + st * (3.4 + rack + w_.y) + fw * (0.55 + w_.z) + V(w_.x, 0, 0), (5, 8, 4))

    # Handlebars, levers, display.
    g = piece("bars", at=crown)
    back = V(0, 0.18, -1).normalized()
    rise = 1.7 if big else 1.0
    reach = 12.4 if big else 11.4
    run = [V(-reach, rise + 0.3, 0) + back * 4.6, V(-7.0, rise + 0.3, 0) + back * 2.6, V(-3.4, 0.4, 0) + back * 0.2, V(3.4, 0.4, 0) + back * 0.2, V(7.0, rise + 0.3, 0) + back * 2.6, V(reach, rise + 0.3, 0) + back * 4.6]
    path = rounded(run, 2.0)
    pipe(g, path, 0.44, "black", n=18)
    pad(g, (1.15, 0.8, 1.1), 0.24, "black", lambda q: q + V(0, 0.35, 0.1), (6, 6, 6))
    for s in (-1, 1):
        a, d = V(s * reach, rise + 0.3, 0) + back * 4.6, (V(s * reach, 0, 0) + back * 4.6 - V(s * 7.0, 0, 0) - back * 2.6).normalized()
        end = a + d * 0.35
        for i in range(12):     # a ribbed grip
            q = end - d * (0.2 + i * 0.36)
            tube(g, [q - d * 0.17, q + d * 0.17], 0.68 if i % 2 else 0.63, "foam", n=16, step=1, chamfer=0.05, marks=i in (0, 11))
        clamp_ = end - d * 5.1
        tube(g, [clamp_ - d * 0.4, clamp_ + d * 0.4], 0.66, "black", n=18, step=1)
        lever = spline([clamp_ + V(0, -0.3, 0.6), clamp_ + V(s * 0.6, -0.5, 1.7), clamp_ + d * 2.4 + V(0, -0.6, 1.9), clamp_ + d * 4.6 + V(0, -0.6, 1.5)], 6)
        strap(g, lever, V(0, 1, 0), 0.3, 0.2, "alloy" if big else "black")
        drum(g, "y", clamp_ + V(0, 0.68, 0), 0.24, 0.2, "red", 16, 0.05)
        cable = spline([clamp_ + V(0, -0.2, 0.7), clamp_ + V(-s * 2.2, 0.4, 2.8), V(s * 2.2, -1.6, 2.6), V(s * 0.9, -5.0, 0.8)], 8)
        g.add(*skin(sweep(cable, 0.13, 8)[0]), "rubber")
    tilt = lambda w_: V(w_.x, 2.0 + w_.y * 0.82 - w_.z * 0.57, 0.5 + w_.z * 0.82 + w_.y * 0.57)
    pad(g, (1.7, 0.38, 1.15), 0.16, "shell", tilt, (6, 4, 6))
    pad(g, (1.15, 0.05, 0.72), 0.04, "screen", lambda w_: tilt(w_ + V(0, 0.39, 0)), (4, 2, 4))

    # Battery, in front of the column.
    long_ = {"mini": 11.0, "electric": 12.0, "scrambler": 12.6}[kind]
    y_ = piece("battery")
    mid = base + st * (4.0 + long_ / 2) + fw * 2.5
    fat = 1.75 if big else 1.55
    pad(y_, (2.3, long_ / 2, fat), 0.42, "shell", lambda q: mid + V(q.x, 0, 0) + st * q.y + fw * (q.z - 0.02 * q.y), (8, 14, 8))
    pad(y_, (1.5, long_ / 2 - 1.8, 0.12), 0.1, "graphite", lambda q: mid + V(q.x, 0, 0) + st * (q.y - 0.4) + fw * (q.z + fat - 0.02 * q.y), (6, 10, 2))
    pad(y_, (1.7, 0.4, 0.4), 0.25, "red", lambda q: mid + V(q.x, 0, 0) + st * (q.y + long_ / 2 + 0.12) + fw * (q.z - 0.2), (6, 4, 4))
    if big:                 # padded protectors down both sides
        for s in (-1, 1):
            pad(y_, (0.24, long_ / 2 - 1.4, 1.1), 0.2, "leather", lambda q, s=s: mid + V(s * 2.42 + q.x, 0, 0) + st * q.y + fw * q.z, (3, 10, 5))

    # Lights.
    l_ = piece("lamp")
    c0 = base + st * 5.0 + fw * 5.1
    spots = ((-1.05, 0.98), (1.05, 0.98)) if big else ((0, 0.92),)
    pipe(l_, [c0 - fw * 2.2 - st * 0.6, c0 - fw * 0.2], 0.24, "black", n=12)
    if big:
        tube(l_, [c0 - fw * 0.3 + V(-1.5, 0, 0), c0 - fw * 0.3 + V(1.5, 0, 0)], 0.24, "black", n=12, step=1)
    ahead = V(0, -0.1, 1).normalized()
    for x, r in spots:
        q = c0 + V(x, 0, 0)
        tube(l_, [q - ahead * 0.65, q + ahead * 0.75], r, "black", n=28, step=1, chamfer=0.14)
        tube(l_, [q + ahead * 0.6, q + ahead * 0.84], r * 0.82, "amber" if big else "lens", n=26, step=1, chamfer=0.1, marks=False)

    # The stand, folded up behind the wheel, on its two small rollers.
    a_ = piece("stand")
    hip = base - st * 5.0 - fw * 0.8
    for s in (-1, 1):
        run = rounded([hip + V(s * 1.9, 0, 0), hip + V(s * 2.1, -4.0, -0.9), hip + V(s * 3.7, -6.4, -4.2)], 2.0)
        pipe(a_, run, 0.42, "black", n=14)
        q = run[-1] + V(0, -0.15, -0.3)
        drum(a_, "x", q, 0.75, 0.62, "urethane", 24, 0.12)
        drum(a_, "x", q, 0.3, 0.76, "alloy", 14, 0.04, marks=False)
    pipe(a_, [hip + V(-2.2, -3.6, -0.8), hip + V(2.2, -3.6, -0.8)], 0.36, "black", n=14)
    if big:                 # its spring
        coil = [hip + V(math.cos(t) * 0.55, -0.4 - t * 0.075, -1.6 + math.sin(t) * 0.55) for t in (i / 12 * math.tau * 0.5 for i in range(84))]
        a_.add(*skin(sweep(coil, 0.12, 8)[0]), "red")

    # Easy-Fix: an arm back under the seat, and jaws round each front leg.
    d = piece("dock")
    y0 = 14.4
    rail = legs_at(c, turn, y0)
    pad(d, (1.0, 0.75, (base.z - rail.z + 0.2) / 2), 0.14, "alloy", lambda q: q + V(0, y0, (base.z - 1.4 + rail.z - 1.2) / 2), (4, 4, 10))
    pad(d, (1.35, 1.05, 1.1), 0.2, "black", lambda q: q + V(0, y0, rail.z + 0.2), (5, 5, 5))
    tube(d, [V(-rail.x + 0.5, y0, rail.z - 0.1), V(rail.x - 0.5, y0, rail.z - 0.1)], 0.66, "black", n=22, step=1)
    for s in (-1, 1):
        q = V(s * rail.x, y0, rail.z)
        jaw = [(-1.35, -1.2), (0.3, -1.45), (1.5, -0.9), (1.7, 0.4), (1.1, 0.7), (0.95, -0.25), (0.35, -0.7), (-0.4, -0.55), (-0.75, 0.0), (-0.55, 0.65), (0.1, 1.0), (-0.2, 1.6), (-1.35, 1.3)]
        plate(d, jaw, 1.5, "graphite", lambda a, r, h, q=q: q + V(h * 1.0, r * 0.9, -a * 0.8) if False else V(q.x + a * s * 0.72, q.y + h, q.z + r * 0.8), 0.1)
    lever = spline([V(1.2, y0 + 0.7, rail.z + 1.0), V(1.9, y0 + 1.9, rail.z + 1.5), V(2.2, y0 + 3.6, rail.z + 1.7)], 6)
    strap(d, lever, V(0, 0, 1), 0.42, 0.24, "red")


def legs_at(c, turn, y):
    """Where the tipped chair's front leg is at height y."""
    base = V(c.W - 0.8, 7.0, c.leg_z)
    path = rounded([V(c.W, c.rail(-6.6), -6.6), V(c.W, c.front, c.bend), V(c.W - 0.4, 12.2, lerp(c.bend, c.leg_z, 0.72)), base], 3.0)
    path = [turn @ q for q in path]
    return V(next(q.x for q in path if q.z > 8 and q.y < y), y, at_z_y(path, y))


BUILDS = {
    "thunder-basketball": basketball,
    "titanium-thunder-basketball": lambda: basketball(True),
    "thunder-tennis": tennis,
    "thunder-softball": softball,
    "thunder-adjustable": adjustable,
    "x-fit": xfit,
    "xplorer": xplorer,
    "skye": skye,
    "titanium-skye": lambda: skye(True),
    "lightning": lightning,
    "shockwave": shockwave,
    "thunder-mini": thunder_mini,
    "skye-mini": skye_mini,
    "batec-mini-2-electric-handbike": lambda: batec("mini"),
    "batec-electric-2-electric-handbike": lambda: batec("electric"),
    "batec-scrambler-2-electric-handbike": lambda: batec("scrambler"),
}


# Into Blender ---------------------------------------------------------------
def to_blender(w):
    """glTF's y up, z forward is Blender's z up, -y forward."""
    return Vector((w.x * INCH, -w.z * INCH, w.y * INCH))


def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


def materials(colors):
    out = {}
    for name, (col, metal, rough, coat) in MATS.items():
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*srgb(colors.get(name, col)), 1)
        b.inputs["Metallic"].default_value = metal
        b.inputs["Roughness"].default_value = rough
        if coat:
            b.inputs["Coat Weight"].default_value = coat
            b.inputs["Coat Roughness"].default_value = 0.12
        out[name] = m
    return out


def export(colors):
    scene = bpy.context.scene
    mats = materials(colors)
    solids = []
    for p in pieces:
        place = Matrix.Translation(to_blender(p.at)) @ Matrix.Rotation(-p.tilt, 4, "Y")
        me = bpy.data.meshes.new(p.name)
        me.from_pydata([to_blender(w) for w in p.v], [], p.f)
        used = sorted(set(p.m))
        for name in used:
            me.materials.append(mats[name])
        for poly, name in zip(me.polygons, p.m):
            poly.material_index = used.index(name)
        ob = bpy.data.objects.new(p.name, me)
        scene.collection.objects.link(ob)
        ob.matrix_world = place
        ob["at"], ob["tilt"] = [round(w, 4) for w in p.at], round(p.tilt, 5)
        me.shade_smooth()
        me.set_sharp_from_angle(angle=math.radians(38))
        if p.uv:    # scaled into 0..1; the stage scales it back (32 inches)
            layer = me.uv_layers.new(name="UVMap")
            for lp in me.loops:
                u_, v_ = p.uv.get(lp.vertex_index, (0, 0))
                layer.data[lp.index].uv = (u_ / 32, v_ / 32)
        me.color_attributes.new("AO", "FLOAT_COLOR", "POINT")
        solids.append(ob)
        ln = bpy.data.meshes.new(p.name + "__lines")
        vs, es = [], []
        for a, b in p.segs:
            es.append((len(vs), len(vs) + 1))
            vs += [to_blender(a), to_blender(b)]
        ln.from_pydata(vs, es, [])
        lo = bpy.data.objects.new(p.name + "__lines", ln)
        scene.collection.objects.link(lo)
        lo.matrix_world = place

    # Bake how much sky each point sees, with the chair built and on the floor.
    bpy.ops.mesh.primitive_plane_add(size=8)
    ground = bpy.context.object
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 40
    scene.world = bpy.data.worlds.new("w")
    scene.world.light_settings.distance = 0.3
    bpy.ops.object.select_all(action="DESELECT")
    for ob in [] if DRAFT else solids:
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
        ob.select_set(False)
        for d in ob.data.color_attributes["AO"].data:   # shading, not soot
            k = 0.42 + 0.58 * d.color[0]
            d.color = (k, k, k, 1)
    if DRAFT:
        for ob in solids:
            for d in ob.data.color_attributes["AO"].data:
                d.color = (1, 1, 1, 1)
    bpy.data.objects.remove(ground)
    bpy.ops.export_scene.gltf(
        filepath=OUT, export_format="GLB", export_yup=True, export_apply=False, export_extras=True,
        export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_texcoords=True,
        use_mesh_edges=True, export_animations=False, export_cameras=False, export_lights=False)
    tris = sum(len(q.vertices) - 2 for ob in solids for q in ob.data.polygons)
    print(f"MODEL {HANDLE}: {len(solids)} pieces, {tris} triangles, {sum(len(p.segs) for p in pieces)} lines -> {OUT}")


_chair = chair
COLORS = {}


def chair(**kw):    # remember the last chair's own colors for the export
    c = _chair(**kw)
    COLORS.clear()
    COLORS.update(c.colors)
    return c


if __name__ == "__main__":
    bpy.ops.wm.read_factory_settings(use_empty=True)
    BUILDS[HANDLE]()
    export(COLORS)
