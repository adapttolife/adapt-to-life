// The /per4max blueprint: a pickleball wheelchair that builds itself, part by
// part, as you scroll. Drag to turn it, tap a part to see why it is there.
//
// It is our own illustration, not a PER4MAX drawing or CAD file, and the page
// says so. The proportions are real: every length below is in inches and sits
// inside the ranges on PER4MAX's published Thunder order form (October 2026):
// 15 inch seat, 26 inch wheels, 17 inches from axle to caster, 18 degrees of
// camber, 72 mm casters.
//
// How it draws. Each part is a dark solid that hides what is behind it, plus
// glowing lines of a constant width on screen (quads, because WebGL's own lines
// are one pixel and vanish on a phone). Lines hidden behind the chair show
// faintly, the way a draftsman draws them. As the last part lands, the solids
// take on paint and light. Nothing is loaded but three.js: no model file, no
// textures. Drawing stops when nothing moves or the stage is off screen.
//
// There are two chairs. A is the one below, drawn by this file. B is modeled in
// Blender (assets/3d/pickleball-chair) and takes A's place piece for piece, so
// it shares the pins, the camera and the exploded view. B is only fetched on
// /per4max?compare, which adds a switch: A, B or side by side. To make B the
// chair everyone sees, set CHAIR to "b"; then the compare code can go.
//
// One number runs it: `a`, 0 taken apart, 1 built. Scrolling sets it, and so do
// the button and the slider; the next scroll takes over again.
//
// The parts list, its words and the poster are plain HTML in per4max.html and
// work without any of this. ?capture exposes window.__chair for stills.
//
// three.js is vendored in /js/vendor/three-0.170.0 and reached through the
// import map in per4max.html. It is fetched only when the stage is near.

const root = document.querySelector("[data-chair]");
const CAPTURE = new URLSearchParams(location.search).has("capture");
const REDUCED = !CAPTURE && matchMedia("(prefers-reduced-motion: reduce)").matches;
const CHAIR = "a";
const COMPARE = new URLSearchParams(location.search).has("compare");
const MODEL_B = "/models/pickleball-chair-v1.glb.gz";
const SAVE_DATA = Boolean(navigator.connection && navigator.connection.saveData);

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const seg = (t, a, b) => clamp01((t - a) / (b - a));
const lerp = (a, b, t) => a + (b - a) * t;
const inOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const outBack = (x) => 1 + 2.2 * Math.pow(x - 1, 3) + 1.2 * Math.pow(x - 1, 2);
const RAD = Math.PI / 180;

const PARTS = [
  "frame",
  "wheels",
  "rims",
  "casters",
  "foot",
  "seat",
  "guards",
  "back",
  "fifth",
];
// When each part lands, as a share of the scroll. The frame is there from the
// start, so its turn is short and the wheels are soon on their way. The order
// walks once around the chair, front to back, so the camera never swings to and
// fro. After the last part the paint comes up from the floor.
const STEP = 0.098;
const LEN = 0.115;
const PAINT = [0.86, 0.985];
const windowOf = (i) =>
  i ? [0.045 + (i - 1) * STEP, 0.045 + (i - 1) * STEP + LEN] : [0, 0.045];

// The chair ------------------------------------------------------------------
// x is the athlete's left to right, y is up, z is forward. The floor is y = 0
// and the axle is z = 0.
const COURT = {
  camber: 18,
  wheelR: 13,
  seatHalf: 7.5,
  hubX: 12.7,
  casterX: 8.6,
  casterZ: 17,
  seatRear: 17.2,
  seatFront: 19.8,
  backTop: 27.6,
  fifth: true,
  guards: true,
  bumper: null,
  casterR: 1.42,
  footZ: 16.6,
  spokeCover: false,
};
// The other chairs in "Four sports, four chairs". Shapes, not products.
export const VARIANTS = {
  court: {},
  everyday: {
    camber: 2,
    wheelR: 12,
    hubX: 10.1,
    casterX: 7.4,
    casterZ: 14.5,
    casterR: 2,
    seatRear: 17.4,
    seatFront: 19.4,
    backTop: 31.5,
    fifth: false,
    footZ: 20,
    foot: "everyday",
  },
  basketball: { camber: 16, seatRear: 20, seatFront: 21, bumper: "bar", footZ: 18.4 },
  rugby: {
    camber: 17,
    wheelR: 12.5,
    seatRear: 15.6,
    seatFront: 19.6,
    backTop: 26.5,
    bumper: "wings",
    spokeCover: true,
  },
};

const TONE = { frame: 0, dark: 1, rubber: 2, metal: 3, accent: 4 };

