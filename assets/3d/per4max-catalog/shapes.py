"""Shapes for the PER4MAX catalog models: tubes, welds, turned parts, plates,
padding, cloth and the traced marks.

They started as the tools of ../pickleball-chair/build_chair.py, which stays as
it is because its finished model is live. Units are inches, x to the athlete's
left, y up, z forward, floor at y = 0 and the rear axle at z = 0.
"""
import contextlib
import json
import math
import os

import bpy
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

MARKS = True


def V(x, y, z):
    return Vector((x, y, z))


def lerp(a, b, t):
    return a + (b - a) * t


# Pieces ---------------------------------------------------------------------
MATS = {
    # name: (color, metallic, roughness, clearcoat)
    "frame": ("#cfcecb", 1.0, 0.31, 0.0),      # the tubes: bare aluminum until the stage paints them
    "weld": ("#b4b3b0", 1.0, 0.42, 0.0),       # the beads, a shade duller than the tubes
    "plate": ("#a8a7a3", 1.0, 0.42, 0.0),      # aluminum side guards, brushed the long way
    "carbon": ("#1b1b1c", 0.1, 0.34, 0.5),     # carbon fiber; the stage draws the weave
    "alloy": ("#d6d5d2", 1.0, 0.24, 0.0),      # bolts, tabs, clamps
    "rim": ("#8f8a81", 1.0, 0.4, 0.0),         # hard anodized handrims
    "black": ("#121211", 0.5, 0.34, 0.25),     # anodized hubs, rims, forks
    "accent": ("#121211", 0.7, 0.3, 0.2),      # the anodized color a chair is ordered with
    "spoke": ("#141413", 0.2, 0.42, 0.0),
    "cap": ("#161615", 0.0, 0.6, 0.0),         # molded plugs
    "urethane": ("#0e0e0f", 0.0, 0.24, 0.0),   # caster wheels
    "rubber": ("#161617", 0.0, 0.66, 0.0),
    "tread": ("#70747a", 0.0, 0.8, 0.0),       # a court tire's gray running strip
    "knob": ("#1a1a1b", 0.0, 0.8, 0.0),        # off-road tread blocks
    "leather": ("#121212", 0.0, 0.74, 0.0),
    "cover": ("#141414", 0.0, 0.85, 0.0),      # the cushion
    "fabric": ("#272728", 0.0, 0.92, 0.0),
    "foam": ("#212020", 0.0, 0.88, 0.0),
    "net": ("#171717", 0.0, 0.85, 0.0),        # webbing
    "web": ("#2b2b2b", 0.0, 0.8, 0.0),         # the ball bag's collar
    "mesh": ("#0c0c0b", 0.0, 0.85, 0.0),       # the ball bag's net; the stage cuts the holes
    "ball": ("#cfe02a", 0.0, 0.9, 0.0),        # tennis balls
    "mark": ("#0f0f0e", 0.0, 0.5, 0.0),
    "white": ("#efece6", 0.0, 0.6, 0.0),
    "shock": ("#0b0b0c", 0.3, 0.22, 0.6),      # the air can
    "stanchion": ("#5b4c38", 1.0, 0.16, 0.3),  # the shock's coated shaft
    "graphite": ("#3a3b3d", 0.75, 0.42, 0.1),  # Batec's graphite gray
    "shell": ("#141415", 0.1, 0.45, 0.2),      # battery case, motor covers
    "steel": ("#b9b8b5", 1.0, 0.3, 0.0),       # brake rotor
    "screen": ("#1d2b3a", 0.0, 0.12, 0.8),
    "lens": ("#f3efe4", 0.0, 0.1, 0.8),
    "amber": ("#f0a21a", 0.0, 0.12, 0.8),      # the Scrambler's yellow lenses
    "red": ("#c22117", 0.1, 0.4, 0.2),
}


class Piece:
    """One part that moves on its own. `at` and `tilt` are where it hangs; they go
    into the file, so the stage never has to be told."""

    def __init__(self, name, at=V(0, 0, 0), tilt=0.0):
        self.name, self.at, self.tilt = name, at, tilt
        self.v, self.f, self.m, self.segs = [], [], [], []
        self.uv = {}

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


