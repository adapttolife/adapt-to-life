"""Version B of the /per4max chair: a pickleball wheelchair modeled in Blender.

    blender -b --factory-startup --python-exit-code 1 \
      --python assets/3d/pickleball-chair/build_chair.py -- OUT.glb [--blend OUT.blend]

Our own illustration, not a PER4MAX CAD file. Proportions follow the choices on
PER4MAX's published Thunder order form (October 2026, page 1 drawing), and how
tubes, hubs and guards meet follows our own photos of Juan's chair
(public/images/ace/court-roll.webp, public/images/athletes/juan-chair.webp).
Both show the basketball build, so this leaves off the wings and uses one
centered fifth wheel in place of two rear ones.

Units are inches, x to the athlete's left, y up, z forward, floor at y = 0 and
the axle at z = 0: the same frame as public/js/chair-stage.js, whose spec these
numbers match, so the two chairs share their camera, pins and exploded view.
The file is written in meters, as glTF expects.

One object per moving piece (frame, wheel_l, pin_l, rim_l, caster_l, ... ) and
beside each a "<piece>__lines" object holding only edges: the drawn lines.
Ambient occlusion of the built chair is baked into the vertex colors.
"""
import math
import sys

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ARGS = sys.argv[sys.argv.index("--") + 1:]
OUT = ARGS[0]
BLEND = ARGS[ARGS.index("--blend") + 1] if "--blend" in ARGS else None
INCH = 0.0254

# The spec, all of it on the order form's list of choices --------------------
CAMBER = math.radians(18)
WHEEL_R = 13.0          # 26 inch wheels
SEAT_HALF = 7.5         # 15 inch seat
HUB_X = 12.7
CASTER_X, CASTER_Z = 8.6, 17.0   # 17 inches, axle to caster housing
SEAT_REAR, SEAT_FRONT = 17.2, 19.8   # hips lower than knees
BACK_TOP = 27.6
CASTER_R = 1.42         # 72 mm
FOOT_Z = 16.6
HUB_Y = WHEEL_R * math.cos(CAMBER)
SH = SEAT_HALF - 0.3
BARREL = 2.86 + CASTER_R * 1.55


def V(x, y, z):
    return Vector((x, y, z))


def lerp(a, b, t):
    return a + (b - a) * t


def rail_y(z):
    return lerp(SEAT_REAR, SEAT_FRONT, (z + 5) / 17)


# Pieces ---------------------------------------------------------------------
MATS = {
    # name: (color, metallic, roughness, clearcoat)
    "paint": ("#ff5c39", 0.15, 0.38, 0.6),
    "alloy": ("#cfcac0", 1.0, 0.27, 0.0),
    "black": ("#34302c", 0.35, 0.42, 0.3),
    "rubber": ("#24211f", 0.0, 0.72, 0.0),
    "fabric": ("#3d3833", 0.0, 0.9, 0.0),
    "trim": ("#4a4642", 0.0, 0.8, 0.0),
    "accent": ("#ff765b", 0.2, 0.36, 0.6),
}


class Piece:
    def __init__(self, name, at=V(0, 0, 0), tilt=0.0):
        self.name, self.at, self.tilt = name, at, tilt
        self.v, self.f, self.m, self.segs = [], [], [], []

    def add(self, verts, faces, mat):
        # Every shape is a closed shell. Its signed volume says whether the faces
        # point out, which the baked shading depends on.
        o = verts[0]
        volume = sum((verts[f[0]] - o).dot((verts[a] - o).cross(verts[b] - o))
                     for f in faces for a, b in zip(f[1:], f[2:]))
        if volume < 0:
            faces = [tuple(reversed(f)) for f in faces]
        n = len(self.v)
        self.v += verts
        self.f += [tuple(i + n for i in f) for f in faces]
        self.m += [mat] * len(faces)

    def line(self, a, b):
        self.segs.append((a.copy(), b.copy()))

    def poly(self, pts, closed=False):
        for a, b in zip(pts, pts[1:]):
            self.line(a, b)
        if closed:
            self.line(pts[-1], pts[0])


# Shapes ---------------------------------------------------------------------
def rounded(pts, r):
    """A path with its corners bent, sampled closely enough to look bent."""
    out = [pts[0].copy()]
    for a, p, b in zip(pts, pts[1:], pts[2:]):
        da = min(r, (p - a).length * 0.48)
        db = min(r, (p - b).length * 0.48)
        s, e = p.lerp(a, da / (p - a).length), p.lerp(b, db / (p - b).length)
        for i in range(13):
            t = i / 12
            out.append((1 - t) ** 2 * s + 2 * t * (1 - t) * p + t * t * e)
    out.append(pts[-1].copy())
    return out


def even(pts, step):
    """Straight runs get rings too, so the baked shading has somewhere to live."""
    out = [pts[0]]
    for a, b in zip(pts, pts[1:]):
        n = max(1, round((b - a).length / step))
        out += [a.lerp(b, i / n) for i in range(1, n + 1)]
    return out


