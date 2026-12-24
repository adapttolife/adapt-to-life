"""The /per4max chair: PER4MAX's Thunder Pickleball, modeled in Blender.

    blender -b --factory-startup --python-exit-code 1 \
      --python assets/3d/pickleball-chair/build_chair.py -- OUT.glb [--blend OUT.blend] [--draft]

Our own model, not a PER4MAX CAD file. It was measured from PER4MAX's fourteen
studio photos of the Thunder Pickleball: the camera behind each photo was solved
from about a hundred and forty matched points, with the 26 inch wheel as the
ruler, and every number below comes out of that solve. The choices agree with
the October 2026 Thunder order form: 15 degrees of camber, 17 inches from the
axle to the caster housing, one fifth wheel, adjustable for height.
The photos belong to PER4MAX and stay out of this repo.

Units are inches, x to the athlete's left, y up, z forward, floor at y = 0 and
the axle at z = 0. public/js/chair-stage.js uses the same frame and has the list
of pieces. The file is written in meters, as glTF expects.

One object per moving piece (frame, wheel_l, pin_l, rim_l, caster_l, ... ) and
beside each a "<piece>__lines" object holding only edges: the drawn lines.
Ambient occlusion of the built chair is baked into the vertex colors.

MARKS puts PER4MAX's own marks where the real chair has them (marks.json, traced
from the logo files on per4max.com). Set it to False to leave them off.
"""
import json
import math
import os
import sys

import bpy
import bmesh
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ARGS = sys.argv[sys.argv.index("--") + 1:]
OUT = ARGS[0]
BLEND = ARGS[ARGS.index("--blend") + 1] if "--blend" in ARGS else None
DRAFT = "--draft" in ARGS  # no baked shading: quick, for checking shapes
INCH = 0.0254
MARKS = True

# Measured -------------------------------------------------------------------
CAMBER = math.radians(15)
WHEEL_R = 13.0
HUB_X = 14.9
HUB_Y = 12.5 * math.cos(CAMBER) + 0.5
AXLE_Y = 11.72          # the hubs tilt, so the axle tube meets them lower down
CASTER_X, CASTER_Z = 8.82, 17.25
BARREL = 5.96           # middle of the caster housing
CASTER_R = 1.66
TRAIL = 1.16
FIFTH_Z = -15.05
RAIL_X, RAIL_Y = 8.62, 18.5
FOOT_X, FOOT_Y, FOOT_Z = 6.35, 3.65, 10.9
BAR_Y = 24.45           # push bar


def V(x, y, z):
    return Vector((x, y, z))


def lerp(a, b, t):
    return a + (b - a) * t


# Pieces ---------------------------------------------------------------------
MATS = {
    # name: (color, metallic, roughness, clearcoat)
    "frame": ("#cfcecb", 1.0, 0.31, 0.0),      # 7000 series aluminum, brushed
    "plate": ("#a8a7a3", 1.0, 0.42, 0.0),      # side guards, brushed the long way
    "alloy": ("#d6d5d2", 1.0, 0.24, 0.0),      # bolts, tabs, clamps
    "rim": ("#a39d92", 1.0, 0.4, 0.0),        # hard anodized handrims
    "black": ("#121211", 0.5, 0.34, 0.25),     # anodized hubs, rims, forks
    "weld": ("#b4b3b0", 1.0, 0.42, 0.0),       # the beads, a shade duller than the tubes
    "cap": ("#161615", 0.0, 0.6, 0.0),         # molded plugs in the open tubes
    "urethane": ("#0e0e0f", 0.0, 0.2, 0.0),    # caster wheels
    "spoke": ("#141413", 0.2, 0.42, 0.0),
    "rubber": ("#161617", 0.0, 0.62, 0.0),
    "tread": ("#70747a", 0.0, 0.8, 0.0),      # the tire's gray running strip
    "leather": ("#121212", 0.0, 0.74, 0.0),
    "cover": ("#141414", 0.0, 0.85, 0.0),      # the cushion
    "fabric": ("#272728", 0.0, 0.92, 0.0),
    "foam": ("#212020", 0.0, 0.88, 0.0),
    "net": ("#171717", 0.0, 0.85, 0.0),        # webbing
    "web": ("#2b2b2b", 0.0, 0.8, 0.0),         # the bag's collar
    "stitch": ("#4b4a48", 0.0, 0.8, 0.0),
    "mesh": ("#0c0c0b", 0.0, 0.85, 0.0),       # the bag's net; chair-stage.js cuts the holes
    "ball": ("#ffd800", 0.0, 0.6, 0.0),
    "hole": ("#8a5f00", 0.0, 0.9, 0.0),
    "mark": ("#0f0f0e", 0.0, 0.5, 0.0),
    "white": ("#efece6", 0.0, 0.6, 0.0),
    "face": ("#2a2826", 0.1, 0.5, 0.0),        # paddle
    "stripe": ("#741602", 0.0, 0.8, 0.0),
}


class Piece:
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


# The chair ------------------------------------------------------------------
pieces = []


def piece(name, **kw):
    p = Piece(name, **kw)
    pieces.append(p)
    return p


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


with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "marks.json")) as fh:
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


def halo(p, name, height, place, wide, thick):
    """The white keyline round a mark: a flat ribbon along each of its outlines."""
    if not MARKS:
        return
    for shape in TRACED[name]:
        for ring in shape:
            pts = [Vector(q) * height for q in ring]
            pts = [a.lerp(b, i / k) for a, b in zip(pts, pts[1:] + pts[:1])
                   for k in [max(1, round((b - a).length / 0.25))] for i in range(k)]
            n, rows = len(pts), []
            for i, q in enumerate(pts):
                u_, w_ = (q - pts[i - 1]), (pts[(i + 1) % n] - q)
                if u_.length < 1e-6 or w_.length < 1e-6:
                    u_ = w_ = pts[(i + 1) % n] - pts[i - 1]
                u_, w_ = u_.normalized(), w_.normalized()
                nrm = Vector((-u_.y - w_.y, u_.x + w_.x))
                nrm = nrm.normalized() if nrm.length > 1e-6 else Vector((-u_.y, u_.x))
                nrm *= wide / max(0.5, nrm.dot(Vector((-u_.y, u_.x))))
                rows.append([place(*(q + nrm), thick), place(*(q - nrm), thick)])
            out = place(0, 0, 1) - place(0, 0, 0)
            for a, b in zip(rows, rows[1:] + rows[:1]):
                n0 = len(p.v)
                p.v += [a[0], a[1], b[1], b[0]]
                face = (n0, n0 + 1, n0 + 2, n0 + 3)
                up_ = (a[1] - a[0]).cross(b[1] - a[0])
                p.f.append(face if up_.dot(out) > 0 else tuple(reversed(face)))
                p.m.append("white")


def on_tube(a, b, r, up):
    """Places a mark along the outside of a straight tube from a to b, seen from `up`."""
    d = (b - a).normalized()
    n = (up - d * up.dot(d)).normalized()
    s = n.cross(d)
    mid = (a + b) / 2
    return lambda u, v, h: mid + d * u + (n * math.cos(v / r) + s * math.sin(v / r)) * (r + h)


