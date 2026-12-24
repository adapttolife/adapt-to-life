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
    "apart": dict(yaw=37, pitch=10, look=(0, 18.2, 1), tall=53.4, at=(0.692, 0.51)),
}[KIND]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=SRC)
lines = [o for o in bpy.data.objects if o.name.endswith("__lines")]
for o in lines:
    bpy.data.objects.remove(o)
pieces = {o.name: o for o in bpy.data.objects if o.type == "MESH"}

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
# The page's stage has the same list, opened wider for a square picture.
APART = {
    "wheel": dict(out=6), "pin": dict(out=9), "rim": dict(out=9.8),
    "caster": dict(off=(2, -2.6, 5)), "guard": dict(off=(3.5, 6, 0)),
    "seat": dict(off=(0, 10.5, 2)), "back": dict(off=(0, 9.5, -6)), "bag": dict(off=(0, 5, -16)),
    "fifth": dict(off=(0, -1, -9)), "foot": dict(off=(0, -2, 9)), "grip": dict(off=(0, 14, 5)),
    "tip": dict(off=(3, -2, -7)), "bumper": {}, "frame": {},
}
LIFT = 4.5      # the frame floats, so the pieces under it clear the floor
if KIND == "apart":
    beam = glow("lead", ORANGE, 5.0)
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
        ob.matrix_world = Matrix.Translation(P(*off) + up) @ ob.matrix_world
        if off.length < 1 or kind in ("pin", "rim"):
            continue
        a, d = mid + up, P(*off)
        n = max(3, int(off.length / 1.3))
        w = 0.055 * INCH
        for i in range(n):
            p, q = a + d * (i / n), a + d * ((i + 0.5) / n)
            bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=w, depth=(q - p).length, location=(p + q) / 2)
            c = bpy.context.object
            c.rotation_mode = "QUATERNION"
            c.rotation_quaternion = d.to_track_quat("Z", "Y")
            c.data.materials.append(beam)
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


hot, warm, faint = glow("hot", "#FF5F35", 9.0, 70), glow("warm", "#FF5F35", 3.6, 70), glow("faint", "#FF5F35", 0.42, 48)
R = 33 if KIND == "court" else 38
annulus("ring", R - 0.11, R + 0.11, 0, math.tau, hot, 0.02)
for i in range(72):
    a, big = i / 72 * math.tau, i % 6 == 0
    annulus("tick", R + 0.9, R + (3.6 if big else 2.2), a - (0.0036 if big else 0.0022), a + (0.0036 if big else 0.0022),
            hot if big else warm, 0.02)
for k in range(3):
    annulus("arc", R + 5.4, R + 5.56, k * math.tau / 3 + 0.35, k * math.tau / 3 + 1.25, warm, 0.02)
g = 0.025
for i in range(-9, 10):       # the court grid, barely there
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