def sweep(pts, r, n, closed=False):
    """Rings of n points along pts, without twist. r is a number or f(t)."""
    count = len(pts)
    tan = []
    for i in range(count):
        a = pts[(i - 1) % count] if closed or i else pts[0]
        b = pts[(i + 1) % count] if closed or i < count - 1 else pts[-1]
        tan.append((b - a).normalized())
    ref = V(0, 1, 0) if abs(tan[0].y) < 0.9 else V(1, 0, 0)
    side = tan[0].cross(ref).normalized()
    rings = []
    for i, p in enumerate(pts):
        if i:
            side = (side - tan[i] * side.dot(tan[i])).normalized()
        up = tan[i].cross(side)
        rad = r(i / max(1, count - 1)) if callable(r) else r
        rings.append([
            p + (side * math.cos(k * math.tau / n) + up * math.sin(k * math.tau / n)) * rad
            for k in range(n)
        ])
    return rings, tan


def skin(rings, closed=False):
    n = len(rings[0])
    verts = [v for ring in rings for v in ring]
    faces = []
    for i in range(len(rings) if closed else len(rings) - 1):
        a, b = i * n, ((i + 1) % len(rings)) * n
        for k in range(n):
            j = (k + 1) % n
            faces.append((a + k, b + k, b + j, a + j))
    return verts, faces


def tube(p, pts, r, mat="paint", bend=2.0, n=18, step=0.8, caps=True, marks=True, chamfer=0.07):
    path = even(rounded(pts, bend), step)
    if caps and chamfer:
        # a turned edge on each open end, so it catches light
        d0 = (path[1] - path[0]).normalized() * chamfer
        d1 = (path[-1] - path[-2]).normalized() * chamfer
        path = [path[0], path[0] + d0] + path[1:-1] + [path[-1] - d1, path[-1]]
        last = len(path) - 1
        rad = lambda t: r - chamfer if round(t * last) in (0, last) else r
    else:
        rad = r
    rings, _ = sweep(path, rad, n)
    verts, faces = skin(rings)
    if caps:
        m = len(rings) - 1
        faces.append(tuple(range(n)))
        faces.append(tuple(m * n + k for k in reversed(range(n))))
    p.add(verts, faces, mat)
    if marks:
        for k in range(4):
            p.poly([ring[round(k * n / 4) % n] for ring in rings[:: 2]] + [rings[-1][round(k * n / 4) % n]])
        p.poly(rings[0], True)
        p.poly(rings[-1], True)
    return BVHTree.FromPolygons(verts, faces)


def weld(p, start, direction, r, target, bead=0.1):
    """A bead of weld where a tube of radius r, running along `direction` from
    `start`, meets the surface `target`: the true curve between two pipes."""
    d = direction.normalized()
    ref = V(0, 1, 0) if abs(d.y) < 0.9 else V(1, 0, 0)
    s = d.cross(ref).normalized()
    u = d.cross(s)
    n, pts = 28, []
    for k in range(n):
        t = k * math.tau / n
        o = start + (s * math.cos(t) + u * math.sin(t)) * r
        hit = target.ray_cast(o, d, 9)
        if hit[0] is None:
            near = target.find_nearest(o + d * 0.4)
            hit = near
        pts.append(hit[0])
    # Laid by hand in overlapping puddles.
    fine = []
    for k in range(n):
        for j in range(2):
            fine.append(pts[k].lerp(pts[(k + 1) % n], j / 2))
    count = len(fine)
    rings, _ = sweep(fine, lambda t: bead * (1 + 0.16 * math.sin(t * (count - 1) * math.tau / 4)), 10, True)
    p.add(*skin(rings, True), "paint")


def post_bvh(mid, r=0.84, h=1.2, n=24):
    """A caster housing as a plain upright cylinder, for welds to land on."""
    verts = [mid + V(math.cos(t * math.tau / n) * r, y, math.sin(t * math.tau / n) * r)
             for y in (-h, h) for t in range(n)]
    return BVHTree.FromPolygons(verts, [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)])


def lathe(p, axis, mid, profile, mat, n=48, marks=(), closed=True):
    """Turn a profile of (radius, along) about an axis through mid."""
    def at(r, h, t):
        c, s = math.cos(t) * r, math.sin(t) * r
        if axis == "x":
            return mid + V(h, c, s)
        if axis == "y":
            return mid + V(c, h, s)
        return mid + V(c, s, h)
    rings = [[at(r, h, k * math.tau / n) for k in range(n)] for r, h in profile]
    verts, faces = skin(rings, closed)
    if not closed:
        faces.append(tuple(range(n)))
        m = len(rings) - 1
        faces.append(tuple(m * n + k for k in reversed(range(n))))
    p.add(verts, faces, mat)
    for i in marks:
        p.poly(rings[i], True)


