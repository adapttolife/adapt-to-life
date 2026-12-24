// The /per4max blueprint: a pickleball wheelchair that builds itself, part by
// part, as you scroll. Drag to turn it, tap a part to see why it is there.
//
// The chair is PER4MAX's Thunder Pickleball. It is our own model of it, not a
// PER4MAX drawing or CAD file, and the page says so: every tube was measured
// from their studio photos and built in Blender
// (assets/3d/pickleball-chair/build_chair.py). Lengths here are in inches.
//
// How it draws. While the chair is apart each piece is a dark solid that hides
// what is behind it, plus glowing lines of a constant width on screen (quads,
// because WebGL's own lines are one pixel and vanish on a phone). Lines hidden
// behind the chair show faintly, the way a draftsman draws them. As the last
// part lands, a paint line climbs from the floor and leaves the real thing below
// it: brushed aluminum, anodized black, rubber and cloth in studio light.
// Drawing stops when nothing moves or the stage is off screen.
//
// One number runs it: `a`, 0 taken apart, 1 built. Scrolling sets it, and so do
// the button and the slider; the next scroll takes over again.
//
// The parts list, its words and the poster are plain HTML in per4max.html and
// work without any of this. ?capture exposes window.__chair for stills.
//
// three.js is vendored in /js/vendor/three-0.170.0 and reached through the
// import map in per4max.html. It and the model are fetched only when the stage
// is near.

const root = document.querySelector("[data-chair]");
const CAPTURE = new URLSearchParams(location.search).has("capture");
const REDUCED = !CAPTURE && matchMedia("(prefers-reduced-motion: reduce)").matches;
const MODEL = "/models/pickleball-chair-v2.glb.gz";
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
// and the axle is z = 0. These match build_chair.py.
const CHAIR = {
  camber: 15 * RAD,
  wheelR: 13,
  hubX: 14.9,
  hubY: 12.5 * Math.cos(15 * RAD) + 0.5,
};
// The pieces, by their names in the model: which part each belongs to, where it
// hangs from, how far away it waits, and how it turns on the way in.
const PIECES = (() => {
  const { camber, hubX, hubY } = CHAIR,
    list = [["frame", "frame", {}]];
  for (const [side, s] of [
    ["r", -1],
    ["l", 1],
  ]) {
    const hub = { at: [s * hubX, hubY, 0], tilt: s * camber };
    const out = (d) => [s * Math.cos(camber) * d, Math.sin(camber) * d, 0];
    list.push(
      [`wheel_${side}`, "wheels", { ...hub, off: out(17), spin: s * 2.4 }],
      // The axle pin comes out along the axle, further than the wheel.
      [`pin_${side}`, "wheels", { ...hub, off: out(22), lag: 0.25 }],
      [`rim_${side}`, "rims", { ...hub, off: out(24.5), spin: s * 1.5 }],
      [
        `caster_${side}`,
        "casters",
        { at: [s * 8.82, 0, 17.25], off: [s * 5, -1, 15], rot: [0, s * 1.6, 0] },
      ],
      [`grip_${side}`, "seat", { off: [s * 2, 3, 17], lag: 0.4 }],
      [`guard_${side}`, "guards", { off: [s * 11, 14, 0], rot: [0, 0, s * -0.35] }],
    );
  }
  list.push(
    ["foot", "foot", { off: [0, -2.6, 14], rot: [0.16, 0, 0] }],
    ["seat", "seat", { off: [0, 17, 4] }],
    ["back", "back", { off: [0, 15, -10], rot: [-0.25, 0, 0] }],
    ["bag", "back", { off: [0, 7, -22], lag: 0.45 }],
    ["fifth", "fifth", { at: [0, 0, -15.05], off: [0, -1, -16], rot: [0, 2.2, 0] }],
    // Dropped beside the finished chair, once the paint starts.
    ["paddle", null, { at: [-0.8, 0, 28.4], off: [-5, 15, 8], rot: [0.9, 1.1, 0.3] }],
    [
      "ball",
      null,
      { at: [3.6, 1.45, 32.2], off: [-3, 21, 6], rot: [3, 0, 2], lag: 0.3 },
    ],
  );
  return list.map(([name, part, how]) => ({
    name,
    part,
    at: [0, 0, 0],
    off: [0, 0, 0],
    rot: [0, 0, 0],
    tilt: 0,
    spin: 0,
    lag: 0,
    ...how,
  }));
})();
const PROPS = [0.875, 0.965];

