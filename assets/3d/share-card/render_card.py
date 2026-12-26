"""The studio behind the /per4max and /per4max-catalog share cards.

    blender -b --factory-startup --python-exit-code 1 \
      --python assets/3d/share-card/render_card.py -- court|apart IN.glb OUT.png \
      [--scale 42 --samples 28 for a quick look]

Both cards are one room, so they read as a pair: a black polished floor with the
ring of tick marks from the page's own 3D stage glowing in it, white softboxes
for the metal, and Adapt To Life orange as the rim light. `court` is the finished
Thunder Pickleball; `apart` is the Thunder Basketball in Safety Orange, in pieces,
each on a dashed line back to its place. The models are the site's own
(build_chair.py, build_catalog.py), run by build.sh beside this file.

The picture is the whole card, 2400 x 1260: twice the card's size, so nothing is
ever scaled up. The left side stays near black for the logo and the headline.
Lengths are inches in the chair's frame: x the rider's left, y up, z forward.
"""
import math
import sys

import bpy
from mathutils import Matrix, Vector

ARGS = sys.argv[sys.argv.index("--") + 1:]
KIND, SRC, OUT = ARGS[:3]


def opt(name, default):
    return type(default)(ARGS[ARGS.index(name) + 1]) if name in ARGS else default


SCALE, SAMPLES = opt("--scale", 100), opt("--samples", 32)
INCH = 0.0254
ORANGE = "#FF5C39"
INK = "#0C0C0E"         # the card's own ink (src/og/card.html)


def P(x, y, z):
    return Vector((x * INCH, -z * INCH, y * INCH))


def srgb(h, k=1.0):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [k * (x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c]


# How each card is framed: where the eye is, what it looks at, how many inches
# the card is tall there, and where on the card that point lands (0 to 1).
SHOT = {
    "court": dict(yaw=37, pitch=9, look=(0, 13.2, 1), tall=39.6, at=(0.708, 0.525)),
    "apart": dict(yaw=36, pitch=11, look=(0, 18.8, 1.5), tall=65.5, at=(0.696, 0.508)),
}[KIND]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=SRC)
line_objs = {o.name[:-7]: o for o in bpy.data.objects if o.name.endswith("__lines")}
if KIND != "apart":
    for o in line_objs.values():
        bpy.data.objects.remove(o)
    line_objs = {}
pieces = {o.name: o for o in bpy.data.objects if o.type == "MESH" and not o.name.endswith("__lines")}