def drum(p, axis, mid, r, h, mat, n=36, edge=0.06, marks=True):
    """A solid cylinder with a chamfered edge."""
    a = h / 2
    lathe(p, axis, mid, [(r - edge, -a), (r, -a + edge), (r, a - edge), (r - edge, a)], mat, n,
          (1, 2) if marks else (), closed=False)


def bolt(p, axis, mid, r=0.24, h=0.2, mat="alloy"):
    """A button head cap screw with its hex socket. A negative h faces it the other way."""
    prof = [(r, 0), (r, h * 0.35), (r * 0.82, h * 0.8), (r * 0.5, h), (r * 0.42, h), (r * 0.4, h * 0.45)]
    lathe(p, axis, mid, prof, mat, 18, closed=False)


def plate(p, outline, thick, mat, place, edge=0.05, marks=True):
    """A flat plate cut to an outline (2D points), with broken edges."""
    n = len(outline)
    mid = sum((Vector(q) for q in outline), Vector((0, 0))) / n
    def ring(inset, h):
        out = []
        for i, q in enumerate(outline):
            a, b = Vector(outline[i - 1]), Vector(outline[(i + 1) % n])
            t = (b - a).normalized()
            nrm = Vector((-t.y, t.x))
            if nrm.dot(mid - Vector(q)) < 0:
                nrm = -nrm
            w = Vector(q) + nrm * inset
            out.append(place(w.x, w.y, h))
        return out
    h = thick / 2
    rings = [ring(edge, -h), ring(0, -h + edge), ring(0, h - edge), ring(edge, h)]
    verts, faces = skin(rings)
    faces.append(tuple(range(n)))
    faces.append(tuple(3 * n + k for k in reversed(range(n))))
    p.add(verts, faces, mat)
    if marks:
        p.poly(rings[1], True)
        p.poly(rings[2], True)


def pad(p, half, r, mat, place, cells=(30, 8, 30), shape=None):
    """A rounded box, dense enough to be pushed into an upholstered shape."""
    verts, faces, index = [], [], {}
    hx, hy, hz = half
    def vert(a, b, c):
        key = (round(a, 5), round(b, 5), round(c, 5))
        if key in index:
            return index[key]
        q = V(a * hx, b * hy, c * hz)
        core = V(*(max(-(h - r), min(h - r, w)) for w, h in zip(q, half)))
        d = q - core
        w = core + (d.normalized() * r if d.length > 1e-6 else d)
        if shape:
            w = shape(w)
        index[key] = len(verts)
        verts.append(place(w))
        return index[key]
    def warp(i, n):
        # More cells near the edges, where the rounding is.
        t = i / n * 2 - 1
        return math.copysign(1 - (1 - abs(t)) ** 1.5, t)
    for ax in range(3):
        o = [i for i in range(3) if i != ax]
        n0, n1 = cells[o[0]], cells[o[1]]
        for sgn in (-1, 1):
            for i in range(n0):
                for j in range(n1):
                    quad = []
                    for di, dj in ((0, 0), (1, 0), (1, 1), (0, 1)):
                        c = [0, 0, 0]
                        c[ax], c[o[0]], c[o[1]] = sgn, warp(i + di, n0), warp(j + dj, n1)
                        quad.append(vert(*c))
                    if len(set(quad)) == 4:
                        faces.append(tuple(quad))
    p.add(verts, faces, mat)


def clamp(p, mid, along, r, mat="alloy", width=1.0):
    """A split collar round a tube, with its screw."""
    d = along.normalized()
    tube(p, [mid - d * width / 2, mid + d * width / 2], r, mat, n=26, chamfer=0.09, step=1)


# The chair ------------------------------------------------------------------
pieces = []


def piece(name, **kw):
    p = Piece(name, **kw)
    pieces.append(p)
    return p