bpy.ops.wm.read_factory_settings(use_empty=True)

# 1. Frame: everything that is welded. One bent tube a side makes the seat rail
# and the back post; curved legs drop from the rails to the lower tubes, which
# run from the axle out to the front casters. The front is open: no bar.
f = piece("frame")
axle = tube(f, [V(-12.05, AXLE_Y, 0), V(12.05, AXLE_Y, 0)], 1.03, "frame", n=34, step=0.6)
rails, rail_lines = {}, {}
brace_top, brace_low = V(0, 15.9, -3.35), V(0, 9.35, -7.1)

for s in (-1, 1):
    # The end of the axle: a weld, a collar, and the plug that sets the camber.
    ring_ = [V(s * 11.62, AXLE_Y + math.cos(k / 56 * math.tau) * 1.04, math.sin(k / 56 * math.tau) * 1.04) for k in range(56)]
    f.add(*skin(sweep(ring_, lambda t: 0.1, 10, True)[0], True), "weld")
    d = V(s * math.cos(CAMBER), math.sin(CAMBER), 0)
    tube(f, [V(s * 11.8, AXLE_Y, 0), V(s * 11.8, AXLE_Y, 0) + d * 0.72], 0.88, "alloy", n=30, step=1)

    # Seat rail and back post, one tube.
    rail_path = rounded([V(s * RAIL_X, RAIL_Y, 11.8), V(s * 8.5, RAIL_Y, -5.6), V(s * 8.8, 21.6, -6.65), V(s * 9.05, 25.75, -6.75)], 2.3)
    rails[s] = pipe(f, rail_path, 0.48, n=20)
    rail_lines[s] = rail_path

    # The leg: from the rail, a slow curve down and in to the lower tube.
    leg_pts = spline([V(s * 8.45, 18.2, 7.45), V(s * 8.42, 15.95, 7.6), V(s * 8.32, 13.73, 8.12), V(s * 8.1, 11.6, 9.15),
                      V(s * 7.88, 9.75, 10.3), V(s * 7.8, 8.6, 11.2), V(s * 7.95, 7.9, 12.1)], 6)
    lower_path = rounded([V(s * 9.95, 11.42, 0.3), V(s * 7.55, 8.22, 10.7), V(s * CASTER_X, BARREL + 0.12, CASTER_Z)], 4)
    lower = pipe(f, lower_path, 0.67, n=24)
    leg = pipe(f, leg_pts, 0.53, n=20, chamfer=0)
    d = (leg_pts[-1] - leg_pts[-5]).normalized()
    weld(f, leg_pts[-1] - d * 3.2, d, 0.53, lower)
    d = (lower_path[1] - lower_path[0]).normalized()
    weld(f, lower_path[0] + d * 2.6, -d, 0.67, axle, 0.11)

    # Axle post, from the axle straight up to the rail.
    a, b = V(s * 10.45, AXLE_Y + 0.3, 0.1), V(s * 8.72, 18.2, 0.0)
    pipe(f, [a, b], 0.5, n=20)
    weld(f, a.lerp(b, 0.45), a - b, 0.5, axle)

    # Caster housing: a plain turned barrel with a black cap.
    c = V(s * CASTER_X, BARREL, CASTER_Z)
    lathe(f, "y", c, [(0.55, -1.33), (0.72, -1.33), (0.78, -1.27), (0.78, 1.25), (0.74, 1.3), (0.55, 1.3)], "frame", 40, (2, 3))
    d = (lower_path[-1] - lower_path[-2]).normalized()
    weld(f, c - d * 2.3 + V(0, 0.12, 0), d, 0.67, post_bvh(c, 0.78, 1.3), 0.09)
    lathe(f, "y", c + V(0, 1.3, 0), [(0.6, -0.1), (0.7, 0.0), (0.72, 0.05), (0.72, 0.2), (0.6, 0.33), (0.5, 0.36), (0.3, 0.38), (0.05, 0.38)], "cap", 36, (3,), closed=False)
    if MARKS:
        mark(f, "p4x", 0.62, lambda a, b, h, c=c: V(c.x - a, BARREL + 1.66 + h, c.z + b), "cap", 0.07, 0.2)

    # The sleeve the footrest slides into.
    c = V(s * FOOT_X, 8.55, FOOT_Z)
    lathe(f, "y", c, [(0.42, -0.86), (0.5, -0.86), (0.54, -0.8), (0.54, 0.8), (0.5, 0.86), (0.42, 0.86)], "frame", 30, (2, 3))
    weld(f, c + V(s * 0.1, 0, 0), V(s, 0.12, 0), 0.4, lower, 0.13)
    bolt(f, "z", c + V(0, -0.35, -0.5), 0.17, -0.2)

    # Where the push bar meets the post.
    weld(f, V(s * 9.0, BAR_Y, -8.4), V(0, 0, 1), 0.43, rails[s], 0.09)

# Cross tubes: a thin straight one in front, a deep bowed one behind.
x_front = pipe(f, [V(-8.3, 16.65, 7.62), V(8.3, 16.65, 7.62)], 0.3, n=16)
for s in (-1, 1):
    weld(f, V(s * 7.2, 16.65, 7.62), V(s, 0, 0), 0.3, BVHTree.FromPolygons(*skin(sweep([V(s * 8.44, y, 7.55) for y in (15, 16, 17, 18)], 0.53, 20)[0])), 0.07)
bow = [V(-8.4, 18.35, -3.6), V(-7.2, 17.3, -3.6), V(-5.5, 16.45, -3.5), V(-3.0, 16.2, -3.45), V(0, 16.2, -3.45),
       V(3.0, 16.2, -3.45), V(5.5, 16.45, -3.5), V(7.2, 17.3, -3.6), V(8.4, 18.35, -3.6)]
bowed = pipe(f, spline(bow, 5), 0.42, n=18)

# Push bar: back from the posts and round to a straight bar with two handles.
bar_path = rounded([V(-9.0, BAR_Y, -6.7), V(-8.9, BAR_Y, -10.0), V(8.9, BAR_Y, -10.0), V(9.0, BAR_Y, -6.7)], 3.0)
bar = pipe(f, bar_path, 0.43, n=20)
for s in (-1, 1):
    x, z = s * 5.45, -9.75
    pipe(f, [V(x, 22.5, z), V(x, 27.15, z)], 0.56, n=26)
    lathe(f, "y", V(x, 27.12, z), [(0.47, 0.03), (0.47, 0.05), (0.1, 0.05)], "black", 24, closed=False)
    for y in (0.62, -0.62):
        weld(f, V(x, BAR_Y + y * 2, z), V(0, -y, 0), 0.56, bar, 0.07)
    for y in (26.2, 23.2):
        drum(f, "z", V(x, y, z - 0.54), 0.1, 0.06, "black", 12, 0.01, marks=False)