# Materials --------------------------------------------------------------------
# Colors, metal and roughness come from the model. The rest is what a still can
# afford and a phone cannot: a brushed grain, cloth that is not flat, the net.
for m in bpy.data.materials:
    name = m.name.split(".")[0]
    old = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not old:
        continue
    keep = {k: old.inputs[k].default_value for k in ("Metallic", "Roughness", "Coat Weight")}
    base = {
        "frame": "#dcdbd8", "weld": "#c4c3c0", "alloy": "#e2e1de", "plate": "#b4b3af", "rim": "#b9b2a6",
        "black": "#101011", "accent": "#101011", "spoke": "#1a1a1b", "cap": "#141414", "urethane": "#0e0e0f",
        "rubber": "#121213", "tread": "#6b6f75", "leather": "#151515", "cover": "#181818", "fabric": "#232324",
        "foam": "#1d1c1c", "net": "#181818", "web": "#2b2b2b", "stitch": "#4b4a48", "mesh": "#141413",
        "ball": "#ffe000", "hole": "#5d4200", "mark": "#0c0c0c", "white": "#efece6", "face": "#1c1b1a",
        "stripe": "#ff4a22", "carbon": "#18181a",
    }.get(name, "#222222")
    if KIND == "apart" and name in ("frame", "weld"):
        base = "#ff7420"        # Safety Orange, off PER4MAX's order form; the paint is only close
        keep.update({"Metallic": 0.25, "Roughness": 0.3, "Coat Weight": 1.0})
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(b.outputs[0], out.inputs[0])
    b.inputs["Base Color"].default_value = (*srgb(base), 1)
    for k, v in keep.items():
        b.inputs[k].default_value = v
    b.inputs["Coat Roughness"].default_value = 0.06
    geo = nt.nodes.new("ShaderNodeTexCoord")
    if name in ("frame", "plate", "rim") and KIND == "court" or name in ("plate", "rim"):
        b.inputs["Roughness"].default_value = {"frame": 0.24, "plate": 0.36, "rim": 0.26}[name]
        b.inputs["Anisotropic"].default_value = 0.35
        squash = nt.nodes.new("ShaderNodeMapping")
        squash.inputs["Scale"].default_value = (900, 30, 900)
        grain = nt.nodes.new("ShaderNodeTexNoise")
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value, bump.inputs["Distance"].default_value = 0.05, 0.0004
        nt.links.new(geo.outputs["Object"], squash.inputs[0])
        nt.links.new(squash.outputs[0], grain.inputs["Vector"])
        nt.links.new(grain.outputs[0], bump.inputs["Height"])
        nt.links.new(bump.outputs[0], b.inputs["Normal"])
    if name in ("cover", "fabric", "leather", "foam", "net"):
        weave = nt.nodes.new("ShaderNodeTexNoise")
        weave.inputs["Scale"].default_value = 900 if name != "leather" else 420
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value, bump.inputs["Distance"].default_value = 0.25, 0.0006
        nt.links.new(geo.outputs["Object"], weave.inputs["Vector"])
        nt.links.new(weave.outputs[0], bump.inputs["Height"])
        nt.links.new(bump.outputs[0], b.inputs["Normal"])
        b.inputs["Roughness"].default_value = 0.62
        b.inputs["Sheen Weight"].default_value = 0.35
        b.inputs["Sheen Roughness"].default_value = 0.4
    if name == "mesh":
        wave = nt.nodes.new("ShaderNodeTexVoronoi")
        wave.voronoi_dimensions, wave.feature = "2D", "DISTANCE_TO_EDGE"
        wave.inputs["Scale"].default_value, wave.inputs["Randomness"].default_value = 32 / 0.24, 0.0
        less = nt.nodes.new("ShaderNodeMath")
        less.operation, less.inputs[1].default_value = "LESS_THAN", 0.11
        nt.links.new(geo.outputs["UV"], wave.inputs["Vector"])
        nt.links.new(wave.outputs["Distance"], less.inputs[0])
        nt.links.new(less.outputs[0], b.inputs["Alpha"])


def near(nt, reach, power=1.0):
    """power at the chair, falling off like a pool of light `reach` inches wide."""
    pos, size = nt.nodes.new("ShaderNodeNewGeometry"), nt.nodes.new("ShaderNodeVectorMath")
    size.operation = "LENGTH"
    nt.links.new(pos.outputs["Position"], size.inputs[0])
    last = size.outputs["Value"]
    for op, k in (("DIVIDE", reach * INCH), ("POWER", 2.0), ("MULTIPLY", -1.0), ("EXPONENT", None), ("MULTIPLY", power)):
        n = nt.nodes.new("ShaderNodeMath")
        n.operation = op
        nt.links.new(last, n.inputs[0])
        if k is not None:
            n.inputs[1].default_value = k
        last = n.outputs[0]
    return last