# 1. Frame, from the drawing: a seat rail that bends down in front of the knees
# and runs forward and in to a bar across the front, a post from the rail straight
# down to the axle, a strut behind it, and a lower tube from the axle out to each
# front caster housing. The front bar ties housings and legs together.
f = piece("frame")
half = HUB_X - 1.8
axle = tube(f, [V(-half, HUB_Y, 0), V(half, HUB_Y, 0)], 0.88, n=30, step=0.6)
for s in (-1, 1):
    # The camber plug: machined, pinned, and it sets the lean of the wheel.
    lathe(f, "x", V(s * (half - 0.2), HUB_Y, 0),
          [(0.93, -0.55), (1.06, -0.45), (1.06, 0.4), (0.98, 0.5), (0.5, 0.52), (0.5, -0.55)],
          "alloy", 36, (1, 2))
    bolt(f, "z", V(s * (half - 0.25), HUB_Y, 1.02), 0.2, 0.17)

    rail_pts = [V(s * SH, rail_y(-5.4), -5.4), V(s * SH, rail_y(12.2), 12.2), V(s * 5.0, 5.0, 18.3)]
    rail = tube(f, rail_pts, 0.62, bend=3.8, n=22, step=0.6)

    lower_pts = [V(s * 6.1, HUB_Y - 0.2, 0.2), V(s * 7.2, 8.3, 9.6), V(s * CASTER_X, BARREL, CASTER_Z)]
    lower = tube(f, lower_pts, 0.68, bend=5, n=22, step=0.6)
    weld(f, V(s * 6.4, HUB_Y - 0.96, 1.7), V(-s * 0.17, 0.42, -0.9), 0.68, axle)

    # Post and rear strut, a tall triangle each side.
    a, b = V(s * 6.75, HUB_Y + 0.2, 0), V(s * SH, rail_y(0.6) - 0.2, 0.6)
    post = tube(f, [a, b], 0.6, n=20, step=0.6)
    weld(f, a.lerp(b, 0.35), a - b, 0.6, axle)
    weld(f, a.lerp(b, 0.72), b - a, 0.6, rail)
    a, b = V(s * 5.1, HUB_Y + 0.2, -0.2), V(s * SH, rail_y(-4.6) - 0.15, -4.6)
    tube(f, [a, b], 0.5, n=18, step=0.6)
    weld(f, a.lerp(b, 0.35), a - b, 0.5, axle)
    weld(f, a.lerp(b, 0.75), b - a, 0.5, rail)

    # Caster housing: a turned barrel with a bearing in each end and a cap.
    c = V(s * CASTER_X, BARREL, CASTER_Z)
    lathe(f, "y", c, [(0.5, -1.2), (0.84, -1.2), (0.92, -1.1), (0.92, -0.75), (0.84, -0.65), (0.84, 0.65),
                      (0.92, 0.75), (0.92, 1.1), (0.84, 1.2), (0.5, 1.2)], "paint", 36, (2, 7))
    barrel = post_bvh(c)
    d = (lower_pts[2] - lower_pts[1]).normalized()
    weld(f, c - d * 2.2, d, 0.68, barrel, 0.09)
    drum(f, "y", c + V(0, 1.27, 0), 0.62, 0.2, "alloy", 30)

    # Seat clamps along the rail, as the drawing shows them.
    for z in (-3.0, 1.9, 6.0, 9.6):
        y = rail_y(z)
        clamp(f, V(s * SH, y, z), V(0, 0.07, 1), 0.74, "black", 0.8)
        drum(f, "y", V(s * SH, y + 0.7, z), 0.34, 0.24, "black", 18, marks=False)

# The bar across the front, from housing to housing, with the legs welded to it.
front = tube(f, [V(-CASTER_X, BARREL, CASTER_Z), V(-5.4, 4.9, 18.5), V(5.4, 4.9, 18.5), V(CASTER_X, BARREL, CASTER_Z)],
             0.56, bend=1.6, n=20, step=0.6)
for s in (-1, 1):
    d = (V(s * 5.0, 5.0, 18.3) - V(s * SH, rail_y(12.2), 12.2)).normalized()
    weld(f, V(s * 5.0, 5.0, 18.3) - d * 1.8, d, 0.62, front)
# A low cross tube, where the footrest clamps on.
tube(f, [V(-7.4, 7.7, 11.2), V(7.4, 7.7, 11.2)], 0.48, n=18, step=0.8)

# Cross tubes under the seat, front and rear.
for z, r in ((-2.4, 0.46), (8.4, 0.46)):
    y = rail_y(z) - 0.2
    t = tube(f, [V(-SH, y, z), V(SH, y, z)], r, n=18, step=0.8)
    for s in (-1, 1):
        rail_bvh = BVHTree.FromPolygons(*skin(sweep([V(s * SH, rail_y(q), q) for q in (-6, 0, 6, 12)], 0.62, 28)[0]))
        weld(f, V(s * (SH - 2), y, z), V(s, 0, 0), r, rail_bvh, 0.085)
# The socket the fifth wheel slides into, gusseted to the axle.
tube(f, [V(0, HUB_Y - 0.1, 0), V(0, HUB_Y - 1.35, -2.4)], 0.92, n=28, step=0.5)
weld(f, V(0, HUB_Y - 1.15, -2.0), V(0, 0.47, 0.9), 0.92, axle)
bolt(f, "y", V(0, HUB_Y - 0.02, -1.9), 0.22, 0.2)
for s in (-1, 1):
    plate(f, [(0, 0), (1.5, 0), (0.2, -2.0), (0, -2.0)], 0.2, "paint",
          lambda a, b, h, s=s: V(s * (0.75 + a), HUB_Y - 0.35 + b * 0.48, -0.35 + b * 0.86 + h), 0.04)


# 2 and 3. Wheels, quick release pins and handrims.
def around(r, x, t):
    return V(x, math.cos(t) * r, math.sin(t) * r)