# The fifth wheel's arm, its brace, and the split clamp at its end.
arm = [V(0, 11.48, -0.2), V(0, 6.38, -14.7)]
arm_bvh = pipe(f, arm, 0.76, n=30)
d = (arm[1] - arm[0]).normalized()
weld(f, arm[0] + d * 2.6, -d, 0.76, axle, 0.11)
pipe(f, [brace_low, brace_top], 0.43, n=20)
d = (brace_low - brace_top).normalized()
weld(f, brace_low - d * 1.9, d, 0.43, arm_bvh, 0.09)
weld(f, brace_top + d * 1.6, -d, 0.43, bowed, 0.08)
c = V(0, 5.9, FIFTH_Z)
lathe(f, "y", c, [(0.6, -1.4), (0.84, -1.4), (0.9, -1.34), (0.9, 1.34), (0.84, 1.4), (0.6, 1.4)], "frame", 40, (2, 3))
d = (arm[1] - arm[0]).normalized()
weld(f, c - d * 2.5 + V(0, 0.32, 0), d, 0.76, post_bvh(c, 0.9, 1.4), 0.1)
# Machined from one block: two cheeks with a slit between them, notched in the
# middle so each ear can pinch on its own bolt.
notch = [(-1.06 + 0.4 * math.cos(t), 0.4 * math.sin(t)) for t in (lerp(-math.pi / 2, math.pi / 2, i / 10) for i in range(11))]
cheek = [(0.35, -1.36), (-1.2, -1.36), (-1.42, -1.26), (-1.52, -1.04), (-1.52, -0.52), (-1.42, -0.4)] + notch + [
    (-1.42, 0.4), (-1.52, 0.52), (-1.52, 1.04), (-1.42, 1.26), (-1.2, 1.36), (0.35, 1.36)]
for k in (-1, 1):
    plate(f, cheek, 0.78, "frame", lambda a, b, h, k=k: V(k * 0.44 + h, c.y + b, FIFTH_Z + a), 0.08)
for yy in (0.86, -0.86):
    for k in (-1, 1):
        lathe(f, "x", V(k * 0.83, c.y + yy, FIFTH_Z - 1.02), [(0.27, -k * 0.04), (0.27, k * 0.03), (0.2, k * 0.03), (0.17, -k * 0.04)], "alloy", 22, closed=False)
        drum(f, "x", V(k * 0.845, c.y + yy, FIFTH_Z - 1.02), 0.15, 0.05, "black", 6, 0.01, marks=False)

if MARKS:
    mark(f, "per4max", 1.55, on_tube(V(10.3, AXLE_Y, 0), V(4.2, AXLE_Y, 0), 1.03, V(0, 0.34, -1)))
    for s in (-1, 1):
        # Reads front to back on the left side and back to front on the right.
        path_ = rounded([V(s * 9.95, 11.42, 0.3), V(s * 7.55, 8.22, 10.7), V(s * CASTER_X, BARREL + 0.12, CASTER_Z)], 4)
        lo_, hi_ = path_[0], path_[1]
        lo_, hi_ = lo_.lerp(hi_, 0.38), lo_.lerp(hi_, 0.94)
        a, b = (hi_, lo_) if s > 0 else (lo_, hi_)
        where = on_tube(a, b, 0.67, V(s, 0.4, 0.15))
        mark(f, "per4max", 1.26, where, thick=0.055, cell=0.2)
        halo(f, "per4max", 1.26, where, 0.045, 0.035)


# 2 and 3. Wheels, axle bolts and handrims.
def around(r, x, t):
    return V(x, math.cos(t) * r, math.sin(t) * r)


for s, side in ((-1, "r"), (1, "l")):
    at, tilt = V(s * HUB_X, HUB_Y, 0), s * CAMBER
    w = piece("wheel_" + side, at=at, tilt=tilt)
    R = WHEEL_R
    # Tire: black sidewalls and a gray running strip.
    wall = [(R - 1.0, 0.33), (R - 0.86, 0.43), (R - 0.64, 0.48), (R - 0.42, 0.465), (R - 0.27, 0.41)]
    for k in (-1, 1):
        lathe(w, "x", V(0, 0, 0), [(r, k * x) for r, x in wall] + [(R - 0.3, k * 0.3), (R - 1.0, k * 0.2)], "rubber", 96, (4,))
    crown = [(R - 0.29, -0.4), (R - 0.14, -0.31), (R - 0.04, -0.17), (R, 0), (R - 0.04, 0.17), (R - 0.14, 0.31), (R - 0.29, 0.4)]
    lathe(w, "x", V(0, 0, 0), crown + [(R - 0.5, 0.3), (R - 0.5, -0.3)], "tread", 96, (3,))
    # A deep black rim.
    lathe(w, "x", V(0, 0, 0),
          [(R - 0.93, -0.44), (R - 0.84, -0.42), (R - 1.05, -0.33), (R - 1.05, 0.33), (R - 0.84, 0.42), (R - 0.93, 0.44),
           (R - 1.35, 0.44), (R - 1.85, 0.33), (R - 2.12, 0.18), (R - 2.16, 0.0), (R - 2.12, -0.18), (R - 1.85, -0.33), (R - 1.35, -0.44)],
          "black", 96, (0, 5, 9))
    # Hub. Inside, a cone that opens to a wide flange; outside, a dished disc on
    # a slim neck. Twelve spokes to each.
    o = s
    prof = [(0.5, -2.62), (1.28, -2.62), (1.38, -2.56), (1.46, -2.42), (1.46, -2.2), (1.4, -2.1), (1.0, -1.35), (0.72, -0.75),
            (0.66, -0.1), (0.66, 0.72), (0.74, 0.86), (1.34, 0.98), (1.45, 1.04), (1.45, 1.18), (1.4, 1.24),
            (1.22, 1.24), (1.12, 1.16), (0.9, 1.0), (0.7, 0.96), (0.56, 1.02), (0.56, 1.22), (0.5, 1.26), (0.3, 1.26), (0.3, -2.62)]
    lathe(w, "x", V(0, 0, 0), [(r, o * x) for r, x in prof], "black", 44, (3, 4, 8, 12, 13, 17, 20))
    for i in range(24):
        t = i / 24 * math.tau + math.radians(5)
        outer = i % 2
        lean = (1 if i % 4 < 2 else -1) * 0.32
        a = around(1.3, o * (1.12 if outer else -2.3), t + lean)
        b = around(R - 2.08, 0, t)
        tube(w, [a, b], 0.062, "spoke", n=8, step=5, chamfer=0, marks=False)
        w.line(a, b)
        e = (b - a).normalized()
        tube(w, [b - e * 0.62, b + e * 0.1], 0.125, "black", n=10, step=2, chamfer=0, marks=False)
        if outer:
            drum(w, "x", around(1.32, o * 1.25, t), 0.075, 0.06, "plate", 10, 0.015, marks=False)
    # The little yellow label on the sidewall.
    rows = []
    for i in range(9):
        t = math.pi + 0.13 + i * 0.021
        rows.append([around(R - 0.85, s * 0.45, t), around(R - 0.6, s * 0.496, t), around(R - 0.6, s * 0.4, t), around(R - 0.85, s * 0.4, t)])
    v, fc = skin(rows)
    w.add(v, fc + [(0, 1, 2, 3), (35, 34, 33, 32)], "ball")
    v0 = around(R - 2.1, 0, math.pi + 0.226)
    tube(w, [v0, around(R - 2.95, 0, math.pi + 0.226)], 0.13, "rubber", n=12, step=2, marks=False)

    q = piece("pin_" + side, at=at, tilt=tilt)
    tube(q, [V(s * -4.6, 0, 0), V(s * 1.3, 0, 0)], 0.25, "alloy", n=16, step=1.2)
    lathe(q, "x", V(s * 1.26, 0, 0), [(0.4, -s * 0.1), (0.42, s * 0.06), (0.34, s * 0.12), (0.2, s * 0.13)], "black", 26, (1,), closed=False)
    drum(q, "x", V(s * 1.46, 0, 0), 0.19, 0.24, "alloy", 20, 0.05)

    h = piece("rim_" + side, at=at, tilt=tilt)
    HR, hx = 11.43, s * 1.41
    ring = [around(HR, hx, i / 96 * math.tau) for i in range(96)]
    rings, _ = sweep(ring, 0.44, 18, True)
    h.add(*skin(rings, True), "rim")
    for k in (0, 9):
        h.poly([r_[k] for r_ in rings], True)
    for i in range(6):  # flat tabs, folded from the rim out to the handrim
        t = (i + 0.35) / 6 * math.tau
        rows = []
        for r_, x in ((R - 2.0, 0.44), (R - 1.62, 0.46), (R - 1.5, 0.62), (R - 1.46, 1.05), (R - 1.42, 1.3)):
            wide = 0.2 if x < 0.5 else 0.22
            rows.append([V(s * (x + dx), *(around(r_ + dr, 0, t + dt * wide / r_).yz))
                         for dt, dx, dr in ((-1, 0, 0), (1, 0, 0), (1, 0.05, -0.05), (-1, 0.05, -0.05))])
        v, fc = skin(rows)
        fc += [(0, 1, 2, 3), tuple(len(v) - 4 + k for k in (3, 2, 1, 0))]
        h.add(v, fc, "plate")
        b = around(R - 1.86, 0, t)
        bolt(h, "x", V(s * 0.48, b.y, b.z), 0.17, s * 0.15)