function buildChair(THREE, spec) {
  const c = { ...COURT, ...spec };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const X = V(1, 0, 0);
  const pieces = [];

  // A piece is one rigid thing that flies on its own: its solids, its lines,
  // where it waits when the chair is apart, and how it turns on the way in.
  const piece = (
    part,
    {
      at = V(0, 0, 0),
      tilt = 0,
      off = V(0, 0, 0),
      rot = [0, 0, 0],
      spin = 0,
      lag = 0,
    } = {},
  ) => {
    const p = {
      part,
      at,
      tilt,
      off,
      rot,
      spin,
      lag,
      pos: [],
      nor: [],
      tone: [],
      segs: [],
    };
    pieces.push(p);
    return p;
  };
  const addGeo = (p, geo, tone) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    p.pos.push(...g.attributes.position.array);
    p.nor.push(...g.attributes.normal.array);
    for (let i = 0; i < g.attributes.position.count; i++) p.tone.push(tone);
  };
  const line = (p, a, b) => p.segs.push(a.x, a.y, a.z, b.x, b.y, b.z);
  const poly = (p, pts, closed) => {
    for (let i = 0; i + 1 < pts.length; i++) line(p, pts[i], pts[i + 1]);
    if (closed) line(p, pts[pts.length - 1], pts[0]);
  };

  // A path with rounded corners, sampled by length, so tubes bend like tubes.
  const path = (pts, r = 2) => {
    const out = [];
    pts.forEach((pt, i) => {
      if (i === 0 || i === pts.length - 1) return out.push(pt.clone());
      const a = pts[i - 1],
        b = pts[i + 1];
      const da = Math.min(r, pt.distanceTo(a) * 0.48),
        db = Math.min(r, pt.distanceTo(b) * 0.48);
      const s = pt.clone().lerp(a, da / pt.distanceTo(a)),
        e = pt.clone().lerp(b, db / pt.distanceTo(b));
      const q = new THREE.QuadraticBezierCurve3(s, pt, e);
      out.push(...q.getPoints(7));
    });
    return out;
  };
  class Poly extends THREE.Curve {
    constructor(pts) {
      super();
      this.pts = pts;
      this.len = [0];
      for (let i = 1; i < pts.length; i++)
        this.len.push(this.len[i - 1] + pts[i].distanceTo(pts[i - 1]));
      this.total = this.len[this.len.length - 1];
      this.arcLengthDivisions = 160;
    }
    getPoint(t, target = V(0, 0, 0)) {
      const d = clamp01(t) * this.total;
      let i = 1;
      while (i < this.len.length - 1 && this.len[i] < d) i++;
      const k = (d - this.len[i - 1]) / (this.len[i] - this.len[i - 1] || 1);
      return target.copy(this.pts[i - 1]).lerp(this.pts[i], clamp01(k));
    }
  }
  const tube = (p, pts, r, tone, { bend = 2, rings = 6, along = 4 } = {}) => {
    const curve = new Poly(path(pts, bend));
    const n = Math.max(2, Math.round(curve.total / 0.9)),
      m = 12;
    const g = new THREE.TubeGeometry(curve, n, r, m, false);
    const at = g.attributes.position;
    const vert = (i, j) => V().fromBufferAttribute(at, i * (m + 1) + j);
    for (let k = 0; k < along; k++) {
      const j = Math.round((k * m) / along);
      for (let i = 0; i < n; i++) line(p, vert(i, j), vert(i + 1, j));
    }
    const ring = (i) => {
      for (let j = 0; j < m; j++) line(p, vert(i, j), vert(i, j + 1));
    };
    ring(0);
    ring(n);
    const every = Math.max(1, Math.round(n / Math.max(1, curve.total / rings)));
    for (let i = every; i < n; i += every) ring(i);
    addGeo(p, g, tone);
    for (const i of [0, n]) {
      const mid = curve.getPointAt(i / n),
        dir = curve.getTangentAt(i / n).multiplyScalar(i ? 1 : -1);
      for (let j = 0; j < m; j++) {
        const a = vert(i, j),
          b = vert(i, j + 1);
        for (const q of [mid, a, b]) {
          p.pos.push(q.x, q.y, q.z);
          p.nor.push(dir.x, dir.y, dir.z);
          p.tone.push(tone);
        }
      }
    }
  };
  const circle = (axis, r, off = 0, n = 72, mid = V(0, 0, 0)) => {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2,
        u = Math.cos(t) * r,
        w = Math.sin(t) * r;
      pts.push(
        axis === "x"
          ? V(mid.x + off, mid.y + u, mid.z + w)
          : V(mid.x + u, mid.y + off, mid.z + w),
      );
    }
    return pts;
  };
  const cyl = (p, axis, mid, r, h, tone, { n = 24, r2 = r, mark = true } = {}) => {
    const g = new THREE.CylinderGeometry(r2, r, h, n);
    if (axis === "x") g.rotateZ(-Math.PI / 2);
    g.translate(mid.x, mid.y, mid.z);
    addGeo(p, g, tone);
    if (!mark) return;
    poly(p, circle(axis, r, -h / 2, n, mid), true);
    poly(p, circle(axis, r2, h / 2, n, mid), true);
  };
  const torus = (p, R, r, x, tone, { marks = ["out", "l", "r"], squash = 1 } = {}) => {
    const g = new THREE.TorusGeometry(R, r, 10, 80);
    g.rotateY(Math.PI / 2);
    g.scale(squash, 1, 1);
    g.translate(x, 0, 0);
    g.computeVertexNormals();
    addGeo(p, g, tone);
    if (marks.includes("out")) poly(p, circle("x", R + r, x, 96), true);
    if (marks.includes("in")) poly(p, circle("x", R - r, x, 96), true);
    if (marks.includes("l")) poly(p, circle("x", R, x - r * squash, 96), true);
    if (marks.includes("r")) poly(p, circle("x", R, x + r * squash, 96), true);
  };
  const plate = (p, shape, thick, tone, place) => {
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: thick,
      bevelEnabled: false,
      curveSegments: 28,
    });
    place(g);
    addGeo(p, g, tone);
    const e = new THREE.EdgesGeometry(g, 28).attributes.position.array;
    for (const v of e) p.segs.push(v);
  };

  const th = c.camber * RAD;
  const hubY = c.wheelR * Math.cos(th);
  const sh = c.seatHalf - 0.3;
  const railY = (z) => lerp(c.seatRear, c.seatFront, (z + 5) / 17);
  const everyday = c.foot === "everyday";

  // 1. Frame: the axle tube, two rails that splay out to the front casters, and
  // the seat rails that arch down in front of the knees to meet them.
  {
    const p = piece("frame");
    const tubeHalf = c.hubX - 2.1;
    tube(p, [V(-tubeHalf, hubY, 0), V(tubeHalf, hubY, 0)], 0.88, TONE.frame, {
      rings: 5,
    });
    for (const s of [-1, 1]) {
      const barrel = 2.86 + c.casterR * 1.55;
      if (everyday) {
        // An everyday frame: one bent tube from the back of the seat, over the
        // knees and down to the feet, with the caster hung just behind them.
        tube(
          p,
          [
            V(s * sh, c.seatRear, -6),
            V(s * sh, c.seatFront, 12.5),
            V(s * 4.6, 5, c.footZ - 1),
          ],
          0.6,
          TONE.frame,
          { bend: 4.5 },
        );
        tube(
          p,
          [V(s * sh, hubY, 0), V(s * sh, c.seatRear + 0.3, -2)],
          0.55,
          TONE.frame,
        );
        tube(
          p,
          [V(s * sh, hubY, 0.4), V(s * sh, 10.4, 11), V(s * 6.4, 11, 15.6)],
          0.55,
          TONE.frame,
          { bend: 3 },
        );
        cyl(p, "y", V(s * c.casterX, barrel + 0.9, c.casterZ), 0.72, 2.2, TONE.frame);
        tube(
          p,
          [V(s * c.casterX, barrel + 1.2, c.casterZ), V(s * 6.7, 10.6, 13.4)],
          0.5,
          TONE.frame,
        );
        continue;
      }
      tube(
        p,
        [
          V(s * 6.1, hubY - 0.2, 0.5),
          V(s * 7.2, 8.3, 9.6),
          V(s * c.casterX, barrel, c.casterZ),
        ],
        0.68,
        TONE.frame,
        { bend: 5 },
      );
      tube(
        p,
        [
          V(s * sh, railY(-5.4), -5.4),
          V(s * sh, railY(12.2), 12.2),
          V(s * 5.0, 5.0, 18.3),
        ],
        0.62,
        TONE.frame,
        { bend: 3.6 },
      );
      tube(
        p,
        [V(s * 6.6, hubY + 0.3, -0.2), V(s * sh, railY(-2.6) - 0.3, -2.6)],
        0.6,
        TONE.frame,
      );
      cyl(p, "y", V(s * c.casterX, barrel, c.casterZ), 0.86, 2.3, TONE.frame);
    }
    if (!everyday) {
      // The bar across the front ties the legs and the caster housings together,
      // and the footrest clamps on the low tube behind it.
      const y = 2.86 + c.casterR * 1.55;
      tube(
        p,
        [
          V(-c.casterX, y, c.casterZ),
          V(-5.4, 4.9, 18.5),
          V(5.4, 4.9, 18.5),
          V(c.casterX, y, c.casterZ),
        ],
        0.56,
        TONE.frame,
        { bend: 1.6 },
      );
      tube(p, [V(-7.4, 7.7, 11.2), V(7.4, 7.7, 11.2)], 0.48, TONE.frame);
    }
    for (const z of everyday ? [-2, 9] : [-2.6, 8.6]) {
      tube(p, [V(-sh, railY(z) - 0.5, z), V(sh, railY(z) - 0.5, z)], 0.46, TONE.frame);
    }
    if (c.bumper === "bar") {
      // A basketball bumper: one low bar right across the front, at the height
      // the other chair's bar is.
      const y = 10.2,
        z = c.casterZ + 3.4;
      tube(
        p,
        [
          V(-c.casterX, 6.2, c.casterZ),
          V(-10.2, y, z - 1.6),
          V(-6.5, y, z),
          V(6.5, y, z),
          V(10.2, y, z - 1.6),
          V(c.casterX, 6.2, c.casterZ),
        ],
        0.7,
        TONE.accent,
        { bend: 2.6 },
      );
    }
    if (c.bumper === "wings") {
      // A rugby bumper: a rounded front that hooks nothing, and wings that run
      // back to the wheels so no one can hold the chair.
      const pts = (y, k) => [
        V(-15 * k, y, 12.8),
        V(-12.6 * k, y, 17.4),
        V(-7.5, y, 23.4),
        V(7.5, y, 23.4),
        V(12.6 * k, y, 17.4),
        V(15 * k, y, 12.8),
      ];
      tube(p, pts(6.4, 1), 0.72, TONE.accent, { bend: 3 });
      tube(p, pts(10.4, 0.97), 0.72, TONE.accent, { bend: 3 });
      for (const [x, z] of [
        [-12.3, 17.6],
        [-4, 23.4],
        [4, 23.4],
        [12.3, 17.6],
      ]) {
        tube(p, [V(x, 6.4, z), V(x * 0.985, 10.4, z)], 0.5, TONE.accent);
      }
      for (const s of [-1, 1])
        tube(
          p,
          [V(s * c.casterX, 6, c.casterZ), V(s * 8.4, 6.6, 22.8)],
          0.55,
          TONE.frame,
        );
    }
  }

  // 2 and 3. Big wheels and their handrims, tilted together. Built on the axle,
  // then leaned in at the top by the camber.
  for (const s of [-1, 1]) {
    const at = V(s * c.hubX, hubY, 0);
    const axis = V(s * Math.cos(th), Math.sin(th), 0);
    const w = piece("wheels", {
      at,
      tilt: s * th,
      off: axis.clone().multiplyScalar(17),
      spin: s * 2.4,
    });
    const R = c.wheelR;
    torus(w, R - 0.55, 0.55, 0, TONE.rubber);
    torus(w, R - 1.42, 0.42, 0, TONE.dark, { marks: ["in"], squash: 1.25 });
    cyl(w, "x", V(0, 0, 0), 0.62, 3.3, TONE.metal, { n: 20 });
    for (const x of [-1.25, 1.25])
      cyl(w, "x", V(x, 0, 0), 1.45, 0.24, TONE.dark, { n: 28 });
    if (c.spokeCover) {
      cyl(w, "x", V(s * 0.9, 0, 0), R - 1.7, 0.14, TONE.dark, { n: 72 });
      for (const r of [0.42, 0.66]) poly(w, circle("x", R * r, s * 0.99, 72), true);
    } else {
      // 24 spokes, laced from alternate flanges and crossed.
      for (let i = 0; i < 24; i++) {
        const t = (i / 24) * Math.PI * 2,
          side = i % 2 ? 1 : -1,
          lean = (i % 4 < 2 ? 1 : -1) * 0.34;
        line(
          w,
          V(side * 1.25, Math.cos(t + lean) * 1.3, Math.sin(t + lean) * 1.3),
          V(0, Math.cos(t) * (R - 1.8), Math.sin(t) * (R - 1.8)),
        );
      }
    }
    // The quick release pin comes out along the axle, further than the wheel.
    const pin = piece("wheels", {
      at,
      tilt: s * th,
      off: axis.clone().multiplyScalar(21),
      lag: 0.25,
    });
    cyl(pin, "x", V(s * -0.6, 0, 0), 0.25, 5.4, TONE.metal, { n: 12 });
    cyl(pin, "x", V(s * 2.2, 0, 0), 0.52, 0.5, TONE.accent, { n: 18 });

    const h = piece("rims", {
      at,
      tilt: s * th,
      off: axis.clone().multiplyScalar(24.5),
      spin: s * 1.5,
    });
    const HR = R - 1.75,
      hx = s * 1.75;
    torus(h, HR, 0.38, hx, TONE.metal, { marks: ["out", "in"] });
    for (let i = 0; i < 6; i++) {
      const t = ((i + 0.5) / 6) * Math.PI * 2;
      const a = V(hx, Math.cos(t) * HR, Math.sin(t) * HR),
        b = V(s * 0.45, Math.cos(t) * (R - 1.5), Math.sin(t) * (R - 1.5));
      tube(h, [a, b], 0.16, TONE.metal, { along: 2, rings: 99 });
    }
  }

  // A caster: stem, fork and a small hard wheel that trails behind the stem.
  const caster = (p, x, z, r, stemTop) => {
    const trail = r * 0.62;
    cyl(p, "y", V(x, stemTop, z), 0.32, 2.6, TONE.metal, { n: 12 });
    cyl(p, "x", V(x, r, z - trail), r, 0.95, TONE.rubber, { n: 32 });
    cyl(p, "x", V(x, r, z - trail), r * 0.5, 1.06, TONE.accent, { n: 20 });
    const top = r * 2 + 0.5;
    cyl(p, "y", V(x, top + 0.1, z), 0.78, 0.3, TONE.dark, { n: 20 });
    for (const s of [-1, 1]) {
      const f = new THREE.Shape();
      f.moveTo(0.7, 0);
      f.lineTo(-0.7, 0);
      f.lineTo(-trail - 0.45, -(top - r) + 0.1);
      f.absarc(-trail, -(top - r), 0.46, Math.PI * 0.95, Math.PI * 2.1, false);
      f.closePath();
      plate(p, f, 0.16, TONE.dark, (g) => {
        g.rotateY(-Math.PI / 2);
        g.translate(x + s * 0.68 + 0.08, top, z);
      });
    }
  };
  // 4. Front casters.
  for (const s of [-1, 1]) {
    const p = piece("casters", {
      at: V(s * c.casterX, 0, c.casterZ),
      off: V(s * 5, -1, 15),
      rot: [0, s * 1.6, 0],
    });
    caster(p, 0, 0, c.casterR, 2.86 + c.casterR * 1.55);
  }
  // 5. Fifth wheel: one tube from the middle of the axle, back and down.
  if (c.fifth) {
    const p = piece("fifth", { off: V(0, 1, -17) });
    const z = -12.6;
    tube(p, [V(0, hubY - 0.1, -0.7), V(0, 5.3, z + 0.8)], 0.72, TONE.frame, {
      rings: 5,
    });
    cyl(p, "y", V(0, 5.1, z), 0.86, 2.3, TONE.frame);
    caster(p, 0, z, COURT.casterR, 5.1);
  }

  // 6. Seat: a sling, and a firm two inch cushion on it.
  {
    const p = piece("seat", { off: V(0, 17, 4) });
    const slope = Math.atan2(c.seatFront - c.seatRear, 17);
    const slab = (w, d, h, r, y, tone, seams) => {
      const f = new THREE.Shape(),
        a = w / 2,
        b = d / 2;
      f.moveTo(-a + r, -b);
      f.lineTo(a - r, -b);
      f.quadraticCurveTo(a, -b, a, -b + r);
      f.lineTo(a, b - r);
      f.quadraticCurveTo(a, b, a - r, b);
      f.lineTo(-a + r, b);
      f.quadraticCurveTo(-a, b, -a, b - r);
      f.lineTo(-a, -b + r);
      f.quadraticCurveTo(-a, -b, -a + r, -b);
      const bev = Math.min(0.32, h * 0.3);
      const g = new THREE.ExtrudeGeometry(f, {
        depth: h - bev * 2,
        bevelEnabled: true,
        bevelSize: bev,
        bevelThickness: bev,
        bevelSegments: 3,
        curveSegments: 8,
      });
      const place = (q) => q.applyAxisAngle(X, -slope).add(V(0, railY(3.4) + y, 3.4));
      g.rotateX(-Math.PI / 2);
      g.rotateX(-slope);
      g.translate(0, railY(3.4) + y, 3.4);
      addGeo(p, g, tone);
      const pts = f.getPoints(8);
      for (const yy of [0, h - bev * 2]) {
        poly(
          p,
          pts.map((q) => place(V(q.x * (1 + bev / a), yy, -q.y * (1 + bev / b)))),
          true,
        );
      }
      for (let i = 1; i <= seams; i++) {
        const z = lerp(-b, b, i / (seams + 1));
        line(p, place(V(-a + 0.4, h - bev, z)), place(V(a - 0.4, h - bev, z)));
      }
    };
    slab(c.seatHalf * 2 - 0.5, 15.4, 0.34, 0.5, 0.55, TONE.dark, 0);
    slab(c.seatHalf * 2 - 0.7, 15.8, 2, 1.3, 1.25, TONE.dark, 3);
  }

  // 7. Backrest: two posts, a low sling with straps behind, and a bar that
  // keeps the posts apart.
  {
    const p = piece("back", { off: V(0, 15, -10), rot: [-0.25, 0, 0] });
    const y0 = c.seatRear + 0.4,
      y1 = c.backTop,
      lean = 0.06;
    const zAt = (y) => -5.2 - (y - y0) * lean;
    for (const s of [-1, 1]) {
      tube(p, [V(s * sh, y0, zAt(y0)), V(s * sh, y1, zAt(y1))], 0.56, TONE.frame, {
        rings: 5,
      });
      tube(
        p,
        [V(s * sh, y0 + 4.6, zAt(y0 + 4.6)), V(s * sh, y0 + 4.6, zAt(y0) - 2.2)],
        0.4,
        TONE.frame,
      );
    }
    tube(
      p,
      [V(-sh, y0 + 4.6, zAt(y0) - 2.2), V(sh, y0 + 4.6, zAt(y0) - 2.2)],
      0.46,
      TONE.frame,
    );
    const lo = y0 + 2.2,
      hi = y1 + 0.5,
      nx = 14,
      ny = 6,
      sag = 1.5;
    const at = (u, v, d) => {
      const y = lerp(lo, hi, v),
        x = lerp(-sh - 0.1, sh + 0.1, u);
      return V(x, y, zAt(y) - Math.sin(u * Math.PI) * sag * (1 - v * 0.25) + d);
    };
    for (const d of [0.55, -0.55]) {
      const pos = [];
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < ny; j++) {
          const q = [
            at(i / nx, j / ny, d),
            at((i + 1) / nx, j / ny, d),
            at((i + 1) / nx, (j + 1) / ny, d),
            at(i / nx, (j + 1) / ny, d),
          ];
          for (const k of [0, 1, 2, 0, 2, 3]) pos.push(q[k].x, q[k].y, q[k].z);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      addGeo(p, g, TONE.dark);
      for (const v of d > 0 ? [0, 0.72, 1] : [0, 0.25, 0.5, 0.75, 1]) {
        for (let i = 0; i < nx; i++) line(p, at(i / nx, v, d), at((i + 1) / nx, v, d));
      }
    }
    const lid = [];
    for (let i = 0; i < nx; i++)
      for (const v of [0, 1]) {
        const a = at(i / nx, v, 0.55),
          b = at((i + 1) / nx, v, 0.55),
          d = at((i + 1) / nx, v, -0.55),
          e = at(i / nx, v, -0.55);
        for (const q of [a, b, d, a, d, e]) lid.push(q.x, q.y, q.z);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(lid, 3));
    g.computeVertexNormals();
    addGeo(p, g, TONE.dark);
  }

  // 8. Footrest: a basket under the knees, on two posts that slide to fit.
  {
    const p = piece("foot", { off: V(0, -2.4, 13), rot: [0.2, 0, 0] });
    if (everyday) {
      tube(p, [V(-4.6, 4.8, c.footZ - 1), V(4.6, 4.8, c.footZ - 1)], 0.55, TONE.frame);
      const f = new THREE.Shape();
      f.moveTo(-4.4, 0);
      f.lineTo(4.4, 0);
      f.lineTo(4.4, 4.6);
      f.lineTo(-4.4, 4.6);
      f.closePath();
      plate(p, f, 0.3, TONE.dark, (q) => {
        q.rotateX(Math.PI / 2);
        q.translate(0, 5.3, c.footZ - 1.8);
      });
    } else {
      const y = 2.75,
        z = COURT.footZ,
        back = 11.2,
        x = 4.6;
      tube(
        p,
        [
          V(-x, 9.2, back),
          V(-x, y, back),
          V(-x + 0.1, y, z),
          V(x - 0.1, y, z),
          V(x, y, back),
          V(x, 9.2, back),
        ],
        0.48,
        TONE.frame,
        { bend: 1.7, rings: 7 },
      );
      tube(p, [V(-x, y, back + 1.9), V(x, y, back + 1.9)], 0.4, TONE.frame);
      for (const s of [-1, 1])
        cyl(p, "y", V(s * x, 7.7, back), 0.74, 1.9, TONE.metal, { n: 18 });
    }
  }

  // 9. Side guards: plates between the hips and the tires.
  if (c.guards) {
    for (const s of [-1, 1]) {
      const p = piece("guards", { off: V(s * 9, 13, 0), rot: [0, 0, s * -0.35] });
      const R = everyday ? c.wheelR - 0.9 : c.wheelR - 0.1;
      const f = new THREE.Shape(),
        a0 = 37 * RAD,
        a1 = 128 * RAD,
        // The bottom edge follows the seat rail.
        base = (z) => railY(z) - (everyday ? -0.7 : 0.45);
      f.moveTo(Math.cos(a1) * R + 1.4, base(Math.cos(a1) * R));
      f.lineTo(Math.cos(a0) * R - 1, base(Math.cos(a0) * R));
      for (let i = 0; i <= 18; i++) {
        const t = lerp(a0 + 0.12, a1 - 0.08, i / 18);
        f.lineTo(
          Math.cos(t) * R,
          Math.max(base(Math.cos(t) * R) + 0.6, hubY + Math.sin(t) * R * 0.98),
        );
      }
      f.closePath();
      plate(p, f, 0.16, TONE.dark, (g) => {
        g.rotateY(-Math.PI / 2);
        g.translate(s * (c.seatHalf + 0.42) + 0.08, 0, 0);
      });
    }
  }
  return { pieces, spec: c, hubY, th };
}