for s, side in ((-1, "r"), (1, "l")):
    at, tilt = V(s * HUB_X, HUB_Y, 0), s * CAMBER
    w = piece("wheel_" + side, at=at, tilt=tilt)
    R = WHEEL_R
    # A one inch high pressure tire: round shoulders, a flat tread, two grooves.
    half_prof = [(R - 1.12, 0.36), (R - 0.95, 0.47), (R - 0.72, 0.53), (R - 0.45, 0.52), (R - 0.22, 0.44),
                 (R - 0.07, 0.31), (R - 0.03, 0.23), (R - 0.08, 0.2), (R - 0.08, 0.16), (R - 0.01, 0.13)]
    prof = [(r, -x) for r, x in half_prof] + [(R, 0)] + [(r, x) for r, x in reversed(half_prof)]
    lathe(w, "x", V(0, 0, 0), prof, "rubber", 84, (2, 10, 18))
    # The rim: a double wall section, seen edge on in the photo.
    lathe(w, "x", V(0, 0, 0),
          [(R - 0.98, -0.46), (R - 0.9, -0.42), (R - 1.15, -0.34), (R - 1.15, 0.34), (R - 0.9, 0.42), (R - 0.98, 0.46),
           (R - 1.35, 0.44), (R - 1.72, 0.26), (R - 1.8, 0.0), (R - 1.72, -0.26), (R - 1.35, -0.44)],
          "black", 84, (0, 5, 8))
    # Hub shell: turned flanges, a waisted body, and a bearing cap each side.
    lathe(w, "x", V(0, 0, 0),
          [(0.36, -1.5), (0.82, -1.5), (0.88, -1.42), (0.88, -1.14), (1.32, -1.1), (1.4, -1.02), (1.4, -0.9),
           (1.32, -0.82), (0.98, -0.76), (0.82, -0.5), (0.78, 0), (0.82, 0.5), (0.98, 0.76), (1.32, 0.82),
           (1.4, 0.9), (1.4, 1.02), (1.32, 1.1), (0.88, 1.14), (0.88, 1.42), (0.82, 1.5), (0.36, 1.5)],
          "black", 40, (2, 5, 15, 18))
    for i in range(24):
        t = i / 24 * math.tau
        sd = 1 if i % 2 else -1
        lean = (1 if i % 4 < 2 else -1) * 0.34
        a, b = around(1.22, sd * 0.96, t + lean), around(R - 1.72, 0, t)
        tube(w, [a, b], 0.05, "alloy", n=10, step=5, chamfer=0, marks=False)
        w.line(a, b)
        drum_dir = (b - a).normalized()
        tube(w, [b - drum_dir * 0.55, b], 0.09, "alloy", n=10, step=2, chamfer=0, marks=False)
    v0 = around(R - 1.7, 0, math.tau / 48)
    tube(w, [v0, around(R - 3.0, 0, math.tau / 48)], 0.1, "black", n=10, step=2, marks=False)

    q = piece("pin_" + side, at=at, tilt=tilt)
    tube(q, [V(s * -3.3, 0, 0), V(s * 2.0, 0, 0)], 0.25, "alloy", n=16, step=1.2)
    drum(q, "x", V(s * 2.08, 0, 0), 0.56, 0.36, "alloy", 30)
    drum(q, "x", V(s * 2.36, 0, 0), 0.34, 0.32, "accent", 24)
    for k in (-1, 1):
        lathe(q, "z", V(s * -3.05, 0, k * 0.24), [(0.09, -0.05), (0.09, 0.03), (0.05, 0.08)], "alloy", 10, closed=False)

    h = piece("rim_" + side, at=at, tilt=tilt)
    HR, hx = R - 1.75, s * 1.75
    ring = [around(HR, hx, i / 84 * math.tau) for i in range(84)]
    rings, _ = sweep(ring, 0.37, 16, True)
    h.add(*skin(rings, True), "alloy")
    for k in (0, 8):
        h.poly([r[k] for r in rings], True)
    for i in range(6):
        t = (i + 0.5) / 6 * math.tau
        a, b = around(HR - 0.1, hx, t), around(R - 1.55, s * 0.4, t)
        tube(h, [a, V(s * 0.95, a.y * 0.995, a.z * 0.995), b], 0.17, "alloy", bend=0.5, n=12, step=0.5)
        bolt(h, "x", V(s * 0.4, b.y, b.z), 0.2, s * 0.14)