# 4 and 5. Casters: a steel strap bent into a fork, and a small hard wheel that
# trails behind the stem.
def caster(p, x, z, stem_y, stem_r=0.36):
    r = CASTER_R
    c = V(x, r, z - TRAIL)
    top = 4.46
    tube(p, [V(x, top - 0.35, z), V(x, stem_y, z)], stem_r, "alloy", n=20, step=1)
    lathe(p, "x", c, [(r * 0.6, -0.42), (r * 0.74, -0.52), (r * 0.86, -0.5), (r * 0.95, -0.36), (r * 0.99, -0.18), (r, 0), (r * 0.99, 0.18), (r * 0.95, 0.36),
                      (r * 0.86, 0.5), (r * 0.74, 0.52), (r * 0.6, 0.42)], "urethane", 48, (3, 5, 7))
    lathe(p, "x", c, [(0.42, -0.34), (r * 0.52, -0.34), (r * 0.6, -0.44), (r * 0.62, -0.4), (r * 0.62, 0.4), (r * 0.6, 0.44), (r * 0.52, 0.34), (0.42, 0.34)],
          "black", 36, (2, 5))
    lathe(p, "x", c, [(0.16, -0.36), (0.4, -0.36), (0.42, -0.3), (0.42, 0.3), (0.4, 0.36), (0.16, 0.36)], "alloy", 24, closed=True)
    # The strap, as one sheet: down one side, over the top, down the other.
    half, thick, bend = 0.73, 0.19, 0.4
    side_ = [(-half - 0.02, 0.0), (-half, 0.45), (-half, 0.9), (-half, 1.35), (-half, 1.8), (-half, 2.2)]
    side_ += [(-half + bend * (1 - math.cos(t)), 2.3 + bend * math.sin(t)) for t in (math.radians(a) for a in (0, 22, 45, 68, 90))]
    path = side_ + [(0, 2.72)] + [(-a, b) for a, b in reversed(side_)]
    rows = []
    for i, (dx, up) in enumerate(path):
        k = smooth(up / 2.5)
        mid = lerp(-TRAIL, -0.08, min(1, lerp(up / 2.6, k, 0.25)))
        wide = lerp(0.42, 0.54, smooth(up / 2.4))
        a, b = path[max(0, i - 1)], path[min(len(path) - 1, i + 1)]
        e = Vector((b[0] - a[0], b[1] - a[1])).normalized()
        n = Vector((-e.y, e.x)) * thick / 2
        y = r + up
        rows.append([V(x + dx + n.x * g, y + n.y * g, z + mid + q_ * wide)
                     for q_, g in ((-1, 1), (-0.9, 1.0), (0.9, 1.0), (1, 1), (1, -1), (0.9, -1), (-0.9, -1), (-1, -1))])
    v, fc = skin(rows)
    m = len(rows) - 1
    fc += [tuple(range(8)), tuple(m * 8 + k for k in reversed(range(8)))]
    p.add(v, fc, "black")
    for k in (0, 3):
        p.poly([row[k] for row in rows])
    for k in (-1, 1):
        # The round end of the strap, and the bolt through it.
        drum(p, "x", V(x + k * (half + 0.02), r, z - TRAIL), 0.42, thick, "black", 26, 0.03)
        drum(p, "x", V(x + k * (half + 0.22), r, z - TRAIL), 0.29, 0.22, "alloy", 6, 0.04, marks=False)
        drum(p, "x", V(x + k * (half + 0.36), r, z - TRAIL), 0.14, 0.14, "alloy", 12, 0.03, marks=False)


for s, side in ((-1, "r"), (1, "l")):
    caster(piece("caster_" + side), s * CASTER_X, CASTER_Z, BARREL + 0.9)

g = piece("fifth")
caster(g, 0, FIFTH_Z, 7.0)
# The inner barrel slides in the clamp: that is the height adjustment.
lathe(g, "y", V(0, 6.05, FIFTH_Z), [(0.4, -1.66), (0.66, -1.66), (0.72, -1.6), (0.72, 1.44), (0.68, 1.5), (0.4, 1.5)], "alloy", 34, (2, 3))
lathe(g, "y", V(0, 7.55, FIFTH_Z), [(0.6, 0), (0.71, 0.04), (0.71, 0.2), (0.58, 0.34), (0.34, 0.36), (0.05, 0.36)], "cap", 32, (2,), closed=False)
if MARKS:
    mark(g, "p4x", 0.62, lambda a, b, h: V(-a, 7.91 + h, FIFTH_Z - b), "cap", 0.07, 0.2)


# 6. Seat: a tight sling between the rails, a firm three inch cushion, a lap belt
# and the two foam grips on the ends of the rails.
q = piece("seat")
SEAT_X, SEAT_Z0, SEAT_Z1 = 8.55, -4.9, 12.35
mid_z, half_z = (SEAT_Z0 + SEAT_Z1) / 2, (SEAT_Z1 - SEAT_Z0) / 2