// Frame colors PER4MAX lists on its order form. The names are theirs; the paint
// on screen is only close. The swatches take their color from here too.
const PAINTS = {
  brushed: null,
  "royal-blue": "#0a2bc4",
  "ruby-red": "#a80f1c",
  "safety-orange": "#ff5a12",
  "hunter-green": "#0f4a2c",
  black: "#0d0d0e",
};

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
  };

  // How painted a point at height vY is, and the bright wet edge of the paint.
  const PAINTED = /* glsl */ `
          float painted = smoothstep(0.0, 4.5, uPaint - vY);
          float wet = exp(-pow((uPaint - vY - 0.8) / 0.9, 2.0)) * step(-0.99, uPaint) * step(uPaint, 35.99);`;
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
        uTouch: {
          value: new THREE.Vector4(
            CHAIR.hubX + CHAIR.wheelR * Math.sin(CHAIR.camber),
            0,
            0,
            0,
          ),
        },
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
    props: ["#efe4d6", 0.4],
  };
  const leadSegs = [];
  for (let i = 0; i < 17; i++) leadSegs.push(i / 17, 0, 0, (i + 0.52) / 17, 0, 0);
  const Z = new THREE.Vector3(0, 0, 1);

  // One chair on the stage. `body(p)` gives a piece's solid, its lines and the
  // center of its box, all in the piece's own frame.
  function mount(pieces, body) {
    const root3 = new THREE.Group();
    scene.add(root3);
    const groups = pieces.map((p) => {
      const outer = new THREE.Group(),
        tilt = new THREE.Group(),
        spin = new THREE.Group();
      outer.add(tilt);
      tilt.add(spin);
      const { fill, segs, mid } = body(p);
      const [col, alpha] = LOOK[p.part || "props"];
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
        i: PARTS.indexOf(p.part), // -1: beside the chair, not part of it
        pulse: 0,
      };
    });
    return { root3, groups };
  }

  // The file is the finished chair, in meters, with one object per piece and a
  // "<piece>__lines" object beside it. PIECES says how each one flies in.
  const frameMats = [];
  async function modeled() {
    const { GLTFLoader, MeshoptDecoder } =
      await import("/js/vendor/three-0.170.0/gltf-loader.min.js");
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    // Sent gzipped, because the host does not compress this kind of file. A
    // server that already unpacked it hands over the plain one.
    const sent = await fetch(MODEL);
    if (!sent.ok) throw new Error(`${MODEL}: ${sent.status}`);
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
    const V3 = (a) => new THREE.Vector3(...a);
    const pieces = PIECES.map((p) => ({ ...p, at: V3(p.at), off: V3(p.off) }));
    const set = mount(pieces, (p) => {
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
      each(p.name, (n) => {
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
        if (n.material.name === "frame" || n.material.name === "weld")
          frameMats.push(mesh.material);
        mesh.userData.look = blueprint(mesh.material, n.material.name);
        fill.add(mesh);
      });
      each(`${p.name}__lines`, (n) => {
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

  // Bare metal is only as good as the room it reflects: a photo studio, with big
  // soft lights above and around, and a few narrow black flags between them.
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
    put("#a5a3a0", 1.6, [0, 0, 0], [40, 24, 40]);
    put("#c9c7c4", 0.85, [0, -9, 0], [38, 1, 38]);
    put("#ffffff", 7.5, [-3, 11, 3], [18, 0.4, 14]);
    put("#ffffff", 7, [-17, 3, 5], [0.4, 10, 10]);
    put("#ffffff", 5, [6, 4, 18], [12, 7, 0.4]);
    put("#fff4e6", 7, [17, 4, 3], [0.4, 10, 8]);
    put("#ffffff", 7, [-5, 5, -17], [16, 7, 0.4]);
    // Narrow black flags: polished tubes need something dark to show.
    for (const [x, z, w, d] of [
      [-16, -7, 0.4, 5],
      [16, -8, 0.4, 5],
      [-8, 17, 5, 0.4],
      [10, -16, 5, 0.4],
    ])
      put("#0f0e0d", 1, [x, 1, z], [w, 18, d]);
    const maker = new THREE.PMREMGenerator(renderer),
      map = maker.fromScene(room, 0.03).texture;
    maker.dispose();
    return map;
  }

  // Cord of a hexagonal net, cells a quarter inch across.
  const HEX = /* glsl */ `
    float netting(vec2 p){
      p /= 0.25; vec2 s = vec2(1.0, 1.7320508), h = s * 0.5;
      vec2 a = mod(p, s) - h, b = mod(p - h, s) - h, g = dot(a, a) < dot(b, b) ? a : b;
      g = abs(g); float edge = 0.5 - max(g.x, dot(g, vec2(0.5, 0.8660254)));
      float w = 0.1, px = max(fwidth(p.x), fwidth(p.y));
      return mix(1.0 - smoothstep(w - px * 0.6, w + px * 0.6, edge), 0.5, smoothstep(0.35, 0.8, px));
    }`;
  // Fine brush marks, along the chair, that melt away before they can shimmer.
  const GRAIN = /* glsl */ `
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    float grain(vec3 p){
      vec2 q = vec2(p.z * 0.9 + p.x * 0.35, p.y * 26.0 + p.x * 21.0), i = floor(q), f = fract(q);
      f = f * f * (3.0 - 2.0 * f);
      float n = mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
      return (n - 0.5) * (1.0 - smoothstep(0.35, 1.1, max(fwidth(q.x), fwidth(q.y))));
    }`;
  // Texture for the soft parts, worked out from where a point is (in inches), and
  // faded out before the pattern gets finer than the pixels.
  const fade = (q) =>
      `(1.0 - smoothstep(0.16, 0.42, max(fwidth(${q}.x), fwidth(${q}.y))))`,
    weave = (size, deep) =>
      `vec2 q = vec2(p.x + p.z, p.y + p.z * 0.6) / ${size};
       return ${deep} * sin(q.x * 6.2832) * sin(q.y * 6.2832) * ${fade("q")};`,
    CLOTH = {
      fabric: weave("0.12", "0.55"),
      net: weave("0.14", "0.6"),
      web: weave("0.17", "0.8"),
      cover: weave("0.1", "0.4"),
      // Overlapping puddles of weld, like a row of coins.
      weld: `float w = dot(p, vec3(1.0, 1.15, 0.9)) / 0.13;
       return 0.32 * (abs(sin(w * 3.1416)) - 0.6) * (1.0 - smoothstep(0.3, 0.8, fwidth(w)));`,
      leather: `vec2 q = vec2(p.x + p.z * 0.7, p.y + p.z * 0.6) * 11.0, i = floor(q), f = fract(q);
       f = f * f * (3.0 - 2.0 * f);
       float n = mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
       return (n - 0.5) * 0.8 * ${fade("q")};`,
      foam: `vec2 q = vec2(p.z + p.x, p.y + p.x) * 14.0;
       return (hash(floor(q)) - 0.5) * 0.5 * ${fade("q")};`,
      // The tire's file tread: a herringbone round the wheel.
      tread: `vec2 q = vec2(atan(p.y, p.z) * 13.0 / 0.1 + abs(p.x) * 7.0, 0.0);
       return 0.1 * sin(q.x * 6.2832) * (1.0 - smoothstep(0.25, 0.7, fwidth(abs(p.x) * 7.0 + length(p.yz) * 0.0) + fwidth(p.y) * 10.0 + fwidth(p.z) * 10.0)) - 0.03;`,
    };
  // Every material draws as a dark blueprint solid while the chair is apart, and
  // turns into the real thing below the paint line. The ball bag's net is one
  // sheet: its six sided holes are cut here, and far away it fades to a veil.
  function blueprint(mat, name) {
    const net = name === "mesh",
      cloth = CLOTH[name],
      brushed = name === "frame" || name === "plate";
    const own = { uGlow: { value: 0 }, uDim: { value: 1 } };
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = 1.4;
    mat.polygonOffsetUnits = 2;
    // Cloth, leather and rubber get less of the room, so black stays black.
    mat.envMapIntensity =
      { plate: 0.46, mark: 0.12, ball: 1, cover: 0.4, leather: 0.6, stripe: 0.2 }[
        name
      ] ?? (mat.metalness > 0.4 ? 1.15 : 0.5);
    if (net) {
      mat.transparent = true;
      mat.depthWrite = false;
      mat.side = THREE.DoubleSide;
    }
    mat.customProgramCacheKey = () =>
      net ? "net" : cloth ? name : brushed ? name : "solid";
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, shared, own);
      sh.vertexShader = sh.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying float vUp; varying vec2 vNet; varying vec3 vAt, vBow;",
        )
        .replace(
          "#include <project_vertex>",
          "#include <project_vertex>\nvAt = position; vUp = (modelMatrix * vec4(transformed, 1.0)).y;" +
            (net ? "\nvNet = uv * 32.0;" : "") +
            // A guard is one big sheet: give it the slight bow that makes a real one shine unevenly.
            (name === "plate"
              ? "\nvBow = normalMatrix * vec3(0.0, position.y - 21.0, position.z);"
              : ""),
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying float vUp; varying vec2 vNet; varying vec3 vAt, vBow; uniform float uPaint, uScan, uGlow, uDim;" +
            (net ? HEX : "") +
            (brushed || cloth ? GRAIN : "") +
            (cloth ? `\nfloat cloth(vec3 p){ ${cloth} }` : ""),
        )
        .replace(
          "#include <color_fragment>",
          "#include <color_fragment>" +
            (cloth ? "\ndiffuseColor.rgb *= 1.0 + cloth(vAt);" : ""),
        )
        .replace(
          "#include <normal_fragment_begin>",
          "#include <normal_fragment_begin>" +
            (name === "plate" ? "\nnormal = normalize(normal + vBow * 0.016);" : ""),
        )
        .replace(
          "#include <roughnessmap_fragment>",
          "#include <roughnessmap_fragment>" +
            (brushed
              ? `\nroughnessFactor += grain(vAt) * metalness * ${name === "plate" ? "0.06" : "0.07"};`
              : ""),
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
          c += hot * uGlow * (mix(0.1, 0.02, painted) + f * mix(0.75, 0.3, painted));
          c += hot * (1.0 - smoothstep(0.0, 1.6, uScan - vUp)) * step(uScan, 80.0);
          ${name === "ball" ? "// The seat shades the front of the balls in the bag.\n c *= 1.0 - 0.55 * smoothstep(-9.6, -8.2, vAt.z) * step(12.0, vAt.y);" : ""}
          gl_FragColor = vec4(mix(vec3(0.075, 0.068, 0.062), c, uDim), ${net ? "netting(vNet)" : "1.0"});`,
        );
    };
    return own;
  }

  let chair = null; // what is on the stage

  // Powder coat, or the bare brushed metal.
  function paint(name) {
    const hex = PAINTS[name];
    for (const m of frameMats) {
      m.userData.bare ||= [m.color.clone(), m.metalness, m.roughness];
      const [color, metalness, roughness] = m.userData.bare;
      if (hex) {
        m.color.set(hex);
        m.metalness = 0.45;
        m.roughness = 0.2;
      } else {
        m.color.copy(color);
        m.metalness = metalness;
        m.roughness = roughness;
      }
    }
    wake();
  }

  // The camber callout: a plumb line, the wheel's own lean, and the arc between.
  const camber = (() => {
    const th = CHAIR.camber,
      x = CHAIR.hubX + CHAIR.wheelR * Math.sin(th),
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
    fifth: [143, 14, 56, 0.22],
    seat: [32, 27, 52, 0.15],
    back: [146, 17, 53, 0.2],
    foot: [20, 32, 36, 0.5],
    guards: [74, 14, 42, 0.2],
  };
  const PIN = {
    frame: ["frame", new THREE.Vector3(8.2, 7.6, 14)],
    wheels: ["wheels", new THREE.Vector3(0, 2, 12), -1],
    rims: ["rims", new THREE.Vector3(1.85, 8.6, -7.4), 1],
    casters: ["casters", new THREE.Vector3(0.6, 1.7, -1.16), 1],
    fifth: ["fifth", new THREE.Vector3(0, 1.7, -2.8)],
    seat: ["seat", new THREE.Vector3(1, 22, 8)],
    back: ["back", new THREE.Vector3(-4.6, 28.6, -7.2)],
    foot: ["foot", new THREE.Vector3(-1.5, 3.7, 16.2)],
    guards: ["guards", new THREE.Vector3(9.6, 23.2, 3), 1],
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
    for (const g of chair.groups) {
      const [s, e] = g.i < 0 ? PROPS : windowOf(g.i);
      g.outer.visible = g.i >= 0 || a > s;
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
      const on = g.i && w < 0.985 && g.outer.visible;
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
    floor.material.uniforms.uTurn.value = a * 1.1;
  }

  function shade(dt) {
    const act = state.active,
      solid = shared.uSolid.value;
    const ease = (rate) => (dt && !REDUCED ? 1 - Math.exp(-dt * rate) : 1);
    {
      const { groups, real } = chair;
      for (const g of groups) {
        const mine = act === g.p.part;
        const land =
          g.i > 0 ? Math.exp(-Math.pow((state.a - windowOf(g.i)[1]) / 0.018, 2)) : 0;
        const want = Math.max(mine ? 0.55 : 0, land);
        g.pulse = lerp(g.pulse, want, ease(9));
        const dim = act && !mine ? lerp(0.74, 0.8, solid) : 1;
        g.dim = lerp(g.dim ?? 1, dim, ease(6));
        // The paddle and ball bow out while the camera is close on a part.
        if (g.i < 0) {
          g.away = lerp(g.away ?? 0, act ? 1 : 0, ease(8));
          g.outer.visible &&= g.away < 0.98;
          g.outer.scale.setScalar(1 - g.away);
        }
        for (const u of g.looks) {
          u.uGlow.value = g.pulse * (real ? lerp(0.5, 0.3, solid) : 0.5);
          u.uDim.value = lerp(1, g.dim, 0.75);
        }
        const v = g.vis.material.uniforms,
          h = g.hid.material.uniforms;
        v.uA0.value = g.alpha * g.dim * (1 + g.pulse * 0.9);
        // Once it is solid it has edges of its own, so the drawn ones go.
        v.uKeep.value = real ? 0.06 + g.pulse * 0.2 : g.p.part === "wheels" ? 1.1 : 0.2;
        v.uW.value = 1.12 + g.pulse * 0.45;
        v.uHalo.value = lerp(0.24, 0.08, solid) + g.pulse * 0.32;
        h.uA0.value = g.alpha * 0.17 * g.dim;
        h.uKeep.value = 0.08;
        h.uHalo.value = 0;
      }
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
    const { groups } = chair;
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
    const across = Math.min(aspect, 1.28);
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
    if (!pins.size) return;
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

  let sharp = 2, // the most pixels per point; less on a device that can't keep up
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
    const shift = read("--shift");
    // The same for the controls along the bottom, which need it to sit higher.
    const lift = read("--lift");
    res.set(W * dpr, H * dpr);
    camera.aspect = W / H;
    camera.setViewOffset(W, H, -W * shift, H * lift, W, H);
    camera.updateProjectionMatrix();
    wake();
  }

  function draw() {
    renderer.render(scene, camera);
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
  const colors = [...root.querySelectorAll("[data-paint]")];
  for (const b of colors) {
    if (PAINTS[b.dataset.paint])
      b.firstElementChild.style.setProperty("--c", PAINTS[b.dataset.paint]);
    b.addEventListener("click", () => {
      paint(b.dataset.paint);
      for (const o of colors) o.setAttribute("aria-pressed", String(o === b));
      root.querySelector("[data-chair-color]").textContent =
        b.getAttribute("aria-label");
    });
  }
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

  const ours = await modeled();
  chair = ours;
  size();
  fit.observe(canvas);

  if (CAPTURE) {
    root.classList.add("is-live", "is-capture");
    window.__chair = {
      parts: PARTS,
      paint,
      // One exact frame: which chair, how built, from where. `cam` is a solved
      // photo camera (eye, rows of its rotation, focal length and center, in
      // units of a square 2048 pixel photo), for checking the model against it.
      async shot({
        name = "court",
        a = 1,
        part = null,
        yaw,
        pitch,
        size: across,
        y = 13.2,
        solid,
        grid = 1,
        props = true,
        cam,
      } = {}) {
        scene.remove(chair.root3);
        if (name === "court") chair = ours;
        else {
          const { lineup } = await import("/js/chair-lineup.js");
          chair = lineup(THREE, { shared, PAINTED, mount }, name);
        }
        scene.add(chair.root3);
        size();
        state.a = state.target = a;
        state.picked = part;
        state.active = part;
        state.dragYaw = state.dragPitch = 0;
        shared.uScan.value = 999;
        pose(a);
        for (const g of chair.groups) if (g.i < 0) g.outer.visible &&= props;
        if (solid != null) {
          shared.uSolid.value = solid;
          shared.uPaint.value = lerp(-1, 36, solid);
        }
        scene.updateMatrixWorld(true);
        shade(0);
        aim(0);
        floor.material.uniforms.uGrid.value = grid;
        floor.visible = !cam;
        floor.material.uniforms.uTouch.value.x =
          chair.touch ?? CHAIR.hubX + CHAIR.wheelR * Math.sin(CHAIR.camber);
        if (cam) {
          const { C, R, f, px, py } = cam,
            half = 1024;
          camera.clearViewOffset();
          camera.position.set(...C);
          camera.matrixWorld.set(
            ...[0, 1, 2].flatMap((i) => [R[0][i], -R[1][i], -R[2][i], C[i]]),
            ...[0, 0, 0, 1],
          );
          camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
          camera.matrixAutoUpdate = camera.matrixWorldAutoUpdate = false;
          const close = 1.5, // some of the photos were taken from a few inches away
            n = close / f;
          camera.projectionMatrix.makePerspective(
            (-half - px) * n,
            (half - px) * n,
            (half + py) * n,
            (-half + py) * n,
            close,
            camera.far,
          );
          camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
          return draw();
        }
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