# 4 and 5. Casters: a stem, a bent fork and a small urethane wheel behind it.
def caster(p, x, z, stem_y):
    r = CASTER_R
    trail = r * 0.62
    c = V(x, r, z - trail)
    tube(p, [V(x, 3.3, z), V(x, stem_y + 1.3, z)], 0.3, "alloy", n=18, step=1)
    lathe(p, "x", c, [(r * 0.55, -0.46), (r * 0.86, -0.47), (r * 0.97, -0.38), (r, -0.2), (r, 0.2), (r * 0.97, 0.38),
                      (r * 0.86, 0.47), (r * 0.55, 0.46)], "rubber", 48, (3, 4))
    lathe(p, "x", c, [(0.2, -0.42), (r * 0.42, -0.42), (r * 0.5, -0.5), (r * 0.58, -0.44), (r * 0.58, 0.44),
                      (r * 0.5, 0.5), (r * 0.42, 0.42), (0.2, 0.42)], "accent", 36, (2, 5))
    top = r * 2 + 0.5
    drum(p, "y", V(x, top + 0.1, z), 0.78, 0.26, "black", 30)
    drum(p, "y", V(x, top + 0.34, z), 0.56, 0.22, "alloy", 26)
    out = [(0.72, 0.02), (0.55, 0.1), (-0.6, 0.1), (-0.78, -0.05)]
    for i in range(9):
        t = math.radians(lerp(176, 372, i / 8))
        out.append((-trail + math.cos(t) * 0.44, -(top - r) + math.sin(t) * 0.44))
    for k in (-1, 1):
        plate(p, out, 0.17, "black", lambda a, b, h, k=k: V(x + k * 0.66 + h, top + b, z + a), 0.04)
        drum(p, "x", V(x + k * 0.8, r, z - trail), 0.24, 0.16, "alloy", 6, 0.03, marks=False)
    drum(p, "x", c, 0.13, 1.5, "alloy", 12, marks=False)


for s, side in ((-1, "r"), (1, "l")):
    caster(piece("caster_" + side), s * CASTER_X, CASTER_Z, BARREL)

g = piece("fifth")
z5 = -12.6
arm = [V(0, HUB_Y - 1.0, -1.7), V(0, 5.55, z5 + 0.6)]
tube(g, arm, 0.72, n=24, step=0.6)
house = V(0, 5.1, z5)
lathe(g, "y", house, [(0.5, -1.2), (0.84, -1.2), (0.92, -1.1), (0.92, -0.75), (0.84, -0.65), (0.84, 0.65),
                      (0.92, 0.75), (0.92, 1.1), (0.84, 1.2), (0.5, 1.2)], "paint", 36, (2, 7))
d = (arm[1] - arm[0]).normalized()
weld(g, house - d * 2.4 + V(0, 0.15, 0), d, 0.72, post_bvh(house), 0.09)
drum(g, "y", house + V(0, 1.27, 0), 0.62, 0.2, "alloy", 30)
for i in range(5):  # height holes, so it can be set for the athlete
    q = arm[0].lerp(arm[1], 0.22 + i * 0.075)
    drum(g, "x", q, 0.15, 1.47, "black", 14, 0.02, marks=False)
caster(g, 0, z5, 5.1)


# 6. Seat: a tensioned sling, and a firm two inch cushion on it.
q = piece("seat")
slope = math.atan2(SEAT_FRONT - SEAT_REAR, 17)


def on_seat(y):
    m = Matrix.Rotation(-slope, 4, "X")
    base = V(0, rail_y(3.4) + y, 3.4)
    return lambda w: (m @ w) + base


a, b = SEAT_HALF - 0.1, 7.9
pad(q, (SEAT_HALF - 0.05, 0.13, 7.9), 0.12, "trim", on_seat(0.86), (10, 2, 10))
for i in range(4):
    z = lerp(-6, 6.2, i / 3)
    pad(q, (SEAT_HALF + 0.35, 0.09, 0.9), 0.08, "fabric", on_seat(0.66), (8, 2, 4),
        lambda w, z=z: V(w.x, w.y, w.z + z))
seams = [lerp(-b, b, i / 4) for i in (1, 2, 3)]


def cushion(w):
    u, v = w.x / a, w.z / b
    y = w.y
    if w.y > 0:
        y += 0.24 * (1 - u ** 4) * (1 - v ** 4)      # a crown
        y -= 0.2 * math.exp(-((w.x / 2.4) ** 2)) * max(0, v) ** 2   # room for the legs
        for z in seams:
            y -= 0.13 * math.exp(-(((w.z - z) / 0.16) ** 2)) * (1 - abs(u) ** 10)
    return V(w.x, y, w.z)


pad(q, (a - 0.12, 1.0, b), 0.42, "fabric", on_seat(2.02), (20, 8, 44), cushion)
edge = []
for i in range(120):   # piping round the top edge
    t = i / 120 * math.tau
    c, n = math.cos(t), math.sin(t)
    k = 0.22
    edge.append(V(math.copysign(abs(c) ** k, c) * (a - 0.2), 0.8, math.copysign(abs(n) ** k, n) * (b - 0.08)))
for y in (0.0, -1.55):
    loop = [on_seat(2.02)(e + V(0, y, 0)) for e in edge]
    q.add(*skin(sweep(loop, 0.075, 6, True)[0], True), "trim")
    q.poly(loop, True)
