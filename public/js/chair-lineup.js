// The other chairs in "Every sport bends the chair": everyday, basketball and
// rugby, drawn from shapes. Loaded only on /per4max?capture, to take the stills
// the page shows (public/images/per4max). Nobody who visits the page fetches it.
// The pickleball chair on the page is the measured one in chair-stage.js.

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const lerp = (a, b, t) => a + (b - a) * t;
const RAD = Math.PI / 180;

// The chairs -----------------------------------------------------------------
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

// One of them, ready for the stage.
export function lineup(THREE, { shared, PAINTED, mount }, name) {
  const vec = (hex) => {
    const k = new THREE.Color().setStyle(hex, THREE.NoColorSpace);
    return new THREE.Vector3(k.r, k.g, k.b);
  };
  const uTone = {
    value: ["#c4c1bb", "#3a3734", "#2a2622", "#d9d3c7", "#ff765b"].map(vec),
  };
  const fillMat = () =>
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1.4,
      polygonOffsetUnits: 2,
      uniforms: { ...shared, uTone, uGlow: { value: 0 }, uDim: { value: 1 } },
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

  const made = buildChair(THREE, VARIANTS[name] || {});
  const set = mount(made.pieces, (p) => {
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
  // Where its big wheels meet the floor.
  set.touch = made.spec.hubX + made.spec.wheelR * Math.sin(made.th);
  return set;
}