// The stage --------------------------------------------------------------------
async function start() {
  const THREE = await import("three");

  const canvas = root.querySelector("canvas");
  const view = root.querySelector("[data-chair-view]");
  const track = root;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
    preserveDrawingBuffer: CAPTURE,
  });
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(24, 1, 10, 900);

  const res = new THREE.Vector2(1, 1);
  const vec = (hex) => {
    const k = new THREE.Color().setStyle(hex, THREE.NoColorSpace);
    return new THREE.Vector3(k.r, k.g, k.b);
  };
  const shared = {
    uRes: { value: res },
    uPx: { value: 1 },
    uSolid: { value: 0 },
    uPaint: { value: -1 },
    uScan: { value: 1 },
    uTone: {
      value: [
        vec("#ff5c39"),
        vec("#4a433c"),
        vec("#2a2622"),
        vec("#d9d3c7"),
        vec("#ff765b"),
      ],
    },
  };

  // How painted a point at height vY is, and the bright wet edge of the paint.
  const PAINTED = /* glsl */ `
          float painted = smoothstep(0.0, 4.5, uPaint - vY);
          float wet = exp(-pow((uPaint - vY - 0.8) / 0.9, 2.0)) * step(-0.99, uPaint) * step(uPaint, 35.99);`;
  const fillMat = () =>
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1.4,
      polygonOffsetUnits: 2,
      uniforms: { ...shared, uGlow: { value: 0 }, uDim: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute float tone;
        varying vec3 vN, vP; varying float vTone, vY;
        void main(){
          vTone = tone; vN = normalMatrix * normal;
          vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y;
          vec4 p = viewMatrix * w; vP = p.xyz; gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTone[5]; uniform float uPaint, uGlow, uDim, uScan;
        varying vec3 vN, vP; varying float vTone, vY;
        void main(){
          if (vY > uScan) discard;
          vec3 n = normalize(vN), v = normalize(-vP);
          if (dot(n, v) < 0.0) n = -n;
          float f = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.4);
          vec3 hot = vec3(1.0, 0.36, 0.22);
          vec3 base = mix(uTone[0], uTone[1], step(0.5, vTone));
          base = mix(base, uTone[2], step(1.5, vTone));
          base = mix(base, uTone[3], step(2.5, vTone));
          base = mix(base, uTone[4], step(3.5, vTone));
          vec3 holo = vec3(0.082, 0.074, 0.067) + hot * f * 0.3;
          vec3 l1 = normalize(vec3(-0.45, 0.8, 0.5)), l2 = normalize(vec3(0.8, 0.15, 0.35));
          float d = 0.2 + 0.85 * max(dot(n, l1), 0.0) + 0.26 * max(dot(n, l2), 0.0);
          float s = pow(max(dot(reflect(-l1, n), v), 0.0), 26.0);
          float metal = step(2.5, vTone) + step(vTone, 0.5);
          vec3 lit = base * d + vec3(1.0, 0.94, 0.86) * s * (0.16 + 0.42 * metal) + hot * f * mix(0.1, 0.2, metal);
          ${PAINTED}
          vec3 c = mix(holo, lit, painted) + hot * wet * 0.5;
          c += hot * uGlow * (0.1 + f * 0.75);
          float edge = 1.0 - smoothstep(0.0, 1.6, uScan - vY);
          c += hot * edge * step(vY, uScan) * step(uScan, 80.0);
          gl_FragColor = vec4(mix(vec3(0.075, 0.068, 0.062), c, uDim), 1.0);
        }`,
    });

  // Constant width lines with a soft halo, so the glow needs no extra pass.
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3),
  );
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const LINE_V = /* glsl */ `
    attribute vec3 aA, aB; uniform vec2 uRes; uniform float uPx, uW;
    varying float vV, vY, vL;
    #ifdef LEAD
      uniform vec3 uA, uB;
    #endif
    void main(){
      vec3 a = aA, b = aB;
      #ifdef LEAD
        a = mix(uA, uB, aA.x); b = mix(uA, uB, aB.x);
        vec4 wa = vec4(a, 1.0), wb = vec4(b, 1.0);
      #else
        vec4 wa = modelMatrix * vec4(a, 1.0), wb = modelMatrix * vec4(b, 1.0);
      #endif
      vec4 ca = projectionMatrix * viewMatrix * wa, cb = projectionMatrix * viewMatrix * wb;
      vec2 sa = ca.xy / ca.w * uRes, sb = cb.xy / cb.w * uRes;
      vec2 dir = sb - sa; float len = max(length(dir), 1e-4); dir /= len;
      vec4 c = mix(ca, cb, position.x);
      float w = uW * uPx * 4.0;
      vec2 off = vec2(-dir.y, dir.x) * position.y * w + dir * (position.x * 2.0 - 1.0) * uPx * 0.4;
      c.xy += off / uRes * c.w;
      c.z -= 0.00035 * c.w;
      vV = position.y; vY = mix(wa.y, wb.y, position.x); vL = position.x;
      gl_Position = c;
    }`;
  const LINE_F = /* glsl */ `
    uniform vec3 uCol; uniform float uA0, uScan, uHalo, uPaint, uKeep;
    varying float vV, vY, vL;
    void main(){
      if (vY > uScan) discard;
      float d = abs(vV);
      float core = 1.0 - smoothstep(0.16, 0.34, d);
      float halo = pow(1.0 - d, 3.0) * uHalo;
      float hot = (1.0 - smoothstep(0.0, 2.2, uScan - vY)) * step(uScan, 80.0);
      gl_FragColor = vec4(uCol * (1.0 + hot), 1.0) * (core + halo) * (uA0 * mix(1.0, uKeep, smoothstep(0.0, 4.5, uPaint - vY)) + hot * 0.6);
    }`;
  const lineMat = (hidden, defines = {}) =>
    new THREE.ShaderMaterial({
      defines,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      depthFunc: hidden ? THREE.GreaterDepth : THREE.LessEqualDepth,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      uniforms: {
        ...shared,
        uW: { value: 1 },
        uCol: { value: vec("#ff5c39") },
        uA0: { value: 0.5 },
        uHalo: { value: 0.2 },
        uKeep: { value: 1 }, // how much of a line stays once it is painted
        uA: { value: new THREE.Vector3() },
        uB: { value: new THREE.Vector3() },
      },
      vertexShader: LINE_V,
      fragmentShader: LINE_F,
    });
  const lineMesh = (segs, mat) => {
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute("position", quad.attributes.position);
    const b = new THREE.InstancedInterleavedBuffer(new Float32Array(segs), 6, 1);
    g.setAttribute("aA", new THREE.InterleavedBufferAttribute(b, 3, 0));
    g.setAttribute("aB", new THREE.InterleavedBufferAttribute(b, 3, 3));
    g.instanceCount = segs.length / 6;
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false;
    return m;
  };

  // The floor: drafting paper that fades out, a ring of tick marks around the
  // chair, and light where the two big wheels touch.
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(320, 320),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        ...shared,
        uTouch: { value: new THREE.Vector4(16.7, 0, 0, 0) },
        uTurn: { value: 0 },
        uIn: { value: 1 },
        uGrid: { value: 1 },
      },
      vertexShader: `varying vec2 vP; void main(){ vP = position.xy * vec2(1.0, -1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec4 uTouch; uniform float uTurn, uIn, uGrid; varying vec2 vP;
        float grid(vec2 p, float s, float w){ vec2 q = p / s, d = fwidth(q); vec2 g = abs(fract(q - 0.5) - 0.5) / max(d, 1e-4); return 1.0 - smoothstep(w - 0.5, w + 0.5, min(g.x, g.y)); }
        void main(){
          float r = length(vP), aa = fwidth(r);
          float fade = exp(-pow(r / 62.0, 2.0) * 1.3);
          float a = (grid(vP, 3.0, 0.45) * 0.075 + grid(vP, 12.0, 0.6) * 0.2) * uGrid;
          float t = atan(vP.y, vP.x) + uTurn;
          float ring = 1.0 - smoothstep(0.0, aa * 1.3, abs(r - 31.0));
          float deg = abs(fract(t / 6.2831853 * 72.0) - 0.5) * 2.0;
          float big = step(0.5, 1.0 - step(0.5, mod(floor(t / 6.2831853 * 72.0 + 0.5), 6.0)));
          float tick = smoothstep(0.9, 0.96, deg) * step(31.0, r) * step(r, mix(32.4, 34.2, big));
          float arc = (1.0 - smoothstep(0.0, aa * 1.6, abs(r - 36.0))) * step(0.55, fract((t - uTurn * 2.4) / 6.2831853 * 3.0));
          a = a * fade + (ring * 0.42 + tick * 0.55 + arc * 0.34) * uGrid;
          float touch = 0.0;
          for (int i = 0; i < 2; i++) { vec2 q = vP - vec2(i == 0 ? uTouch.x : -uTouch.x, 0.0); touch += exp(-dot(q * vec2(1.0, 0.42), q * vec2(1.0, 0.42)) * 0.12) * uTouch.w; }
          float pool = exp(-pow(r / 26.0, 2.0)) * 0.1;
          vec3 c = mix(vec3(0.98, 0.9, 0.82), vec3(1.0, 0.36, 0.22), 0.78);
          gl_FragColor = vec4(c, (a + touch * 0.5 + pool) * uIn);
        }`,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.renderOrder = -2;
  scene.add(floor);

  const LOOK = {
    frame: ["#ff5c39", 0.62],
    wheels: ["#efe4d6", 0.4],
    rims: ["#ff8a6f", 0.62],
    casters: ["#ff765b", 0.5],
    fifth: ["#ff5c39", 0.62],
    seat: ["#efe4d6", 0.44],
    back: ["#efe4d6", 0.44],
    foot: ["#ff5c39", 0.62],
    guards: ["#efe4d6", 0.46],
  };
  const leadSegs = [];
  for (let i = 0; i < 17; i++) leadSegs.push(i / 17, 0, 0, (i + 0.52) / 17, 0, 0);
  const Z = new THREE.Vector3(0, 0, 1);

  // One chair on the stage. `body(p, i)` gives a piece's solid, its lines and
  // the center of its box, all in the piece's own frame.
  function mount(chair, body) {
    const root3 = new THREE.Group();
    scene.add(root3);
    const groups = chair.pieces.map((p, i) => {
      const outer = new THREE.Group(),
        tilt = new THREE.Group(),
        spin = new THREE.Group();
      outer.add(tilt);
      tilt.add(spin);
      const { fill, segs, mid } = body(p, i);
      const [col, alpha] = LOOK[p.part];
      const vis = lineMesh(segs, lineMat(false)),
        hid = lineMesh(segs, lineMat(true));
      for (const m of [vis, hid]) m.material.uniforms.uCol.value = vec(col);
      vis.renderOrder = 2;
      hid.renderOrder = 1;
      const lead = lineMesh(leadSegs, lineMat(false, { LEAD: 1 }));
      lead.renderOrder = 3;
      spin.add(fill, vis, hid);
      root3.add(outer, lead);
      const looks = [];
      fill.traverse(
        (m) => m.isMesh && looks.push(m.material.uniforms || m.userData.look),
      );
      return {
        p,
        outer,
        tilt,
        spin,
        looks,
        vis,
        hid,
        lead,
        alpha,
        mid,
        // Where the middle of the piece ends up once it is home.
        home: mid.clone().applyAxisAngle(Z, p.tilt).add(p.at),
        i: PARTS.indexOf(p.part),
        pulse: 0,
      };
    });
    return { chair, root3, groups };
  }

  // Chair A, from the shapes in this file.
  function drawn(name) {
    return mount(buildChair(THREE, VARIANTS[name] || {}), (p) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(p.pos, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(p.nor, 3));
      g.setAttribute("tone", new THREE.Float32BufferAttribute(p.tone, 1));
      g.computeBoundingBox();
      return {
        fill: new THREE.Mesh(g, fillMat()),
        segs: p.segs,
        mid: g.boundingBox.getCenter(new THREE.Vector3()),
      };
    });
  }

  // Chair B, from Blender. The file is the finished chair, in meters, with one
  // object per piece and a "<piece>__lines" object beside it. A's list of
  // pieces says where each one belongs and how it flies in.
  const NAMES_B =
    "frame wheel_r pin_r rim_r wheel_l pin_l rim_l caster_r caster_l fifth seat back foot guard_r guard_l".split(
      " ",
    );
  async function modeled() {
    const { GLTFLoader, MeshoptDecoder } =
      await import("/js/vendor/three-0.170.0/gltf-loader.min.js");
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    // Sent gzipped, because the host does not compress this kind of file. A
    // server that already unpacked it hands over the plain one.
    const sent = await fetch(MODEL_B);
    if (!sent.ok) throw new Error(`${MODEL_B}: ${sent.status}`);
    let data = await sent.arrayBuffer();
    if (new Uint8Array(data, 0, 2)[0] === 0x1f)
      data = await new Response(
        new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip")),
      ).arrayBuffer();
    const file = (await loader.parseAsync(data, "")).scene;
    file.updateMatrixWorld(true);
    scene.environment ||= studio();
    renderer.toneMapping = THREE.NeutralToneMapping;
    const v = new THREE.Vector3(),
      toInches = new THREE.Matrix4().makeScale(39.3701, 39.3701, 39.3701);
    const set = mount(buildChair(THREE, {}), (p, i) => {
      // The file's own place for the piece, undone, leaves its own frame.
      const home = new THREE.Matrix4()
        .makeRotationZ(p.tilt)
        .setPosition(p.at)
        .invert()
        .multiply(toInches);
      const flat = (node) => {
        // Sizes are packed small in the file; open them up to plain numbers.
        const m = home.clone().multiply(node.matrixWorld),
          src = node.geometry.attributes.position,
          out = new Float32Array(src.count * 3);
        for (let k = 0; k < src.count; k++)
          v.fromBufferAttribute(src, k)
            .applyMatrix4(m)
            .toArray(out, k * 3);
        return [out, m];
      };
      const fill = new THREE.Group(),
        box = new THREE.Box3(),
        segs = [];
      const each = (name, fn) =>
        file.getObjectByName(name).traverse((n) => n.geometry && fn(n));
      each(NAMES_B[i], (n) => {
        const [pos, m] = flat(n),
          g = n.geometry.clone(),
          turn = new THREE.Matrix3().getNormalMatrix(m),
          src = n.geometry.attributes.normal,
          nor = new Float32Array(src.count * 3);
        for (let k = 0; k < src.count; k++)
          v.fromBufferAttribute(src, k)
            .applyMatrix3(turn)
            .normalize()
            .toArray(nor, k * 3);
        g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
        g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
        g.computeBoundingBox();
        g.computeBoundingSphere();
        box.union(g.boundingBox);
        const mesh = new THREE.Mesh(g, n.material.clone());
        mesh.userData.look = blueprint(mesh.material);
        fill.add(mesh);
      });
      each(`${NAMES_B[i]}__lines`, (n) => {
        const [pos] = flat(n),
          ix = n.geometry.index;
        const count = ix ? ix.count : pos.length / 3;
        for (let k = 0; k < count; k++) {
          const at = (ix ? ix.getX(k) : k) * 3;
          segs.push(pos[at], pos[at + 1], pos[at + 2]);
        }
      });
      return { fill, segs, mid: box.getCenter(new THREE.Vector3()) };
    });
    set.real = true;
    return set;
  }

  // Real paint, metal and cloth need something to reflect: a dark studio with
  // a big soft light overhead, a warm one behind and a cool strip to the side.
  function studio() {
    const room = new THREE.Scene(),
      box = new THREE.BoxGeometry(1, 1, 1);
    const put = (hex, power, at, size) => {
      const m = new THREE.Mesh(
        box,
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(hex).multiplyScalar(power),
          side: THREE.DoubleSide,
        }),
      );
      m.position.set(...at);
      m.scale.set(...size);
      room.add(m);
    };
    put("#5c5a59", 1.7, [0, 0, 0], [40, 24, 40]);
    put("#171513", 1, [0, -9, 0], [38, 1, 38]);
    put("#ffffff", 8.5, [-4, 11, 5], [13, 0.4, 8]);
    put("#ffffff", 7, [-17, 3, 6], [0.4, 11, 7]);
    put("#ffffff", 5, [5, 3, 18], [9, 8, 0.4]);
    put("#efe4d6", 6, [16, 4, 9], [0.4, 12, 2.4]);
    put("#ff5c39", 9, [9, 5, -17], [12, 7, 0.4]);
    put("#ffffff", 9, [-9, 8, -17], [9, 5, 0.4]);
    const maker = new THREE.PMREMGenerator(renderer),
      map = maker.fromScene(room, 0.03).texture;
    maker.dispose();
    return map;
  }

  // A B material draws like A's while the chair is apart, and turns into the
  // real thing below the same paint line.
  function blueprint(mat) {
    const own = { uGlow: { value: 0 }, uDim: { value: 1 } };
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = 1.4;
    mat.polygonOffsetUnits = 2;
    mat.envMapIntensity = 1.15;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, shared, own);
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying float vUp;")
        .replace(
          "#include <project_vertex>",
          "#include <project_vertex>\nvUp = (modelMatrix * vec4(transformed, 1.0)).y;",
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying float vUp; uniform float uPaint, uScan, uGlow, uDim;",
        )
        .replace("#include <clipping_planes_fragment>", "if (vUp > uScan) discard;")
        .replace(
          "#include <dithering_fragment>",
          /* glsl */ `
          float f = pow(1.0 - clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0), 2.4);
          vec3 hot = vec3(1.0, 0.36, 0.22);
          float vY = vUp;
          ${PAINTED}
          vec3 c = mix(vec3(0.082, 0.074, 0.067) + hot * f * 0.3, gl_FragColor.rgb, painted) + hot * wet * 0.5;
          c += hot * uGlow * (0.1 + f * 0.75);
          c += hot * (1.0 - smoothstep(0.0, 1.6, uScan - vUp)) * step(uScan, 80.0);
          gl_FragColor = vec4(mix(vec3(0.075, 0.068, 0.062), c, uDim), 1.0);`,
        );
    };
    return own;
  }

  // Which chairs are on stage: one, or both side by side.
  const sets = {};
  let mode = CHAIR,
    showing = [];
  function show(next) {
    mode = next;
    showing = (mode === "both" ? ["a", "b"] : [mode])
      .map((k) => sets[k])
      .filter(Boolean);
    if (!showing.length) showing = Object.values(sets).slice(0, 1);
    for (const k in sets) sets[k].root3.visible = showing.includes(sets[k]);
  }

  // The camber callout: a plumb line, the wheel's own lean, and the arc between.
  const camber = (() => {
    const c = { ...COURT },
      th = c.camber * RAD,
      x = c.hubX + c.wheelR * Math.sin(th),
      segs = [];
    const z = 0,
      put = (ax, ay, bx, by) => segs.push(ax, ay, z, bx, by, z);
    for (let i = 0; i < 12; i++) put(x, i * 2.2, x, i * 2.2 + 1.2);
    put(x, 0, x - Math.sin(th) * 25.4, Math.cos(th) * 25.4);
    for (let i = 0; i < 12; i++) {
      const t0 = (i / 12) * th,
        t1 = ((i + 1) / 12) * th;
      put(
        x - Math.sin(t0) * 21,
        Math.cos(t0) * 21,
        x - Math.sin(t1) * 21,
        Math.cos(t1) * 21,
      );
    }
    for (const s of [-1, 1]) put(s * x, -0.01, s * x, 1.6);
    put(-x, 0.4, x, 0.4);
    const m = lineMesh(segs, lineMat(false));
    m.material.depthTest = false;
    m.material.uniforms.uCol.value = vec("#f9f7f2");
    m.renderOrder = 4;
    scene.add(m);
    return {
      m,
      at: new THREE.Vector3(x - Math.sin(th / 2) * 24, Math.cos(th / 2) * 24, z),
    };
  })();

  // Where the eye goes for each part: turn, height, closeness (inches across
  // the frame) and how far to lean toward the part.
  const VIEWS = {
    all: [36, 15, 62, 0],
    frame: [38, 18, 56, 0],
    wheels: [7, 7, 53, 0],
    rims: [58, 9, 50, 0.1],
    casters: [30, 10, 33, 0.5],
    fifth: [143, 14, 47, 0.3],
    seat: [32, 27, 42, 0.25],
    back: [146, 17, 42, 0.3],
    foot: [20, 32, 36, 0.5],
    guards: [74, 14, 42, 0.2],
  };
  const PIN = {
    frame: ["frame", new THREE.Vector3(6, 12, 15.7)],
    wheels: ["wheels", new THREE.Vector3(0, 2, 12), -1],
    rims: ["rims", new THREE.Vector3(1.9, 8.6, -7.2), 1],
    casters: ["casters", new THREE.Vector3(0, 1.7, -0.4), 1],
    fifth: ["fifth", new THREE.Vector3(0, 1.5, -13.4)],
    seat: ["seat", new THREE.Vector3(1, 22.4, 8)],
    back: ["back", new THREE.Vector3(-3.4, 27.4, -6.2)],
    foot: ["foot", new THREE.Vector3(-1.5, 2.75, 16.6)],
    guards: ["guards", new THREE.Vector3(8, 22.6, 6), 1],
  };
  const CENTER = new THREE.Vector3(0, 12.4, 1.5);

  const list = [...root.querySelectorAll("[data-part]")];
  const pins = new Map(
    [...root.querySelectorAll("[data-pin]")].map((el) => [el.dataset.pin, el]),
  );
  const range = root.querySelector("[data-chair-range]");
  const toggle = root.querySelector("[data-chair-toggle]");
  const resetBtn = root.querySelector("[data-chair-reset]");
  const angle = root.querySelector("[data-chair-angle]");
  const leader = root.querySelector("[data-chair-leader] path");

  const state = {
    a: REDUCED ? 1 : 0,
    target: REDUCED ? 1 : 0,
    held: REDUCED, // true while the button or the slider is in charge, not the scroll
    picked: null, // a part the visitor chose; the scroll's own part otherwise
    active: null,
    yaw: 36,
    pitch: 15,
    size: 98,
    lookY: 0,
    dragYaw: 0,
    dragPitch: 0,
    vYaw: 0,
    look: CENTER.clone(),
    scan: REDUCED || CAPTURE ? 999 : 0,
    last: 0,
    quiet: 0,
    on: false,
    seen: false,
  };
  const smoothAngle = (from, to, k) =>
    from + (((((to - from) % 360) + 540) % 360) - 180) * k;

  function scrollProgress() {
    const r = track.getBoundingClientRect(),
      room = r.height - view.offsetHeight;
    if (room < 40) return 1;
    const top = parseFloat(getComputedStyle(view).top) || 0;
    // The chair is whole a little before the scroll lets go, so there is time to
    // look at it finished.
    return clamp01((top - r.top) / room / 0.88);
  }
  function partAt(a) {
    if (a < 0.012 || a > PAINT[0] + 0.02) return null;
    let i = PARTS.length - 1;
    while (i && a < windowOf(i)[0] + LEN * 0.12) i--;
    return PARTS[i];
  }

  function pose(a) {
    let touch = 0;
    const tmp = new THREE.Vector3();
    for (const g of showing.flatMap((set) => set.groups)) {
      const [s, e] = windowOf(g.i);
      const w = g.i === 0 ? 1 : seg(a, s + (e - s) * g.p.lag * 0.6, e);
      const k = g.i === 0 ? 1 : inOut(w),
        out = 1 - (w >= 1 ? 1 : lerp(k, outBack(clamp01(w)), 0.18));
      g.outer.position.copy(g.p.at).addScaledVector(g.p.off, out);
      g.outer.rotation.set(
        g.p.rot[0] * (1 - k),
        g.p.rot[1] * (1 - k),
        g.p.rot[2] * (1 - k),
      );
      g.tilt.rotation.z = g.p.tilt;
      g.spin.rotation.x = g.p.spin * (1 - k);
      if (g.p.part === "wheels") touch = Math.max(touch, k);
      // The dashed line home, as an exploded drawing has.
      const on = g.i > 0 && w < 0.985;
      g.lead.visible = on;
      if (on) {
        g.outer.updateMatrixWorld(true);
        tmp.copy(g.mid);
        g.spin.localToWorld(tmp);
        g.lead.material.uniforms.uA.value.copy(tmp);
        g.lead.material.uniforms.uB.value.copy(g.home);
        g.lead.material.uniforms.uA0.value = 0.42 * (1 - k * 0.8);
        g.lead.material.uniforms.uHalo.value = 0.08;
      }
    }
    // The paint line climbs from under the floor to over the backrest.
    shared.uSolid.value = seg(a, ...PAINT);
    shared.uPaint.value = lerp(-1, 36, shared.uSolid.value);
    floor.material.uniforms.uTouch.value.w = touch * (0.35 + 0.65 * seg(a, 0.85, 1));
    const { chair } = showing[0];
    floor.material.uniforms.uTouch.value.x =
      chair.spec.hubX + chair.spec.wheelR * Math.sin(chair.th);
    floor.material.uniforms.uTurn.value = a * 1.1;
  }

  function shade(dt) {
    const act = state.active,
      solid = shared.uSolid.value;
    const ease = (rate) => (dt && !REDUCED ? 1 - Math.exp(-dt * rate) : 1);
    for (const { groups, real } of showing)
      for (const g of groups) {
        const mine = act === g.p.part;
        const land =
          g.i > 0 ? Math.exp(-Math.pow((state.a - windowOf(g.i)[1]) / 0.018, 2)) : 0;
        const want = Math.max(mine ? 0.55 : 0, land);
        g.pulse = lerp(g.pulse, want, ease(9));
        const dim = act && !mine ? lerp(0.74, 0.8, solid) : 1;
        g.dim = lerp(g.dim ?? 1, dim, ease(6));
        for (const u of g.looks) {
          u.uGlow.value = g.pulse * (real ? lerp(0.5, 0.3, solid) : 0.5);
          u.uDim.value = lerp(1, g.dim, 0.75);
        }
        const v = g.vis.material.uniforms,
          h = g.hid.material.uniforms;
        v.uA0.value = g.alpha * g.dim * (1 + g.pulse * 0.9);
        // Once it is solid, B has edges of its own, so its drawn ones go.
        v.uKeep.value = real ? 0.06 + g.pulse * 0.2 : g.p.part === "wheels" ? 1.1 : 0.5;
        v.uW.value = 1.12 + g.pulse * 0.45;
        v.uHalo.value = lerp(0.24, 0.08, solid) + g.pulse * 0.32;
        h.uA0.value = g.alpha * 0.17 * g.dim;
        h.uKeep.value = 0.08;
        h.uHalo.value = 0;
      }
    const cam =
      act === "wheels" ? seg(state.a, windowOf(1)[0] + LEN * 0.7, windowOf(1)[1]) : 0;
    camber.v = lerp(camber.v || 0, cam, ease(7));
    camber.m.visible = camber.v > 0.01;
    camber.m.material.uniforms.uA0.value = camber.v * 0.8;
  }

  const tmpV = new THREE.Vector3();
  function pinWorld(name, target) {
    const [part, local, side] = PIN[name];
    const { groups } = showing[0];
    const g = side
      ? groups
          .filter((q) => q.p.part === part)
          .find((q) => (q.p.at.x || q.mid.x) * side > 0)
      : groups.find((q) => q.p.part === part);
    if (!g) return target.copy(CENTER);
    target.copy(local);
    return g.p.tilt ? g.tilt.localToWorld(target) : g.outer.localToWorld(target);
  }

  function aim(dt) {
    const act = state.active,
      v = VIEWS[act] || VIEWS.all;
    const k = dt && !REDUCED ? 1 - Math.exp(-dt * 3.4) : 1;
    // Taken apart, the chair needs more room; each part closes the gap.
    const apart = Math.pow(1 - seg(state.a, 0.03, PAINT[0]), 0.7);
    // A phone is narrow and has nothing beside the chair, so it comes closer.
    const near = camera.aspect < 1 ? 0.82 : 1;
    const whole = act ? lerp(58, v[2], 0.5) : v[2];
    const size = state.picked ? v[2] + apart * 30 : lerp(whole * near, 98, apart);
    const sway =
      REDUCED || CAPTURE
        ? 0
        : Math.sin(performance.now() / 3400) * 5 * (state.picked ? 0.4 : 1);
    state.yaw = smoothAngle(state.yaw, v[0] + sway, k);
    state.pitch = lerp(state.pitch, v[1], k);
    state.size = lerp(state.size, size, k);
    pinWorld(act || "frame", tmpV);
    const lean = act ? v[3] * (state.picked ? 1 : 0.4) : 0;
    const want = CENTER.clone().lerp(tmpV, lean);
    want.y += apart * 7;
    state.look.lerp(want, k);

    const aspect = camera.aspect,
      tan = Math.tan((camera.fov * RAD) / 2);
    const across = Math.min(aspect, panes.length > 1 ? 1.08 : 1.28);
    const dist = state.size / (2 * tan * across);
    const yaw = (state.yaw + state.dragYaw) * RAD,
      pitch = Math.max(-3, Math.min(74, state.pitch + state.dragPitch)) * RAD;
    camera.position.set(
      state.look.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      Math.max(1.2, state.look.y + Math.sin(pitch) * dist),
      state.look.z + Math.cos(yaw) * Math.cos(pitch) * dist,
    );
    camera.lookAt(state.look);
    camera.updateMatrixWorld();
  }

  let W = 1,
    H = 1;
  function place(el, world) {
    tmpV.copy(world).project(camera);
    const x = (tmpV.x * 0.5 + 0.5) * W,
      y = (-tmpV.y * 0.5 + 0.5) * H;
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    return [x, y];
  }
  const at = new THREE.Vector3();
  function overlay() {
    if (!pins.size || panes.length > 1) return;
    let tip = null;
    for (const [name, el] of pins) {
      const xy = place(el, pinWorld(name, at));
      if (name === state.active) tip = xy;
    }
    if (angle) {
      angle.style.opacity = camber.v || 0;
      place(angle, camber.at);
    }
    if (!leader) return;
    const li = list.find((el) => el.dataset.part === state.active);
    if (!tip || !li || matchMedia("(max-width: 960px)").matches)
      return leader.setAttribute("d", "");
    const box = canvas.getBoundingClientRect(),
      b = li.querySelector("button").getBoundingClientRect();
    const x0 = b.right - box.left + 6,
      y0 = b.top + b.height / 2 - box.top;
    // Level until it is past the panel, so it never crosses the words.
    const elbow = Math.max(
      x0 + 26,
      li.parentElement.getBoundingClientRect().right - box.left + 14,
    );
    leader.setAttribute(
      "d",
      `M${x0} ${y0}H${elbow}L${tip[0].toFixed(1)} ${tip[1].toFixed(1)}`,
    );
  }

  function setActive(name) {
    if (state.active === name) return;
    state.active = name;
    root.dispatchEvent(new CustomEvent("chair:active", { detail: name }));
  }
  function sync() {
    const pct = Math.round(state.a * 100);
    if (range && document.activeElement !== range) range.value = pct;
    if (range) range.style.setProperty("--p", `${pct}%`);
    if (toggle) {
      const built = state.target > 0.5;
      if (toggle.dataset.built !== String(built)) {
        toggle.dataset.built = String(built);
        toggle.querySelector("span").textContent = built
          ? "Take it apart"
          : "Put it together";
      }
    }
    root.classList.toggle("is-built", state.a > 0.985);
  }

  // The canvas is cut into one pane per chair. Two chairs share the room beside
  // the parts list on a wide screen, and stack on a phone.
  let panes = [],
    sharp = 2, // the most pixels per point; less on a device that can't keep up
    pace = 16;
  function size() {
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    if (!W || !H) return;
    const dpr = Math.min(devicePixelRatio || 1, sharp);
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    shared.uPx.value = dpr;
    const css = getComputedStyle(root),
      read = (name) => parseFloat(css.getPropertyValue(name)) || 0;
    // On wide screens the parts list sits over the left of the canvas, so the
    // chair moves right of centre to clear it.
    let shift = read("--shift");
    // The same for the controls along the bottom, which need it to sit higher.
    const lift = read("--lift");
    if (showing.length > 1) {
      const wide = shift > 0;
      const x = wide
        ? Math.round(
            root.querySelector(".cb-panel").getBoundingClientRect().right -
              canvas.getBoundingClientRect().left,
          )
        : 0;
      const w = wide ? Math.floor((W - x) / 2) : W,
        // On a phone the switch sits across the top, so the chairs start under it.
        top = wide ? 0 : 58,
        h = Math.floor(wide ? H : (H - top) / 2);
      panes = showing.map((set, i) => ({
        set,
        x: x + (wide ? i * w : 0),
        y: wide ? 0 : top + i * h,
        w,
        h,
      }));
      shift = 0;
    } else panes = showing.map((set) => ({ set, x: 0, y: 0, w: W, h: H }));
    const { w, h } = panes[0];
    res.set(w * dpr, h * dpr);
    camera.aspect = w / h;
    camera.setViewOffset(w, h, -w * shift, h * lift, w, h);
    camera.updateProjectionMatrix();
    for (const tag of root.querySelectorAll("[data-ab-tag]")) {
      const pane = panes.find((p) => p.set === sets[tag.dataset.abTag]);
      tag.hidden = panes.length < 2 || !pane;
      if (pane) tag.style.transform = `translate(${pane.x}px, ${pane.y}px)`;
    }
    wake();
  }

  function draw() {
    renderer.setScissorTest(panes.length > 1);
    for (const { set, x, y, w, h } of panes) {
      for (const other of showing) other.root3.visible = other === set;
      renderer.setViewport(x, H - y - h, w, h);
      renderer.setScissor(x, H - y - h, w, h);
      renderer.render(scene, camera);
    }
    overlay();
    sync();
  }
  function frame(now) {
    state.raf = 0;
    if (!state.on) return;
    const gap = state.last ? now - state.last : 16;
    const dt = state.last ? Math.min(0.05, gap / 1000) : 0;
    // Slow for a good while, not one hiccup: draw fewer pixels, keep the motion.
    if (gap < 1500) pace = lerp(pace, Math.min(gap, 250), 0.04);
    if (pace > 34 && sharp > 1) {
      sharp = Math.max(1, Math.min(sharp, devicePixelRatio || 1) - 0.5);
      pace = 16;
      size();
    }
    state.last = now;
    if (!state.held) state.target = scrollProgress();
    const before = state.a;
    state.a = REDUCED
      ? state.target
      : lerp(state.a, state.target, 1 - Math.exp(-dt * 7));
    if (Math.abs(state.a - state.target) < 0.0005) state.a = state.target;
    if (state.scan < 60) {
      state.scan = Math.min(60, state.scan + dt * 46);
      if (state.scan >= 60) state.scan = 999;
    }
    shared.uScan.value = state.scan;
    if (!drag && Math.abs(state.vYaw) > 0.02) {
      state.dragYaw += state.vYaw * dt * 60;
      state.vYaw *= Math.pow(0.02, dt);
    }
    if (!state.picked) setActive(state.hush ? null : partAt(state.a));
    pose(state.a);
    scene.updateMatrixWorld(true);
    shade(dt || 0.016);
    aim(dt || 0.016);
    draw();
    // Rest once nothing has changed for a while; any input wakes it.
    state.quiet =
      Math.abs(before - state.a) > 0.0002 || drag || state.scan < 60
        ? 0
        : state.quiet + gap / 1000;
    if (state.quiet < (REDUCED ? 1.2 : 14)) wake(true);
  }
  function wake(keep) {
    if (!keep) state.quiet = 0;
    if (state.on && !state.raf) {
      if (!keep) state.last = 0;
      state.raf = requestAnimationFrame(frame);
    }
  }

  // Input ----------------------------------------------------------------------
  let drag = null,
    lastY = scrollY,
    turning = 0;
  // Everything the stage listens to, so it can all be let go at once.
  const ears = new AbortController(),
    on = { signal: ears.signal };
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button || drag) return;
      cancelAnimationFrame(turning);
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: 0 };
      state.vYaw = 0;
      // A mouse let go outside the window still ends the drag.
      if (e.pointerType === "mouse") canvas.setPointerCapture(e.pointerId);
    },
    on,
  );
  addEventListener(
    "pointermove",
    (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (drag.moved > 4) root.classList.add("is-dragging");
      state.dragYaw -= dx * 0.42;
      state.vYaw = REDUCED ? 0 : -dx * 0.2;
      // On touch the page keeps vertical swipes, so only a mouse tilts the view.
      if (e.pointerType === "mouse")
        state.dragPitch = Math.max(-26, Math.min(56, state.dragPitch + dy * 0.28));
      wake();
    },
    on,
  );
  const drop = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    // The page took the swipe for a scroll: the chair should not spin with it.
    if (e.type === "pointercancel") state.vYaw = 0;
    drag = null;
    root.classList.remove("is-dragging");
  };
  addEventListener("pointerup", drop, on);
  addEventListener("pointercancel", drop, on);

  // A button, the slider or a picked part is in charge until the next real scroll.
  const hold = () => {
    lastY = scrollY;
    state.hush = false;
    wake();
  };
  root.addEventListener("chair:pick", (e) => {
    state.picked = e.detail;
    hold();
    if (e.detail) {
      cancelAnimationFrame(turning);
      state.dragYaw = state.dragPitch = state.vYaw = 0;
      setActive(e.detail);
    } else {
      // Closed on purpose, so the scroll does not open it straight away again.
      state.hush = true;
      state.active = null;
    }
  });
  const take = (target) => {
    if (state.picked) root.dispatchEvent(new CustomEvent("chair:clear"));
    state.held = true;
    state.target = target;
    hold();
  };
  range?.addEventListener("input", () => take(range.value / 100));
  toggle?.addEventListener("click", () => take(state.target > 0.5 ? 0 : 1));
  resetBtn?.addEventListener("click", () => {
    cancelAnimationFrame(turning);
    state.dragYaw = ((((state.dragYaw + 180) % 360) + 360) % 360) - 180;
    const from = [state.dragYaw, state.dragPitch],
      t0 = performance.now();
    state.vYaw = 0;
    root.dispatchEvent(new CustomEvent("chair:clear"));
    const back = (now) => {
      const k = REDUCED ? 1 : clamp01((now - t0) / 600);
      state.dragYaw = lerp(from[0], 0, inOut(k));
      state.dragPitch = lerp(from[1], 0, inOut(k));
      wake();
      if (k < 1) turning = requestAnimationFrame(back);
    };
    turning = requestAnimationFrame(back);
  });
  addEventListener(
    "scroll",
    () => {
      if (!REDUCED && Math.abs(scrollY - lastY) > 24) {
        lastY = scrollY;
        state.held = false;
        if (state.picked) root.dispatchEvent(new CustomEvent("chair:clear"));
        state.hush = false;
      }
      wake();
    },
    { passive: true, ...on },
  );

  const fit = new ResizeObserver(size);
  let near = null;
  canvas.addEventListener("webglcontextlost", () => {
    // Phones take the GPU back at times. The poster and the list carry on.
    ears.abort();
    fit.disconnect();
    near?.disconnect();
    cancelAnimationFrame(state.raf);
    cancelAnimationFrame(turning);
    state.on = false;
    setActive(null);
    fallback();
  });

  if (!COMPARE && !CAPTURE && CHAIR === "b") sets.b = await modeled();
  else sets.a = drawn("court");
  show(CHAIR);
  size();
  fit.observe(canvas);

  if (COMPARE && !CAPTURE) {
    // A switch for choosing between the two: A, B, or both with one camera.
    const bar = document.createElement("div");
    bar.className = "cb-ab";
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "Which chair to show");
    let chosen = false;
    const choose = (next) => {
      for (const b of bar.children)
        b.setAttribute("aria-pressed", String(b.dataset.ab === next));
      show(next);
      size();
      // Set the dots down in their new places before they come back into view.
      if (state.seen) {
        pose(state.a);
        scene.updateMatrixWorld(true);
        shade(0);
        aim(0);
        draw();
      }
      root.classList.toggle("is-split", panes.length > 1);
    };
    for (const [key, words] of [
      ["both", "Side by side"],
      ["a", "A<span>: drawn in code</span>"],
      ["b", "B<span>: built in Blender</span>"],
    ]) {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.ab = key;
      b.innerHTML = words;
      b.disabled = key !== "a"; // until B is here
      b.addEventListener(
        "click",
        () => {
          chosen = true;
          choose(key);
        },
        on,
      );
      bar.append(b);
    }
    view.append(bar);
    for (const [key, words] of [
      ["a", "A: drawn in code"],
      ["b", "B: built in Blender"],
    ]) {
      const tag = document.createElement("p");
      tag.className = "cb-tag";
      tag.dataset.abTag = key;
      tag.textContent = words;
      tag.hidden = true;
      canvas.parentElement.append(tag);
    }
    choose("a");
    modeled()
      .then((b) => {
        if (ears.signal.aborted) return;
        sets.b = b;
        for (const el of bar.children) el.disabled = false;
        choose(chosen ? mode : "both");
      })
      .catch((err) => {
        console.error("chair B:", err);
        bar.remove();
      });
  }

  if (CAPTURE) {
    root.classList.add("is-live", "is-capture");
    window.__chair = {
      parts: PARTS,
      variants: Object.keys(VARIANTS),
      // One exact frame: which chair, how built, from where.
      async shot({
        chair = "a",
        name = "court",
        a = 1,
        part = null,
        yaw,
        pitch,
        size: across,
        y = 13.2,
        solid,
        grid = 1,
      } = {}) {
        if (chair !== "a") sets.b ||= await modeled();
        if (sets.a) scene.remove(sets.a.root3);
        sets.a = drawn(name);
        show(chair);
        size();
        state.a = state.target = a;
        state.picked = part;
        state.active = part;
        state.dragYaw = state.dragPitch = 0;
        shared.uScan.value = 999;
        pose(a);
        if (solid != null) {
          shared.uSolid.value = solid;
          shared.uPaint.value = lerp(-1, 36, solid);
        }
        scene.updateMatrixWorld(true);
        shade(0);
        aim(0);
        floor.material.uniforms.uGrid.value = grid;
        if (yaw != null) {
          const tan = Math.tan((camera.fov * RAD) / 2),
            d = across / (2 * tan * Math.min(camera.aspect, 1.28));
          const look = new THREE.Vector3(0, y, 2);
          camera.position.set(
            look.x + Math.sin(yaw * RAD) * Math.cos(pitch * RAD) * d,
            look.y + Math.sin(pitch * RAD) * d,
            look.z + Math.cos(yaw * RAD) * Math.cos(pitch * RAD) * d,
          );
          camera.lookAt(look);
          camera.updateMatrixWorld();
        }
        draw();
      },
    };
    document.documentElement.dataset.chairReady = "1";
    return;
  }

  near = new IntersectionObserver(
    (es) => {
      state.on = es[es.length - 1].isIntersecting;
      if (state.on && !state.seen) {
        state.seen = true;
        if (!state.held) state.a = state.target = scrollProgress();
        root.classList.add("is-live");
      }
      state.last = 0;
      wake();
    },
    { rootMargin: "10% 0px" },
  );
  near.observe(view);
}

function fallback() {
  root.classList.remove("is-live");
  root.classList.add("is-fallback");
}

// The parts list works on its own, with or without the 3D.
function parts() {
  const items = [...root.querySelectorAll("[data-part]")];
  const pins = [...root.querySelectorAll("[data-pin]")];
  const say = root.querySelector("[data-chair-say]");
  let current = null;
  const show = (name) => {
    current = name;
    root.classList.toggle("has-active", Boolean(name));
    for (const li of items) {
      const on = li.dataset.part === name;
      li.classList.toggle("is-on", on);
      li.querySelector("button").setAttribute("aria-expanded", String(on));
    }
    for (const p of pins)
      p.setAttribute("aria-pressed", String(p.dataset.pin === name));
  };
  const pick = (name) => {
    show(name);
    root.dispatchEvent(new CustomEvent("chair:pick", { detail: name }));
  };
  // The words are not beside a dot or an arrow, so read them out. Only for a
  // choice someone made: the scroll would talk without stopping.
  const tell = (name) => {
    const li = items.find((el) => el.dataset.part === name);
    if (say)
      say.textContent = li
        ? `${li.querySelector("button").textContent}. ${li.querySelector("p").textContent}`
        : "";
  };
  for (const li of items) {
    li.querySelector("button").addEventListener("click", () =>
      pick(current === li.dataset.part ? null : li.dataset.part),
    );
  }
  for (const p of pins)
    p.addEventListener("click", () => {
      const next = current === p.dataset.pin ? null : p.dataset.pin;
      pick(next);
      tell(next);
    });
  for (const b of root.querySelectorAll("[data-chair-step]")) {
    b.addEventListener("click", () => {
      const n = PARTS.length,
        i = PARTS.indexOf(current);
      const step = Number(b.dataset.chairStep);
      const next = PARTS[i < 0 ? (step > 0 ? 0 : n - 1) : (i + step + n) % n];
      pick(next);
      tell(next);
    });
  }
  root.addEventListener("chair:active", (e) => show(e.detail));
  root.addEventListener("chair:clear", () => pick(null));
  root.classList.add("is-ready");
}

if (root) {
  parts();
  const webgl = (() => {
    try {
      return Boolean(document.createElement("canvas").getContext("webgl2"));
    } catch {
      return false;
    }
  })();
  if (!webgl || (SAVE_DATA && !CAPTURE)) fallback();
  else {
    const go = () =>
      start().catch((err) => {
        console.error("chair stage:", err);
        fallback();
      });
    if (CAPTURE) go();
    else {
      const io = new IntersectionObserver(
        (es) => {
          if (!es.some((e) => e.isIntersecting)) return;
          io.disconnect();
          go();
        },
        { rootMargin: "120% 0px" },
      );
      io.observe(root);
    }
  }
}