def glow(name, hexa, power, fade=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    e, o = nt.nodes.new("ShaderNodeEmission"), nt.nodes.new("ShaderNodeOutputMaterial")
    e.inputs[0].default_value, e.inputs[1].default_value = (*srgb(hexa), 1), power
    if fade:        # dies away from the chair, so it never reaches the headline hard
        nt.links.new(near(nt, fade, power), e.inputs[1])
    nt.links.new(e.outputs[0], o.inputs[0])
    return m


def mesh(name, verts, faces, mat):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    return ob


# The chair in pieces ----------------------------------------------------------
# Where each piece waits: `out` along its own axle, or `off` right, up, forward.
# The page's stage has the same list, opened wider for a dramatic blueprint spread.
APART = {
    "wheel": dict(out=9.0), "pin": dict(out=13.5), "rim": dict(out=15.0),
    "caster": dict(off=(3.2, -3.0, 7.6)), "guard": dict(off=(5.4, 8.2, -0.4)),
    "seat": dict(off=(0, 13.6, 2.6)), "back": dict(off=(0, 12.0, -8.8)), "bag": dict(off=(0, 6, -18)),
    "fifth": dict(off=(0, -1.8, -10.5)), "foot": dict(off=(0, -3.6, 13.8)), "grip": dict(off=(0, 16, 6)),
    "tip": dict(off=(3.6, -2.4, -9.2)), "bumper": {}, "frame": {},
}
LIFT = 5.4      # the frame floats, so the pieces under it clear the floor


def make_blueprint_wire(ob, radius, mat):
    """Turn an edge-only `*__lines` CAD mesh into luminous blueprint filaments."""
    mod = ob.modifiers.new("WireBlueprint", "NODES")
    ng = bpy.data.node_groups.new(f"BPWire_{ob.name}", "GeometryNodeTree")
    ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    nt = ng.nodes
    gi = nt.new("NodeGroupInput")
    go = nt.new("NodeGroupOutput")
    m2c = nt.new("GeometryNodeMeshToCurve")
    prof = nt.new("GeometryNodeCurvePrimitiveCircle")
    prof.inputs["Resolution"].default_value = 4
    prof.inputs["Radius"].default_value = radius
    c2m = nt.new("GeometryNodeCurveToMesh")
    smat = nt.new("GeometryNodeSetMaterial")
    smat.inputs["Material"].default_value = mat
    ng.links.new(gi.outputs[0], m2c.inputs["Mesh"])
    ng.links.new(m2c.outputs["Curve"], c2m.inputs["Curve"])
    ng.links.new(prof.outputs["Curve"], c2m.inputs["Profile Curve"])
    ng.links.new(c2m.outputs["Mesh"], smat.inputs["Geometry"])
    ng.links.new(smat.outputs["Geometry"], go.inputs[0])
    mod.node_group = ng


def add_node_ring(center, axis_vec, r_inner, r_outer, mat):
    """Small glowing blueprint reticle ring perpendicular to an explosion vector."""
    d = axis_vec.normalized()
    ref = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
    u = d.cross(ref).normalized()
    v = d.cross(u).normalized()
    segs = 18
    verts = []
    for i in range(segs + 1):
        a = i / segs * math.tau
        rad_dir = u * math.cos(a) + v * math.sin(a)
        verts.append(center + rad_dir * r_inner)
        verts.append(center + rad_dir * r_outer)
    faces = [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(segs)]
    return mesh("reticle", verts, faces, mat)


def add_dashed_beam(start, delta, mat, w_in=0.072, step_in=1.25, duty=0.54):
    dist_in = delta.length / INCH
    n = max(3, int(dist_in / step_in))
    w = w_in * INCH
    qrot = delta.to_track_quat("Z", "Y")
    for i in range(n):
        p = start + delta * (i / n)
        q = start + delta * ((i + duty) / n)
        bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=w, depth=(q - p).length, location=(p + q) / 2)
        c = bpy.context.object
        c.rotation_mode = "QUATERNION"
        c.rotation_quaternion = qrot
        c.data.materials.append(mat)


if KIND == "apart":
    beam = glow("lead", "#FF6D38", 8.5)
    beam_hot = glow("lead_hot", "#FF9A5C", 13.0)
    bp_edge = glow("bp_edge", "#FF7B42", 4.6)
    bp_edge_soft = glow("bp_edge_soft", "#FF6530", 1.8)
    for name, ob in pieces.items():
        kind, _, side = name.partition("_")
        s = {"l": 1, "r": -1}.get(side, 0)
        how = APART.get(kind, {})
        tilt = abs(ob.get("tilt", 0.0))
        if "out" in how:
            off = Vector((s * math.cos(tilt) * how["out"], math.sin(tilt) * how["out"], 0))
        else:
            x, y, z = how.get("off", (0, 0, 0))
            off = Vector((s * x, y, z))
        mid = sum((ob.matrix_world @ Vector(c) for c in ob.bound_box), Vector()) / 8
        up = P(0, LIFT, 0)
        delta_world = P(*off) + up
        ob.matrix_world = Matrix.Translation(delta_world) @ ob.matrix_world
        # Keep the CAD blueprint wireframe locked to every exploded piece
        lob = line_objs.get(name)
        if lob is not None:
            lob.matrix_world = Matrix.Translation(delta_world) @ lob.matrix_world
            if kind in ("frame", "bumper"):
                make_blueprint_wire(lob, 0.00038, bp_edge_soft)
            elif kind in ("wheel", "rim", "pin"):
                make_blueprint_wire(lob, 0.00050, bp_edge)
            else:
                make_blueprint_wire(lob, 0.00058, bp_edge)
        if off.length < 1:
            continue
        # Wheel/pin/rim share one continuous camber-axis beam from frame axle to pushrim
        if kind in ("wheel", "pin"):
            continue
        a, d = mid + up, P(*off)
        if kind == "rim":
            # Full axle beam from frame socket out through wheel hub, pin, and pushrim
            add_dashed_beam(a, d, beam, w_in=0.082, step_in=1.25, duty=0.56)
            add_node_ring(a, d, 0.36 * INCH, 0.56 * INCH, beam_hot)
            add_node_ring(a + d * (APART["wheel"]["out"] / APART["rim"]["out"]), d, 0.42 * INCH, 0.62 * INCH, beam_hot)
            add_node_ring(a + d, d, 0.32 * INCH, 0.50 * INCH, beam_hot)
        else:
            add_dashed_beam(a, d, beam, w_in=0.068, step_in=1.2, duty=0.54)
            add_node_ring(a, d, 0.26 * INCH, 0.42 * INCH, beam_hot)
            add_node_ring(a + d, d, 0.20 * INCH, 0.34 * INCH, beam_hot)