for z in seams:
    q.poly([on_seat(2.02)(cushion(V(lerp(-a + 0.5, a - 0.5, i / 10), 1.0, z))) for i in range(11)])


# 7. Backrest: two posts in clamps, a low sling, tension straps, and the bar that
# keeps the posts apart.
r = piece("back")
y0, y1 = SEAT_REAR + 0.4, BACK_TOP


def z_at(y):
    return -5.2 - (y - y0) * 0.06


bar_z = z_at(y0) - 2.2
bar = tube(r, [V(-SH, y0 + 4.6, bar_z), V(SH, y0 + 4.6, bar_z)], 0.46, n=20, step=0.8)
for s in (-1, 1):
    post = tube(r, [V(s * SH, y0 - 0.9, z_at(y0 - 0.9)), V(s * SH, y1, z_at(y1))], 0.56, n=22, step=0.6)
    drum(r, "y", V(s * SH, y1 + 0.05, z_at(y1)), 0.5, 0.26, "black", 22, marks=False)
    a0, b0 = V(s * SH, y0 + 4.6, z_at(y0 + 4.6)), V(s * SH, y0 + 4.6, bar_z)
    tube(r, [a0, b0], 0.4, n=18, step=0.5)
    weld(r, a0.lerp(b0, 0.8), a0 - b0, 0.4, post, 0.08)
    weld(r, a0.lerp(b0, 0.4), b0 - a0, 0.4, bar, 0.08)
    drum(r, "x", V(s * (SH + 0.05), y0 + 0.1, z_at(y0)), 1.02, 1.4, "black", 34, 0.12)
    bolt(r, "x", V(s * (SH + 0.76), y0 + 0.1, z_at(y0)), 0.3, s * 0.2)

lo, hi = y0 + 2.2, y1 + 0.5


def on_back(d):
    def place(w):
        u = (w.x / (SH + 0.3) + 1) / 2
        v = (w.y - lo) / (hi - lo)
        u = max(0, min(1, u))
        return V(w.x, w.y, z_at(w.y) - math.sin(u * math.pi) * 1.5 * (1 - v * 0.25) + w.z + d)
    return place


mid_y, h_y = (lo + hi) / 2, (hi - lo) / 2


def quilt(w):
    z = w.z
    if w.z > 0:
        for v in (0.72,):
            z -= 0.14 * math.exp(-(((w.y - lerp(lo, hi, v)) / 0.16) ** 2))
        z += 0.12 * (1 - ((w.y - mid_y) / h_y) ** 4)
    return V(w.x, w.y, z)


pad(r, (SH + 0.18, h_y, 0.42), 0.34, "fabric", lambda w: on_back(0.1)(quilt(w + V(0, mid_y, 0))), (20, 20, 3))
for v in (0.16, 0.42, 0.68):
    y = lerp(lo, hi, v)
    pad(r, (SH + 0.66, 0.62, 0.09), 0.08, "rubber", lambda w, y=y: on_back(-0.66)(w + V(0, y, 0)), (22, 4, 2))
    pad(r, (0.75, 0.7, 0.1), 0.08, "black", lambda w, y=y: on_back(-0.79)(w + V(3.2, y, 0)), (4, 4, 2))
for v, dd in ((0.02, 0.5), (0.72, 0.42), (0.98, 0.4), (0.02, -0.3), (0.98, -0.3)):
    y = lerp(lo, hi, v)
    r.poly([on_back(dd)(V(lerp(-SH, SH, i / 14), y, 0)) for i in range(15)])


# 8. Footrest: a basket under the knees. Two posts slide in clamps on the low
# cross tube, so it can be set to the length of a leg.
t = piece("foot")
y, z, zr = 2.75, FOOT_Z, 11.2
fx = 4.6
loop = tube(t, [V(-fx, 9.2, zr), V(-fx, y, zr), V(-fx + 0.1, y, z), V(fx - 0.1, y, z), V(fx, y, zr), V(fx, 9.2, zr)],
            0.48, bend=1.7, n=20, step=0.6)
tube(t, [V(-fx + 0.1, y, zr + 1.9), V(fx - 0.1, y, zr + 1.9)], 0.4, n=18, step=0.7)
for s in (-1, 1):
    weld(t, V(s * 3.2, y, zr + 1.9), V(s, 0, 0), 0.4, loop, 0.08)
# A thin footplate between the two bars, with grip slots.
z0, z1 = zr + 1.9, z
plate(t, [(-4.1, z0 - 0.4), (4.1, z0 - 0.4), (4.1, z1 + 0.2), (-4.1, z1 + 0.2)], 0.14, "black",
      lambda a, b, h: V(a, y + 0.5 + h, b), 0.04)
for i in range(7):
    x = lerp(-3.3, 3.3, i / 6)
    tube(t, [V(x, y + 0.58, z0 + 0.4), V(x, y + 0.58, z1 - 0.6)], 0.09, "trim", n=10, step=2, marks=False)