def tube(p, pts, r, mat="frame", bend=2.0, n=18, step=0.8, caps=True, marks=True, chamfer=0.07):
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
    """The fillet of weld where a tube of radius r, running along `direction`
    from `start`, meets the surface `target`. It follows the true curve between
    the two pipes and lies on both. The stage shades in the overlapping puddles."""
    d = direction.normalized()
    ref = V(0, 1, 0) if abs(d.y) < 0.9 else V(1, 0, 0)
    s = d.cross(ref).normalized()
    u = d.cross(s)
    n, rows = 40, []

    def land(radial, reach):
        o = start + radial * reach
        hit = target.ray_cast(o, d, 9)[0]
        return hit if hit is not None else target.find_nearest(o + d * 0.4)[0]
    for k in range(n):
        t = k * math.tau / n
        radial = s * math.cos(t) + u * math.sin(t)
        foot, wide = land(radial, r), bead * 1.5
        toe = land(radial, r + wide)
        if (toe - foot).length > wide * 3:      # the tube only grazes the surface here
            toe = foot + (toe - foot).normalized() * wide * 3
        heel = foot - d * wide
        lift = (radial - d).normalized() * bead * 0.22
        rows.append([foot - radial * bead * 0.6 + d * bead * 0.6, heel - radial * 0.05, heel + radial * 0.012,
                     heel.lerp(toe, 0.5) + lift, toe - d * 0.012, toe + d * 0.06])
    p.add(*skin(rows, True), "weld")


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
    turn = 1 if sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(outline, outline[1:] + outline[:1])) > 0 else -1
    def ring(inset, h):
        out = []
        for i, q in enumerate(outline):
            a, b = Vector(outline[i - 1]), Vector(outline[(i + 1) % n])
            t = (b - a).normalized()
            nrm = Vector((-t.y, t.x)) * turn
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


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def spline(pts, n=8):
    """A smooth curve through every point (Catmull-Rom), for hand-measured shapes."""
    q = [pts[0] * 2 - pts[1]] + list(pts) + [pts[-1] * 2 - pts[-2]]
    out = []
    for a, b, c, d in zip(q, q[1:], q[2:], q[3:]):
        for i in range(n):
            t = i / n
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    out.append(pts[-1].copy())
    return out


def pipe(p, path, r, mat="frame", n=22, step=0.6, marks=True, chamfer=0.06):
    """A tube along a path that is already smooth."""
    return tube(p, path, r, mat, bend=0.001, n=n, step=step, marks=marks, chamfer=chamfer) if len(path) < 3 else _pipe(
        p, path, r, mat, n, step, marks, chamfer)


def _pipe(p, path, r, mat, n, step, marks, chamfer):
    path = even(path, step)
    if chamfer:
        d0 = (path[1] - path[0]).normalized() * chamfer
        d1 = (path[-1] - path[-2]).normalized() * chamfer
        path = [path[0], path[0] + d0] + path[1:-1] + [path[-1] - d1, path[-1]]
    last = len(path) - 1
    rings, _ = sweep(path, lambda t: r - chamfer if round(t * last) in (0, last) else r, n)
    verts, faces = skin(rings)
    m = len(rings) - 1
    faces += [tuple(range(n)), tuple(m * n + k for k in reversed(range(n)))]
    p.add(verts, faces, mat)
    if marks:
        for k in range(4):
            p.poly([ring[round(k * n / 4) % n] for ring in rings[::2]] + [rings[-1][round(k * n / 4) % n]])
        p.poly(rings[0], True)
        p.poly(rings[-1], True)
    return BVHTree.FromPolygons(verts, faces)


def ribbon(p, profile, xs, thick, mat, place=None, edge=0.12, marks=()):
    """A sheet: a (z, y) profile carried across xs, with soft edges all round.
    place(x, z, y, t) can push it about; t runs 0 to 1 along the profile."""
    m, k = len(profile), len(xs)
    tang = []
    for i in range(m):
        a, b = Vector(profile[max(0, i - 1)]), Vector(profile[min(m - 1, i + 1)])
        d = (b - a).normalized()
        tang.append(Vector((-d.y, d.x)))
    place = place or (lambda x, z, y, t: V(x, y, z))
    verts = []
    for side in (1, -1):
        for i, q in enumerate(profile):
            for j, x in enumerate(xs):
                e = min(i, m - 1 - i) and min(j, k - 1 - j)
                h = (thick(i / (m - 1), x) if callable(thick) else thick) / 2 * (1 if e else edge)
                verts.append(place(x, q[0] + tang[i].x * h * side, q[1] + tang[i].y * h * side, i / (m - 1)))
    o = m * k
    faces = []
    for i in range(m - 1):
        for j in range(k - 1):
            a = i * k + j
            faces.append((a, a + 1, a + k + 1, a + k))
            faces.append((o + a, o + a + k, o + a + k + 1, o + a + 1))
    for i in range(m - 1):
        for j in (0, k - 1):
            a, b = i * k + j, (i + 1) * k + j
            faces.append((a, b, o + b, o + a) if j == 0 else (b, a, o + a, o + b))
    for j in range(k - 1):
        for i in (0, m - 1):
            a, b = i * k + j, i * k + j + 1
            faces.append((b, a, o + a, o + b) if i == 0 else (a, b, o + b, o + a))
    p.add(verts, faces, mat)
    for j in marks or (0, k - 1):
        p.poly([verts[i * k + j] for i in range(m)])
    p.poly(verts[:k])
    p.poly(verts[(m - 1) * k:m * k])
    return verts