else:
    # Beside the front wheel, the paddle turned so it stays narrow and clear of
    # the logo on the left.
    for n, (x, z), turn in (("paddle", (-13.4, 20.8), 125), ("ball", (-9.4, 26), 0)):
        ob = pieces[n]
        mid = sum((ob.matrix_world @ Vector(c) for c in ob.bound_box), Vector()) / 8
        to = P(x, 0, z)
        ob.matrix_world = (Matrix.Translation((to.x, to.y, 0)) @ Matrix.Rotation(math.radians(turn), 4, "Z")
                           @ Matrix.Translation((-mid.x, -mid.y, 0)) @ ob.matrix_world)

# The floor: black and polished, with the page's ring of tick marks set in it ------
def annulus(name, r0, r1, a0, a1, mat, y, step=math.radians(0.6)):
    n = max(1, int((a1 - a0) / step))
    v = [P(r * math.sin(a), y, r * math.cos(a)) for i in range(n + 1)
         for a in [a0 + (a1 - a0) * i / n] for r in (r0, r1)]
    return mesh(name, v, [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(n)], mat)


hot, warm = glow("hot", "#FF5F35", 10.5, 76), glow("warm", "#FF5F35", 4.2, 76)
faint = glow("faint", "#FF5F35", 1.15 if KIND == "apart" else 0.42, 56 if KIND == "apart" else 48)
hud_hi = glow("hud_hi", "#FF7F47", 8.2, 74)
hud_soft = glow("hud_soft", "#FF6436", 4.0, 70)
R = 33 if KIND == "court" else 40
annulus("ring", R - 0.13, R + 0.13, 0, math.tau, hot, 0.02)
for i in range(72):
    a, big = i / 72 * math.tau, i % 6 == 0
    annulus("tick", R + 0.9, R + (3.8 if big else 2.3), a - (0.0038 if big else 0.0023), a + (0.0038 if big else 0.0023),
            hot if big else warm, 0.02)
for k in range(3):
    annulus("arc", R + 5.6, R + 5.78, k * math.tau / 3 + 0.35, k * math.tau / 3 + 1.25, warm, 0.02)

if KIND == "apart":
    # Iron Man / blueprint schematic workbench: inner ring, outer HUD arcs, crosshairs,
    # floating mid-plane holographic calibration halo, and vertical elevation whiskers.
    annulus("inner_ring", 22.0, 22.14, 0, math.tau, warm, 0.02)
    for i in range(36):
        a = i / 36 * math.tau
        if i % 3 == 0:
            annulus("inner_tick", 20.6, 22.0, a - 0.004, a + 0.004, hot, 0.02)
    for a0, a1 in ((0.18, 0.92), (1.35, 2.15), (2.75, 3.65), (4.45, 5.45)):
        annulus("outer_hud", R + 8.6, R + 8.85, a0, a1, hud_hi, 0.02)
        for cap in (a0, a1):
            annulus("outer_cap", R + 7.2, R + 9.4, cap - 0.004, cap + 0.004, hot, 0.02)
    # Blueprint center crosshairs on the floor (X and Z axes)
    cw = 0.06
    for span in (22, 46):
        mesh("axis_x", [P(-span, 0.02, -cw), P(span, 0.02, -cw), P(span, 0.02, cw), P(-span, 0.02, cw)], [(0, 1, 2, 3)], hud_soft)
        mesh("axis_z", [P(-cw, 0.02, -span), P(cw, 0.02, -span), P(cw, 0.02, span), P(-cw, 0.02, span)], [(0, 1, 2, 3)], hud_soft)
    # Floating holographic elevation ring segments around the exploded mid-plane (back/right arcs)
    for a0, a1 in ((-0.35, 0.85), (1.25, 2.35), (2.85, 3.95)):
        annulus("holo_mid", 34.4, 34.62, a0, a1, hud_soft, 19.5)
        for cap in (a0, a1):
            annulus("holo_cap", 33.2, 35.7, cap - 0.0045, cap + 0.0045, hud_hi, 19.5)
    # Vertical CAD elevation whiskers connecting floor calibration ring to floating mid-plane halo
    for ang in (0.85, 2.35, 3.95):
        px, pz = 34.5 * math.sin(ang), 34.5 * math.cos(ang)
        add_dashed_beam(P(px, 0.2, pz), P(0, 19.1, 0), hud_soft, w_in=0.048, step_in=1.6, duty=0.45)
    # Upper dashed reference ring framing the lifted seat & backrest
    for i in range(30):
        a0 = i / 30 * math.tau
        annulus("holo_top", 25.0, 25.18, a0, a0 + 0.11, hud_soft, 34.8)