def sling(w):
    return V(w.x, w.y - 0.3 * (1 - (w.x / 8.4) ** 2), w.z + mid_z)


pad(q, (8.0, 0.42, half_z - 0.95), 0.2, "net", lambda w: sling(w + V(0, 19.05, -0.75)), (12, 3, 10))
for z in (-2.6, 1.8, 6.2, 10.0):
    pad(q, (8.0, 0.08, 0.95), 0.07, "net", lambda w, z=z: V(w.x, 18.2 - 0.22 * (1 - (w.x / 8.4) ** 2) + w.y, w.z + z), (10, 2, 3))


def cushion(w):
    u, v = w.x / SEAT_X, w.z / half_z
    y = w.y
    if y > 0:
        y += 0.26 * (1 - u ** 4) * (1 - v ** 4) - 0.16 * smooth(-v) * (1 - u * u)
    k = 1 - 0.018 * (w.y > 0)
    return V(w.x * k, y + 20.62, w.z + mid_z)


pad(q, (SEAT_X, 1.2, half_z), 0.5, "cover", cushion, (24, 12, 26))
for sx in (-1, 1):  # corner seams
    q.poly([cushion(V(sx * (SEAT_X - 0.15), y, half_z - 0.15)) for y in (-0.7, 0, 0.7)])
    tube(q, [cushion(V(sx * (SEAT_X - 0.15), y, half_z - 0.15)) for y in (-0.8, -0.3, 0.3, 0.8)], 0.05, "leather", n=6, step=1, marks=False)
for yy in (-0.95, 0.95):  # piping
    loop = []
    for k in range(4):      # a rounded rectangle, corner by corner
        cx_, cz_ = (1, -1, -1, 1)[k] * (SEAT_X - 0.5), (1, 1, -1, -1)[k] * (half_z - 0.5)
        for i in range(9):
            t = (k + i / 8) * math.pi / 2
            loop.append(cushion(V(cx_ + math.cos(t) * 0.42, yy, cz_ + math.sin(t) * 0.42)))
    q.add(*skin(sweep(even(loop + loop[:1], 1.2)[:-1], 0.045, 6, True)[0], True), "leather")
    q.poly(loop, True)

# Lap belt: a padded wing stands on the cushion from each hip, webbing runs along
# it, and one molded buckle joins the two in front, as it does with nobody aboard.
wing_l = spline([V(8.0, 22.65, -3.0), V(7.0, 22.46, -1.8), V(5.2, 22.4, -0.5), V(3.4, 22.4, 0.45), V(1.8, 22.4, 1.05), V(0.5, 22.36, 1.3)], 6)
wing_r = spline([V(-8.0, 22.7, -4.0), V(-7.2, 22.76, -2.2), V(-6.0, 22.74, -0.6), V(-4.8, 22.72, 0.4), V(-3.7, 22.7, 0.95)], 6)
strap(q, wing_l, V(0, 0.4, -1), 0.95, 0.36, "fabric")
strap(q, wing_r, V(0, 1, -0.45), 0.8, 0.36, "fabric")
B_MID = V(-0.35, 23.2, 1.55)
b_x = V(1, -0.3, 0.02).normalized()            # along the belt, to the sitter's left
b_n = V(0.12, 0.62, 0.78)
b_n = (b_n - b_x * b_n.dot(b_x)).normalized()  # out of the buckle's face
b_w = b_x.cross(b_n).normalized()


def buckle(w):
    return B_MID + b_x * w.x + b_n * w.y + b_w * w.z


strap(q, spline([buckle(V(1.3, 0, 0)), buckle(V(1.75, -0.04, 0)), V(2.4, 22.68, 1.0), V(3.5, 22.63, 0.5), V(5.3, 22.63, -0.45), V(7.1, 22.69, -1.8)], 6), V(0, 0.45, -1), 0.72, 0.1, "net")
strap(q, spline([buckle(V(-1.3, 0, 0)), buckle(V(-1.75, -0.02, 0)), V(-3.0, 23.18, 1.42), V(-4.1, 22.88, 1.0), V(-5.0, 22.86, 0.52), V(-6.2, 22.82, -0.53), V(-7.4, 22.82, -2.2)], 6), b_w * -1 + V(0, 0.8, 0), 0.72, 0.1, "net")
pad(q, (1.12, 0.21, 0.84), 0.16, "cap", buckle, (10, 5, 10))
for k in (-1, 1):       # side rails and end bars: one frame round the body
    pad(q, (1.5, 0.17, 0.13), 0.11, "cap", lambda w, k=k: buckle(w + V(0, 0.02, k * 0.88)), (10, 4, 4))
    pad(q, (0.15, 0.2, 0.98), 0.14, "cap", lambda w, k=k: buckle(w + V(k * 1.36, 0.02, 0)), (4, 5, 10))
oval = [buckle(V(-0.22 + math.cos(a) * 0.62, 0.21, math.sin(a) * 0.6)) for a in (k / 32 * math.tau for k in range(32))]
q.add(*skin(sweep(oval, 0.06, 6, True)[0], True), "cap")
q.poly(oval, True)
dish = [[buckle(V(-0.22 + math.cos(a) * d_, 0.2 + h, math.sin(a) * d_)) for a in (k / 28 * math.tau for k in range(28))] for d_, h in ((0.42, 0.0), (0.4, 0.05), (0.32, 0.07), (0.02, 0.04))]
v, fc = skin([[*row, row[0]] for row in dish])
q.add(v, fc, "cap")
# The ring that pulls it tight, on the free end of the webbing.
d_mid = V(-3.75, 22.98, 1.6)
ring_ = [d_mid + V(-0.55, 0.12, 0.2).normalized() * max(-0.3, math.cos(a) * 0.62) + V(0.1, 0.8, -0.35).normalized() * math.sin(a) * 0.66 for a in (k / 32 * math.tau for k in range(32))]
q.add(*skin(sweep(ring_, 0.075, 8, True)[0], True), "cap")
strap(q, [V(-2.7, 23.4, 1.56), V(-3.1, 23.25, 1.6), V(-3.55, 23.04, 1.58)], V(0.1, 0.8, -0.35), 0.5, 0.09, "net")

for s, side in ((-1, "r"), (1, "l")):
    q = piece("grip_" + side)
    prof = [(0.5, 10.95), (0.66, 10.95), (0.74, 11.08), (0.77, 11.6), (0.78, 13.4), (0.77, 15.2), (0.72, 15.7), (0.58, 15.93), (0.3, 16.02), (0.1, 16.03)]
    lathe(q, "z", V(s * RAIL_X, RAIL_Y, 0), prof, "foam", 34, (2, 5, 7), closed=False)
    drum(q, "z", V(s * RAIL_X, RAIL_Y, 16.02), 0.12, 0.04, "black", 14, 0.03, marks=False)
    lathe(q, "z", V(s * RAIL_X, RAIL_Y, 0), [(0.5, 9.0), (0.6, 9.02), (0.62, 9.6), (0.62, 10.7), (0.58, 10.96), (0.5, 10.96)], "net", 26, (1, 3))