def strap(p, pts, across, half, thick, mat):
    """Webbing along a path, lying as flat to `across` as the path allows."""
    rows = []
    for i, c_ in enumerate(pts):
        a, b = pts[max(0, i - 1)], pts[min(len(pts) - 1, i + 1)]
        e = (b - a).normalized()
        w_ = (across - e * across.dot(e)).normalized()
        n_ = e.cross(w_).normalized() * thick / 2
        wide = half(i / (len(pts) - 1)) if callable(half) else half
        rows.append([c_ + w_ * wide * k + n_ * h for k, h in
                     ((1, 0.3), (0.9, 1), (0.3, 1.15), (-0.3, 1.15), (-0.9, 1), (-1, 0.3), (-1, -0.3), (-0.9, -1), (0.9, -1), (1, -0.3))])
    v, fc = skin(rows)
    n = len(rows[0])
    fc += [tuple(range(n)), tuple(len(v) - n + k for k in reversed(range(n)))]
    p.add(v, fc, mat)
    for k in (0, 5):
        p.poly([r_[k] for r_ in rows])


def globe(p, c, r, mat, n=28, m=16):
    rings = [[c + V(math.sin(a) * math.cos(b), math.cos(a), math.sin(a) * math.sin(b)) * r
              for b in (k * math.tau / n for k in range(n))]
             for a in (lerp(0.02, math.pi - 0.02, i / m) for i in range(m + 1))]
    v, f = skin(rings)
    f += [tuple(range(n)), tuple(m * n + k for k in reversed(range(n)))]
    p.add(v, f, mat)


with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "pickleball-chair", "marks.json")) as fh:
    TRACED = json.load(fh)


def mark(p, name, height, place, mat="mark", thick=0.03, cell=0.35):
    """One of PER4MAX's marks as a thin inlay. place(a, b, h) puts a point that
    is `a` along and `b` up from the middle of the mark, `h` off the surface."""
    if not MARKS:
        return
    cu = bpy.data.curves.new("m", "CURVE")
    cu.dimensions, cu.fill_mode = "2D", "BOTH"
    for shape in TRACED[name]:
        for ring in shape:
            sp = cu.splines.new("POLY")
            sp.points.add(len(ring) - 1)
            for q, (a, b) in zip(sp.points, ring):
                q.co = (a * height, b * height, 0, 1)
            sp.use_cyclic_u = True
    ob = bpy.data.objects.new("m", cu)
    bpy.context.scene.collection.objects.link(ob)
    me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    bm = bmesh.new()
    bm.from_mesh(me)
    # Cut it into small cells, so it can lie on a round tube.
    span = height * 2.2
    for axis in range(2):
        w = 1.9 * height if axis == 0 else height / 2
        n = int(w / cell) + 1
        for i in range(-n, n + 1):
            at_ = [0, 0, 0]
            no = [0, 0, 0]
            at_[axis], no[axis] = i * cell, 1
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=at_, plane_no=no)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.verts.index_update()
    v0 = [place(v.co.x, v.co.y, thick) for v in bm.verts]
    fs = [tuple(v.index for v in fc.verts) for fc in bm.faces]
    # One sheet, facing out.
    n = len(p.v)
    a, b, c = (v0[i] for i in fs[0][:3])
    out = place(0, 0, 1) - place(0, 0, 0)
    flip = (b - a).cross(c - a).dot(out) < 0
    p.v += v0
    p.f += [tuple(i + n for i in (reversed(f) if flip else f)) for f in fs]
    p.m += [mat] * len(fs)
    for shape in TRACED[name]:
        for ring in shape:
            p.poly([place(a * height, b * height, thick) for a, b in ring], True)
    bm.free()
    bpy.data.objects.remove(ob)


def on_tube(a, b, r, up):
    """Places a mark along the outside of a straight tube from a to b, seen from `up`."""
    d = (b - a).normalized()
    n = (up - d * up.dot(d)).normalized()
    s = n.cross(d)
    mid = (a + b) / 2
    return lambda u, v, h: mid + d * u + (n * math.cos(v / r) + s * math.sin(v / r)) * (r + h)


@contextlib.contextmanager
def bent(p, fn):
    """Whatever is drawn inside is moved by fn, a point to a point: one good
    cushion or backrest then fits every chair."""
    n, k = len(p.v), len(p.segs)
    yield
    p.v[n:] = [fn(v) for v in p.v[n:]]
    p.segs[k:] = [(fn(a), fn(b)) for a, b in p.segs[k:]]


def around(r, x, t):
    """A point on a wheel: r from the axle, x along it, t round from the top."""
    return V(x, math.cos(t) * r, math.sin(t) * r)


def ring(p, r, x, thick, mat, n=96, sides=14, lines=True):
    rings, _ = sweep([around(r, x, i / n * math.tau) for i in range(n)], thick, sides, True)
    p.add(*skin(rings, True), mat)
    if lines:
        for k in (0, sides // 2):
            p.poly([q[k] for q in rings], True)


def block(p, corners, mat, lines=False):
    """A solid from eight corners: four below, then the four above them."""
    p.add(list(corners), [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)], mat)
    if lines:
        c = corners
        p.poly(c[:4], True)
        p.poly(c[4:], True)
        for i in range(4):
            p.line(c[i], c[i + 4])