g = 0.032 if KIND == "apart" else 0.025
for i in range(-9, 10):       # blueprint floor grid
    for along in (0, 1):
        a, b = (i * 12 - g, i * 12 + g), (-110, 110)
        xs, zs = (a, b) if along else (b, a)
        mesh("grid", [P(xs[0], 0.01, zs[0]), P(xs[1], 0.01, zs[0]), P(xs[1], 0.01, zs[1]), P(xs[0], 0.01, zs[1])],
             [(0, 1, 2, 3)], faint)

m = bpy.data.materials.new("floor")
m.use_nodes = True
b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
b.inputs["Base Color"].default_value = (*srgb("#0b0a0b"), 1)
b.inputs["Roughness"].default_value = 0.2
b.inputs["Specular IOR Level"].default_value = 0.5
nt = m.node_tree
noise, bump = nt.nodes.new("ShaderNodeTexNoise"), nt.nodes.new("ShaderNodeBump")
noise.inputs["Scale"].default_value = 260
bump.inputs["Strength"].default_value, bump.inputs["Distance"].default_value = 0.05, 0.0004
nt.links.new(noise.outputs[0], bump.inputs["Height"])
nt.links.new(bump.outputs[0], b.inputs["Normal"])
# Far off, the floor is gone and the room behind shows: no horizon line.
gone, blend = nt.nodes.new("ShaderNodeBsdfTransparent"), nt.nodes.new("ShaderNodeMixShader")
end = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
nt.links.new(near(nt, 85), blend.inputs[0])
nt.links.new(gone.outputs[0], blend.inputs[1])
nt.links.new(b.outputs[0], blend.inputs[2])
nt.links.new(blend.outputs[0], end.inputs[0])
F = 900
chair_only = bpy.data.collections.new("lit")        # the floor must not mirror the softboxes
for o in list(pieces.values()):
    chair_only.objects.link(o)
mesh("floor", [P(-F, 0, -F), P(F, 0, -F), P(F, 0, F), P(-F, 0, F)], [(0, 1, 2, 3)], m)

# The room ---------------------------------------------------------------------
def light(name, hexa, watts, at, to, size, spread=180, floor=False):
    d = bpy.data.lights.new(name, "AREA")
    d.shape, d.size, d.size_y = "RECTANGLE", size[0] * INCH, size[1] * INCH
    d.color, d.energy, d.spread = srgb(hexa), watts, math.radians(spread)
    ob = bpy.data.objects.new(name, d)
    scene.collection.objects.link(ob)
    ob.location = P(*at)
    ob.rotation_euler = (P(*to) - P(*at)).to_track_quat("-Z", "Y").to_euler()
    ob.visible_camera = False
    if not floor:
        ob.light_linking.receiver_collection = chair_only
    return ob


yaw = math.radians(SHOT["yaw"])


def around(turn, r, y):       # a place in the room, turned from the camera
    a = yaw + math.radians(turn)
    return (r * math.sin(a), y, r * math.cos(a))


C = (0, 13, 0)
light("top", "#fffaf2", 44, (0, 74, -6), C, (64, 40), 140)
light("key", "#ffffff", 40, around(-58, 84, 48), C, (34, 70))
light("fill", "#fff1e6", 16, around(28, 110, 34), C, (70, 50))
light("rim", ORANGE, 60, around(156, 74, 30), (0, 15, 0), (24, 60))
light("edge", "#eef2ff", 60, around(-146, 78, 50), (0, 16, 0), (24, 64))
if KIND == "apart":      # black wheels hanging in a black room need a light of their own
    light("wheels", "#fff3ea", 34, around(-104, 86, 24), (0, 14, 0), (16, 60))