for s in (-1, 1):
    clamp(t, V(s * fx, 7.7, zr), V(0, 1, 0), 0.76, "alloy", 1.9)
    for dy in (-0.5, 0.5):
        bolt(t, "z", V(s * fx, 7.7 + dy, zr + 0.7), 0.19, 0.18, "black")


# 9. Side guards: deep plates from the seat rail up between the hips and the
# tires, with a narrow lip that rolls out over the tire the way Juan's do.
def over(phi, radius):
    return HUB_Y + radius * math.cos(phi) * math.cos(CAMBER), radius * math.sin(phi)


for s, side in ((-1, "r"), (1, "l")):
    p = piece("guard_" + side)
    gx = s * (SEAT_HALF + 0.5)
    phis = [math.radians(lerp(-40, 51, i / 30)) for i in range(31)]
    top = [over(ph, WHEEL_R + 0.45) for ph in phis]
    outline = [(zz, yy) for yy, zz in top]
    outline += [(outline[-1][0] - 0.9, rail_y(9.6) - 0.5), (outline[0][0] + 1.6, rail_y(-7) - 0.5), (outline[0][0] + 0.2, rail_y(-7) + 0.9)]
    plate(p, outline, 0.15, "black", lambda a, b, h: V(gx + h, b, a), 0.04)
    rows = []
    n = 6
    for ph, (yy, zz) in zip(phis, top):
        reach = HUB_X - WHEEL_R * math.cos(ph) * math.sin(CAMBER) + 0.2
        ease = min(1, (math.degrees(ph) + 40) / 12, (51 - math.degrees(ph)) / 14)
        x1 = lerp(abs(gx) + 0.12, min(reach, abs(gx) + 1.5), max(0.0, ease) ** 0.5)
        up = (V(0, yy - HUB_Y, zz)).normalized()
        row = []
        for th in (0.07, -0.07):
            side_pts = []
            for j in range(n + 1):
                k = j / n
                x = lerp(abs(gx) - 0.06, x1, k)
                roll = 0.22 * math.sin(k * math.pi * 0.75) - 0.02
                side_pts.append(V(s * x, yy, zz) + up * (roll + th))
            row += side_pts if th > 0 else list(reversed(side_pts))
        rows.append(row)
    v, fc = skin(rows)
    m = len(rows[0])
    fc += [tuple(range(m)), tuple((len(rows) - 1) * m + k for k in reversed(range(m)))]
    p.add(v, fc, "black")
    p.poly([row[n] for row in rows])
    for i in range(7):
        zz = lerp(-5.2, 6.4, i / 6)
        bolt(p, "x", V(gx + s * 0.07, rail_y(zz) + 1.1, zz), 0.16, s * 0.1)

# Into Blender ----------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def to_blender(w):
    """glTF's y up, z forward is Blender's z up, -y forward."""
    return Vector((w.x * INCH, -w.z * INCH, w.y * INCH))


def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


mats = {}
for name, (col, metal, rough, coat) in MATS.items():
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*srgb(col), 1)
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    if coat:
        b.inputs["Coat Weight"].default_value = coat
        b.inputs["Coat Roughness"].default_value = 0.12
    mats[name] = m

solids, drawn = [], []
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
    me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(38))
    me.color_attributes.new("AO", "FLOAT_COLOR", "POINT")
    solids.append(ob)

    ln = bpy.data.meshes.new(p.name + "__lines")
    vs, es = [], []
    for a, b in p.segs:
        es.append((len(vs), len(vs) + 1))
        vs += [to_blender(a), to_blender(b)]
    ln.from_pydata(vs, es, [])
    lo_ = bpy.data.objects.new(p.name + "__lines", ln)
    scene.collection.objects.link(lo_)
    lo_.matrix_world = place
    drawn.append(lo_)

# Bake how much sky each point sees, with the chair built and on the floor.
bpy.ops.mesh.primitive_plane_add(size=6)
ground = bpy.context.object
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 48
scene.world = bpy.data.worlds.new("w")
scene.world.light_settings.distance = 0.35
bpy.ops.object.select_all(action="DESELECT")
for ob in solids:
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    ob.select_set(False)
    # Keep some light in the corners: this is shading, not soot.
    data = ob.data.color_attributes["AO"].data
    for c in data:
        k = 0.3 + 0.7 * c.color[0]
        c.color = (k, k, k, 1)
bpy.data.objects.remove(ground)

if BLEND:
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format="GLB", export_yup=True, export_apply=False,
    export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_texcoords=False,
    use_mesh_edges=True, export_animations=False, export_cameras=False, export_lights=False)
tris = sum(len(q.vertices) - 2 for ob in solids for q in ob.data.polygons)
print(f"CHAIR {len(solids)} pieces, {tris} triangles, {sum(len(p.segs) for p in pieces)} lines -> {OUT}")