# 7. Backrest: padded leather over the two posts, and a fabric sling draped over
# them, down the front to the seat and down the back in a flap.
r = piece("back")
for s in (-1, 1):
    prof = spline([Vector((-6.95, 25.15)), Vector((-7.0, 26.8)), Vector((-6.92, 27.85)), Vector((-6.4, 28.3)), Vector((-5.95, 27.75)),
                   Vector((-5.6, 26.4)), Vector((-5.2, 24.2)), Vector((-4.75, 22.2)), Vector((-4.8, 20.6))], 4)
    xs = [s * lerp(6.95, 9.68, i / 15) for i in range(16)]
    def fat(t, x):
        return (1.36 - 0.04 * math.cos(t * 40) * smooth((abs(x) - 8.75) / 0.6)) * (1 - 0.3 * smooth((abs(x) - 9.2) / 0.47))
    def flare(x, z, y, t):
        return V(x - math.copysign(1.0 * smooth((26.6 - y) / 3) * smooth((abs(x) - 7) / 2.3) * smooth((z + 6.6) / 0.8), x), y, z)
    ribbon(r, [tuple(k) for k in prof], xs, fat, "leather", flare, 0.45, marks=(4, 9))
    # The band stitched round the bottom of the sleeve.
    cuff = [V(s * 8.48 + 1.22 * math.copysign(abs(math.cos(a)) ** 0.4, math.cos(a)), 25.42, -6.85 + 0.76 * math.copysign(abs(math.sin(a)) ** 0.4, math.sin(a)))
            for a in (k / 32 * math.tau for k in range(32))]
    for dy in (-0.05, 0.34):
        r.add(*skin(sweep([c_ + V(0, dy, 0) + (c_ - V(s * 8.48, c_.y, -6.85)).normalized() * 0.008 for c_ in cuff], 0.014, 5, True)[0], True), "stitch")
    # The end of the sleeve closes round the post.
    v = [c_ + V(0, dy, 0) for dy in (-0.28, 0.6) for c_ in cuff]
    r.add(v, [(i, (i + 1) % 32, 32 + (i + 1) % 32, 32 + i) for i in range(32)] + [tuple(range(32)), tuple(reversed(range(32, 64)))], "leather")
    for dy in (-0.26,):
        r.add(*skin(sweep([c_ + V(0, dy, 0) for c_ in cuff], 0.045, 8, True)[0], True), "leather")
    r.poly(cuff, True)

flap = spline([Vector((-8.05, 19.4)), Vector((-7.98, 21.5)), Vector((-7.9, 24.5)), Vector((-7.82, 27.0)), Vector((-7.6, 28.65)), Vector((-6.9, 29.2)),
               Vector((-6.15, 29.1)), Vector((-5.5, 28.3)), Vector((-4.9, 26.8)), Vector((-4.25, 25.0)), Vector((-3.7, 23.2)), Vector((-3.7, 21.5)), Vector((-4.2, 20.0))], 4)


def drape(x, z, y, t):
    u = x / 7.75
    hang = 1 - u * u
    if t < 0.42:    # the flap behind: its hem dips in the middle, and it creases
        low = smooth((0.42 - t) / 0.42)
        y -= 1.0 * hang * low
        x += 0.6 * u * low
        z -= (0.08 * math.sin(x * 1.7 + y * 0.45) + 0.05 * math.sin(x * 3.9 - y * 0.8)) * smooth((29 - y) / 3)
    else:           # the front hollows a little, to hold a back
        z -= 0.3 * hang * smooth((t - 0.42) / 0.22)
    k = smooth((t - 0.33) / 0.1)    # in front it wraps wide, over the padded sleeves
    x += 0.95 * u * k
    z += 0.62 * k * smooth((abs(u) - 0.7) / 0.2) * smooth((y - 23) / 3)
    return V(x, y, z)


ribbon(r, [tuple(k) for k in flap], [lerp(-7.75, 7.75, i / 34) for i in range(35)], 0.16, "fabric", drape, 0.4, marks=(0, 17, 34))
for s in (-1, 1):   # the flap's straps: a flat webbing loop hanging just inside each rail, buckled to its bend
    path = even(rail_lines[s], 0.1)
    at = min(range(len(path)), key=lambda i: abs(path[i].y - 19.35) + (path[i].z > 0) * 99)
    ring_at, along = path[at], (path[at + 1] - path[at - 1]).normalized()
    tube(r, [ring_at - along * 0.24, ring_at + along * 0.24], 0.55, "black", n=26, step=1)
    # The webbing is folded flat on itself, with a round end.
    down, wide_ = V(-s * 0.17, -0.985, 0.24).normalized(), V(s * 0.985, -0.17, 0).normalized()
    out_ = down.cross(wide_).normalized()
    tab = [(-0.72, 0.0), (0.72, 0.0)] + [(0.72 * math.copysign(abs(math.cos(a)) ** 0.75, math.cos(a)), 1.75 + 0.85 * math.sin(a) ** 0.75) for a in (lerp(0.0, math.pi, i / 16) for i in range(17))]
    plate(r, tab, 0.22, "net", lambda a, b, h, s=s, down=down, wide_=wide_, out_=out_: V(s * 7.3, 19.5, -7.72) + wide_ * a + down * b + out_ * h, 0.07)
    strap(r, spline([V(s * 7.35, 18.3, -7.25), V(s * 7.7, 18.55, -6.75), ring_at + V(-s * 0.42, -0.1, -0.12)], 5), V(0, 1, 0.3), 0.3, 0.09, "net")
# Stitching round the flap's hem.
for off in (0.35,):
    line_ = []
    for i in range(41):
        x = lerp(-7.75 + off, 7.75 - off, i / 40)
        q_ = drape(x, -8.14, 19.75, 0.02)
        line_.append(q_)
    r.add(*skin(sweep(line_, 0.022, 5)[0]) , "stitch")

# The ball bag: a webbing collar on the push bar, a net, three balls.
b_ = piece("bag")
BALL_R = 1.7
BALLS = [V(-3.45, 16.55, -9.3), V(2.95, 16.5, -9.3), V(-0.3, 17.85, -10.2)]


def bag(t, a):
    """t runs from the collar's top edge down to the bottom, a once around."""
    c_, n_ = math.cos(a), math.sin(a)      # n_ < 0 is the open front, away from the seat
    square = 0.72
    cx = math.copysign(abs(c_) ** square, c_)
    cz = math.copysign(abs(n_) ** square, n_)
    front = (1 - cz) / 2
    wide = lerp(6.1, 4.8, smooth(t * 1.3))
    near, far = lerp(-10.62, -8.0, smooth(t * 1.1)), lerp(-13.1, -11.3, smooth(t))
    y0 = lerp(24.45, 22.55, front)
    y = lerp(y0, 14.6 + 0.2 * math.cos(a * 2) + 0.12 * math.sin(a * 5), t)
    p_ = V(wide * cx, y, lerp(near, far, front))
    for b in BALLS:     # it wraps the balls instead of cutting through them
        d_ = p_ - b
        if d_.length < BALL_R + 0.2:
            p_ = b + d_.normalized() * (BALL_R + 0.2)
    return p_