light("pool", ORANGE, 3, (0, 60, -30), (0, 0, -14), (50, 30), 100, floor=True)

w = scene.world = bpy.data.worlds.new("room")
w.use_nodes = True
nt = w.node_tree
nt.nodes.clear()
# What the camera sees behind the chair: ink, with a low warm glow. What the
# chair sees: a dim gray room, so black parts keep a shape.
tc, sep, path = (nt.nodes.new(n) for n in ("ShaderNodeTexCoord", "ShaderNodeSeparateXYZ", "ShaderNodeLightPath"))


def math_node(op, a, b=None):
    n = nt.nodes.new("ShaderNodeMath")
    n.operation = op
    for i, x in enumerate((a, b)):
        if x is None:
            continue
        if isinstance(x, (int, float)):
            n.inputs[i].default_value = x
        else:
            nt.links.new(x, n.inputs[i])
    return n.outputs[0]


nt.links.new(tc.outputs["Window"], sep.inputs[0])
gx = math_node("DIVIDE", math_node("SUBTRACT", sep.outputs[0], SHOT["at"][0]), 0.36)
gy = math_node("DIVIDE", math_node("SUBTRACT", sep.outputs[1], 0.56), 0.5)
d2 = math_node("ADD", math_node("MULTIPLY", gx, gx), math_node("MULTIPLY", gy, gy))
halo = math_node("EXPONENT", math_node("MULTIPLY", d2, -1.6))
mix = nt.nodes.new("ShaderNodeMix")
mix.data_type = "RGBA"
nt.links.new(halo, mix.inputs["Factor"])
mix.inputs[6].default_value = (*srgb(INK), 1)
mix.inputs[7].default_value = (*srgb("#3e1b10"), 1)
seen, room, pick, out = (nt.nodes.new(n) for n in (
    "ShaderNodeBackground", "ShaderNodeBackground", "ShaderNodeMixShader", "ShaderNodeOutputWorld"))
nt.links.new(mix.outputs[2], seen.inputs[0])
room.inputs[0].default_value, room.inputs[1].default_value = (*srgb("#8d8a88"), 1), 0.12
nt.links.new(path.outputs["Is Camera Ray"], pick.inputs[0])
nt.links.new(room.outputs[0], pick.inputs[1])
nt.links.new(seen.outputs[0], pick.inputs[2])
nt.links.new(pick.outputs[0], out.inputs[0])

# The camera -------------------------------------------------------------------
cam = bpy.data.cameras.new("cam")
eye = bpy.data.objects.new("cam", cam)
scene.collection.objects.link(eye)
scene.camera = eye
W, H = 2400, 1260
cam.sensor_width, cam.lens = 36, 62
dist = SHOT["tall"] * W / H * cam.lens / cam.sensor_width
pitch = math.radians(SHOT["pitch"])
look = Vector(SHOT["look"])
at = look + dist * Vector((math.sin(yaw) * math.cos(pitch), math.sin(pitch), math.cos(yaw) * math.cos(pitch)))
eye.location = P(*at)
eye.rotation_euler = (P(*look) - P(*at)).to_track_quat("-Z", "Y").to_euler()
cam.shift_x = 0.5 - SHOT["at"][0]
cam.shift_y = (SHOT["at"][1] - 0.5) * H / W
cam.clip_end = 100

r = scene.render
r.engine = "CYCLES"
r.resolution_x, r.resolution_y, r.resolution_percentage = W, H, SCALE
r.image_settings.file_format, r.filepath = "PNG", OUT
r.threads_mode, r.threads = "FIXED", opt("--threads", 4)
c = scene.cycles
c.device, c.samples, c.use_adaptive_sampling, c.adaptive_threshold = "CPU", SAMPLES, True, 0.01
c.use_denoising, c.denoiser = True, "OPENIMAGEDENOISE"
c.max_bounces, c.glossy_bounces, c.transparent_max_bounces = 8, 5, 24
c.sample_clamp_indirect = 6
v = scene.view_settings
v.view_transform, v.look, v.exposure = "Khronos PBR Neutral", "None", opt("--exposure", 0.0)
bpy.ops.render.render(write_still=True)
print("CARD", KIND, OUT)
