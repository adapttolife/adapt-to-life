"""Standalone realistic wheelchair rugby chair for /per4max ("Every sport bends the chair.").

    blender -b --factory-startup --python-exit-code 1 \
      --python assets/3d/per4max-catalog/build_rugby.py -- OUT.glb [--draft]

Reuses the exact tube, cushion, caster, wheel and material primitives from
build_catalog.py so it sits seamlessly beside Skye, Thunder Basketball and
Thunder Pickleball on /per4max. Unbranded (no PER4MAX mark: PER4MAX does not
carry a rugby chair in its live catalog).
"""
import math
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_catalog as cat  # noqa: E402
from shapes import V, around, bolt, lathe, pipe, rounded, spline, weld  # noqa: E402


def rugby_wings(c, low):
    """Heavy-duty wraparound double-rail tubular bumper wings protecting knees and casters."""
    b = cat.piece("bumper")
    y_lo, y_hi = 5.4, 11.1

    def wing_path(y, front_extra):
        drop = (c.hub_y - y) / math.cos(c.th)
        tip_z = math.sqrt(max(1.0, c.R ** 2 - drop ** 2)) + 1.4
        tip_x = c.hub_x + (c.hub_y - y) * math.tan(c.th) - 1.35
        half = [
            V(tip_x, y, tip_z),
            V(c.cx + 2.7, y, c.cz + 1.0),
            V(c.cx * 0.68, y, c.cz + 3.6 + front_extra),
        ]
        return rounded(
            [V(-q.x, q.y, q.z) for q in half] + [q.copy() for q in reversed(half)],
            3.2,
        ), half

    lo_path, lo_half = wing_path(y_lo, 0.4)
    hi_path, hi_half = wing_path(y_hi, 0.0)
    bar_lo = pipe(b, lo_path, 0.58, n=22, step=0.8)
    bar_hi = pipe(b, hi_path, 0.54, n=22, step=0.8)

    # Vertical welded stanchions tying the upper and lower wing rails together
    for s in (-1, 1):
        # Front-corner stanchions
        p_lo = V(s * (c.cx * 0.66), y_lo, c.cz + 3.75)
        p_hi = V(s * (c.cx * 0.66), y_hi, c.cz + 3.45)
        pipe(b, [p_lo, p_hi], 0.44, n=18, chamfer=0)
        weld(b, p_lo + V(0, 1.2, 0), V(0, -1, 0), 0.44, bar_lo, 0.09)
        weld(b, p_hi + V(0, -1.2, 0), V(0, 1, 0), 0.44, bar_hi, 0.09)

        # Outer corner stanchions outside the casters
        o_lo = V(s * (c.cx + 2.45), y_lo, c.cz + 1.15)
        o_hi = V(s * (c.cx + 2.45), y_hi, c.cz + 1.15)
        pipe(b, [o_lo, o_hi], 0.44, n=18, chamfer=0)
        weld(b, o_lo + V(0, 1.2, 0), V(0, -1, 0), 0.44, bar_lo, 0.09)
        weld(b, o_hi + V(0, -1.2, 0), V(0, 1, 0), 0.44, bar_hi, 0.09)

        # Rear wing tip stanchion just ahead of the tire
        t_lo = V(s * lo_half[0].x, y_lo, lo_half[0].z)
        t_hi = V(s * hi_half[0].x, y_hi, hi_half[0].z)
        pipe(b, [t_lo, t_hi], 0.42, n=18, chamfer=0)

        # Structural struts bracing both wing rails back into the lower frame & caster barrel
        m_lo = V(s * lo_half[0].x, y_lo, lo_half[0].z).lerp(V(s * lo_half[1].x, y_lo, lo_half[1].z), 0.36)
        a_lo = cat.at_z(low[s], c.cz * 0.68)
        run_lo = spline([a_lo, a_lo.lerp(m_lo, 0.5) + V(0, -0.4, 0.4), m_lo], 8)
        pipe(b, run_lo, 0.46, n=18, chamfer=0)
        d_lo = (run_lo[-1] - run_lo[-3]).normalized()
        weld(b, run_lo[-1] - d_lo * 2.2, d_lo, 0.46, bar_lo, 0.09)

        # Upper strut back to front downtube
        m_hi = V(s * (c.cx + 1.8), y_hi, c.cz + 1.2)
        a_hi = V(s * (c.W - 0.8), 11.4, c.cz - 2.6)
        pipe(b, [a_hi, m_hi], 0.42, n=16, chamfer=0)
        # Stub into caster barrel
        pipe(b, [V(s * c.cx, y_lo, c.cz + 0.5), V(s * (c.cx - 0.1), y_lo, c.cz + 2.2)], 0.44, n=14)


def spoke_covers(c):
    """Solid domed dark polycarbonate/carbon spoke guards on the outside of both wheels."""
    B = c.rim
    for s, side in cat.SIDES:
        at, tilt = V(s * c.hub_x, c.hub_y, 0), s * c.th
        g = cat.piece("cover_" + side, at=at, tilt=tilt)
        # Subtle outward dome from rim inner bead to center hub cutout, thick enough to read solid
        outer_r = B - 1.02
        inner_r = 1.68
        prof = [
            (inner_r, s * 1.16),
            (inner_r + 0.35, s * 1.24),
            (outer_r * 0.42, s * 1.12),
            (outer_r * 0.78, s * 0.84),
            (outer_r - 0.25, s * 0.56),
            (outer_r, s * 0.46),
            (outer_r, s * 0.32),
            (outer_r - 0.32, s * 0.42),
            (outer_r * 0.78, s * 0.70),
            (outer_r * 0.42, s * 0.98),
            (inner_r + 0.35, s * 1.10),
            (inner_r, s * 1.04),
        ]
        lathe(g, "x", V(0, 0, 0), prof, "carbon", 88, (0, 5, 6, 11))
        # Subtle machined outer accent ring + mounting clips
        for i in range(6):
            t = (i + 0.85) / 6 * math.tau
            q = around(outer_r - 0.36, 0, t)
            bolt(g, "x", V(s * 0.58, q.y, q.z), 0.19, s * 0.16)


def rugby():
    c = cat.chair(
        camber=18,
        front=19.4,
        rear=15.6,
        top=26.4,
        hub="black",
        rims="black",
        fork="black",
        colors={"frame": "#c2c5c8", "spoke": "#2b2c2e"},
    )
    f, axle, low = cat.court_frame(c, words=None)
    cat.two_behind(f, c, axle)
    rugby_wings(c, low)
    cat.footrest(c, low, z=11.4, tray="carbon")
    cat.seat(c, high=2.5)
    cat.guards(c, mark_color=None)
    cat.backrest(c, bar_pad=True, mark_color=None)
    cat.big_wheels(c)
    spoke_covers(c)
    cat.front_casters(c)


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:]
    cat.HANDLE = "rugby"
    cat.OUT = args[0]
    cat.DRAFT = "--draft" in args
    bpy.ops.wm.read_factory_settings(use_empty=True)
    rugby()
    cat.export(cat.COLORS)
