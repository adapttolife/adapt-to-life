// The workshop on /per4max-catalog: seventeen chairs and handbikes on one stage.
// Pick one, turn it, pull it apart, tap a part to see what it is for.
//
// The models are ours, not PER4MAX or Batec CAD files, and the page says so.
// Sixteen come from assets/3d/per4max-catalog/build_catalog.py and one, the
// Thunder Pickleball, from the /per4max page. Lengths here are inches: x is the
// rider's left, y is up, z is forward, the floor is y = 0 and the axle z = 0.
//
// How it draws. Real materials in a bright studio, with a soft shadow on the
// floor. As a chair comes apart its drawn edges fade in, with a dashed line from
// each piece back to where it belongs. One number runs that: `t`, 0 built, 1
// apart. Drawing stops when nothing moves or the stage is off screen.
//
// Everything a visitor reads (names, facts, parts) is in the page's own JSON
// (#p4xModels), written from data/per4max-catalog.mjs. three.js is vendored, and
// it and each model are fetched only when needed. ?capture exposes
// window.__catalog for stills and checks.

const root = document.querySelector("[data-catalog]");
const CAPTURE = new URLSearchParams(location.search).has("capture");
const REDUCED = !CAPTURE && matchMedia("(prefers-reduced-motion: reduce)").matches;
const SAVE_DATA = Boolean(navigator.connection && navigator.connection.saveData);

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const seg = (t, a, b) => clamp((t - a) / (b - a));
const smooth = (x) => x * x * (3 - 2 * x);
const RAD = Math.PI / 180;

// Frame finishes. The names are PER4MAX's, off its order form; the paint is only
// close.
const PAINTS = {
  brushed: { hex: "#b9b6b0", metal: 1, rough: 0.3 },
  "raw-titanium": { hex: "#8d867c", metal: 1, rough: 0.34 },
  "sky-white": { hex: "#e9ebec" },
  "bonded-silver": { hex: "#8f9396", metal: 0.75, rough: 0.3 },
  "gloss-black": { hex: "#0c0c0d" },
  "matte-black": { hex: "#19191a", metal: 0.1, rough: 0.62 },
  "royal-blue": { hex: "#0a2bc4" },
  "hunter-green": { hex: "#0f4a2c" },
  "sinbad-purple": { hex: "#4a1a86" },
  "positively-pink": { hex: "#e2468f" },
  "ruby-red": { hex: "#a80f1c" },
  "safety-orange": { hex: "#ff5a12" },
  "safety-yellow": { hex: "#f0c800" },
};
const SWATCH = {
  brushed: "linear-gradient(135deg,#f4f3f0,#a3a19c 55%,#dad8d3)",
  "raw-titanium": "linear-gradient(135deg,#c9c2b6,#7d766b 55%,#aaa296)",
};

// Which part of the list a piece belongs to, and where it goes when the chair
// comes apart: inches right (for the left side), up and forward; how it turns on
// the way; and when it leaves, 0 first.
const PIECE = {
  wheel: { part: "wheels", out: 14, spin: 1.6, when: 0.08 },
  pin: { part: "wheels", out: 18, when: 0 },
  rim: { part: "rims", out: 21, spin: 1.1, when: 0.04 },
  caster: { part: "casters", off: [4, -3, 9], rot: [0, 0.9, 0], when: 0.3 },
  guard: { part: "guards", off: [8, 11, 0], rot: [0, 0, -0.2], when: 0.2 },
  grip: { part: "seat", off: [0, 18, 6], when: 0.12 },
  lock: { part: "locks", off: [6, 1.5, 8], when: 0.24 },
  horn: { part: "horns", off: [2, 3, 10], when: 0.1 },
  tip: { part: "tips", off: [3, -3, -9], rot: [0, 1.2, 0], when: 0.3 },
  frame: { part: "frame" },
  bumper: { part: "bumper" }, // welded on: it never leaves
  seat: { part: "seat", off: [0, 16, 3], when: 0.12 },
  back: { part: "back", off: [0, 15, -9], rot: [-0.16, 0, 0], when: 0.16 },
  bag: { part: "bag", off: [0, 5, -19], when: 0 },
  fifth: { part: "fifth", off: [0, -2, -11], rot: [0, 1.4, 0], when: 0.28 },
  foot: { part: "foot", off: [0, -2.5, 12], when: 0.26 },
  mast: { part: "mast", off: [0, -9, 0], when: 0.36 },
  collar: { part: "mast", off: [0, -3.4, 5], when: 0.32 },
  loop: { part: "loop", off: [0, -1, -11], when: 0.2 },
  shock: { part: "shock", off: [0, 7, -1.5], when: 0.3 },
  swingarm: { part: "swingarm", off: [0, -4.5, -10], when: 0.26 },
  // Batec
  drive: { part: "drive", off: [0, -1, 21], spin: -1.4, when: 0.04 },
  lamp: { part: "lamp", off: [0, 6, 23], when: 0 },
  battery: { part: "battery", off: [0, 11, 17], when: 0.1 },
  bars: { part: "bars", off: [0, 13, 6], when: 0.14 },
  chassis: { part: "stand", off: [0, 0, 9], when: 0.22 },
  stand: { part: "stand", off: [0, -4, 7], when: 0.18 },
  dock: { part: "dock", off: [0, 0.5, 4], when: 0.3 },
};
const BATEC = new Set(["drive", "lamp", "battery", "bars", "chassis", "stand", "dock"]);

// Where the eye goes for a part (turn, height, closeness, lean toward it), and
// the place its numbered pin sits: a piece, and a point in its box from -1 to 1.
// The pin takes the nearest point of the piece itself.
const LOOK = {
  frame: [34, 14, 0.95, 0.1, "frame", [0.7, -0.35, 0.75]],
  wheels: [14, 7, 0.95, 0, "wheel_r", [0, 0.75, 0.55]],
  rims: [66, 8, 0.85, 0.15, "rim_l", [1, -0.25, -0.8]],
  casters: [36, 8, 0.6, 0.6, "caster_l", [0.9, -0.5, 0]],
  tips: [146, 12, 0.72, 0.45, "tip_l", [0.2, 0.1, -0.8]],
  fifth: [146, 12, 0.75, 0.4, "fifth", [0, 0, -0.9]],
  seat: [30, 30, 0.85, 0.2, "seat", [0.1, 1, 0.75]],
  back: [148, 16, 0.85, 0.3, "back", [-0.35, 0.95, -0.5]],
  bag: [158, 14, 0.7, 0.5, "bag", [0.3, 0.6, -1]],
  foot: [20, 26, 0.68, 0.5, "foot", [-0.1, -0.9, 0.9]],
  guards: [72, 12, 0.72, 0.3, "guard_l", [1, 0.6, 0.25]],
  locks: [56, 6, 0.55, 0.6, "lock_l", [0.8, 0, 1]],
  bumper: [22, 18, 0.78, 0.4, "bumper", [-0.1, 0, 1]],
  mast: [148, 4, 0.6, 0.55, "collar", [0, 0, -1]],
  loop: [140, 14, 0.55, 0.6, "loop", [0, -0.2, -1]],
  horns: [34, 14, 0.62, 0.5, "horn_l", [0, 1, 1]],
  shock: [118, 24, 0.5, 0.75, "shock", [0, 1, 0.1]],
  swingarm: [146, 6, 0.65, 0.5, "swingarm", [0.35, 0.2, -1]],
  drive: [58, 8, 0.72, 0.6, "drive", [1, 0.2, 0.3]],
  battery: [38, 14, 0.62, 0.65, "battery", [0.6, 0.1, 1]],
  bars: [150, 26, 0.66, 0.65, "bars", [0.5, 0.6, 0]],
  lamp: [18, 8, 0.5, 0.75, "lamp", [0, 0, 1]],
  stand: [74, 4, 0.55, 0.65, "stand", [0.9, -0.6, -0.6]],
  dock: [60, 22, 0.5, 0.7, "dock", [0.9, 0.2, 0]],
  chair: [60, 14, 0.95, 0.1, "wheel_l", [1, 0.6, -0.55]],
};
const HOME = { yaw: 36, pitch: 13 };