COLLAR = 0.29
for off in (0,):
    rows = []
    for i in range(7):
        rows.append([bag(COLLAR * i / 6, k / 56 * math.tau) for k in range(56)])
    inner = [[V(q_.x * 0.985, q_.y, lerp(q_.z, -11.4, 0.03)) for q_ in row] for row in reversed(rows)]
    v, fc = skin(rows + inner, True)
    b_.add(v, fc, "web")
    b_.poly(rows[0], True)
    b_.poly(rows[-1], True)
# A stitched roll round the mouth, so it reads as open.
for t_, r_ in ((0.004, 0.1), (COLLAR, 0.05)):
    b_.add(*skin(sweep([bag(t_, k / 56 * math.tau) for k in range(56)], r_, 8, True)[0], True), "fabric")
for k, (hw, y) in enumerate(((4.3, 24.98), (3.9, 25.16))):     # the tabs that close over the bar
    pad(b_, (hw, 0.32, 0.05), 0.04, "net", lambda w, k=k, y=y: V(w.x + 0.2 * k, w.y + y + 0.05 * math.sin(w.x * 0.9 + k), w.z - 10.56 + 0.12 * k), (14, 3, 2))
# The net is one sheet with its own flat coordinates, in inches. The stage cuts
# the holes: modeled cord by cord it would weigh more than the chair.
NX, NY = 84, 40
rows = [[bag(lerp(COLLAR - 0.01, 0.985, j / NY), (i / NX + 0.25) * math.tau) for i in range(NX + 1)] for j in range(NY + 1)]
n0 = len(b_.v)
b_.v += [q_ for row in rows for q_ in row]
b_.uv = {}
# True lengths both ways, measured out from the middle of the open front, so no
# cell stretches where the net goes round a ball. The seam is at the back.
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
for j in range(0, NY, 2):   # the drawn net: a few diamonds
    for i in range(0, NX, 2):
        k = i + (j // 2 % 2)
        for d_ in (-1, 1):
            b_.line(rows[j][k % NX], rows[min(NY, j + 2)][(k + d_) % NX])
hem = [bag(0.99, k / 40 * math.tau) for k in range(40)]
b_.add(*skin(sweep(hem, 0.07, 6, True)[0], True), "net")


def wiffle(p, c, r_=1.45, spin=0.0):
    """An outdoor pickleball: a round shell with its rings of holes."""
    globe(p, c, r_, "ball")
    gold = math.pi * (3 - math.sqrt(5))
    for i in range(26):
        y = 1 - (i + 0.5) / 26 * 2
        t = i * gold + spin
        d_ = V(math.cos(t) * math.sqrt(1 - y * y), y, math.sin(t) * math.sqrt(1 - y * y))
        ref = V(0, 1, 0) if abs(d_.y) < 0.9 else V(1, 0, 0)
        u_ = d_.cross(ref).normalized()
        w_ = d_.cross(u_)
        n0 = len(p.v)
        hr = 0.17
        p.v += [c + (d_ + (u_ * math.cos(k * math.tau / 12) + w_ * math.sin(k * math.tau / 12)) * hr / r_).normalized() * (r_ + 0.012) for k in range(12)]
        fc = tuple(n0 + k for k in range(12))
        a, b, e = p.v[n0], p.v[n0 + 1], p.v[n0 + 2]
        p.f.append(fc if (b - a).cross(e - a).dot(d_) > 0 else tuple(reversed(fc)))
        p.m.append("hole")
    for ax in range(3):
        ring_ = []
        for k in range(36):
            t = k / 36 * math.tau
            a = [math.cos(t), math.sin(t)]
            a.insert(ax, 0)
            ring_.append(c + V(*a) * r_)
        p.poly(ring_, True)


for i, c_ in enumerate(BALLS):
    wiffle(b_, c_, BALL_R, i * 1.3)
# The label, sewn to the front of the collar.
def on_bag(a, b, h):
    y = 20.95 + b
    t = (y - 22.35) / (14.55 - 22.35)
    t = max(0, t)
    wide = bag(t, 0).x      # step across the bag in inches, so the mark keeps its shape
    x = -(a + 0.45) / wide
    p_ = bag(t, -math.acos(math.copysign(abs(x) ** (1 / 0.72), x)))
    return V(p_.x, y, p_.z - 0.05 - h)
rows = [[on_bag(lerp(-1.6, 1.6, i / 8), lerp(-1.6, 1.4, j / 8), 0.02) for i in range(9)] for j in range(9)]
v = [q_ for row in rows for q_ in row]
back_ = [q_ + V(0, 0, 0.06) for q_ in v]
fc = [(j * 9 + i, j * 9 + i + 1, j * 9 + i + 10, j * 9 + i + 9) for j in range(8) for i in range(8)]
rim_ = [i for i in range(9)] + [j * 9 + 8 for j in range(1, 9)] + [72 + i for i in range(7, -1, -1)] + [j * 9 for j in range(7, 0, -1)]
b_.add(v + back_, fc + [tuple(81 + i for i in reversed(q_)) for q_ in fc] + [(rim_[i], rim_[(i + 1) % 32], rim_[(i + 1) % 32] + 81, rim_[i] + 81) for i in range(32)], "mark")
b_.poly([v[i] for i in rim_], True)
mark(b_, "p4x", 1.72, lambda a, b, h: on_bag(a, b + 0.24, h), "white", 0.1)
mark(b_, "per4max", 0.52, lambda a, b, h: on_bag(a, b - 1.1, h), "white", 0.1, 0.3)


# 8. Footrest: one tube, down from the two sleeves and across, with a loop in
# front for the feet.
t = piece("foot")
loop = tube(t, [V(-FOOT_X, 11.55, FOOT_Z), V(-FOOT_X, FOOT_Y, FOOT_Z), V(FOOT_X, FOOT_Y, FOOT_Z), V(FOOT_X, 11.55, FOOT_Z)], 0.41, "frame", bend=2.3, n=22, step=0.6)
front = tube(t, [V(-4.05, FOOT_Y, FOOT_Z), V(-4.05, FOOT_Y, 16.0), V(4.05, FOOT_Y, 16.0), V(4.05, FOOT_Y, FOOT_Z)], 0.41, "frame", bend=2.2, n=22, step=0.6)
for s in (-1, 1):
    weld(t, V(s * 4.05, FOOT_Y, FOOT_Z + 1.9), V(0, 0, -1), 0.41, loop, 0.08)
    lathe(t, "y", V(s * FOOT_X, 11.55, FOOT_Z), [(0.36, 0), (0.42, 0.02), (0.42, 0.08), (0.3, 0.12), (0.1, 0.12)], "black", 24, closed=False)


# 9. Side guards: big brushed plates from the rail up past the top of the tire.
GUARD = [(-4.55, 18.12), (-4.8, 18.2), (-4.92, 18.5), (-4.98, 19.4), (-5.15, 20.3), (-5.6, 21.3), (-6.3, 22.1), (-6.95, 22.6), (-7.25, 23.05), (-7.3, 23.6),
         (-7.1, 24.1), (-6.6, 24.45), (-5.4, 24.95), (-4.0, 25.32), (-2.5, 25.6), (-1.0, 25.74), (0.4, 25.68), (1.8, 25.45), (3.2, 25.08), (4.5, 24.55), (5.6, 23.9),
         (6.6, 23.0), (7.5, 21.85), (8.3, 20.7), (9.0, 19.6), (9.4, 18.95), (9.46, 18.55), (9.25, 18.24), (8.8, 18.12)]
for s, side in ((-1, "r"), (1, "l")):
    p = piece("guard_" + side)
    gx = lambda y: 9.17 + 0.075 * (y - 18.5)      # it leans out a little, like the tire beside it
    # Straight runs need points of their own, or the shading has nowhere to live.
    outline = []
    round_ = [tuple(q_) for q_ in spline([Vector(q_) for q_ in GUARD], 4)]
    for a, b in zip(round_, round_[1:] + round_[:1]):
        n_ = max(1, round(math.dist(a, b) / 1.4))
        outline += [(lerp(a[0], b[0], i / n_), lerp(a[1], b[1], i / n_)) for i in range(n_)]
    plate(p, outline, 0.13, "plate", lambda a, b, h, s=s: V(s * (gx(b) + h), b, a), 0.035)
    face = lambda a, b, h, s=s: V(s * (gx(b) + 0.07 + h), b, a)
    for i, z in enumerate(1.18 + 0.466 * k for k in range(8)):
        if i == 2:
            bolt(p, "x", face(z, 18.68, 0), 0.25, s * 0.17, "plate")
        else:
            lathe(p, "x", face(z, 18.68, 0), [(0.165, -s * 0.02), (0.16, s * 0.012), (0.13, s * 0.014), (0.125, -s * 0.02)], "alloy", 18, closed=False)
            drum(p, "x", face(z, 18.68, 0.0), 0.13, 0.035, "mark", 16, 0.005, marks=False)
    lathe(p, "x", face(-6.45, 23.35, 0), [(0.46, -s * 0.02), (0.46, s * 0.05), (0.4, s * 0.09), (0.3, s * 0.09)], "plate", 28, closed=False)
    bolt(p, "x", face(-6.45, 23.35, 0.06), 0.31, s * 0.2)
    drum(p, "x", V(s * (gx(23.35) - 0.2), 23.35, -6.45), 0.24, 0.4, "alloy", 20, 0.03, marks=False)
    # Cut into the plate.
    for col, off, up_ in (("white", 0.075, 0.03), ("mark", 0, 0.05)):   # the cut edge shows white beside the black
        mark(p, "p4x", 3.25, lambda a, b, h, s=s, off=off: V(s * (gx(b + 20.7) + 0.066 + h), b + 20.7 + off * 0.6, 0.31 + s * -(a - off)), col, up_, 0.7)

# Beside the chair, once it is built: a regulation paddle and a ball.
p = piece("paddle")
W2, L = 3.95, 11.0
face_ = [(-0.75, 0), (-1.5, 0.35), (-2.9, 1.9), (-W2 + 0.2, 3.6), (-W2, 5.0), (-W2, L - 1.7), (-W2 + 0.35, L - 0.75), (-W2 + 1.3, L - 0.12), (-1.6, L)]
face_ = face_ + [(-a, b) for a, b in reversed(face_)]
face_ = [(q_.x, q_.y) for q_ in spline([Vector(q_) for q_ in face_], 3)]
# It lies flat on the court in front, the way it does in the first photo.
lay = Matrix.Translation(V(-0.8, 0.3, 28.4)) @ Matrix.Rotation(math.radians(-54), 4, "Y")
place_ = lambda a, b, h: lay @ V(a, h, -b)
plate(p, face_, 0.5, "face", place_, 0.09)
inner_ = [(a * 0.93, lerp(5.6, b, 0.93)) for a, b in face_]
plate(p, inner_, 0.03, "leather", lambda a, b, h: place_(a, b, h + 0.262), 0.01)
plate(p, [(-3.62, 6.2), (3.62, 7.7), (3.62, 9.0), (-3.62, 7.5)], 0.02, "stripe", lambda a, b, h: place_(a, b, h + 0.286), 0.005)
plate(p, [(-3.6, 5.45), (3.62, 6.95), (3.62, 7.25), (-3.62, 5.75)], 0.02, "stripe", lambda a, b, h: place_(a, b, h + 0.286), 0.005)
grip_ = [lay @ V(0, 0.1, z) for z in (-0.6, 1.0, 2.6, 4.2, 5.3)]
rings_ = []
for i in range(34):
    z = lerp(-0.7, 5.25, i / 33)
    k = 1 + 0.045 * math.sin(i * math.tau / 3.4) + 0.14 * smooth((z - 4.7) / 0.5)
    rings_.append([lay @ V(math.cos(a) * 0.68 * k, 0.28 + math.sin(a) * 0.54 * k, z) for a in (j * math.tau / 16 for j in range(16))])
v, fc = skin(rings_)
fc += [tuple(range(16)), tuple(33 * 16 + k for k in reversed(range(16)))]
p.add(v, fc, "foam")
for i in (0, 33):
    p.poly(rings_[i], True)
o_ = piece("ball")
wiffle(o_, V(3.6, 1.45, 32.2), 1.45, 0.4)


# Into Blender ----------------------------------------------------------------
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
    if name == "mesh":      # a stand in for the net, for Blender's own renders
        nt = m.node_tree
        uv, wave = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeTexVoronoi")
        wave.voronoi_dimensions, wave.feature = "2D", "DISTANCE_TO_EDGE"
        wave.inputs["Scale"].default_value, wave.inputs["Randomness"].default_value = 32 / 0.24, 0.0
        less = nt.nodes.new("ShaderNodeMath")
        less.operation, less.inputs[1].default_value = "LESS_THAN", 0.11
        nt.links.new(uv.outputs["UV"], wave.inputs["Vector"])
        nt.links.new(wave.outputs["Distance"], less.inputs[0])
        nt.links.new(less.outputs[0], b.inputs["Alpha"])
    mats[name] = m

if DRAFT:
    print('draft: no baked shading')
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
for ob in [] if DRAFT else solids:
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    ob.select_set(False)
    # Keep some light in the corners: this is shading, not soot.
    data = ob.data.color_attributes["AO"].data
    for c in data:
        k = 0.42 + 0.58 * c.color[0]
        c.color = (k, k, k, 1)
bpy.data.objects.remove(ground)

if BLEND:
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format="GLB", export_yup=True, export_apply=False,
    export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_texcoords=True,
    use_mesh_edges=True, export_animations=False, export_cameras=False, export_lights=False)
tris = sum(len(q.vertices) - 2 for ob in solids for q in ob.data.polygons)
print(f"CHAIR {len(solids)} pieces, {tris} triangles, {sum(len(p.segs) for p in pieces)} lines -> {OUT}")