// The Thunder Pickleball's file is older and carries no places of its own.
const V2 = (() => {
  const c = 15 * RAD,
    y = 12.5 * Math.cos(c) + 0.5,
    out = { fifth: [[0, 0, -15.05], 0] };
  for (const [side, s] of [
    ["r", -1],
    ["l", 1],
  ]) {
    for (const n of ["wheel", "pin", "rim"])
      out[`${n}_${side}`] = [[s * 14.9, y, 0], s * c];
    out[`caster_${side}`] = [[s * 8.82, 0, 17.25], 0];
  }
  return out;
})();

async function stage(models, ui) {
  const THREE = await import("three");
  const canvas = root.querySelector("canvas");
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
    preserveDrawingBuffer: CAPTURE,
  });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(22, 1, 8, 900);
  const css = getComputedStyle(root);
  const color = (name) => new THREE.Color(css.getPropertyValue(name).trim());
  const INK = color("--ink"),
    HOT = color("--orange-display"),
    PALE = color("--paper");

  // Light -------------------------------------------------------------------
  // Metal is only as good as the room it reflects: big soft lights, and a few
  // narrow black flags between them so a polished tube has an edge.
  scene.environment = (() => {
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
    put("#a39f98", 1.5, [0, 0, 0], [40, 24, 40]);
    put("#d8cfc0", 1.15, [0, -9, 0], [38, 1, 38]); // the warm floor, bouncing back
    put("#ffffff", 7.5, [-3, 11, 3], [18, 0.4, 14]);
    put("#ffffff", 7, [-17, 3, 5], [0.4, 10, 10]);
    put("#ffffff", 5, [6, 4, 18], [12, 7, 0.4]);
    put("#fff0dc", 7, [17, 4, 3], [0.4, 10, 8]);
    put("#ffffff", 6, [-5, 5, -17], [16, 7, 0.4]);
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
  })();
  const key = new THREE.DirectionalLight("#fff3e2", 1.5);
  key.position.set(-17, 92, 24);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 7;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.12;
  Object.assign(key.shadow.camera, {
    left: -56,
    right: 56,
    top: 56,
    bottom: -56,
    near: 10,
    far: 190,
  });
  scene.add(key, key.target);
  const flat = new THREE.PlaneGeometry(260, 260);
  const cast = new THREE.Mesh(
    flat,
    new THREE.ShadowMaterial({ color: "#3a2a1a", opacity: 0.17 }),
  );
  cast.rotation.x = -Math.PI / 2;
  cast.receiveShadow = true;
  cast.renderOrder = -2;
  scene.add(cast);

  // The contact shadow: how close each spot of floor is to what stands over it,
  // seen from below and blurred.
  const contact = (() => {
    const span = 130,
      reach = 9;
    const make = () =>
      new THREE.WebGLRenderTarget(512, 512, { generateMipmaps: false });
    const a = make(),
      b = make();
    const eye = new THREE.OrthographicCamera(
      -span / 2,
      span / 2,
      span / 2,
      -span / 2,
      0,
      reach,
    );
    eye.rotation.x = Math.PI / 2; // looking up from under the floor
    eye.position.y = -0.05;
    const near = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      vertexShader: `varying float vD; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.0); vD = -p.z; gl_Position = projectionMatrix * p; }`,
      fragmentShader: `varying float vD; void main(){ float k = 1.0 - clamp(vD / ${reach.toFixed(1)}, 0.0, 1.0); gl_FragColor = vec4(k * k); }`,
      blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      depthTest: false,
      depthWrite: false,
    });
    const blur = new THREE.ShaderMaterial({
      uniforms: { tMap: { value: null }, uStep: { value: new THREE.Vector2() } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `uniform sampler2D tMap; uniform vec2 uStep; varying vec2 vUv;
        void main(){ float s = 0.0, n = 0.0; for (int i = -7; i <= 7; i++) { float w = exp(-float(i * i) / 22.0); s += texture2D(tMap, vUv + uStep * float(i)).r * w; n += w; } gl_FragColor = vec4(s / n); }`,
      depthTest: false,
      depthWrite: false,
    });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blur),
      flatEye = new THREE.Camera();
    screen.frustumCulled = false;
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(span, span),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { tMap: { value: a.texture } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform sampler2D tMap; varying vec2 vUv; void main(){ gl_FragColor = vec4(0.13, 0.09, 0.06, texture2D(tMap, vec2(vUv.x, 1.0 - vUv.y)).r * 0.62); }`,
      }),
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = 0.02;
    plane.renderOrder = -1;
    scene.add(plane);
    return (solids) => {
      const hidden = scene.children.filter((o) => o !== solids && o.visible);
      const lines = [];
      solids.traverse((o) => {
        if (o.userData.drawn && o.visible) lines.push(o);
      });
      for (const o of [...hidden, ...lines]) o.visible = false;
      const env = scene.environment;
      scene.environment = null;
      scene.overrideMaterial = near;
      renderer.setRenderTarget(a);
      renderer.clear();
      renderer.render(scene, eye);
      scene.overrideMaterial = null;
      scene.environment = env;
      for (const o of [...hidden, ...lines]) o.visible = true;
      for (const px of [1.6, 0.8]) {
        for (const [from, to, x, y] of [
          [a, b, px / 512, 0],
          [b, a, 0, px / 512],
        ]) {
          blur.uniforms.tMap.value = from.texture;
          blur.uniforms.uStep.value.set(x, y);
          renderer.setRenderTarget(to);
          renderer.render(screen, flatEye);
        }
      }
      renderer.setRenderTarget(null);
    };
  })();

  // Drawn edges: lines of a constant width on screen --------------------------
  const res = new THREE.Vector2(1, 1);
  const shared = { uRes: { value: res }, uPx: { value: 1 } };
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3),
  );
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const lineMat = (lead) =>
    new THREE.ShaderMaterial({
      defines: lead ? { LEAD: 1 } : {},
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        ...shared,
        uW: { value: 0.55 },
        uCol: { value: INK.clone() },
        uA: { value: 0 },
        uFrom: { value: new THREE.Vector3() },
        uTo: { value: new THREE.Vector3() },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aA, aB; uniform vec2 uRes; uniform float uPx, uW; varying float vV;
        #ifdef LEAD
          uniform vec3 uFrom, uTo;
        #endif
        void main(){
          #ifdef LEAD
            vec4 a = viewMatrix * vec4(mix(uFrom, uTo, aA.x), 1.0), b = viewMatrix * vec4(mix(uFrom, uTo, aB.x), 1.0);
          #else
            vec4 a = modelViewMatrix * vec4(aA, 1.0), b = modelViewMatrix * vec4(aB, 1.0);
            // An eighth of an inch nearer, straight at the eye: clear of its own
            // surface, and never through a tube from the far side.
            a.xyz *= 1.0 - 0.13 / max(1.0, -a.z); b.xyz *= 1.0 - 0.13 / max(1.0, -b.z);
          #endif
          vec4 ca = projectionMatrix * a, cb = projectionMatrix * b;
          vec2 sa = ca.xy / ca.w * uRes, sb = cb.xy / cb.w * uRes, dir = sb - sa;
          dir /= max(length(dir), 1e-4);
          vec4 c = mix(ca, cb, position.x);
          c.xy += vec2(-dir.y, dir.x) * position.y * (uW * uPx + 1.0) * 2.0 / uRes * c.w * 0.5;
          vV = position.y * (uW * uPx + 1.0);
          gl_Position = c;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uCol; uniform float uA, uW, uPx; varying float vV;
        void main(){ gl_FragColor = vec4(uCol, uA * (1.0 - smoothstep(uW * uPx - 0.5, uW * uPx + 0.5, abs(vV)))); if (gl_FragColor.a < 0.004) discard;
          #include <colorspace_fragment>
        }`,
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
    m.userData.drawn = true;
    return m;
  };
  const dashes = [];
  for (let i = 0; i < 15; i++) dashes.push(i / 15, 0, 0, (i + 0.5) / 15, 0, 0);

  // Materials ------------------------------------------------------------------
  // Fine texture worked out from where a point is, faded before it can shimmer.
  const NOISE = /* glsl */ `
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    float vnoise(vec2 q){ vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y) - 0.5; }
    float fine(vec2 q){ return 1.0 - smoothstep(0.2, 0.6, max(fwidth(q.x), fwidth(q.y))); }`;
  const weave = (size, deep) =>
    `vec2 q = vec2(p.x + p.z, p.y + p.z * 0.6) / ${size}; return ${deep} * sin(q.x * 6.2832) * sin(q.y * 6.2832) * fine(q);`;
  const SKIN = {
    fabric: weave("0.12", "0.5"),
    net: weave("0.14", "0.55"),
    web: weave("0.17", "0.7"),
    cover: weave("0.1", "0.36"),
    weld: `float w = dot(p, vec3(1.0, 1.15, 0.9)) / 0.13; return 0.32 * (abs(sin(w * 3.1416)) - 0.6) * (1.0 - smoothstep(0.3, 0.8, fwidth(w)));`,
    leather: `vec2 q = vec2(p.x + p.z * 0.7, p.y + p.z * 0.6) * 11.0; return vnoise(q) * 0.7 * fine(q);`,
    foam: `vec2 q = vec2(p.z + p.x, p.y + p.x) * 14.0; return (hash(floor(q)) - 0.5) * 0.45 * fine(q);`,
    shell: `vec2 q = vec2(p.x + p.z, p.y) * 34.0; return vnoise(q) * 0.16 * fine(q);`,
  };
  const HEX = /* glsl */ `
    float netting(vec2 p){
      p /= 0.25; vec2 s = vec2(1.0, 1.7320508), h = s * 0.5;
      vec2 a = mod(p, s) - h, b = mod(p - h, s) - h, g = dot(a, a) < dot(b, b) ? a : b;
      g = abs(g); float edge = 0.5 - max(g.x, dot(g, vec2(0.5, 0.8660254)));
      float w = 0.1, px = max(fwidth(p.x), fwidth(p.y));
      return mix(1.0 - smoothstep(w - px * 0.6, w + px * 0.6, edge), 0.5, smoothstep(0.35, 0.8, px)); }`;
  const ENV = {
    mark: 0.2,
    cover: 0.5,
    leather: 0.62,
    stripe: 0.3,
    ball: 0.9,
    plate: 0.7,
  };
  function finish(mat, name, look) {
    const net = name === "mesh",
      skin = SKIN[name],
      metal = name === "frame" || name === "plate";
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = 1;
    mat.polygonOffsetUnits = 1;
    mat.envMapIntensity = ENV[name] ?? (mat.metalness > 0.4 ? 1.1 : 0.6);
    if (net) {
      mat.transparent = true;
      mat.depthWrite = false;
      mat.side = THREE.DoubleSide;
    }
    mat.customProgramCacheKey = () => `p4x-${net ? "net" : skin ? name : metal}`;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, look);
      sh.vertexShader = sh.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying vec3 vAt; varying vec2 vNet;",
        )
        .replace(
          "#include <project_vertex>",
          `#include <project_vertex>\nvAt = position;${net ? "vNet = uv * 32.0;" : ""}`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>\nvarying vec3 vAt; varying vec2 vNet; uniform vec3 uPale, uHot; uniform float uFade, uGlow;${NOISE}${net ? HEX : ""}${skin ? `\nfloat skin(vec3 p){ ${skin} }` : ""}`,
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>${skin ? "\ndiffuseColor.rgb *= 1.0 + skin(vAt);" : ""}`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>${metal ? "\n{ vec2 q = vec2(vAt.z * 0.9 + vAt.x * 0.35, vAt.y * 26.0 + vAt.x * 21.0); roughnessFactor += vnoise(q) * fine(q) * metalness * 0.09; }" : ""}`,
        )
        .replace(
          "#include <opaque_fragment>",
          /* glsl */ `
          float rim = pow(1.0 - clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0), 2.2);
          // Another part is picked: this one turns to a veil, and the picked part
          // shows through it even from inside the chair.
          outgoingLight = mix(outgoingLight, uPale * 0.8, uFade * 0.35);
          outgoingLight += uHot * uGlow * (0.04 + rim * 0.5);
          ${net ? "diffuseColor.a = netting(vNet);" : "diffuseColor.a = 1.0;"}
          gl_FragColor = vec4(outgoingLight, diffuseColor.a * mix(1.0, 0.2, uFade));`,
        );
    };
  }

  // Loading ----------------------------------------------------------------------
  let loader = null;
  const kept = new Map(); // the last few chairs, ready to come back at once
  async function unpack(url, tell, signal) {
    const sent = await fetch(url, { signal });
    if (!sent.ok) throw new Error(`${url}: ${sent.status}`);
    const total = Number(sent.headers.get("content-length")) || 0;
    const reader = sent.body.getReader(),
      chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      if (total) tell(clamp(got / total));
    }
    // Stored gzipped, because the host does not compress this kind of file. A
    // server that already unpacked it hands over the plain one.
    const blob = new Blob(chunks);
    if (chunks[0]?.[0] !== 0x1f) return blob.arrayBuffer();
    return new Response(
      blob.stream().pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer();
  }

  async function build(m, tell, signal) {
    if (!loader) {
      const { GLTFLoader, MeshoptDecoder } =
        await import("/js/vendor/three-0.170.0/gltf-loader.min.js");
      loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
    }
    const data = await unpack(m.model, tell, signal);
    const file = (await loader.parseAsync(data, "")).scene;
    file.updateMatrixWorld(true);
    const batec = m.group === "batec",
      old = m.handle === "thunder-pickleball";
    const group = new THREE.Group(),
      pieces = [],
      frames = [];
    const v = new THREE.Vector3(),
      inches = new THREE.Matrix4().makeScale(39.3701, 39.3701, 39.3701);
    const size = m.group === "youth" ? 0.84 : 1;
    const named = [];
    file.traverse((n) => n.name && !n.name.endsWith("__lines") && named.push(n));
    for (const node of named) {
      const [kind, side] = node.name.split("_");
      const how = PIECE[kind];
      // The paddle and ball in the older file belong to the other page.
      if (!how || !file.getObjectByName(`${node.name}__lines`)) continue;
      const s = side === "r" ? -1 : 1;
      const [at, tilt] = old
        ? V2[node.name] || [[0, 0, 0], 0]
        : [node.userData.at, node.userData.tilt];
      const home = new THREE.Matrix4()
        .makeRotationZ(tilt)
        .setPosition(...at)
        .invert()
        .multiply(inches);
      const open = (n) => {
        const mx = home.clone().multiply(n.matrixWorld),
          src = n.geometry.attributes.position,
          out = new Float32Array(src.count * 3);
        for (let k = 0; k < src.count; k++)
          v.fromBufferAttribute(src, k)
            .applyMatrix4(mx)
            .toArray(out, k * 3);
        return [out, mx];
      };
      const look = {
        uPale: { value: PALE },
        uHot: { value: HOT },
        uFade: { value: 0 },
        uGlow: { value: 0 },
      };
      const outer = new THREE.Group(),
        lean = new THREE.Group(),
        spin = new THREE.Group();
      outer.add(lean);
      lean.add(spin);
      const box = new THREE.Box3(),
        solids = [];
      node.traverse((n) => {
        if (!n.isMesh) return;
        const [pos, mx] = open(n),
          g = n.geometry.clone(),
          turn = new THREE.Matrix3().getNormalMatrix(mx),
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
        const name = n.material.name,
          mat = n.material.clone();
        finish(mat, name, look);
        if (name === "frame" || name === "weld") frames.push(mat);
        const mesh = new THREE.Mesh(g, mat);
        mesh.castShadow = name !== "mesh";
        mesh.receiveShadow = true;
        solids.push(mesh);
        spin.add(mesh);
      });
      const segs = [];
      file.getObjectByName(`${node.name}__lines`).traverse((n) => {
        if (!n.geometry) return;
        const [pos] = open(n),
          ix = n.geometry.index,
          count = ix ? ix.count : pos.length / 3;
        for (let k = 0; k < count; k++) {
          const i = (ix ? ix.getX(k) : k) * 3;
          segs.push(pos[i], pos[i + 1], pos[i + 2]);
        }
      });
      const edges = lineMesh(segs, lineMat(false)),
        lead = lineMesh(dashes, lineMat(true));
      edges.renderOrder = 2;
      lead.renderOrder = 3;
      spin.add(edges);
      group.add(outer, lead);
      // Under a Batec the chair is the thing it holds on to, so it stays whole.
      const still = batec && !BATEC.has(kind);
      const off = still
        ? [0, 0, 0]
        : how.out
          ? [s * Math.cos(tilt) * how.out, s * Math.sin(tilt) * how.out, 0]
          : how.off
            ? [side ? s * how.off[0] : 0, how.off[1], how.off[2]]
            : [0, 0, 0];
      const mid = box.getCenter(new THREE.Vector3());
      pieces.push({
        name: node.name,
        kind,
        part: still ? "chair" : how.part,
        at: new THREE.Vector3(...at),
        tilt,
        off: new THREE.Vector3(...off).multiplyScalar(size),
        rot:
          still || !how.rot ? [0, 0, 0] : [how.rot[0], how.rot[1] * s, how.rot[2] * s],
        spin: still ? 0 : (how.spin || 0) * s,
        when: how.when ?? null,
        outer,
        lean,
        turn: spin,
        solids,
        edges,
        lead,
        look,
        box,
        mid,
        home: mid
          .clone()
          .applyAxisAngle(new THREE.Vector3(0, 0, 1), tilt)
          .add(outerAt(at)),
        glow: 0,
        fade: 0,
      });
    }
    const chair = { m, group, pieces, frames, pins: new Map(), size };
    for (const [part] of m.parts) chair.pins.set(part, anchor(chair, part));
    chair.shape = [0, 1].map((t) => measure(chair, t));
    return chair;
  }
  const outerAt = (at) => new THREE.Vector3(...at);

  // The point of a piece nearest to a place in its box.
  function anchor(chair, part) {
    const [, , , , name, [x, y, z]] = LOOK[part];
    const g =
      chair.pieces.find((p) => p.name === name) ||
      chair.pieces.find((p) => p.part === part);
    if (!g) return null;
    const c = g.mid,
      h = g.box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const want = new THREE.Vector3(c.x + x * h.x, c.y + y * h.y, c.z + z * h.z);
    const best = new THREE.Vector3(),
      v = new THREE.Vector3();
    let near = Infinity;
    for (const mesh of g.solids) {
      const src = mesh.geometry.attributes.position;
      for (let k = 0; k < src.count; k += 2) {
        const d = v.fromBufferAttribute(src, k).distanceToSquared(want);
        if (d < near) {
          near = d;
          best.copy(v);
        }
      }
    }
    return { g, at: best };
  }

  function pose(chair, t) {
    // Room under a chair in pieces: the whole thing floats up a little.
    chair.group.position.y = smooth(t) * 5 * chair.size;
    for (const g of chair.pieces) {
      const k = g.when == null ? 0 : smooth(seg(t, g.when, g.when + 0.62));
      g.k = k;
      g.outer.position.copy(g.at).addScaledVector(g.off, k);
      g.outer.rotation.set(g.rot[0] * k, g.rot[1] * k, g.rot[2] * k);
      g.lean.rotation.z = g.tilt;
      g.turn.rotation.x = g.spin * k;
    }
    chair.group.updateMatrixWorld(true);
  }

  // How wide and tall the chair is, built and apart, so it always fits.
  function measure(chair, t) {
    pose(chair, t);
    const all = new THREE.Box3(),
      one = new THREE.Box3();
    for (const g of chair.pieces)
      all.union(one.copy(g.box).applyMatrix4(g.turn.matrixWorld));
    const mid = all.getCenter(new THREE.Vector3());
    let r = 0;
    for (const g of chair.pieces) {
      one.copy(g.box).applyMatrix4(g.turn.matrixWorld);
      for (const x of [one.min.x, one.max.x])
        for (const z of [one.min.z, one.max.z])
          r = Math.max(r, Math.hypot(x - mid.x, z - mid.z));
    }
    return { mid, r: r * 0.9, h: (all.max.y - all.min.y) / 2 };
  }

  function paint(chair, name) {
    const p = PAINTS[name] || PAINTS.brushed;
    chair.paint = name;
    for (const mat of chair.frames) {
      mat.color.set(p.hex);
      mat.metalness = p.metal ?? 0.3;
      mat.roughness = p.rough ?? 0.24;
    }
    wake();
  }

  // State --------------------------------------------------------------------------
  const st = {
    chair: null,
    t: 0,
    target: 0,
    intro: 0,
    part: null,
    yaw: HOME.yaw,
    pitch: HOME.pitch,
    dragYaw: 0,
    dragPitch: 0,
    vYaw: 0,
    zoom: 1,
    zoomTo: 1,
    dist: 0,
    cover: 0,
    look: new THREE.Vector3(0, 13, 2),
    posed: -1,
    on: false,
    last: 0,
    quiet: 0,
    raf: 0,
    spun: false,
  };
  let W = 1,
    H = 1,
    sharp = 2,
    pace = 16;
  const turnTo = (from, to, k) =>
    from + (((((to - from) % 360) + 540) % 360) - 180) * k;
  const tmp = new THREE.Vector3(),
    tmp2 = new THREE.Vector3();

  function pinAt(part, out) {
    const p = st.chair.pins.get(part);
    return p ? p.g.turn.localToWorld(out.copy(p.at)) : null;
  }

  function aim(k) {
    const { chair } = st,
      t = Math.max(st.t, st.intro),
      v = st.part ? LOOK[st.part] : null;
    const [a, b] = chair.shape,
      e = smooth(t);
    st.yaw = turnTo(st.yaw, v ? v[0] : (chair.m.yaw ?? HOME.yaw), k);
    st.pitch = lerp(st.pitch, v ? v[1] : HOME.pitch, k);
    const want = tmp2.lerpVectors(a.mid, b.mid, e);
    // Seen from close, a phone's narrow stage needs the whole width of a chair in
    // pieces; a wide one has room to spare.
    const r = lerp(a.r, b.r * (camera.aspect < 1.2 ? 1.04 : 0.89), e),
      h = lerp(a.h, b.h, e);
    if (v && pinAt(st.part, tmp)) want.lerp(tmp, v[3]);
    st.look.lerp(want, k);
    const pitch = clamp(st.pitch + st.dragPitch, -4, 80) * RAD,
      yaw = (st.yaw + st.dragYaw) * RAD;
    const tan = Math.tan((camera.fov * RAD) / 2),
      room = ui.room();
    const across = r / (tan * camera.aspect * room[0]),
      up =
        (h * Math.cos(pitch) + r * lerp(1, 0.7, e) * Math.sin(Math.abs(pitch))) /
        (tan * room[1]);
    let dist = Math.max(across, up) + r * lerp(0.24, 0.1, e);
    if (v) dist *= v[2] * lerp(1, 1.06, e);
    // The words of a picked part cover the foot of a phone's stage: the picture
    // moves up into what is left.
    st.cover = lerp(st.cover, ui.cover(), k);
    dist /= 1 - (0.7 * st.cover) / H;
    if (st.cover > 0.5) camera.setViewOffset(W, H, 0, st.cover / 2, W, H);
    else if (camera.view && camera.view.enabled) camera.clearViewOffset();
    st.dist = st.dist ? lerp(st.dist, dist, k) : dist;
    st.zoom = lerp(st.zoom, st.zoomTo, Math.min(1, k * 2.4));
    const d = st.dist / st.zoom;
    camera.position.set(
      st.look.x + Math.sin(yaw) * Math.cos(pitch) * d,
      Math.max(1, st.look.y + Math.sin(pitch) * d),
      st.look.z + Math.cos(yaw) * Math.cos(pitch) * d,
    );
    camera.lookAt(st.look);
    camera.updateMatrixWorld();
  }

  function shade(k) {
    const t = Math.max(st.t, st.intro);
    for (const g of st.chair.pieces) {
      const mine = st.part && g.part === st.part,
        other = st.part && !mine;
      g.glow = lerp(g.glow, mine ? 1 : 0, k);
      g.fade = lerp(g.fade, other ? 1 : 0, k);
      if (g.fade < 0.01) g.fade = 0;
      for (const m of g.solids)
        if (m.material.name !== "mesh") m.material.transparent = g.fade > 0;
      g.look.uGlow.value = g.glow * 0.5;
      g.look.uFade.value = g.fade;
      const u = g.edges.material.uniforms,
        apart = smooth(seg(t, 0.05, 0.7));
      u.uCol.value.copy(INK).lerp(HOT, g.glow);
      u.uA.value = Math.max(
        apart * 0.34 * (1 - g.fade * 0.5),
        g.glow * 0.75,
        g.fade * 0.26,
      );
      u.uW.value = lerp(0.42, 0.62, g.glow);
      g.edges.visible = u.uA.value > 0.01;
      const l = g.lead.material.uniforms;
      g.lead.visible = g.k > 0.12;
      if (g.lead.visible) {
        g.turn.localToWorld(l.uFrom.value.copy(g.mid));
        l.uTo.value.copy(g.home);
        l.uTo.value.y += st.chair.group.position.y;
        l.uA.value = 0.42 * smooth(seg(g.k, 0.12, 0.6)) * (1 - g.fade);
        l.uW.value = 0.5;
      }
    }
  }

  const ray = new THREE.Vector3();
  function overlay() {
    for (const [part, el] of ui.pins) {
      const p = pinAt(part, tmp);
      if (!p) {
        el.hidden = true;
        continue;
      }
      // Pins on the far side of the chair step back.
      const far = ray
        .copy(p)
        .sub(st.look)
        .dot(tmp2.copy(camera.position).sub(st.look).normalize());
      p.project(camera);
      const x = (p.x * 0.5 + 0.5) * W,
        y = (-p.y * 0.5 + 0.5) * H;
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      el.classList.toggle("is-far", far < -7 && part !== st.part);
      const out = x < 14 || y < 14 || x > W - 14 || y > H - 14;
      el.classList.toggle("is-out", out);
    }
  }

  function draw() {
    const t = Math.max(st.t, st.intro);
    if (Math.abs(t - st.posed) > 1e-4) {
      pose(st.chair, t);
      st.posed = t;
      renderer.shadowMap.needsUpdate = true;
      contact(st.chair.group);
    }
  }
  function show() {
    renderer.render(scene, camera);
    overlay();
  }

  function resize() {
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    if (!W || !H) return;
    const dpr = CAPTURE ? devicePixelRatio : Math.min(devicePixelRatio || 1, sharp);
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    shared.uPx.value = dpr;
    res.set(W * dpr, H * dpr);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    st.dist = 0;
    wake();
  }

  function frame(now) {
    st.raf = 0;
    if (!st.on || !st.chair) return;
    const gap = st.last ? now - st.last : 16,
      dt = Math.min(0.05, gap / 1000);
    st.last = now;
    // Slow for a good while, not one hiccup: draw fewer pixels, keep the motion.
    if (gap < 1500) pace = lerp(pace, Math.min(gap, 250), 0.04);
    if (pace > 36 && sharp > 1) {
      sharp = Math.max(1, Math.min(sharp, devicePixelRatio || 1) - 0.5);
      pace = 16;
      resize();
    }
    const ease = (rate) => (REDUCED ? 1 : 1 - Math.exp(-dt * rate));
    const before = [st.t, st.intro, st.dist, st.zoom, st.dragYaw];
    st.t = lerp(st.t, st.target, ease(ui.sliding() ? 18 : 4.2));
    if (Math.abs(st.t - st.target) < 0.0006) st.t = st.target;
    st.intro = REDUCED ? 0 : Math.max(0, st.intro - dt * 0.62);
    if (!hand && Math.abs(st.vYaw) > 0.02) {
      st.dragYaw += st.vYaw * dt * 60;
      st.vYaw *= Math.pow(0.02, dt);
    }
    draw();
    shade(ease(8));
    aim(ease(4));
    show();
    const after = [st.t, st.intro, st.dist, st.zoom, st.dragYaw];
    const moved = hand || after.some((x, i) => Math.abs(x - before[i]) > 0.0005);
    st.quiet = moved ? 0 : st.quiet + gap / 1000;
    if (st.quiet < 1.4) wake(true);
  }
  function wake(keep) {
    if (!keep) st.quiet = 0;
    if (st.on && st.chair && !st.raf) {
      if (!keep) st.last = 0;
      st.raf = requestAnimationFrame(frame);
    }
  }

  // Choosing a chair -------------------------------------------------------------
  let asked = null;
  async function choose(handle, paintName) {
    asked?.abort();
    const ask = (asked = new AbortController());
    const m = models.get(handle);
    let chair = kept.get(handle);
    if (!chair) {
      ui.busy(m, 0);
      chair = await build(m, (p) => ask.signal.aborted || ui.busy(m, p), ask.signal);
      if (ask.signal.aborted) return null;
      kept.set(handle, chair);
    } else {
      kept.delete(handle); // newest last
      kept.set(handle, chair);
    }
    if (st.chair && st.chair !== chair) scene.remove(st.chair.group);
    for (const [name, c] of kept) {
      if (kept.size <= 4) break;
      if (c === chair) continue;
      c.group.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
      kept.delete(name);
    }
    st.chair = chair;
    scene.add(chair.group);
    paint(chair, paintName);
    st.part = null;
    st.posed = -1;
    st.dist = 0;
    st.dragYaw = st.dragPitch = st.vYaw = 0;
    st.zoom = st.zoomTo = 1;
    st.yaw = (m.yaw ?? HOME.yaw) + (REDUCED || CAPTURE ? 0 : 26);
    st.look.copy(chair.shape[0].mid);
    // It comes together as it arrives.
    st.intro = REDUCED || CAPTURE ? 0 : 0.55;
    for (const g of chair.pieces) g.glow = g.fade = 0;
    ui.busy(null);
    wake();
    return chair;
  }

  // Hands ----------------------------------------------------------------------------
  let hand = null,
    engaged = false;
  const touches = new Map();
  const ears = new AbortController(),
    on = { signal: ears.signal };
  const zoomBy = (k) => {
    st.zoomTo = clamp(st.zoomTo * k, 0.7, 3.2);
    wake();
  };
  const span = () => {
    const [a, b] = [...touches.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button) return;
      engaged = true;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) {
        hand = { pinch: span(), zoom: st.zoomTo };
        return;
      }
      if (touches.size > 2) return;
      hand = { x: e.clientX, y: e.clientY, id: e.pointerId };
      st.vYaw = 0;
      if (e.pointerType === "mouse") canvas.setPointerCapture(e.pointerId);
      root.classList.add("is-dragging");
    },
    on,
  );
  addEventListener(
    "pointermove",
    (e) => {
      const p = touches.get(e.pointerId);
      if (!p || !hand) return;
      p.x = e.clientX;
      p.y = e.clientY;
      if (hand.pinch) {
        if (touches.size === 2)
          st.zoomTo = clamp((hand.zoom * span()) / Math.max(20, hand.pinch), 0.7, 3.2);
        return wake();
      }
      if (e.pointerId !== hand.id) return;
      const dx = e.clientX - hand.x,
        dy = e.clientY - hand.y;
      hand.x = e.clientX;
      hand.y = e.clientY;
      st.dragYaw -= dx * 0.42;
      st.vYaw = REDUCED ? 0 : -dx * 0.2;
      // On touch the page keeps up and down swipes, so only a mouse tilts the view.
      if (e.pointerType !== "touch")
        st.dragPitch = clamp(st.dragPitch + dy * 0.28, -24, 66);
      wake();
    },
    on,
  );
  const drop = (e) => {
    if (!touches.delete(e.pointerId)) return;
    if (e.type === "pointercancel") st.vYaw = 0;
    if (!touches.size || hand?.pinch) hand = null;
    if (!hand) root.classList.remove("is-dragging");
    wake();
  };
  addEventListener("pointerup", drop, on);
  addEventListener("pointercancel", drop, on);
  canvas.addEventListener("pointerleave", () => touches.size || (engaged = false), on);
  // The wheel zooms on a trackpad pinch, or once the stage has been touched, so a
  // page scroll that passes over the chair stays a page scroll.
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey && !engaged) return;
      e.preventDefault();
      zoomBy(Math.exp(-clamp(e.deltaY, -60, 60) * (e.ctrlKey ? 0.012 : 0.003)));
    },
    { passive: false, ...on },
  );
  canvas.addEventListener(
    "keydown",
    (e) => {
      const act = {
        ArrowLeft: () => (st.dragYaw += 15),
        ArrowRight: () => (st.dragYaw -= 15),
        ArrowUp: () => (st.dragPitch = clamp(st.dragPitch + 8, -24, 66)),
        ArrowDown: () => (st.dragPitch = clamp(st.dragPitch - 8, -24, 66)),
        "+": () => zoomBy(1.2),
        "=": () => zoomBy(1.2),
        "-": () => zoomBy(1 / 1.2),
      }[e.key];
      if (!act || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      act();
      wake();
    },
    on,
  );

  const fit = new ResizeObserver(resize);
  fit.observe(canvas);
  const seen = new IntersectionObserver(
    (es) => {
      st.on = es[es.length - 1].isIntersecting || CAPTURE;
      wake();
    },
    { rootMargin: "10% 0px" },
  );
  seen.observe(canvas);
  canvas.addEventListener("webglcontextlost", () => {
    // Phones take the GPU back at times. The picture and the words carry on.
    ears.abort();
    fit.disconnect();
    seen.disconnect();
    cancelAnimationFrame(st.raf);
    st.on = false;
    ui.lost();
  });
  resize();

  return {
    st,
    choose,
    paint: (name) => st.chair && paint(st.chair, name),
    apart(t) {
      st.target = clamp(t);
      wake();
    },
    part(name) {
      st.part = name;
      if (name) {
        st.dragYaw = st.dragPitch = st.vYaw = 0;
        st.zoomTo = 1;
      }
      wake();
    },
    zoomBy,
    reset() {
      st.dragYaw = ((((st.dragYaw + 180) % 360) + 360) % 360) - 180;
      const from = [st.dragYaw, st.dragPitch],
        t0 = performance.now();
      st.vYaw = 0;
      st.zoomTo = 1;
      const back = (now) => {
        if (hand) return;
        const k = REDUCED ? 1 : clamp((now - t0) / 550);
        st.dragYaw = lerp(from[0], 0, smooth(k));
        st.dragPitch = lerp(from[1], 0, smooth(k));
        wake();
        if (k < 1) requestAnimationFrame(back);
      };
      requestAnimationFrame(back);
    },
    // One exact frame, for stills and checks.
    shot({
      t = 0,
      part = null,
      yaw,
      pitch,
      only = null,
      floor = true,
      sun = true,
      zoom = 1,
      look,
      dist,
    } = {}) {
      resize();
      cancelAnimationFrame(st.raf);
      st.raf = 0;
      st.on = false;
      Object.assign(st, { t, target: t, intro: 0, part, zoom, zoomTo: zoom });
      Object.assign(st, { dragYaw: 0, dragPitch: 0, vYaw: 0, dist: 0, posed: -1 });
      for (const g of st.chair.pieces) g.outer.visible = !only || only.includes(g.kind);
      draw();
      shade(1);
      aim(1);
      if (yaw != null) {
        st.dragYaw = yaw - st.yaw;
        st.dragPitch = (pitch ?? st.pitch) - st.pitch;
        aim(1);
      }
      if (look) {
        st.look.set(...look);
        const y = yaw * RAD,
          p = pitch * RAD;
        camera.position.set(
          look[0] + Math.sin(y) * Math.cos(p) * dist,
          look[1] + Math.sin(p) * dist,
          look[2] + Math.cos(y) * Math.cos(p) * dist,
        );
        camera.lookAt(st.look);
        camera.updateMatrixWorld();
      }
      for (const o of scene.children)
        if (o.isMesh) o.visible = floor && (sun || o !== cast);
      show();
    },
  };
}

// The page around it ----------------------------------------------------------------
// Everything here works with or without the 3D: the picture, the words, the
// facts, the links, the filter and the address bar.
function workshop() {
  const models = new Map(
    JSON.parse(document.getElementById("p4xModels").textContent).map((m) => [
      m.handle,
      m,
    ]),
  );
  const $ = (s) => root.querySelector(s);
  const el = {
    name: $("[data-name]"),
    blurb: $("[data-blurb]"),
    drawn: $("[data-drawn]"),
    parts: $("[data-parts]"),
    pins: $("[data-pins]"),
    still: $("[data-still]"),
    load: $("[data-load]"),
    loadText: $("[data-load-text]"),
    loadBar: $("[data-load-bar]"),
    toggle: $("[data-toggle]"),
    range: $("[data-range]"),
    finish: $("[data-finish]"),
    swatches: $("[data-swatches]"),
    paintName: $("[data-paint-name]"),
    buy: $("[data-buy]"),
    say: $("[data-say]"),
    caption: $("[data-caption]"),
    rail: document.querySelector("[data-rail]"),
  };
  const paints = JSON.parse(document.getElementById("p4xPaints").textContent);
  const cards = [...document.querySelectorAll("[data-pick]")];
  const filters = [...document.querySelectorAll("[data-filter]")];
  const chosen = {}; // the finish picked for each chair, kept while the page is open
  const pins = new Map();
  let now = null,
    part = null,
    live = null,
    apart = 0,
    slide = 0;

  const ui = {
    pins,
    // How much of the stage the chair may fill, across and up.
    cover: () => el.caption.offsetHeight,
    room: () => (innerWidth < 900 ? [0.94, 0.86] : [0.9, 0.84]),
    sliding: () => performance.now() - slide < 260,
    busy(m, p) {
      root.classList.toggle("is-loading", Boolean(m));
      if (!m) return;
      el.loadText.textContent = `Rolling in the ${m.name}`;
      el.loadBar.style.transform = `scaleX(${Math.max(0.04, p).toFixed(3)})`;
    },
    lost() {
      live = null;
      root.classList.remove("is-live", "is-loading");
      root.classList.add("is-fallback");
    },
  };

  function setPart(name, speak) {
    part = name;
    root.classList.toggle("has-part", Boolean(name));
    for (const li of el.parts.children) {
      const on = li.dataset.part === name;
      li.classList.toggle("is-on", on);
      li.firstElementChild.setAttribute("aria-expanded", String(on));
    }
    for (const [k, b] of pins) b.setAttribute("aria-pressed", String(k === name));
    live?.part(name);
    // On a phone the list is below the stage, so the words also sit in it.
    const p = now.parts.find(([k]) => k === name);
    el.caption.firstElementChild.textContent = p ? p[1] : "";
    el.caption.lastElementChild.textContent = p ? p[2] : "";
    if (speak) el.say.textContent = p ? `${p[1]}. ${p[2]}` : "";
  }
  function setApart(t, fromRange) {
    apart = t;
    live?.apart(t);
    const pct = Math.round(t * 100);
    if (!fromRange) el.range.value = pct;
    el.range.style.setProperty("--p", `${pct}%`);
    el.range.setAttribute(
      "aria-valuetext",
      pct === 0 ? "Built" : pct === 100 ? "Taken apart" : `${pct} percent apart`,
    );
    el.toggle.textContent = t > 0.5 ? "Build it" : "Take it apart";
  }
  function setPaint(name) {
    chosen[now.handle] = name;
    live?.paint(name);
    for (const b of el.swatches.children)
      b.setAttribute("aria-pressed", String(b.dataset.paint === name));
    el.paintName.textContent = paints[name];
  }

  function fill(m) {
    now = m;
    el.name.textContent = m.name;
    el.blurb.textContent = m.blurb;
    el.drawn.textContent = m.drawn ? `Drawn with ${m.drawn}.` : "";
    el.drawn.hidden = !m.drawn;
    for (const dd of root.querySelectorAll("[data-spec]")) {
      dd.textContent = m.spec[dd.dataset.spec];
      dd.classList.toggle("is-quote", /^Custom/.test(dd.textContent));
    }
    for (const dt of root.querySelectorAll("[data-spec-label]"))
      dt.textContent = m.labels[dt.dataset.specLabel];
    el.buy.href = m.url;
    el.buy.dataset.out = m.out;
    el.buy.textContent = `See it at PER4MAX`;
    el.buy.setAttribute("aria-label", `See the ${m.name} at PER4MAX`);
    el.still.src = m.still;
    el.still.alt = `Our 3D illustration of the ${m.name}`;
    el.parts.replaceChildren(
      ...m.parts.map(([key, title, text], i) => {
        const li = document.createElement("li"),
          b = document.createElement("button"),
          p = document.createElement("p");
        li.dataset.part = key;
        b.type = "button";
        b.textContent = title;
        b.setAttribute("aria-expanded", "false");
        b.addEventListener("click", () => setPart(part === key ? null : key));
        p.textContent = text;
        li.append(b, p);
        li.style.setProperty("--n", `"${i + 1}"`);
        return li;
      }),
    );
    pins.clear();
    el.pins.replaceChildren(
      ...m.parts.map(([key, title], i) => {
        const b = document.createElement("button"),
          dot = document.createElement("i");
        b.type = "button";
        b.className = "cat-pin";
        b.setAttribute("aria-label", title);
        b.setAttribute("aria-pressed", "false");
        dot.textContent = i + 1;
        b.append(dot);
        b.addEventListener("click", () => setPart(part === key ? null : key, true));
        pins.set(key, b);
        return b;
      }),
    );
    el.finish.hidden = !m.paints.length;
    el.swatches.replaceChildren(
      ...m.paints.map((key) => {
        const b = document.createElement("button"),
          dot = document.createElement("i");
        b.type = "button";
        b.dataset.paint = key;
        b.setAttribute("aria-label", paints[key]);
        dot.style.background = SWATCH[key] || PAINTS[key].hex;
        b.append(dot);
        b.addEventListener("click", () => setPaint(key));
        return b;
      }),
    );
    if (m.paints.length) setPaint(chosen[m.handle] || m.paint);
    for (const c of cards) {
      const on = c.dataset.pick === m.handle;
      if (c.closest("[data-rail]")) {
        c.setAttribute("aria-pressed", String(on));
        // Scroll the rail, never the page.
        if (on) {
          const box = c.getBoundingClientRect(),
            view = el.rail.getBoundingClientRect();
          el.rail.scrollBy({
            left: box.left - view.left - (view.width - box.width) / 2,
            behavior: REDUCED ? "auto" : "smooth",
          });
        }
      }
    }
  }

  async function pick(handle, { push = true, scroll = false } = {}) {
    const m = models.get(handle);
    if (!m) return;
    if (m !== now) {
      part = null;
      fill(m);
      setPart(null);
      setApart(0);
      root.classList.remove("is-live");
      if (push) {
        const to = new URL(location.href);
        to.searchParams.set("model", handle);
        history.replaceState(history.state, "", to);
      }
    }
    if (scroll)
      root.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth", block: "start" });
    if (!live || (root.classList.contains("is-live") && live.st.chair?.m === m)) return;
    try {
      const shown = await live.choose(handle, chosen[handle] || m.paint);
      if (shown && now === m) {
        for (const [key, b] of pins) if (!shown.pins.get(key)) b.hidden = true;
        root.classList.add("is-live");
      }
    } catch (err) {
      if (err.name === "AbortError") return;
      console.error("catalog stage:", err);
      ui.busy(null);
      // The picture stays up; the next chair can still load.
    }
  }

  function filter(group) {
    for (const f of filters)
      f.setAttribute("aria-pressed", String(f.dataset.filter === group));
    for (const li of el.rail.querySelectorAll("li"))
      li.hidden = group !== "all" && li.dataset.group !== group;
    el.rail.scrollTo({ left: 0 });
    // Keep the stage on something the rail still shows.
    if (group !== "all" && now.group !== group)
      pick([...models.values()].find((m) => m.group === group).handle);
  }
  for (const f of filters) f.addEventListener("click", () => filter(f.dataset.filter));
  for (const c of cards)
    c.addEventListener("click", () => {
      const inRail = Boolean(c.closest("[data-rail]"));
      if (!inRail) {
        const g = filters.find((f) => f.getAttribute("aria-pressed") === "true");
        const to = models.get(c.dataset.pick).group;
        if (g && g.dataset.filter !== "all" && g.dataset.filter !== to) filter("all");
      }
      pick(c.dataset.pick, { scroll: !inRail });
    });
  el.toggle.addEventListener("click", () => {
    if (part) setPart(null);
    setApart(apart > 0.5 ? 0 : 1);
  });
  el.range.addEventListener("input", () => {
    slide = performance.now();
    setApart(el.range.value / 100, true);
  });
  $("[data-zoom-in]").addEventListener("click", () => live?.zoomBy(1.28));
  $("[data-zoom-out]").addEventListener("click", () => live?.zoomBy(1 / 1.28));
  $("[data-reset]").addEventListener("click", () => {
    setPart(null);
    live?.reset();
  });
  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && part) setPart(null);
  });

  const asked = new URLSearchParams(location.search).get("model");
  pick(models.has(asked) ? asked : root.dataset.catalog, { push: false });
  root.classList.add("is-ready");

  const webgl = (() => {
    try {
      return Boolean(document.createElement("canvas").getContext("webgl2"));
    } catch {
      return false;
    }
  })();
  if (!webgl || (SAVE_DATA && !CAPTURE)) return ui.lost();
  const go = async () => {
    try {
      live = await stage(models, ui);
      if (CAPTURE) {
        root.classList.add("is-capture");
        window.__catalog = {
          handles: [...models.keys()],
          async shot({ model = now.handle, paint, ...how } = {}) {
            await pick(model, { push: false });
            if (paint) setPaint(paint);
            if (how.part) setPart(how.part);
            setApart(how.t || 0);
            live.shot(how);
          },
        };
        await pick(now.handle, { push: false });
        document.documentElement.dataset.catalogReady = "1";
      } else await pick(now.handle, { push: false });
    } catch (err) {
      console.error("catalog stage:", err);
      ui.lost();
    }
  };
  if (CAPTURE) return go();
  const near = new IntersectionObserver(
    (es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      near.disconnect();
      go();
    },
    { rootMargin: "60% 0px" },
  );
  near.observe(root);
}

if (root) workshop();
