// public/beta/hero-world.js — True-Ardia Impasto Oil-Painting WebGL2 Engine (v10)
// Lauderdale Lakes adaptive water-skiing hero.
//
// Core architecture (direct Ardia.dev shader pipeline port + cast micro-lattice):
//   - Unified Ardia 8-keyframe dark-to-light sunrise script (deep pre-dawn indigo night -> coral
//     first light -> peach dawn -> warm morning -> radiant celadon-cream & emerald-pine day)
//   - Zero dark-mode hue wash: linen-paper gallery canvas for all visitors, exact cool #9fd0bc
//     shadow bounce + per-layer fog protection (0.80 near hill, 0.69 mid hill, 0.65 near water, 0.60 cast)
//   - 2-attachment MRT scene pass at fixed 0.62x (sceneColor + sceneFlow, RGBA8, no MSAA, DEPTH24)
//   - Ardia 37-tap elliptical anisotropic Kuwahara + 35% pigment-step quantization (paintFs)
//     with tight cast clamp and zero-extra-fetch cast-proximity ring in paint.a
//   - Ardia cell-table pass (RGBA32F -> RGBA16F cell-local -> direct strokeShape fallback)
//   - Ardia full-res per-pixel impasto oil final pass (uRelief=0.55, dFdx/dFdy paint-lip normals,
//     diffuse*0.8, glossy oil specular, linen canvas weave, uReveal brush-front) + 6*dpr micro-stroke
//     lattice painting the 128 px/m gouache cast (boat, sit-skier, dock, 4 friends) right INTO the oil!
//   - Pure lush sunlit Ardia interactive grass (blades only) with Ardia DPR governor & 0 per-frame allocs

/* ==========================================================================
   1. Pure Simulation, Exact Ardia Color Script, Banded Tone Rule & Camera Math
      (DOM-free, imported directly by Node unit tests)
   ========================================================================== */

export const WORLD_SCALE = 1.0;
export const HAZE_SCALE = 12.0;
export const MIST_SCALE = 4.0;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0 || 1), 0, 1);
  return t * t * (3 - 2 * t);
};
const smooth01 = (x) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

function hexToLinear(hex) {
  const n = parseInt(hex.replace("#", ""), 16);
  return [
    (((n >> 16) & 255) / 255) ** 2.2,
    (((n >> 8) & 255) / 255) ** 2.2,
    ((n & 255) / 255) ** 2.2,
  ];
}

// Inline GLSL linear vec3 literal helper (matches Ardia's Z())
function lin(hex) {
  const [r, g, b] = hexToLinear(hex);
  return `vec3(${r.toFixed(5)}, ${g.toFixed(5)}, ${b.toFixed(5)})`;
}

// Verbatim Ardia.dev 8-keyframe sky & lighting table (Hero.pretty.js `Ae` / `je`)
const NIGHT_ROW = [
  "#2c416c", "#25375f", "#1b2a50", "#111b38", "#3b4f86",
  0.00, [0.34, 0.50, 0.72], 0.62, 14e-5, 7e-4, 1.0,
];

export const SKY_KEYS = [
  { p: 0.00, horizon: NIGHT_ROW[0], low: NIGHT_ROW[1], mid: NIGHT_ROW[2], top: NIGHT_ROW[3], glow: NIGHT_ROW[4], glowStrength: NIGHT_ROW[5], key: NIGHT_ROW[6], ambient: NIGHT_ROW[7], haze: NIGHT_ROW[8], mist: NIGHT_ROW[9], night: NIGHT_ROW[10] },
  { p: 0.06, horizon: "#e6998b", low: "#c98190", mid: "#9a83a8", top: "#7c85ab", glow: "#ff8a5c", glowStrength: 0.42, key: [0.95, 0.42, 0.26], ambient: 0.82, haze: 19e-5, mist: 12e-4, night: 0.0 },
  { p: 0.14, horizon: "#f4b08a", low: "#e3a8a0", mid: "#b8a7bd", top: "#919abb", glow: "#ffa064", glowStrength: 0.45, key: [1.35, 0.78, 0.46], ambient: 0.90, haze: 16e-5, mist: 7e-4, night: 0.0 },
  { p: 0.30, horizon: "#f7e5c2", low: "#f3e8d4", mid: "#e1e4dc", top: "#bccfd9", glow: "#ffcf7c", glowStrength: 0.26, key: [2.05, 1.62, 1.08], ambient: 1.00, haze: 11e-5, mist: 15e-5, night: 0.0 },
  { p: 0.58, horizon: "#f4ead6", low: "#ebe8dc", mid: "#d6e0e0", top: "#aec7d7", glow: "#ffe0a0", glowStrength: 0.20, key: [2.25, 1.92, 1.42], ambient: 1.05, haze: 1e-4, mist: 1e-4, night: 0.0 },
  { p: 0.84, horizon: "#f8c47c", low: "#f2cd9c", mid: "#e2bfa4", top: "#b9b0b6", glow: "#ffb35a", glowStrength: 0.50, key: [2.15, 1.30, 0.58], ambient: 0.95, haze: 16e-5, mist: 3e-4, night: 0.0 },
  { p: 0.92, horizon: "#ef9070", low: "#c96f76", mid: "#b36871", top: "#5d5281", glow: "#ff7a4f", glowStrength: 0.55, key: [1.05, 0.44, 0.30], ambient: 0.74, haze: 18e-5, mist: 8e-4, night: 0.15 },
  { p: 1.00, horizon: NIGHT_ROW[0], low: NIGHT_ROW[1], mid: NIGHT_ROW[2], top: NIGHT_ROW[3], glow: NIGHT_ROW[4], glowStrength: NIGHT_ROW[5], key: NIGHT_ROW[6], ambient: NIGHT_ROW[7], haze: NIGHT_ROW[8], mist: NIGHT_ROW[9], night: NIGHT_ROW[10] },
];

const SKY_LIN = new Float32Array(SKY_KEYS.length * 15);
for (let i = 0; i < SKY_KEYS.length; i++) {
  const k = SKY_KEYS[i];
  const cols = [k.horizon, k.low, k.mid, k.top, k.glow];
  for (let c = 0; c < 5; c++) {
    const rgb = hexToLinear(cols[c]);
    const o = i * 15 + c * 3;
    SKY_LIN[o] = rgb[0];
    SKY_LIN[o + 1] = rgb[1];
    SKY_LIN[o + 2] = rgb[2];
  }
}

export function createSkyBuffer() {
  return {
    skyHorizon: new Float32Array(3),
    skyLow: new Float32Array(3),
    skyMid: new Float32Array(3),
    skyTop: new Float32Array(3),
    glow: new Float32Array(3),
    keyColor: new Float32Array(3),
    sunCore: new Float32Array(3),
    sunRim: new Float32Array(3),
    ambient: 1,
    haze: 1e-4,
    mist: 1e-4,
    night: 0,
    topLuminance: 0,
  };
}

// Exact match to Ardia's `Ie(p)` — zero per-frame allocations!
export function evalSkyInto(p, out, glowBoost = 1.0) {
  const r = clamp(p, 0, 1);
  let i = 0;
  while (i < SKY_KEYS.length - 2 && SKY_KEYS[i + 1].p <= r) i++;
  const a = SKY_KEYS[i];
  const b = SKY_KEYS[i + 1];
  const s = smooth01((r - a.p) / Math.max(1e-6, b.p - a.p));
  const oa = i * 15;
  const ob = (i + 1) * 15;

  const night = lerp(a.night, b.night, s);
  const isNight = night > 0.5;
  const gate = smooth01(isNight ? Math.min(1, (night - 0.5) / 0.16) : Math.min(1, (0.5 - night) / 0.16));
  const glowStr = lerp(a.glowStrength, b.glowStrength, s) * glowBoost;

  for (let ch = 0; ch < 3; ch++) {
    out.skyHorizon[ch] = lerp(SKY_LIN[oa + ch], SKY_LIN[ob + ch], s);
    out.skyLow[ch] = lerp(SKY_LIN[oa + 3 + ch], SKY_LIN[ob + 3 + ch], s);
    out.skyMid[ch] = lerp(SKY_LIN[oa + 6 + ch], SKY_LIN[ob + 6 + ch], s);
    out.skyTop[ch] = lerp(SKY_LIN[oa + 9 + ch], SKY_LIN[ob + 9 + ch], s);
    out.glow[ch] = lerp(SKY_LIN[oa + 12 + ch], SKY_LIN[ob + 12 + ch], s) * glowStr;
    out.keyColor[ch] = lerp(a.key[ch], b.key[ch], s) * gate;
  }
  out.ambient = lerp(a.ambient, b.ambient, s);
  out.haze = lerp(a.haze, b.haze, s);
  out.mist = lerp(a.mist, b.mist, s);
  out.night = night;
  out.topLuminance = 0.2126 * out.skyTop[0] + 0.7152 * out.skyTop[1] + 0.0722 * out.skyTop[2];

  const dayWarm = smoothstep(0.04, 0.32, r <= 0.65 ? r : 1 - r);
  out.sunCore[0] = lerp(1.0, 0.96, dayWarm);
  out.sunCore[1] = lerp(0.32, 0.52, dayWarm);
  out.sunCore[2] = lerp(0.04, 0.03, dayWarm);
  out.sunRim[0] = lerp(0.79, 0.85, dayWarm);
  out.sunRim[1] = lerp(0.11, 0.30, dayWarm);
  out.sunRim[2] = lerp(0.02, 0.015, dayWarm);
  return out;
}

// Fritsch-Carlson monotone cubic spline (ported from Ardia `Be()`)
function buildMonotoneSpline(xs, ys) {
  const n = xs.length;
  const slopes = [];
  for (let i = 0; i < n - 1; i++) slopes.push((ys[i + 1] - ys[i]) / Math.max(1e-6, xs[i + 1] - xs[i]));
  const m = new Array(n);
  m[0] = slopes[0];
  m[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    m[i] = slopes[i - 1] * slopes[i] <= 0 ? 0 : (2 * slopes[i - 1] * slopes[i]) / (slopes[i - 1] + slopes[i]);
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && xs[i + 1] <= x) i++;
    const h = xs[i + 1] - xs[i];
    const u = (x - xs[i]) / h;
    const u2 = u * u;
    const u3 = u2 * u;
    return (
      (2 * u3 - 3 * u2 + 1) * ys[i] +
      (u3 - 2 * u2 + u) * h * m[i] +
      (-2 * u3 + 3 * u2) * ys[i + 1] +
      (u3 - u2) * h * m[i + 1]
    );
  };
}

// Unified Ardia dark-to-light sunrise knots:
//   0.0..0.6s: deep pre-dawn indigo hold (p=0.00) so the dark contrast registers!
//   2.6s: coral-rose first light (p=0.06, headline flips cream -> ink smoothly!)
//   4.0s: peach dawn (p=0.14)
//   6.2s: warm cream morning (p=0.30)
//   9.0s: Ardia radiant celadon-cream & emerald-pine day (p=0.58, settled)
const LIGHT_SPLINE = buildMonotoneSpline([0.0, 0.6, 2.6, 4.0, 6.2, 9.0], [0.00, 0.00, 0.06, 0.14, 0.30, 0.58]);

export function evalDayTimeline(elapsedSec, { seenBefore = false, hold = false, overrideP = null } = {}) {
  if (typeof overrideP === "number" && Number.isFinite(overrideP)) {
    const p = clamp(overrideP, 0, 1);
    const dayFrac = clamp(p / 0.58, 0, 1);
    return {
      p,
      day: dayFrac,
      sunT: smoothstep(0.05, 0.92, dayFrac),
      glintReveal: smoothstep(0.08, 0.65, dayFrac),
      boatEnter: dayFrac <= 0.04 ? 0 : smoothstep(0.14, 0.72, dayFrac),
      wheelchairRoll: smoothstep(0.18, 0.62, dayFrac),
      windFactor: lerp(0.42, 1.0, smooth01(dayFrac)),
    };
  }
  if (hold) {
    return { p: 0.0, day: 0.0, sunT: 0.0, glintReveal: 0.0, boatEnter: 0.0, wheelchairRoll: 0.0, windFactor: 0.42 };
  }
  if (seenBefore) {
    return {
      p: 0.58,
      day: 1.0,
      sunT: 1.0,
      glintReveal: 1.0,
      boatEnter: smoothstep(0.0, 2.4, elapsedSec),
      wheelchairRoll: 1.0,
      windFactor: 1.0,
    };
  }
  const t = Math.max(0, elapsedSec);
  const p = LIGHT_SPLINE(t);
  const day = clamp(p / 0.58, 0, 1);
  return {
    p,
    day,
    sunT: smoothstep(1.2, 8.6, t),
    glintReveal: smoothstep(1.6, 6.0, t),
    boatEnter: smoothstep(2.2, 7.0, t),
    wheelchairRoll: smoothstep(3.0, 6.6, t),
    windFactor: lerp(0.42, 1.0, smoothstep(0.6, 6.8, t)),
  };
}

// Analytic sky luminance matching Ardia's 7-band skyGradient (0-0.16, 0.12-0.55, 0.5-1.0)
function sampleSkyGradAt(sky, h, outRgb) {
  const s1 = smoothstep(0.0, 0.16, h);
  const s2 = smoothstep(0.12, 0.55, h);
  const s3 = smoothstep(0.50, 1.0, h);
  for (let ch = 0; ch < 3; ch++) {
    let c = lerp(sky.skyHorizon[ch], sky.skyLow[ch], s1);
    c = lerp(c, sky.skyMid[ch], s2);
    outRgb[ch] = lerp(c, sky.skyTop[ch], s3);
  }
}

const _lumA = new Float32Array(3);
const _lumB = new Float32Array(3);

export function evalSkyLuminanceAtH(sky, h) {
  const hc = clamp(h, 0, 1);
  const bandPos = hc * 7.0;
  const bandFloor = Math.floor(bandPos);
  const bandEdge = smoothstep(0.8, 1.0, bandPos - bandFloor);
  const bandH = clamp((bandFloor + bandEdge + 0.5) / 7.0, 0, 1);
  sampleSkyGradAt(sky, hc, _lumA);
  sampleSkyGradAt(sky, bandH, _lumB);
  const r = lerp(_lumA[0], _lumB[0], 0.82);
  const g = lerp(_lumA[1], _lumB[1], 0.82);
  const b = lerp(_lumA[2], _lumB[2], 0.82);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Verbatim Ardia headline contrast hysteresis rule (Hero.pretty.js `pick`)
export function pickTone(currentSkyTone, lumMin, lumMax) {
  const ink = (lumMin + 0.05) / 0.055;
  const cream = 0.85 / (lumMax + 0.05);
  return currentSkyTone === "light"
    ? (cream > ink * 1.25 || (ink < 3.0 && cream > ink)) ? "dark" : "light"
    : (ink > cream * 1.25 || (cream < 3.0 && ink > cream)) ? "light" : "dark";
}

// Compute 3D sun direction — rises smoothly inside the open sky gutter and holds rock-steady at rest!
export function evalSunState(sunT, { mobile = false, aspect = 1.6, sunXNorm = null } = {}) {
  const maxElev = mobile ? 8.2 : 13.0;
  const elevDeg = lerp(-1.2, maxElev, smooth01(sunT));
  const targetX = sunXNorm != null ? sunXNorm : mobile ? 0.61 : 0.49;
  const fovY = ((mobile ? 52 : 42) * Math.PI) / 180;
  const tanHalfX = Math.tan(fovY * 0.5) * Math.max(0.45, aspect);
  const ndcX = targetX * 2 - 1;
  const elevRad = (elevDeg * Math.PI) / 180;
  const cosE = Math.cos(elevRad);
  const restAzim = Math.atan(ndcX * tanHalfX);
  const dawnAzim = restAzim + (mobile ? -0.012 : -0.006);
  const azimRad = lerp(dawnAzim, restAzim, clamp(sunT, 0, 1));
  const dir = [Math.sin(azimRad) * cosE, Math.sin(elevRad), Math.cos(azimRad) * cosE];
  return { elevDeg, elevRad, azimRad, dir };
}

// Continuous C-infinity slalom carve
const TANH_16 = Math.tanh(1.6);
export function evalSlalom(t) {
  const omega = (Math.PI * 2) / 9.5;
  const theta = t * omega;
  const s = Math.sin(theta);
  const c = Math.cos(theta);
  const th = Math.tanh(1.6 * s);
  const pos = th / TANH_16;
  const vel = (1.6 * omega * c * (1 - th * th)) / TANH_16;
  const crossing = Math.exp(-(pos * pos) * 14.0);
  const hop = crossing * 0.085;
  const edgeRoll = Math.tanh(vel * 0.48) * 0.28 + pos * 0.06;
  return { pos, vel, crossing, hop, edgeRoll };
}

// Lively dock celebration for all 4 separated friends (0-floor hops; wheelchair grounded!)
export function evalCrowdPose(simTime, elapsedSec, cheerTriggeredAt, seatIndex, kind, motionScale = 1) {
  const age = elapsedSec - cheerTriggeredAt;
  const stagger = seatIndex * 0.14;
  const cheer =
    age >= stagger && age < stagger + 2.35
      ? smoothstep(stagger, stagger + 0.22, age) * (1 - smoothstep(stagger + 1.55, stagger + 2.35, age))
      : 0;
  const amp = clamp(motionScale, 0, 1);
  const idle = Math.sin(simTime * (1.7 + seatIndex * 0.24) + seatIndex * 1.35);

  if (kind === "wheelchair") {
    const wave = Math.sin(simTime * 5.6 + seatIndex) * cheer;
    return {
      hop: 0,
      squashY: 1,
      torsoLean: 0.06 * cheer * amp + 0.02 * idle * amp,
      armL: (0.25 + 1.35 * cheer + 0.18 * wave) * amp,
      armR: (0.22 + 1.28 * cheer - 0.18 * wave) * amp,
      headNod: 0.10 * Math.sin(simTime * 3.8 + seatIndex) * cheer * amp,
      wheelRock: Math.sin(simTime * 4.4) * 0.045 * cheer * amp,
    };
  }
  if (kind === "crutch") {
    const wave = Math.sin(simTime * 5.4 + 0.7) * cheer;
    return {
      hop: 0,
      squashY: 1 + 0.015 * cheer * amp,
      torsoLean: -0.05 * cheer * amp + 0.018 * idle * amp,
      armL: 0,
      armR: (0.35 + 1.62 * cheer + 0.22 * wave) * amp,
      headNod: 0.08 * idle * amp,
      wheelRock: 0,
    };
  }
  const freq = kind === "kid" ? 4.8 : 3.7;
  const phase = simTime * freq + seatIndex * 0.85;
  const bounce = Math.pow(Math.max(0, Math.sin(phase)), 1.65);
  const maxHop = kind === "kid" ? 0.19 : 0.095;
  const hop = bounce * maxHop * cheer * amp;
  const squashY = 1 + (bounce - 0.3) * 0.045 * cheer * amp;
  const wave = Math.sin(simTime * (kind === "kid" ? 7.2 : 5.8) + seatIndex * 1.1) * cheer;
  return {
    hop,
    squashY,
    torsoLean: 0.035 * Math.sin(simTime * 2.5 + seatIndex) * cheer * amp,
    armL: (0.30 + 1.68 * cheer + 0.24 * wave) * amp,
    armR: (0.28 + 1.62 * cheer - 0.24 * wave) * amp,
    headNod: 0.08 * Math.sin(phase) * cheer * amp,
    wheelRock: 0,
  };
}

function mat4Mul(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[r] * b[c * 4] +
        a[4 + r] * b[c * 4 + 1] +
        a[8 + r] * b[c * 4 + 2] +
        a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

export function buildCamera(width, height, mobile) {
  const aspect = width / Math.max(1, height);
  const fovY = ((mobile ? 52 : 42) * Math.PI) / 180;
  const camY = mobile ? 2.15 : 2.35;
  const pitch = ((mobile ? -1.4 : -1.6) * Math.PI) / 180;
  const near = 0.5;
  const far = 320.0;
  const f = 1 / Math.tan(fovY * 0.5);
  const nf = 1 / (near - far);

  const proj = new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, -(far + near) * nf, 1,
    0, 0, 2 * far * near * nf, 0,
  ]);

  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const view = new Float32Array([
    1, 0, 0, 0,
    0, cp, -sp, 0,
    0, sp, cp, 0,
    0, -camY * cp, camY * sp, 1,
  ]);

  return { aspect, fovY, f, camY, pitch, near, far, view, proj, viewProj: mat4Mul(proj, view) };
}

export function projectPoint(vp, x, y, z, width, height) {
  const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
  const cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
  const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
  const inv = 1 / (cw || 1e-6);
  return {
    x: (cx * inv * 0.5 + 0.5) * width,
    y: (1 - (cy * inv * 0.5 + 0.5)) * height,
    w: cw,
  };
}

export function unprojectToPlane(cam, px, py, width, height, planeY = 0) {
  const ndcX = (px / Math.max(1, width)) * 2 - 1;
  const ndcY = 1 - (py / Math.max(1, height)) * 2;
  const rcx = (ndcX * cam.aspect) / cam.f;
  const rcy = ndcY / cam.f;
  const rcz = 1.0;
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  const dx = rcx;
  const dy = rcy * cp - rcz * sp;
  const dz = rcy * sp + rcz * cp;
  if (Math.abs(dy) < 1e-5) return null;
  const t = (planeY - cam.camY) / dy;
  if (t <= 0.2) return null;
  return { x: dx * t, y: planeY, z: dz * t };
}

// Strict 1:1 perspective pocket solver — zero fake scale multipliers, dock strictly inset!
export function solveRigPlacement(width, height, uiRects, mobile) {
  const cam = buildCamera(width, height, mobile);
  let pocketLeft, pocketRight, pocketTop, pocketBottom;

  if (mobile) {
    pocketLeft = width * 0.08;
    pocketRight = width * 0.68;
    pocketTop = uiRects?.measured && uiRects.cardBottom > 0
      ? Math.max(height * 0.49, uiRects.cardBottom + 20)
      : height * 0.52;
    pocketBottom = uiRects?.measured && uiRects.actionsTop > 0
      ? Math.min(height * 0.63, uiRects.actionsTop - 44)
      : height * 0.62;
    if (pocketBottom < pocketTop + 28) pocketBottom = pocketTop + 38;
  } else {
    const leftEdge = uiRects?.measured && uiRects.leftColRight > 0
      ? uiRects.leftColRight + 16
      : width * 0.43;
    pocketLeft = clamp(leftEdge, width * 0.36, width * 0.50);
    pocketRight = width * 0.84;
    pocketTop = uiRects?.measured && uiRects.cardBottom > 0
      ? Math.max(height * 0.55, uiRects.cardBottom + 44)
      : height * 0.57;
    pocketBottom = height * 0.68;
    if (pocketBottom < pocketTop + 24) pocketBottom = pocketTop + 34;
  }

  const bandTopHit = unprojectToPlane(cam, width * 0.5, pocketTop + 14, width, height, 0);
  const bandBotHit = unprojectToPlane(cam, width * 0.5, pocketBottom - 8, width, height, 0);
  const zNearBand = clamp(bandBotHit ? bandBotHit.z : 19, 17, 34);
  const zFarBand = clamp(bandTopHit ? bandTopHit.z : 44, zNearBand + 4, 48);

  // Hybrid closer framing (v14): brings foreground sit-skier +25-28% closer into the open v13 lake
  // while keeping generous open water along the diagonal ski line and full dock clearance!
  const ropeLen = mobile ? 8.50 : 9.25;
  const carveBase = mobile ? 0.74 : 0.35;
  const carveAmp = mobile ? 0.11 : 0.20;
  const ropeDzRest = ropeLen * Math.sin(carveBase);
  const ropeDxRest = ropeLen * Math.cos(carveBase);
  const ropeDxMinCarve = ropeLen * Math.cos(carveBase - carveAmp);
  const boatBowRel = 2.58 + 0.30; // 5.20 m classic ski boat bow + surge
  const skiTailRel = -0.05 - ropeDxMinCarve - 0.42 - 0.96 - 0.30;

  let rigZ, boatZ, boatX, dockZ, dockX;
  if (mobile) {
    // Bisect foreground skier depth (rigZ) so [skiTail..boatBow] steps ~25% closer cleanly between
    // left spray margin and the right-shore cedar dock with ~1.9x skier-lengths of open water.
    const leftMarginPx = Math.max(20, width * 0.054);
    const minBowGapPx = Math.max(22, width * 0.062);
    const fits = (sz) => {
      const bz = sz + ropeDzRest;
      const dz = clamp(bz + 20.0, 58, 86);
      const rw = (dz * cam.aspect) / cam.f;
      const iw = (14 / Math.max(1, width)) * 2 * rw;
      const dx = rw - 3.12 - iw;
      const dockL = projectPoint(cam.viewProj, dx - 3.12, 0.5, dz, width, height).x;
      const maxBow = dockL - minBowGapPx;
      const tailW = ((leftMarginPx / Math.max(1, width)) * 2 - 1) * ((sz * cam.aspect) / cam.f);
      const bx = tailW - skiTailRel;
      const bowPx = projectPoint(cam.viewProj, bx + boatBowRel, 0.4, bz, width, height).x;
      return { ok: bowPx <= maxBow, bx, bz, dz, dx, bowPx, maxBow };
    };
    let lo = zNearBand, hi = 64;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) * 0.5;
      if (fits(mid).ok) hi = mid; else lo = mid;
    }
    rigZ = hi;
    const sol = fits(rigZ);
    boatZ = sol.bz;
    dockZ = sol.dz;
    dockX = sol.dx;
    const slackPx = Math.max(0, sol.maxBow - sol.bowPx);
    boatX = sol.bx + ((slackPx * 0.42) / Math.max(1, width)) * 2 * ((boatZ * cam.aspect) / cam.f);
  } else {
    const centerPx = (pocketLeft + pocketRight) * 0.5;
    const pocketW = Math.max(200, pocketRight - pocketLeft);
    const spanW = boatBowRel - skiTailRel;
    const zIdeal = (spanW * cam.f * height) / (2 * 0.90 * pocketW);
    rigZ = clamp(width >= 1000 ? Math.min(zIdeal, 25.5) : zIdeal, zNearBand, zFarBand);
    boatZ = rigZ + ropeDzRest;
    dockZ = clamp(boatZ + (width >= 1000 ? 7.2 : 9.0), 33, 56);
    const rw = (dockZ * cam.aspect) / cam.f;
    dockX = rw - 3.12 - (16 / Math.max(1, width)) * 2 * rw;
    const dockL = projectPoint(cam.viewProj, dockX - 3.12, 0.5, dockZ, width, height).x;
    const rigCenterW = ((centerPx / Math.max(1, width)) * 2 - 1) * ((boatZ * cam.aspect) / cam.f);
    boatX = rigCenterW - (boatBowRel + skiTailRel) * 0.5;
    const minGap = width >= 1000 ? 44 : 28;
    const bowPx = projectPoint(cam.viewProj, boatX + boatBowRel, 0.4, boatZ, width, height).x;
    if (bowPx > dockL - minGap) {
      boatX -= ((bowPx - (dockL - minGap)) / Math.max(1, width)) * 2 * ((boatZ * cam.aspect) / cam.f);
    }
  }

  const rigX = boatX - ropeDxRest * 0.45;

  let sunXNorm = mobile ? 0.61 : 0.49;
  if (!mobile && uiRects?.measured && uiRects.cardLeft > 300) {
    const gutterLeft = Math.max(uiRects.headlineRight || 0, uiRects.blurbRight || uiRects.leftColRight || 0);
    const gutterMid = (gutterLeft + uiRects.cardLeft) * 0.5 - 24;
    sunXNorm = clamp(gutterMid / width, 0.465, 0.505);
  }

  return {
    cam,
    pocket: { left: pocketLeft, right: pocketRight, top: pocketTop, bottom: pocketBottom },
    rigX,
    rigZ,
    boatX,
    boatZ,
    ropeLen,
    carveBase,
    carveAmp,
    dockX,
    dockZ,
    sunXNorm,
  };
}

export const sim = {
  WORLD_SCALE,
  HAZE_SCALE,
  MIST_SCALE,
  SKY_KEYS,
  clamp,
  lerp,
  smoothstep,
  createSkyBuffer,
  evalSkyInto,
  evalSkyLuminanceAtH,
  pickTone,
  evalDayTimeline,
  evalSunState,
  evalSlalom,
  evalCrowdPose,
  buildCamera,
  projectPoint,
  unprojectToPlane,
  solveRigPlacement,
};

/* ==========================================================================
   2. Procedural Bluff Geometry & True-Ardia MRT Oil-Painting Shaders
   ========================================================================== */

function buildBluffMesh(seed, zCenter, xMin, xMax, maxH, notchX, notchWidth, segments = 68) {
  const hash = (n) => {
    const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const noise1D = (x) => {
    const i = Math.floor(x);
    const f = x - i;
    const u = f * f * (3 - 2 * f);
    return lerp(hash(i), hash(i + 1), u);
  };

  const verts = [];
  const indices = [];
  const rows = 5;
  const ridgeProfile = new Float32Array(segments + 1);
  for (let r = 0; r < rows; r++) {
    const v = r / (rows - 1);
    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const x = lerp(xMin, xMax, u);
      const distNotch = (x - notchX) / notchWidth;
      const notch = 1 - Math.exp(-(distNotch * distNotch) * 1.15);
      const broad = 0.55 + 0.45 * Math.sin(u * Math.PI * 1.9 + seed * 2.1);
      const canopy =
        0.81 * noise1D(u * 6.5 + seed) +
        0.14 * noise1D(u * 15.0 + seed * 3.1) +
        0.05 * noise1D(u * 31.0 + seed * 7.3);
      const ridgeH = Math.max(0.0, maxH * (0.28 + 0.72 * canopy) * broad * (0.12 + 0.88 * notch));
      if (r === rows - 1) ridgeProfile[i] = ridgeH;
      const profile = Math.sin(v * Math.PI * 0.5);
      const y = r === 0 ? -1.2 : ridgeH * profile;
      const z = zCenter + (1 - v) * -3.6 + (noise1D(u * 12.0 + r * 3.7) - 0.5) * 1.8;
      const ny = 0.35 + 0.55 * v;
      const nz = -(0.85 - 0.35 * v);
      const nx = (noise1D(u * 18.0 + 1.5) - 0.5) * 0.45;
      const nl = Math.hypot(nx, ny, nz) || 1;
      verts.push(x, y, z, nx / nl, ny / nl, nz / nl, v, u);
    }
  }
  const stride = segments + 1;
  for (let r = 0; r < rows - 1; r++) {
    for (let i = 0; i < segments; i++) {
      const a = r * stride + i;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  return {
    vertices: new Float32Array(verts),
    indices: new Uint16Array(indices),
    zCenter,
    xMin,
    xMax,
    segments,
    ridgeProfile,
  };
}

const PRELUDE = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

const NOISE_GLSL = `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 hash22(vec2 p) {
  return vec2(hash12(p), hash12(p + 19.19));
}
float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  ) * 2.0 - 1.0;
}
const mat2 OCTAVE_TURN = mat2(0.8, 0.6, -0.6, 0.8);
float fbm(vec2 p, int octaves) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    if (i >= octaves) break;
    v += a * valueNoise(p);
    p = OCTAVE_TURN * p * 2.03 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}
float fbm3(vec2 p) {
  return fbm(p, 3);
}
float shoreZAt(float x, vec2 s) {
  return s.x + s.y * (0.7 * valueNoise(vec2(x * 0.11 + 3.1, 0.5)) + 0.3 * valueNoise(vec2(x * 0.37 + 9.2, 1.5)));
}
float bankHeight(vec2 p, vec2 s) {
  float sz = shoreZAt(p.x, s);
  float roll = 0.06 * valueNoise(p * 0.10 + vec2(1.7, 3.1)) * (1.0 - smoothstep(sz - 1.5, sz, p.y));
  float rise = smoothstep(s.x + 1.0, 2.2, p.y) * 0.30;
  float dip  = smoothstep(sz - 0.3, sz + 0.9, p.y) * 0.14;
  return rise + roll + 0.04 - dip;
}
`;

// Shared Ardia lighting, atmosphere, tone shoulder, and flow-region encoding (Hero.pretty.js 2959-2970)
const ARDIA_ATMO_GLSL = `
uniform vec3 uSkyHorizon;
uniform vec3 uSkyLow;
uniform vec3 uSkyMid;
uniform vec3 uSkyTop;
uniform vec3 uGlow;
uniform vec3 uKeyColor;
uniform vec3 uSunDir;
uniform float uAmbient;
uniform float uHaze;
uniform float uMist;
uniform float uNight;
uniform vec3 uCamPos;

const float SKY_SPAN = 0.4878;
const float CREATURE_REGION = 0.62;
const float WATER_REGION = 0.375;

bool isCast(float r)  { return abs(r - CREATURE_REGION) < 0.04; }
bool isWater(float r) { return abs(r - WATER_REGION) < 0.04; }

vec4 encodeFlow(vec2 dir, float strokeScale, float region) {
  float angle = atan(dir.y, dir.x);
  return vec4(cos(2.0 * angle) * 0.5 + 0.5, sin(2.0 * angle) * 0.5 + 0.5, strokeScale, region);
}

vec3 skyGradient(float h) {
  vec3 c = mix(uSkyHorizon, uSkyLow, smoothstep(0.0, 0.16, h));
  c = mix(c, uSkyMid, smoothstep(0.12, 0.55, h));
  return mix(c, uSkyTop, smoothstep(0.50, 1.0, h));
}

float sunGlowAmount(vec3 dir) {
  float mu = max(dot(dir, uSunDir), 0.0);
  float nearHorizon = 1.0 - smoothstep(0.0, 0.35, max(dir.y, 0.0));
  return (pow(mu, 4.0) * 0.55 + pow(mu, 28.0) * 0.45 + pow(mu, 380.0) * 0.35) * (0.45 + 0.55 * nearHorizon);
}

vec3 skyBase(vec3 dir) {
  float h = clamp(max(dir.y, 0.0) / SKY_SPAN, 0.0, 1.0);
  return skyGradient(h) + uGlow * sunGlowAmount(dir);
}

vec3 atmosphere(vec3 col, vec3 worldPos) {
  vec3 d = worldPos - uCamPos;
  float dist = length(d);
  vec3 dir = d / max(dist, 0.001);
  float hazeAmt = 1.0 - exp(-dist * uHaze);
  float lowBand = exp(-max(worldPos.y, 0.0) * 0.16);
  float mistAmt = (1.0 - exp(-dist * uMist * lowBand)) * 0.52;
  vec3 fogCol = skyBase(normalize(vec3(dir.x, max(dir.y, 0.04), dir.z)));
  col = mix(col, fogCol, clamp(hazeAmt, 0.0, 0.72));
  col = mix(col, mix(uSkyHorizon, fogCol, 0.35), clamp(mistAmt, 0.0, 0.48));
  return col;
}

vec3 encodeColor(vec3 c) {
  vec3 shoulder = 0.8 + 0.2 * (1.0 - exp(-(c - 0.8) / 0.2));
  c = mix(c, shoulder, step(0.8, c));
  return pow(max(c, 0.0), vec3(1.0 / 2.2));
}
`;

// Shared Lauderdale Lakes turquoise-cerulean water body pigment (extends cleanly to near shore z=7m)
const WATER_GLSL = `
vec3 waterBody(float z) {
  float t = clamp((z - 7.0) / 110.0, 0.0, 1.0);
  vec3 c = mix(${lin("#2a8088")}, ${lin("#3a979d")}, smoothstep(0.0, 0.25, t));
  return mix(c, ${lin("#7fc1bd")}, smoothstep(0.30, 1.0, t));
}
`;

const QUAD_VS = `${PRELUDE}
out vec2 vUv;
void main() {
  vec2 pos = vec2((gl_VertexID & 1) << 2, (gl_VertexID & 2) << 1) - 1.0;
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.9999, 1.0);
}`;

// Sky + 7 Posterized Wobbled Bands + Clouds + Stars + Painted Sun Disc + Van Gogh Swirl Flow (Ardia Pn)
const SKY_FS = `${PRELUDE}
${NOISE_GLSL}
${ARDIA_ATMO_GLSL}
const float SKY_BANDS = 7.0;
uniform float uTime;
uniform float uAspect;
uniform float uFovF;
uniform float uPitch;
uniform float uSunRadius;
uniform vec2 uSunNdc;
uniform float uSunDiscNdc;
in vec2 vUv;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outFlow;

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 rayC = normalize(vec3((ndc.x * uAspect) / uFovF, ndc.y / uFovF, 1.0));
  float cp = cos(uPitch);
  float sp = sin(uPitch);
  vec3 dir = normalize(vec3(rayC.x, rayC.y * cp - rayC.z * sp, rayC.y * sp + rayC.z * cp));

  float mu = max(dot(dir, uSunDir), 0.0);
  vec2 plane = dir.xz / (max(dir.y, 0.0) + 0.07);
  float h = clamp(max(dir.y, 0.0) / SKY_SPAN, 0.0, 1.0);
  float wobble = fbm(vec2(plane.x * 0.35 + uTime * 0.004, h * 2.5 + 1.7), 3) * 0.045;
  float bandPosition = (h + wobble) * SKY_BANDS;
  float bandEdge = smoothstep(0.8, 1.0, fract(bandPosition));
  float bandH = clamp((floor(bandPosition) + bandEdge + 0.5) / SKY_BANDS, 0.0, 1.0);

  float glow = sunGlowAmount(dir);
  float glowSteps = floor(glow * 6.0) / 6.0 + smoothstep(0.75, 1.0, fract(glow * 6.0)) / 6.0;
  vec3 col = mix(skyGradient(h), skyGradient(bandH), 0.82) + uGlow * mix(glow, glowSteps, 0.7);

  if (dir.y > 0.0) {
    vec2 drift = vec2(uTime * 0.006, uTime * 0.0015);
    float body = fbm(plane * vec2(0.5, 1.5) + drift + vec2(3.1, 0.4), 5);
    float streak = fbm(plane * vec2(0.22, 2.6) + drift * 0.7 + vec2(-1.3, 5.0), 4);
    float cover = smoothstep(0.3, 0.36, body * 0.75 + streak * 0.55) * smoothstep(0.04, 0.2, h) * (1.0 - smoothstep(0.5, 0.9, h));
    cover *= 1.0 - 0.85 * smoothstep(0.90, 0.985, mu);
    vec3 lit = mix(uSkyHorizon * 1.12 + uGlow * 0.6, ${lin("#5a6b9a")}, uNight);
    vec3 shade = mix(mix(uSkyMid, uSkyTop, 0.5) * 0.94, ${lin("#1c2748")}, uNight);
    vec3 cloud = mix(shade, lit, smoothstep(0.02, 0.08, streak)) + uGlow * pow(mu, 6.0) * 1.2;
    col = mix(col, cloud, cover * 0.62);

    if (uNight > 0.04) {
      vec2 starCell = floor(plane * 90.0);
      float stars = step(0.9965, hash12(starCell)) * smoothstep(0.08, 0.38, h);
      col += vec3(0.9, 0.92, 1.0) * stars * uNight * (0.6 + 0.4 * sin(uTime * 3.0 + hash12(starCell + 3.0) * 30.0));
    }
  }

  // Painted jewel sun disc (goes THROUGH the oil stroke pass, cleanly tucked below horizon at night)
  float sunVis = smoothstep(-0.004, 0.040, uSunDir.y) * (1.0 - smoothstep(0.35, 0.85, uNight));
  float cSun = dot(dir, uSunDir);
  float angle = sqrt(max(2.0 * (1.0 - cSun), 0.0));
  float edge = max(fwidth(angle) * 1.2, 0.0012);
  float disc = (1.0 - smoothstep(uSunRadius - edge, uSunRadius + edge, angle)) * sunVis;
  float limb = clamp(angle / max(uSunRadius, 1e-4), 0.0, 1.0);
  float daylight = smoothstep(0.0, 0.25, uSunDir.y);
  vec3 sunCore = mix(${lin("#ff9238")}, ${lin("#f9bb34")}, daylight);
  vec3 sunRim = mix(${lin("#e45a28")}, ${lin("#ec9420")}, daylight);
  col = mix(col, mix(sunCore, sunRim, limb * limb), disc);

  outColor = vec4(encodeColor(col), 1.0);

  vec2 fromSun = (ndc - uSunNdc) * vec2(uAspect, 1.0);
  float sunDistance = length(fromSun);
  vec2 swirl = vec2(-fromSun.y, fromSun.x);
  float warp = fbm(plane * 0.7 + vec2(uTime * 0.01, 0.0), 3);
  vec2 sweep = vec2(1.0, 0.35 * warp + 0.12 * sin(ndc.x * 2.5 + ndc.y * 4.0));
  vec2 flow = mix(normalize(swirl + 1e-4), normalize(sweep), smoothstep(0.08, 0.55, sunDistance));
  outFlow = encodeFlow(flow, mix(0.0, 1.0, smoothstep(uSunDiscNdc * 1.1, uSunDiscNdc * 5.0, sunDistance)), 0.0);
}`;

// Three Wooded Shore Bluffs — Direct Ardia `terrainFs` Port + Mirrored Water Reflections!
const BLUFF_VS = `${PRELUDE}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
uniform mat4 uViewProj;
uniform vec2 uParallax;
uniform float uMirror;
out vec3 vWorld;
out vec3 vNormal;
out vec2 vUv;
out float vSrcY;
void main() {
  vec3 p = aPos + vec3(uParallax.x, uParallax.y, 0.0);
  vSrcY = p.y;
  if (uMirror > 0.5) {
    p.y = -max(p.y, 0.0) * 0.82;
  }
  vWorld = p;
  vNormal = aNormal;
  vUv = aUv;
  gl_Position = uViewProj * vec4(p, 1.0);
}`;

const BLUFF_FS = `${PRELUDE}
${NOISE_GLSL}
${ARDIA_ATMO_GLSL}
${WATER_GLSL}
uniform vec3 uMat; // (wDark, wSage, wFar)
uniform float uMirror;
uniform float uTime;
in vec3 vWorld;
in vec3 vNormal;
in vec2 vUv;
in float vSrcY;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outFlow;

void main() {
  if (uMirror > 0.5) {
    if (vSrcY < 0.02) discard;
    float rip = valueNoise(vec2(vWorld.x * 0.45 + uTime * 0.35, vSrcY * 2.2 - uTime * 0.18)) * 0.5 + 0.5;
    float fade = 1.0 - smoothstep(1.5, 11.5, vSrcY);
    if (rip > 0.35 + fade * 0.55) discard;
  }
  vec3 n0 = normalize(vNormal);
  float fp = max(max(abs(dFdx(vWorld.x)), abs(dFdy(vWorld.x))), max(abs(dFdx(vWorld.y)), abs(dFdy(vWorld.y))));
  float ds = max(fp * 6.0, 0.35);
  vec2 q = vec2(vWorld.x, vWorld.y * 1.6) / ds;
  float base = fbm3(q);
  vec2 g = vec2(fbm3(q + vec2(0.35, 0.0)) - base, fbm3(q + vec2(0.0, 0.35)) - base) / 0.35 * 0.3;
  vec3 n = normalize(n0 + vec3(g.x, g.y * 0.6, 0.0));
  float slope = 1.0 - n.y;
  float curvature = clamp(base * 1.4, -1.0, 1.0);
  float ao = mix(0.55, 1.0, smoothstep(-0.45, 0.35, base));

  float patchN = fbm3(vWorld.xz * 0.06);
  vec3 forest  = mix(${lin("#164536")}, ${lin("#2f5e4a")}, smoothstep(-0.25, 0.55, patchN + fbm3(vWorld.xz * 0.3) * 0.5));
  vec3 sage    = mix(${lin("#a7b862")}, ${lin("#cfd27e")}, smoothstep(-0.35, 0.45, fbm3(vWorld.xz * 0.021 + 3.0)));
  sage         = mix(sage, ${lin("#b0a888")}, smoothstep(0.45, 0.75, slope) * 0.40);
  vec3 farLand = mix(${lin("#92ab7e")}, ${lin("#b5bc9c")}, smoothstep(0.28, 0.55, slope) * 0.8 + smoothstep(10.0, 16.5, vWorld.y) * 0.4);

  float wDark = uMat.x;
  float wSage = uMat.y * (1.0 - wDark);
  float wFar  = uMat.z * (1.0 - wDark) * (1.0 - wSage);
  vec3 albedo = mix(mix(mix(sage, farLand, wFar), sage, wSage), forest, wDark);
  albedo *= mix(1.0, 0.8, clamp(curvature, 0.0, 1.0)) * mix(1.0, 1.15, clamp(-curvature, 0.0, 1.0));
  albedo = mix(albedo, ${lin("#0f3b33")} * 1.4, uNight * 0.55);

  vec3 L = normalize(uSunDir);
  vec3 V = normalize(uCamPos - vWorld);
  float lit = smoothstep(-0.014, 0.014, uSunDir.y - 0.01);
  float wrap = max((dot(n, L) + 0.35) / 1.35, 0.0);
  vec3 skyLight = skyBase(normalize(vec3(n.x * 0.6, max(n.y, 0.0) + 0.45, n.z * 0.6)));
  float skyLuma = dot(skyLight, vec3(0.2126, 0.7152, 0.0722));
  vec3 hillShade = mix(skyLight, skyLuma * ${lin("#9fd0bc")} * 1.25, (wDark + wSage) * 0.6 * (1.0 - uNight));
  vec3 ambient = hillShade * mix(0.5, 1.0, ao) * 1.15 * uAmbient;
  ambient += skyLight * max(dot(n, normalize(vec3(-L.x, 0.6, -L.z))), 0.0) * 0.55 * mix(0.6, 1.0, ao) * uAmbient;
  ambient *= mix(1.0, 0.70, wDark);
  vec3 direct = uKeyColor * wrap * lit * 0.85 * mix(1.0, 1.25, wSage);
  float rim = pow(clamp(1.0 - max(dot(n, V), 0.0), 0.0, 1.0), 3.0) * pow(max(dot(-V, L), 0.0), 2.0);
  vec3 col = albedo * (ambient + direct) + uKeyColor * rim * lit * 0.18 * (1.0 - wFar);
  col = mix(atmosphere(col, vWorld), col, (wDark * 0.8 + wSage * 0.55) * (1.0 - uNight * 0.5));
  // Ardia 3-plane aerial perspective: veil far bluff in pale sunlit warm olive
  col = mix(col, mix(uSkyHorizon, ${lin("#d4d8a8")}, 0.45), (uMat.z * 0.85 + uMat.y * 0.12) * (1.0 - uNight * 0.75));

  if (uMirror > 0.5) {
    vec3 wCol = mix(col * 0.78, waterBody(vWorld.z), 0.38 + 0.25 * clamp(vSrcY / 12.0, 0.0, 1.0));
    outColor = vec4(encodeColor(wCol), 1.0);
    outFlow = encodeFlow(vec2(1.0, 0.0), 0.26, WATER_REGION);
  } else {
    outColor = vec4(encodeColor(col), 1.0);
    vec2 screenSlope = vec2(dFdx(vWorld.y), dFdy(vWorld.y)) + vec2(dFdx(vWorld.z), dFdy(vWorld.z)) * 0.02;
    vec2 contour = length(screenSlope) > 1e-5 ? vec2(screenSlope.y, -screenSlope.x) : vec2(1.0, 0.0);
    outFlow = encodeFlow(contour, mix(0.85, 0.6, wDark), 0.5);
  }
}`;

// Lauderdale Lakes Turquoise-Cerulean Water with Cool Bounce + Hard-Edged Sun Glint Dabs (WATER_REGION)
const WATER_VS = `${PRELUDE}
layout(location = 0) in vec2 aGrid;
uniform mat4 uViewProj;
uniform vec4 uWaterBounds;
out vec3 vWorld;
void main() {
  float z = mix(uWaterBounds.z, uWaterBounds.w, aGrid.y * aGrid.y);
  float halfW = mix(uWaterBounds.x, uWaterBounds.y, aGrid.y);
  vec3 p = vec3((aGrid.x * 2.0 - 1.0) * halfW, 0.0, z);
  vWorld = p;
  gl_Position = uViewProj * vec4(p, 1.0);
}`;

const WATER_FS = `${PRELUDE}
${NOISE_GLSL}
${ARDIA_ATMO_GLSL}
${WATER_GLSL}
uniform vec3 uSunCore;
uniform float uTime;
uniform float uDay;
uniform float uGlintReveal;
uniform vec4 uBoatShadow;
uniform vec4 uDockShadow;
uniform vec2 uShore;
in vec3 vWorld;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outFlow;

void main() {
  float z = vWorld.z;
  float distT = clamp((z - 7.0) / 110.0, 0.0, 1.0);
  float nearFade = 1.0 - smoothstep(28.0, 88.0, z);
  vec2 p1 = vec2(vWorld.x * 0.24 - uTime * 0.24, z * 0.85 + uTime * 0.14);
  vec2 p2 = vec2(vWorld.x * 0.56 + uTime * 0.18, z * 1.65 - uTime * 0.10);
  float w1 = valueNoise(p1);
  float w2 = valueNoise(p2) * 0.55 * nearFade;
  vec3 N = normalize(vec3((w1 + w2) * 0.028 * (0.35 + 0.65 * nearFade), 1.0, (w1 - w2) * 0.068 * (0.30 + 0.70 * nearFade)));

  vec3 V = normalize(uCamPos - vWorld);
  vec3 L = normalize(uSunDir);

  vec3 skyL = skyBase(vec3(0.0, 0.75, 0.66));
  float skyLuma = dot(skyL, vec3(0.2126, 0.7152, 0.0722));
  vec3 amb = mix(skyL, skyLuma * ${lin("#9fd0bc")} * 1.25, 0.65 * (1.0 - uNight));
  vec3 bodyLit = waterBody(z) * (amb * 0.95 * uAmbient + uKeyColor * 0.30);

  vec3 R = reflect(-V, N);
  vec3 refl = skyBase(normalize(vec3(R.x, max(R.y, 0.02), R.z)));
  float fres = clamp(0.06 + 0.6 * pow(clamp(1.0 - max(dot(N, V), 0.0), 0.0, 1.0), 5.0), 0.06, 0.55);
  vec3 col = mix(bodyLit, refl, fres * mix(0.55, 0.35, uDay));

  // Painted horizontal sky-streak dabs across the water (richer near shore)
  float streak = smoothstep(0.35, 0.75, valueNoise(vec2(vWorld.x * 0.05, z * 0.9)) * 0.5 + 0.5);
  col = mix(col, refl * 1.05, streak * mix(0.30, 0.18, distT) * (1.0 - distT));

  // Hard-edged broken painterly sun-glint dabs extending all the way to the foreground shoreline!
  float sunVis = smoothstep(-0.02, 0.05, uSunDir.y) * (1.0 - smoothstep(0.35, 0.85, uNight));
  vec3 H = normalize(L + V);
  float ndh = max(dot(N, H), 0.0);
  float trackAzim = abs(normalize(vec2(vWorld.x, z)).x - L.x / max(L.z, 0.2));
  float trackSharp = mix(22.0, 34.0, uDay) * mix(0.55, 1.0, smoothstep(8.0, 30.0, z));
  float inTrack = exp(-trackAzim * trackAzim * trackSharp);
  float glintMask = max(smoothstep(1.0 - uGlintReveal, 1.02 - uGlintReveal * 0.85, distT), smoothstep(0.8, 1.0, uGlintReveal));
  float spec = (pow(ndh, mix(20.0, 38.0, uDay)) * 0.58 + pow(ndh, 105.0) * 0.72) * inTrack * glintMask * sunVis;
  vec3 glintCol = mix(uSunCore * 1.15, vec3(1.0, 0.96, 0.82), 0.45);
  float n2 = valueNoise(vec2(vWorld.x * 1.6 - uTime * 0.35, z * 5.0)) * 0.5 + 0.5;
  float glintDab = smoothstep(0.45, 0.56, spec * (0.65 + 0.95 * n2));
  col = mix(col, glintCol, clamp(glintDab * 0.9 + spec * 0.25, 0.0, 0.92));

  // Soft boat & dock contact shadows
  vec2 bd = (vWorld.xz - uBoatShadow.xy) / max(uBoatShadow.zw, vec2(0.01));
  float bSh = exp(-dot(bd, bd) * 1.9) * 0.30;
  vec2 dd = (vWorld.xz - uDockShadow.xy) / max(uDockShadow.zw, vec2(0.01));
  float dSh = exp(-dot(dd, dd) * 1.6) * 0.24;
  col *= 1.0 - clamp(bSh + dSh, 0.0, 0.42);

  // Foreground shoreline bank reflection + crisp bright wet shore lip
  float shoreDist = z - shoreZAt(vWorld.x, uShore);
  col = mix(col, ${lin("#2f4a2a")} * amb, 0.40 * exp(-max(shoreDist, 0.0) * 1.1));
  col = mix(col, refl * 1.10, smoothstep(0.35, 0.0, abs(shoreDist - 0.25)) * 0.35);

  // Near water protected from fog wash
  col = mix(atmosphere(col, vWorld), col, 0.65 * (1.0 - smoothstep(0.4, 1.0, distT)));
  outColor = vec4(encodeColor(col), 1.0);
  outFlow = encodeFlow(vec2(1.0, 0.05 * sin(vWorld.x * 0.15 + z * 0.3)), mix(mix(0.55, 0.20, distT), 0.0, glintDab), WATER_REGION);
}`;

// Foreground Meadow Bed & Pure Lush Sunlit Ardia Interactive Grass (organic dipping shoreline, region 1.0)
const BED_VS = `${PRELUDE}
${NOISE_GLSL}
layout(location = 0) in vec2 aUv;
uniform mat4 uViewProj;
uniform vec4 uGrassArea;
uniform vec2 uShore;
out vec3 vWorld;
void main() {
  float z = mix(uGrassArea.x * 0.72, uGrassArea.y + 1.2, aUv.y);
  float halfW = (uGrassArea.z + z * uGrassArea.w) * 1.18;
  vec2 root = vec2((aUv.x * 2.0 - 1.0) * halfW, z);
  vWorld = vec3(root.x, bankHeight(root, uShore) - 0.01, root.y);
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`;

const BED_FS = `${PRELUDE}
${NOISE_GLSL}
${ARDIA_ATMO_GLSL}
uniform vec4 uGrassArea;
in vec3 vWorld;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outFlow;
void main() {
  float patchN = valueNoise(vWorld.xz * 0.24 + 11.0) * 0.5 + 0.5;
  float farT = smoothstep(uGrassArea.x * 1.2, uGrassArea.y * 0.85, vWorld.z);
  vec3 rootAlb = ${lin("#16301a")};
  vec3 deepAlb = ${lin("#355d2f")};
  vec3 patchAlb = ${lin("#94a24b")};
  vec3 alb = mix(rootAlb, mix(deepAlb, patchAlb, patchN * 0.42), 0.35 + 0.6 * farT);
  // Rich dark wet bank tint right where earth dips beneath the lake surface
  alb = mix(alb, ${lin("#3b3f26")}, (1.0 - smoothstep(0.0, 0.07, vWorld.y)) * 0.55);
  vec3 col = alb * (skyBase(vec3(0.0, 0.85, 0.5)) * 0.78 * uAmbient + uKeyColor * 0.36);
  col *= mix(0.55, 1.0, smoothstep(uGrassArea.x, uGrassArea.x + 4.0, vWorld.z));
  col = atmosphere(col, vWorld);
  outColor = vec4(encodeColor(col), 1.0);
  outFlow = encodeFlow(vec2(0.0, 1.0), 0.32, 1.0);
}`;

const GRASS_VS = `${PRELUDE}
${NOISE_GLSL}
layout(location = 0) in vec2 aBlade;
layout(location = 1) in vec4 aInstA; // rootX, rootZ, groundY, height
layout(location = 2) in vec4 aInstB; // cellU, depthT, facing, widthBase
layout(location = 3) in vec3 aInstC; // h1, h2, meadowPatch

uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform vec4 uGrassArea;
uniform float uTime;
uniform vec2 uWindDir;
uniform float uWindScale;
uniform float uMobileFade;
uniform float uPixelAngle;
uniform sampler2D uBrushTex;

out vec3 vWorld;
out vec3 vNormal;
out vec3 vTint;
out float vAlong;
out float vSide;
out float vBrushed;

const float SEGMENTS = 5.0;

void main() {
  vec2 root = aInstA.xy;
  float ground = aInstA.z;
  float height = aInstA.w;
  float pixelWorld = root.y * uPixelAngle;
  float width = max(aInstB.w, pixelWorld * 1.85);

  vec2 facingDir = vec2(cos(aInstB.z), sin(aInstB.z));
  float gust = valueNoise(root * 0.10 - uWindDir * uTime * 0.72) * 0.5 + 0.5;
  gust = gust * gust * (3.0 - 2.0 * gust);
  float flutter = sin(uTime * (2.1 + aInstC.x * 1.4) + aInstC.y * 6.2831853 + dot(root, uWindDir) * 1.2);
  float uiCalm = mix(1.0, smoothstep(0.05, 0.42, aInstB.y) * 0.65 + 0.35, uMobileFade);
  float windBend = 0.12 + (0.64 * gust + 0.08 * flutter) * uWindScale * uiCalm;

  vec2 bendVec = facingDir * mix(0.08, 0.38, aInstC.x) + uWindDir * windBend;
  vec2 brush = (texture(uBrushTex, aInstB.xy).xy - (128.0 / 255.0)) * (255.0 / 80.0);
  bendVec += brush;
  vBrushed = clamp(length(brush) / 1.1, 0.0, 1.0);

  float bend = min(length(bendVec), 1.45);
  vec2 bendDir = bend > 1e-4 ? bendVec / bend : facingDir;

  float s = aBlade.x / SEGMENTS;
  float arc = bend * s;
  float safeBend = max(bend, 1e-3);
  vec3 spine = vec3(root.x, ground, root.y) + vec3(
    bendDir.x * height * (1.0 - cos(arc)) / safeBend,
    height * sin(arc) / safeBend,
    bendDir.y * height * (1.0 - cos(arc)) / safeBend
  );
  vec3 tangent = vec3(bendDir.x * sin(arc), cos(arc), bendDir.y * sin(arc));

  vec3 toCamera = normalize(uCamPos - spine);
  vec3 across = vec3(-facingDir.y, 0.0, facingDir.x);
  vec3 cameraAcross = normalize(cross(vec3(0.0, 1.0, 0.0), toCamera));
  across = normalize(mix(across, cameraAcross * (dot(across, cameraAcross) < 0.0 ? -1.0 : 1.0), 0.6));

  float taper = pow(max(1.0 - s, 0.0), 0.62);
  vec3 position = spine + across * aBlade.y * width * taper * 0.5;

  vec3 normal = normalize(cross(across, tangent));
  if (dot(normal, toCamera) < 0.0) normal = -normal;
  vNormal = normalize(normal + across * aBlade.y * 0.55);

  vec3 deep = ${lin("#355d2f")};
  vec3 fresh = ${lin("#7a963f")};
  vec3 dry = ${lin("#b8a764")};
  vec3 patchCol = ${lin("#94a24b")};
  vTint = mix(mix(fresh, deep, aInstC.y * 0.72), dry, smoothstep(0.86, 0.98, aInstC.x) * 0.68);
  vTint = mix(vTint, patchCol, smoothstep(0.52, 0.90, aInstC.z) * 0.44);

  vAlong = s;
  vSide = aBlade.y;
  vWorld = position;
  gl_Position = uViewProj * vec4(position, 1.0);
}`;

const GRASS_FS = `${PRELUDE}
${ARDIA_ATMO_GLSL}
uniform vec4 uGrassArea;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vTint;
in float vAlong;
in float vSide;
in float vBrushed;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outFlow;

void main() {
  vec3 n = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  vec3 L = normalize(uSunDir);
  float s = vAlong;

  vec3 rootAlb = ${lin("#16301a")};
  vec3 tipAlb = ${lin("#c9cf6a")};
  vec3 nightAlb = ${lin("#0c3d2b")};
  vec3 brushAlb = ${lin("#22200f")};
  vec3 backAlb = ${lin("#f2e48a")};

  vec3 albedo = mix(rootAlb, vTint, smoothstep(0.0, 0.56, s));
  albedo = mix(albedo, tipAlb, smoothstep(0.62, 1.0, s) * 0.38);
  albedo = mix(albedo, nightAlb * 1.6, uNight * 0.55);
  albedo = mix(albedo, brushAlb, vBrushed * 0.55 * (1.0 - uNight));

  float ao = mix(0.28, 1.0, smoothstep(0.0, 0.80, s)) * (1.0 - vBrushed * 0.82 * (1.0 - s * 0.25));
  float wrap = max(dot(n, L) * 0.5 + 0.5, 0.0);
  float backlight = pow(max(dot(-V, L), 0.0), 7.0);
  float edge = smoothstep(0.35, 1.0, abs(vSide));
  float translucency = backlight * smoothstep(0.30, 1.0, s) * (0.3 + 0.7 * edge);
  vec3 skyLight = skyBase(normalize(vec3(n.x * 0.5, 0.75, n.z * 0.5)));

  vec3 col = albedo * (skyLight * 0.85 * ao * uAmbient + uKeyColor * wrap * ao * 0.62);
  col += albedo * backAlb * uKeyColor * translucency * 1.10 * (1.0 - uNight);
  col *= mix(0.76, 1.0, smoothstep(uGrassArea.x, uGrassArea.x + 4.8, vWorld.z));
  col = atmosphere(col, vWorld);
  outColor = vec4(encodeColor(col), 1.0);

  vec2 along = vec2(dFdx(vAlong), dFdy(vAlong));
  if (length(along) < 1e-5) along = vec2(0.0, 1.0);
  outFlow = encodeFlow(along, 0.32, 1.0);
}`;

// Cast Sprites Painted INTO the Oil Canvas (upright = CREATURE_REGION 0.62; mirrored reflection = WATER_REGION 0.375)
const SPRITE_VS = `${PRELUDE}
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aUvRect;  // u, v, uw, vh (top-left origin)
layout(location = 2) in vec4 aWorld;   // wx, wy, wz, depthBias
layout(location = 3) in vec4 aSizeAnc; // wM, hM, anchorX, anchorY
layout(location = 4) in vec4 aPose;    // rotRad, shearX, squashY, unused
layout(location = 5) in vec4 aPaint;   // strokeScale, flowAngleRad, unused, unused

uniform mat4 uViewProj;
uniform float uMirror;

out vec2 vUv;
out vec2 vLocal01;
out vec3 vWorld;
out float vDepthBelow;
out float vStrokeScale;
out float vFlowAng;

void main() {
  vec2 localM = (aCorner - aSizeAnc.zw) * aSizeAnc.xy;
  localM.y *= aPose.z;
  localM.x += localM.y * aPose.y;
  float cr = cos(aPose.x);
  float sr = sin(aPose.x);
  vec2 rotM = vec2(localM.x * cr - localM.y * sr, localM.x * sr + localM.y * cr);

  vec3 wp = vec3(aWorld.x + rotM.x, aWorld.y + rotM.y, aWorld.z + aWorld.w);
  vDepthBelow = 0.0;
  if (uMirror > 0.5) {
    vDepthBelow = max(0.0, wp.y);
    wp.y = -wp.y * 0.72;
  }

  vWorld = wp;
  vLocal01 = aCorner;
  vUv = vec2(aUvRect.x + aCorner.x * aUvRect.z, aUvRect.y + (1.0 - aCorner.y) * aUvRect.w);
  vStrokeScale = aPaint.x;
  vFlowAng = aPaint.y;
  gl_Position = uViewProj * vec4(wp, 1.0);
}`;

const SPRITE_FS = `${PRELUDE}
${NOISE_GLSL}
${ARDIA_ATMO_GLSL}
${WATER_GLSL}
uniform sampler2D uAtlas;
uniform vec2 uSunScreenDir;
uniform float uMirror;
uniform float uTime;

in vec2 vUv;
in vec2 vLocal01;
in vec3 vWorld;
in float vDepthBelow;
in float vStrokeScale;
in float vFlowAng;

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outFlow;

void main() {
  vec2 uv = vUv;
  if (uMirror > 0.5) {
    float rip = valueNoise(vec2(vWorld.x * 0.24 - uTime * 0.24, vWorld.z * 0.85 + uTime * 0.14));
    uv.x += rip * 0.006 * clamp(vDepthBelow, 0.0, 2.5);
  }
  vec4 tex = texture(uAtlas, uv);

  if (uMirror > 0.5) {
    float fade = exp(-vDepthBelow * 1.15);
    if (tex.a * fade < hash12(gl_FragCoord.xy) * 0.6 + 0.2) discard;
  } else {
    if (tex.a < 0.5) discard;
  }

  vec3 alb = pow(max(tex.rgb, 0.0), vec3(2.2));
  float aBlur = textureLod(uAtlas, uv, 2.0).a;
  vec2 g = vec2(dFdx(aBlur), dFdy(aBlur));
  vec3 N = normalize(vec3(-g * 3.0, 1.0) + vec3(0.0, 0.28, 0.0));
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(uCamPos - vWorld);
  float wrap = max(dot(N, L) * 0.45 + 0.55, 0.0);

  vec3 skyAmb = skyBase(vec3(0.0, 0.75, 0.66));
  vec3 bounce = ${lin("#b7b56a")} * clamp(1.0 - N.y, 0.0, 1.0) * 0.35 * (1.0 - uNight);
  vec3 lit = alb * (skyAmb * 0.75 * uAmbient + bounce + uKeyColor * wrap * 0.46);

  // Warm low-sun edge rim + subtle Ardia mob rim
  float edge = smoothstep(0.92, 0.34, aBlur) * tex.a;
  float sunSide = max(dot(normalize(g + vec2(1e-5)), uSunScreenDir), 0.0);
  float lowSun = smoothstep(-0.02, 0.04, uSunDir.y) * (1.0 - smoothstep(0.06, 0.26, uSunDir.y));
  lit += (uKeyColor * 0.44 + uGlow * 0.58) * edge * (0.28 + 0.72 * sunSide) * lowSun;
  float mobRim = pow(clamp(1.0 - max(dot(N, V), 0.0), 0.0, 1.0), 2.0) * pow(max(dot(-V, L), 0.0), 2.0);
  lit += uKeyColor * mobRim * 0.12 * (1.0 - uNight);

  lit = mix(lit, lit * vec3(0.56, 0.66, 0.98), uNight * 0.55);
  lit *= mix(0.84, 1.0, smoothstep(0.0, 0.08, vLocal01.y));
  // Ardia mob fog protection: cast stays 78% protected from atmosphere wash for crisp value separation!
  lit = mix(atmosphere(lit, vWorld), lit, 0.78);

  if (uMirror > 0.5) {
    vec3 c = mix(lit * 0.72, waterBody(vWorld.z), 0.30 + 0.35 * clamp(vDepthBelow / 2.5, 0.0, 1.0));
    outColor = vec4(encodeColor(c), 1.0);
    outFlow = encodeFlow(vec2(1.0, 0.0), 0.30, WATER_REGION);
  } else {
    outColor = vec4(encodeColor(lit), 1.0);
    float detail = clamp(length(tex.rgb - textureLod(uAtlas, uv, 2.0).rgb) * 6.0, 0.0, 1.0);
    float ss = mix(vStrokeScale, 0.08, detail);
    outFlow = encodeFlow(vec2(cos(vFlowAng), sin(vFlowAng)), ss, CREATURE_REGION);
  }
}`;

// Dynamic Ribbons (wake foam & contact shadows -> colour-only blended over water; tow rope -> opaque CREATURE_REGION)
const RIBBON_VS = `${PRELUDE}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;
layout(location = 2) in float aAlpha;
uniform mat4 uViewProj;
out vec3 vWorld;
out vec2 vUv;
out float vAlpha;
void main() {
  vWorld = aPos;
  vUv = aUv;
  vAlpha = aAlpha;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const RIBBON_FS = `${PRELUDE}
${NOISE_GLSL}
${ARDIA_ATMO_GLSL}
uniform vec3 uColor;
uniform float uTime;
uniform float uMode; // 0=wake foam, 1=ochre tow rope, 2=contact shadow
in vec3 vWorld;
in vec2 vUv;
in float vAlpha;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outFlow;

void main() {
  if (uMode > 1.5) {
    vec2 d = vUv * 2.0 - 1.0;
    float r = dot(d, d);
    if (r > 1.0) discard;
    float a = pow(1.0 - r, 1.6) * vAlpha;
    outColor = vec4(uColor, a);
    outFlow = encodeFlow(vec2(1.0, 0.0), 0.30, WATER_REGION);
    return;
  }
  if (uMode > 0.5) {
    float core = 1.0 - smoothstep(0.18, 0.96, abs(vUv.y * 2.0 - 1.0));
    if (core < 0.25) discard;
    float braid = 0.88 + 0.12 * sin(vUv.x * 76.0);
    vec3 col = uColor * braid * (skyBase(vec3(0.0, 0.8, 0.6)) * 0.65 * uAmbient + uKeyColor * 0.45);
    col = mix(atmosphere(col, vWorld), col, 0.60);
    outColor = vec4(encodeColor(col), 1.0);
    vec2 dir = vec2(dFdx(vUv.x), dFdy(vUv.x));
    if (length(dir) < 1e-5) dir = vec2(1.0, 0.0);
    outFlow = encodeFlow(dir, 0.08, CREATURE_REGION);
    return;
  }
  float crossM = 1.0 - abs(vUv.y * 2.0 - 1.0);
  float n = valueNoise(vec2(vUv.x * 9.0 - uTime * 2.1, vUv.y * 4.5)) * 0.5 + 0.5;
  float foam = smoothstep(0.10, 0.72, crossM * (0.62 + 0.55 * n)) * vAlpha;
  if (foam < 0.02) discard;
  vec3 col = mix(vec3(0.92, 0.95, 0.94), vec3(1.0, 0.98, 0.92), 0.5) * (skyBase(vec3(0.0, 0.8, 0.6)) * 0.72 * uAmbient + uKeyColor * 0.42);
  col = mix(atmosphere(col, vWorld), col, 0.65);
  outColor = vec4(encodeColor(col), clamp(foam * 0.82, 0.0, 0.90));
  outFlow = encodeFlow(vec2(1.0, 0.0), 0.28, WATER_REGION);
}`;

// Rooster-tail spray dabs (opaque stochastic discard in CREATURE_REGION so micro-strokes paint them organically!)
const SPRAY_VS = `${PRELUDE}
layout(location = 0) in vec2 aQuad;
layout(location = 1) in vec4 aPosSize;
layout(location = 2) in vec2 aRotAlpha;
uniform mat4 uViewProj;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
out vec2 vLocal;
out float vAlpha;
out vec3 vWorld;
out float vAng;
void main() {
  float c = cos(aRotAlpha.x);
  float s = sin(aRotAlpha.x);
  vec2 r = vec2(aQuad.x * c - aQuad.y * s, aQuad.x * s + aQuad.y * c);
  vec3 wp = aPosSize.xyz + (uCamRight * r.x + uCamUp * r.y) * aPosSize.w;
  vLocal = aQuad;
  vAlpha = aRotAlpha.y;
  vWorld = wp;
  vAng = aRotAlpha.x;
  gl_Position = uViewProj * vec4(wp, 1.0);
}`;

const SPRAY_FS = `${PRELUDE}
${NOISE_GLSL}
${ARDIA_ATMO_GLSL}
in vec2 vLocal;
in float vAlpha;
in vec3 vWorld;
in float vAng;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outFlow;
void main() {
  float d = length(vLocal * vec2(0.82, 1.15));
  float a = smoothstep(1.0, 0.18, d) * vAlpha;
  if (a < hash12(gl_FragCoord.xy) * 0.65 + 0.15) discard;
  vec3 col = vec3(0.97, 0.98, 0.95) * (skyBase(vec3(0.0, 0.82, 0.56)) * 0.75 * uAmbient + uKeyColor * 0.45);
  col = mix(atmosphere(col, vWorld), col, 0.60);
  outColor = vec4(encodeColor(col), 1.0);
  outFlow = encodeFlow(vec2(cos(vAng), sin(vAng)), 0.14, CREATURE_REGION);
}`;

// Pass C: Ardia Verbatim 37-Tap Elliptical Kuwahara + 35% Pigment Quantization + Cast Clamp + Cast Proximity Ring
const PAINT_FS = `${PRELUDE}
${ARDIA_ATMO_GLSL}
uniform sampler2D uScene;
uniform sampler2D uFlow;
uniform vec2 uTexel;
uniform float uRadius;
uniform float uCastRing;
in vec2 vUv;
out vec4 outColor;

void main() {
  vec4 flow = texture(uFlow, vUv);
  vec2 orientation = flow.xy * 2.0 - 1.0;
  float coherence = clamp(length(orientation), 0.0, 1.0);
  float angle = 0.5 * atan(orientation.y, orientation.x);
  vec2 along = vec2(cos(angle), sin(angle));
  vec2 across = vec2(-along.y, along.x);

  // Cast proximity ring evaluated BEFORE Kuwahara so water/hill pixels beside figures stop smearing across silhouettes!
  bool castPx = isCast(flow.a);
  float castNear = castPx ? 1.0 : 0.0;
  for (int k = 0; k < 8; k++) {
    float a = float(k) * 0.7853982;
    vec2 o = vec2(cos(a), sin(a)) * uCastRing * uTexel;
    if (isCast(texture(uFlow, clamp(vUv + o, vec2(0.001), vec2(0.999))).a)) castNear = 1.0;
  }

  float radius = uRadius * mix(0.7, 1.6, flow.z);
  float stretch = mix(1.0, 2.3, coherence);
  if (castPx) {
    radius *= 0.42;
    stretch = mix(1.0, 1.25, coherence);
  } else if (castNear > 0.0) {
    radius *= 0.45;
  }
  vec2 axisA = along * radius * stretch * uTexel;
  vec2 axisB = across * radius / stretch * uTexel;

  vec3 sum0 = vec3(0.0), sum1 = vec3(0.0), sum2 = vec3(0.0), sum3 = vec3(0.0);
  vec3 sq0  = vec3(0.0), sq1  = vec3(0.0), sq2  = vec3(0.0), sq3  = vec3(0.0);
  float w0 = 0.0, w1 = 0.0, w2 = 0.0, w3 = 0.0;
  for (int j = -3; j <= 3; j++) {
    for (int i = -3; i <= 3; i++) {
      vec2 q = vec2(float(i), float(j)) / 3.0;
      float d2 = dot(q, q);
      if (d2 > 1.05) continue;
      vec3 c = texture(uScene, clamp(vUv + axisA * q.x + axisB * q.y, vec2(0.001), vec2(0.999))).rgb;
      float w = exp(-d2 * 1.6);
      vec3 cw = c * w;
      vec3 c2w = c * c * w;
      if (q.x >= 0.0 && q.y >= 0.0) { sum0 += cw; sq0 += c2w; w0 += w; }
      if (q.x <= 0.0 && q.y >= 0.0) { sum1 += cw; sq1 += c2w; w1 += w; }
      if (q.x <= 0.0 && q.y <= 0.0) { sum2 += cw; sq2 += c2w; w2 += w; }
      if (q.x >= 0.0 && q.y <= 0.0) { sum3 += cw; sq3 += c2w; w3 += w; }
    }
  }
  vec3 m0 = sum0 / w0, m1 = sum1 / w1, m2 = sum2 / w2, m3 = sum3 / w3;
  float v0 = dot(abs(sq0 / w0 - m0 * m0), vec3(1.0));
  float v1 = dot(abs(sq1 / w1 - m1 * m1), vec3(1.0));
  float v2 = dot(abs(sq2 / w2 - m2 * m2), vec3(1.0));
  float v3 = dot(abs(sq3 / w3 - m3 * m3), vec3(1.0));
  float k0 = 1.0 / (1.0 + pow(v0 * 900.0, 2.0));
  float k1 = 1.0 / (1.0 + pow(v1 * 900.0, 2.0));
  float k2 = 1.0 / (1.0 + pow(v2 * 900.0, 2.0));
  float k3 = 1.0 / (1.0 + pow(v3 * 900.0, 2.0));
  vec3 color = (m0 * k0 + m1 * k1 + m2 * k2 + m3 * k3) / (k0 + k1 + k2 + k3);
  float levels = mix(26.0, 18.0, step(flow.a, 0.25));
  color = mix(color, floor(color * levels + 0.5) / levels, 0.35);

  outColor = vec4(color, castNear);
}`;

// Shared Ardia Stroke Lattice Helpers (Hero.pretty.js Bn)
const STROKE_HELPERS_GLSL = `
uniform sampler2D uFlow;
uniform vec2 uResolution;
uniform float uDpr;

vec2 strokeCenter(vec2 id, float cellSize) {
  return (id + hash22(id)) * cellSize;
}

vec4 strokeShape(vec2 id, vec2 center, out vec2 along) {
  vec2 jitter = hash22(id);
  vec4 flow = texture(uFlow, clamp(center / uResolution, vec2(0.001), vec2(0.999)));
  vec2 orientation = flow.xy * 2.0 - 1.0;
  float angle = 0.5 * atan(orientation.y, orientation.x) + (jitter.x - 0.5) * 0.28;
  along = vec2(cos(angle), sin(angle));
  float size = mix(0.4, 1.0, flow.z);
  float halfLength = mix(11.0, 27.0, size) * uDpr * (0.85 + jitter.y * 0.3);
  float halfWidth = mix(3.4, 7.5, size) * uDpr * (0.85 + jitter.x * 0.3);
  return vec4(halfLength, halfWidth, flow.a, hash12(id + 7.13));
}
`;

// Pass D: Ardia Cell-Descriptor Table (cell-local center so both RGBA32F and RGBA16F stay exact!)
const CELL_FS = `${PRELUDE}
${NOISE_GLSL}
${STROKE_HELPERS_GLSL}
uniform vec2 uCellOrigin;
layout(location = 0) out vec4 outShape;
layout(location = 1) out vec4 outStroke;

void main() {
  float cellSize = 16.0 * uDpr;
  vec2 id = floor(gl_FragCoord.xy) + uCellOrigin;
  vec2 center = strokeCenter(id, cellSize);
  vec2 along;
  outStroke = strokeShape(id, center, along);
  outShape = vec4(center - id * cellSize, along);
}`;

// Pass E: Ardia Verbatim Full-Res Per-Pixel Oil Impasto + Cast Micro-Stroke Lattice + Linen Reveal
const FINAL_FS = `${PRELUDE}
${NOISE_GLSL}
${ARDIA_ATMO_GLSL}
${STROKE_HELPERS_GLSL}
uniform sampler2D uPaint;
uniform sampler2D uSmear;
uniform sampler2D uCellShape;
uniform sampler2D uCellStroke;
uniform int uCellTable;
uniform vec2 uCellOrigin;
uniform ivec2 uCellCount;
uniform vec3 uLight;
uniform vec3 uSpecColor;
uniform vec2 uSunPx;
uniform float uSunRadiusPx;
uniform float uSunVisible;
uniform float uRelief;
uniform float uReveal;
uniform float uTime;
uniform int uDebugFlow;
in vec2 vUv;
out vec4 outColor;

void main() {
  vec2 pixel = gl_FragCoord.xy;
  if (uDebugFlow != 0) {
    vec4 f = texture(uFlow, pixel / uResolution);
    outColor = vec4(f.xy, f.a, 1.0);
    return;
  }

  vec2 smear = texture(uSmear, pixel / uResolution).xy;
  float regionAtPixel = texture(uFlow, pixel / uResolution).a;
  vec2 painted = pixel - smear * uResolution * mix(0.35, 1.0, regionAtPixel);
  float creatureAtPixel = step(abs(regionAtPixel - CREATURE_REGION), 0.04);
  vec2 uv = clamp(painted / uResolution, vec2(0.001), vec2(0.999));
  vec4 paintS = texture(uPaint, uv);
  vec3 base = paintS.rgb;
  float castNear = paintS.a;

  float cellSize = 16.0 * uDpr;
  float reach = 32.3 * uDpr;
  float reach2 = reach * reach;
  vec2 cell = floor(painted / cellSize);

  float bestKey = -1.0;
  float bestOrder = -1.0;
  vec2 bestLocal = vec2(0.0);
  vec2 bestCenter = vec2(0.0);
  float bestSeed = 0.0;
  float bestRegion = 0.0;
  vec2 bestSize = vec2(1.0);

  for (int j = -2; j <= 2; j++) {
    for (int i = -2; i <= 2; i++) {
      vec2 id = cell + vec2(float(i), float(j));
      ivec2 slot = ivec2(id - uCellOrigin);
      bool cached = uCellTable != 0 && all(greaterThanEqual(slot, ivec2(0))) && all(lessThan(slot, uCellCount));
      vec2 center;
      vec2 along;
      vec4 shape;
      if (cached) {
        shape = texelFetch(uCellShape, slot, 0);
        center = id * cellSize + shape.xy;
      } else {
        center = strokeCenter(id, cellSize);
      }
      vec2 d = painted - center;
      if (dot(d, d) > reach2) continue;
      vec4 stroke;
      if (cached) {
        along = shape.zw;
        stroke = texelFetch(uCellStroke, slot, 0);
      } else {
        stroke = strokeShape(id, center, along);
      }
      // Cast NEVER takes 16-px scenery strokes; micro-lattice handles the cast!
      if (isCast(stroke.z)) continue;
      float a = dot(d, along) / stroke.x;
      float b = dot(d, vec2(-along.y, along.x)) / (stroke.y * (1.0 - 0.35 * smoothstep(0.1, 1.0, a)));
      if (pow(abs(a), 2.6) + b * b < 1.0 && step(abs(stroke.z - CREATURE_REGION), 0.04) >= creatureAtPixel) {
        if (stroke.w > bestKey) {
          bestKey = stroke.w;
          bestOrder = stroke.w;
          bestLocal = vec2(a, b);
          bestCenter = center;
          bestSeed = hash12(id + 19.19);
          bestRegion = stroke.z;
          bestSize = stroke.xy;
        }
      }
    }
  }

  // Cast micro-stroke lattice (Option B: stays strictly inside figure silhouette -> crisp oil edge, zero water halo!)
  if (creatureAtPixel > 0.5) {
    float mCell = 6.0 * uDpr;
    vec2 mc = floor(painted / mCell);
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 id = mc + vec2(float(i), float(j));
        vec2 h = id + 4099.0;
        vec2 center = (id + hash22(h)) * mCell;
        vec4 f = texture(uFlow, clamp(center / uResolution, vec2(0.001), vec2(0.999)));
        if (!isCast(f.a)) continue;
        vec2 o = f.xy * 2.0 - 1.0;
        float ang = 0.5 * atan(o.y, o.x) + (hash12(h) - 0.5) * 0.20;
        vec2 al = vec2(cos(ang), sin(ang));
        float s = clamp((f.z - 0.08) / 0.06, 0.0, 1.0);
        vec2 jit = hash22(h + 3.7);
        float hl = mix(2.6, 4.8, s) * uDpr * (0.85 + jit.y * 0.3);
        float hw = mix(0.95, 1.65, s) * uDpr * (0.85 + jit.x * 0.3);
        vec2 d = painted - center;
        float a = dot(d, al) / hl;
        float b = dot(d, vec2(-al.y, al.x)) / (hw * (1.0 - 0.35 * smoothstep(0.1, 1.0, a)));
        if (pow(abs(a), 2.6) + b * b < 1.0) {
          float ord = hash12(h + 7.13);
          if (ord + 1.0 > bestKey) {
            bestKey = ord + 1.0;
            bestOrder = ord;
            bestLocal = vec2(a, b);
            bestCenter = center;
            bestSeed = hash12(h + 19.19);
            bestRegion = CREATURE_REGION;
            bestSize = vec2(hl, hw);
          }
        }
      }
    }
  }

  float height = 0.0;
  vec3 color = base;
  bool castS = isCast(bestRegion);
  bool waterS = isWater(bestRegion);
  if (bestOrder >= 0.0) {
    float across = abs(bestLocal.y);
    float body = sqrt(max(1.0 - across * across, 0.0)) * (1.0 - smoothstep(0.8, 1.0, abs(bestLocal.x)));
    float groove = 1.0 - abs(valueNoise(vec2(bestLocal.x * 0.8, bestLocal.y * 4.2) + bestSeed * 61.0));
    float bristles = mix(0.45, groove * groove, 1.0 - smoothstep(0.45, 0.9, 4.2 / max(bestSize.y, 0.5)));
    float lipWidth = max(0.12, 1.6 / max(bestSize.x, 1.0));
    float lip = exp(-pow((bestLocal.x - 0.8) / lipWidth, 2.0)) * (1.0 - across * 0.7) * 0.12 / lipWidth;
    float banks = smoothstep(0.6, 0.86, across) * (1.0 - smoothstep(0.86, 1.0, across)) * smoothstep(0.6, 1.4, 0.14 * bestSize.y);
    float gain = bestRegion < 0.25 ? 0.78 : castS ? 0.55 : waterS ? 0.62 : bestRegion < 0.75 ? 1.0 : 0.7;
    height = (0.4 * body + 0.3 * bristles * body + 0.34 * lip + 0.2 * banks + bestOrder * 0.16) * gain;
    vec3 dab = texture(uPaint, clamp(bestCenter / uResolution, vec2(0.001), vec2(0.999))).rgb * (0.96 + bestSeed * 0.08);
    float pull = castS ? 0.22 : 0.55;
    color = mix(base, dab, pull) * (1.0 - 0.05 * bestLocal.x);
  }

  // Linen canvas weave + Ardia full-res per-pixel impasto relief & glossy oil specular!
  vec2 weave = sin(pixel / max(uDpr, 0.5) * vec2(1.05, 1.15));
  float grain = weave.x * weave.y * 0.5 + valueNoise(pixel / max(uDpr, 0.5) * 0.7) * 0.5 * (1.0 - smoothstep(0.35, 0.7, 0.7 / max(uDpr, 0.5)));
  height += grain * (castS ? 0.005 : 0.012);

  vec3 normal = normalize(vec3(-dFdx(height) * uRelief * uDpr, -dFdy(height) * uRelief * uDpr, 1.0));
  float diffuse = dot(normal, uLight) - uLight.z;
  vec3 halfway = normalize(uLight + vec3(0.0, 0.0, 1.0));
  float spec = max(pow(max(dot(normal, halfway), 0.0), 18.0) - pow(halfway.z, 18.0), 0.0);
  float specW = castS ? 0.08 : waterS ? 0.30 : mix(0.1, 0.22, bestRegion);
  color = color * (1.0 + diffuse * 0.8) * (1.0 + grain * (castS ? 0.012 : 0.03)) + uSpecColor * spec * specW;

  // Radiant painterly sun corona (Ardia finalFs 3775-3778)
  float sunDistance = length(pixel - uSunPx);
  float glow = exp(-max(sunDistance - uSunRadiusPx, 0.0) / max(uSunRadiusPx * 0.8, 1.0)) * 0.4 +
               exp(-sunDistance / max(uSunRadiusPx * 5.0, 1.0)) * 0.14;
  color += pow(max(uGlow * 1.4 + vec3(0.035, 0.018, 0.0), 0.0), vec3(1.0 / 2.2)) * glow * 0.5 * uSunVisible * (1.0 - uNight);

  // Ardia linen-canvas brush-front paint-in reveal (matches our #f1ece2 linen header!)
  if (uReveal < 0.999) {
    float py = 1.0 - pixel.y / uResolution.y;
    float px = pixel.x / uResolution.x;
    float sweep = fbm(vec2(px * 1.8 + 1.1, py * 4.2 + 0.5), 2) * 0.5 + 0.5;
    float bristle = valueNoise(vec2(px * 3.8 + 0.9, py * 28.0 + 2.1)) * 0.026 + valueNoise(vec2(px * 7.5 + 4.2, py * 64.0 + 1.7)) * 0.012;
    float front = max(0.065, py * 0.62 + sweep * 0.13 + px * 0.04 + bristle + 0.09);
    float coverage = smoothstep(front - 0.06, front + 0.08, uReveal);
    float finish = smoothstep(0.92, 1.0, uReveal);
    coverage = clamp(max(coverage, finish), 0.0, 1.0);
    vec3 linen = vec3(0.9451, 0.9255, 0.8863) * (1.0 + grain * 0.026);
    vec3 paintedLayer = mix(base, color, smoothstep(0.15, 0.85, coverage));
    color = mix(linen, paintedLayer, coverage);
  }

  color += (hash12(pixel + fract(uTime * 3.7) * 97.0) - 0.5) / 255.0;
  outColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}`;

// Stage F: Full-Retina Complementary Matte Fine-Gouache Cast Layer (crisp adaptive gear over thick oil landscape!)
const CAST_OVERLAY_FS = `${PRELUDE}
${NOISE_GLSL}
${ARDIA_ATMO_GLSL}
uniform sampler2D uAtlas;
uniform sampler2D uFlow;
uniform vec2 uResolution;
uniform vec2 uSunScreenDir;
uniform vec3 uLight;
uniform float uDpr;
uniform float uReveal;

in vec2 vUv;
in vec2 vLocal01;
in vec3 vWorld;
in float vDepthBelow;
in float vStrokeScale;
in float vFlowAng;

out vec4 outColor;

void main() {
  vec2 pixel = gl_FragCoord.xy;
  // Zero-cost exact grass occlusion: if foreground grass won depth in the 0.62x scene pass, stay behind it!
  if (texture(uFlow, pixel / uResolution).a > 0.96) discard;

  vec4 tex = texture(uAtlas, vUv);
  float edgeNoise = valueNoise(pixel / max(1.8 * uDpr, 1.0)) * 0.08;
  float alpha = smoothstep(0.42 + edgeNoise, 0.58 + edgeNoise, tex.a);
  if (alpha < 0.02) discard;

  // Match Ardia linen brush-front reveal so cast paints in seamlessly with the oil canvas
  if (uReveal < 0.999) {
    float py = 1.0 - pixel.y / uResolution.y;
    float px = pixel.x / uResolution.x;
    float sweep = fbm(vec2(px * 1.8 + 1.1, py * 4.2 + 0.5), 2) * 0.5 + 0.5;
    float bristle = valueNoise(vec2(px * 3.8 + 0.9, py * 28.0 + 2.1)) * 0.026 + valueNoise(vec2(px * 7.5 + 4.2, py * 64.0 + 1.7)) * 0.012;
    float front = max(0.065, py * 0.62 + sweep * 0.13 + px * 0.04 + bristle + 0.09);
    float cov = clamp(max(smoothstep(front - 0.06, front + 0.08, uReveal), smoothstep(0.92, 1.0, uReveal)), 0.0, 1.0);
    alpha *= cov;
    if (alpha < 0.02) discard;
  }

  vec3 alb = pow(max(tex.rgb, 0.0), vec3(2.2));
  float aBlur = textureLod(uAtlas, vUv, 1.5).a;
  vec2 g = vec2(dFdx(aBlur), dFdy(aBlur));
  vec3 N = normalize(vec3(-g * 2.6, 1.0) + vec3(0.0, 0.28, 0.0));
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(uCamPos - vWorld);
  float wrap = max(dot(N, L) * 0.45 + 0.55, 0.0);

  vec3 skyAmb = skyBase(vec3(0.0, 0.75, 0.66));
  vec3 bounce = ${lin("#b7b56a")} * clamp(1.0 - N.y, 0.0, 1.0) * 0.30 * (1.0 - uNight);
  vec3 lit = alb * (skyAmb * 0.78 * uAmbient + bounce + uKeyColor * wrap * 0.48);

  // Subtle sunlit top rim + warm low-sun dawn catch
  float edge = smoothstep(0.92, 0.36, aBlur) * tex.a;
  float sunSide = max(dot(normalize(g + vec2(1e-5)), uSunScreenDir), 0.0);
  float lowSun = smoothstep(-0.02, 0.04, uSunDir.y) * (1.0 - smoothstep(0.06, 0.26, uSunDir.y));
  lit += (uKeyColor * 0.42 + uGlow * 0.52) * edge * (0.28 + 0.72 * sunSide) * lowSun;
  lit = mix(lit, lit * vec3(0.56, 0.66, 0.98), uNight * 0.55);
  lit *= mix(0.86, 1.0, smoothstep(0.0, 0.08, vLocal01.y));
  // Crisp matte gouache figure stays 82% protected from haze wash
  lit = mix(atmosphere(lit, vWorld), lit, 0.82);

  vec3 col = encodeColor(lit);

  // Complementary fine matte gouache texture: directional dry-brush tooth + subtle linen weave!
  vec2 al = vec2(cos(vFlowAng), sin(vFlowAng));
  vec2 ac = vec2(-al.y, al.x);
  vec2 pCss = pixel / max(uDpr, 0.5);
  float dryBrush = valueNoise(vec2(dot(pCss, al) * 0.22, dot(pCss, ac) * 0.95));
  vec2 weave = sin(pCss * vec2(1.05, 1.15));
  float tooth = weave.x * weave.y * 0.5 + valueNoise(pCss * 0.85) * 0.5;
  col *= (1.0 + dryBrush * 0.036 + tooth * 0.022);

  // Subtle pigment-edge relief under the scene's sun light (matte gouache, not plastic!)
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 gn = normalize(vec3(-dFdx(lum) * 0.32 * uDpr, -dFdy(lum) * 0.32 * uDpr, 1.0));
  float gDiff = dot(gn, uLight) - uLight.z;
  col *= (1.0 + clamp(gDiff, -0.35, 0.35) * 0.45);

  outColor = vec4(clamp(col, 0.0, 1.0), alpha);
}`;

// Full-Retina Crisp Continuous Off-White Tow Rope & Rooster-Tail Spray Overlay (matches matte gouache cast!)
const ROPE_OVERLAY_FS = `${PRELUDE}
${NOISE_GLSL}
${ARDIA_ATMO_GLSL}
uniform sampler2D uFlow;
uniform vec2 uResolution;
uniform vec3 uColor;
uniform float uDpr;
uniform float uReveal;
in vec3 vWorld;
in vec2 vUv;
in float vAlpha;
out vec4 outColor;
void main() {
  vec2 pixel = gl_FragCoord.xy;
  if (texture(uFlow, pixel / uResolution).a > 0.96) discard;
  float crossD = abs(vUv.y * 2.0 - 1.0);
  float a = (1.0 - smoothstep(0.45, 0.96, crossD)) * vAlpha;
  if (a < 0.05) discard;
  if (uReveal < 0.999) {
    float py = 1.0 - pixel.y / uResolution.y;
    float px = pixel.x / uResolution.x;
    float sweep = fbm(vec2(px * 1.8 + 1.1, py * 4.2 + 0.5), 2) * 0.5 + 0.5;
    float front = max(0.065, py * 0.62 + sweep * 0.13 + px * 0.04 + 0.09);
    a *= clamp(max(smoothstep(front - 0.06, front + 0.08, uReveal), smoothstep(0.92, 1.0, uReveal)), 0.0, 1.0);
    if (a < 0.04) discard;
  }
  // Subtle dark lower edge gives clean contrast against both bright sun glitter and turquoise water!
  float shade = mix(0.72, 1.04, smoothstep(0.15, 0.72, vUv.y));
  vec3 col = uColor * shade * (skyBase(vec3(0.0, 0.82, 0.56)) * 0.72 * uAmbient + uKeyColor * 0.45);
  col = mix(atmosphere(col, vWorld), col, 0.80);
  outColor = vec4(encodeColor(col), a);
}`;

const SPRAY_OVERLAY_FS = `${PRELUDE}
${NOISE_GLSL}
${ARDIA_ATMO_GLSL}
uniform sampler2D uFlow;
uniform vec2 uResolution;
uniform float uDpr;
uniform float uReveal;
in vec2 vLocal;
in float vAlpha;
in vec3 vWorld;
in float vAng;
out vec4 outColor;
void main() {
  vec2 pixel = gl_FragCoord.xy;
  if (texture(uFlow, pixel / uResolution).a > 0.96) discard;
  float n = valueNoise(pixel / max(2.2 * uDpr, 1.0)) * 0.18;
  float d = length(vLocal * vec2(0.80, 1.18)) + n;
  float a = smoothstep(0.95, 0.24, d) * vAlpha;
  if (a < 0.04) discard;
  if (uReveal < 0.999) {
    float py = 1.0 - pixel.y / uResolution.y;
    float px = pixel.x / uResolution.x;
    float sweep = fbm(vec2(px * 1.8 + 1.1, py * 4.2 + 0.5), 2) * 0.5 + 0.5;
    float front = max(0.065, py * 0.62 + sweep * 0.13 + px * 0.04 + 0.09);
    a *= clamp(max(smoothstep(front - 0.06, front + 0.08, uReveal), smoothstep(0.92, 1.0, uReveal)), 0.0, 1.0);
    if (a < 0.04) discard;
  }
  // Cool aqua underside shadow + warm cream-white spray crest (Fable's #F8F4EA / #B9DDD8)
  vec3 alb = mix(${lin("#b9ddd8")}, ${lin("#f8f4ea")}, smoothstep(-0.65, 0.45, vLocal.y));
  vec3 col = alb * (skyBase(vec3(0.0, 0.82, 0.56)) * 0.78 * uAmbient + uKeyColor * 0.45);
  col = mix(atmosphere(col, vWorld), col, 0.78);
  outColor = vec4(encodeColor(col), a * 0.92);
}`;

/* ==========================================================================
   3. Async Parallel Shader Compiler, Ardia DPR Governor & Mount Runtime
   ========================================================================== */

class ParallelPrograms {
  constructor(gl, specs) {
    this.gl = gl;
    this.ext = gl.getExtension("KHR_parallel_shader_compile");
    this.entries = Object.entries(specs).map(([name, [vsSrc, fsSrc]]) => {
      const vs = gl.createShader(gl.VERTEX_SHADER);
      gl.shaderSource(vs, vsSrc);
      gl.compileShader(vs);
      const fs = gl.createShader(gl.FRAGMENT_SHADER);
      gl.shaderSource(fs, fsSrc);
      gl.compileShader(fs);
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      return { name, vs, fs, prog };
    });
  }
  get ready() {
    if (!this.ext) return true;
    const { gl, ext } = this;
    for (const e of this.entries) {
      if (!gl.getProgramParameter(e.prog, ext.COMPLETION_STATUS_KHR)) return false;
    }
    return true;
  }
  finish() {
    const { gl } = this;
    const out = {};
    for (const { name, vs, fs, prog } of this.entries) {
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        const vLog = gl.getShaderInfoLog(vs) || "";
        const fLog = gl.getShaderInfoLog(fs) || "";
        const pLog = gl.getProgramInfoLog(prog) || "";
        throw new Error(`Program "${name}" failed:\n${pLog}\nVS:${vLog}\nFS:${fLog}`);
      }
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      out[name] = prog;
    }
    return out;
  }
}

function getUniforms(gl, prog, names) {
  const map = {};
  for (const n of names) map[n] = gl.getUniformLocation(prog, n);
  return map;
}

function median(arr) {
  const s = arr.slice().sort((a, b) => a - b);
  return s[s.length >> 1];
}

const ATMO_UNIFORMS = [
  "uSkyHorizon", "uSkyLow", "uSkyMid", "uSkyTop", "uGlow",
  "uKeyColor", "uSunDir", "uAmbient", "uHaze", "uMist", "uNight", "uCamPos",
];

function bindAtmoUniforms(gl, uMap, sky, sunDir, camPos) {
  gl.uniform3fv(uMap.uSkyHorizon, sky.skyHorizon);
  gl.uniform3fv(uMap.uSkyLow, sky.skyLow);
  gl.uniform3fv(uMap.uSkyMid, sky.skyMid);
  gl.uniform3fv(uMap.uSkyTop, sky.skyTop);
  gl.uniform3fv(uMap.uGlow, sky.glow);
  gl.uniform3fv(uMap.uKeyColor, sky.keyColor);
  gl.uniform3fv(uMap.uSunDir, sunDir);
  gl.uniform1f(uMap.uAmbient, sky.ambient);
  gl.uniform1f(uMap.uHaze, sky.haze * HAZE_SCALE);
  gl.uniform1f(uMap.uMist, sky.mist * MIST_SCALE);
  gl.uniform1f(uMap.uNight, sky.night);
  gl.uniform3fv(uMap.uCamPos, camPos);
}

const SIDES = [-1, 1];
const SCENE_SCALE = 0.62;
const RELIEF = 0.55;
const CELL_ORIGIN = -7;

export async function mountHeroWorld(hero, canvas, options = {}) {
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: Boolean(options.preserveDrawingBuffer),
  });
  if (!gl) return null;

  const floatRT = Boolean(gl.getExtension("EXT_color_buffer_float"));
  const debugFlow = typeof location !== "undefined" && new URLSearchParams(location.search).get("debug") === "flow";

  const manifestUrl = options.manifestUrl || "/beta/art/hero-cast-v1.json?v=4";
  const atlasUrl = options.atlasUrl || "/beta/art/hero-cast-v1.webp?v=4";

  const manifestPromise =
    options.manifestPromise ||
    fetch(manifestUrl, { credentials: "same-origin" }).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status} loading ${manifestUrl}`);
      return r.json();
    });

  const atlasPromise =
    options.atlasPromise ||
    fetch(atlasUrl, { credentials: "same-origin" }).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status} loading ${atlasUrl}`);
      return r.blob();
    });

  const compiler = new ParallelPrograms(gl, {
    sky: [QUAD_VS, SKY_FS],
    bluff: [BLUFF_VS, BLUFF_FS],
    water: [WATER_VS, WATER_FS],
    sprite: [SPRITE_VS, SPRITE_FS],
    ribbon: [RIBBON_VS, RIBBON_FS],
    spray: [SPRAY_VS, SPRAY_FS],
    bed: [BED_VS, BED_FS],
    grass: [GRASS_VS, GRASS_FS],
    paint: [QUAD_VS, PAINT_FS],
    cell: [QUAD_VS, CELL_FS],
    final: [QUAD_VS, FINAL_FS],
    castOverlay: [SPRITE_VS, CAST_OVERLAY_FS],
    ropeOverlay: [RIBBON_VS, ROPE_OVERLAY_FS],
    sprayOverlay: [SPRAY_VS, SPRAY_OVERLAY_FS],
  });

  let manifest;
  let bitmap;
  try {
    const [m, blob] = await Promise.all([manifestPromise, atlasPromise]);
    manifest = m;
    if (typeof createImageBitmap === "function") {
      bitmap = await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    } else {
      bitmap = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = URL.createObjectURL(blob);
      });
    }
  } catch (err) {
    console.warn("hero-world cast atlas load failed:", err);
    return null;
  }

  if (!options.manual) {
    while (!compiler.ready) {
      await new Promise((r) => requestAnimationFrame(r));
    }
  }
  const progs = compiler.finish();

  const U = {
    sky: getUniforms(gl, progs.sky, [...ATMO_UNIFORMS, "uTime", "uAspect", "uFovF", "uPitch", "uSunRadius", "uSunNdc", "uSunDiscNdc"]),
    bluff: getUniforms(gl, progs.bluff, [...ATMO_UNIFORMS, "uViewProj", "uParallax", "uMat", "uMirror", "uTime"]),
    water: getUniforms(gl, progs.water, [...ATMO_UNIFORMS, "uViewProj", "uWaterBounds", "uSunCore", "uTime", "uDay", "uGlintReveal", "uBoatShadow", "uDockShadow", "uShore"]),
    sprite: getUniforms(gl, progs.sprite, [...ATMO_UNIFORMS, "uViewProj", "uAtlas", "uSunScreenDir", "uMirror", "uTime"]),
    ribbon: getUniforms(gl, progs.ribbon, [...ATMO_UNIFORMS, "uViewProj", "uColor", "uTime", "uMode"]),
    spray: getUniforms(gl, progs.spray, [...ATMO_UNIFORMS, "uViewProj", "uCamRight", "uCamUp"]),
    bed: getUniforms(gl, progs.bed, [...ATMO_UNIFORMS, "uViewProj", "uGrassArea", "uShore"]),
    grass: getUniforms(gl, progs.grass, [...ATMO_UNIFORMS, "uViewProj", "uGrassArea", "uTime", "uWindDir", "uWindScale", "uMobileFade", "uPixelAngle", "uBrushTex"]),
    paint: getUniforms(gl, progs.paint, ["uScene", "uFlow", "uTexel", "uRadius", "uCastRing"]),
    cell: getUniforms(gl, progs.cell, ["uFlow", "uResolution", "uDpr", "uCellOrigin"]),
    final: getUniforms(gl, progs.final, [
      ...ATMO_UNIFORMS,
      "uPaint", "uFlow", "uSmear", "uCellShape", "uCellStroke", "uCellTable", "uCellOrigin", "uCellCount",
      "uResolution", "uDpr", "uLight", "uSpecColor", "uSunPx", "uSunRadiusPx", "uSunVisible",
      "uRelief", "uReveal", "uTime", "uDebugFlow",
    ]),
    castOverlay: getUniforms(gl, progs.castOverlay, [...ATMO_UNIFORMS, "uViewProj", "uAtlas", "uFlow", "uResolution", "uSunScreenDir", "uLight", "uMirror", "uDpr", "uReveal"]),
    ropeOverlay: getUniforms(gl, progs.ropeOverlay, [...ATMO_UNIFORMS, "uViewProj", "uFlow", "uResolution", "uColor", "uDpr", "uReveal"]),
    sprayOverlay: getUniforms(gl, progs.sprayOverlay, [...ATMO_UNIFORMS, "uViewProj", "uCamRight", "uCamUp", "uFlow", "uResolution", "uDpr", "uReveal"]),
  };

  // Upload 1024x1024 hand-painted gouache cast atlas (mipmapped for detail-adaptive stroke sizing!)
  const atlasTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, atlasTex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (typeof bitmap.close === "function") bitmap.close();

  // 1x1 zero smear stub texture (keeps Ardia finalFs verbatim)
  const smearTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, smearTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, 1, 1, 0, gl.RG, gl.UNSIGNED_BYTE, new Uint8Array([0, 0]));

  // Precompute sprite UV rects & metric sizes ONCE from manifest (strict 1:1 pxPerMeter!)
  const [atlasW, atlasH] = manifest.atlas;
  const ppm = manifest.pxPerMeter;
  const spInfo = {};
  for (const [name, s] of Object.entries(manifest.sprites)) {
    const [rx, ry, rw, rh] = s.rect;
    spInfo[name] = {
      u: rx / atlasW,
      v: ry / atlasH,
      uw: rw / atlasW,
      vh: rh / atlasH,
      wM: rw / ppm,
      hM: rh / ppm,
      ax: s.anchor[0],
      ay: s.anchor[1],
      raw: s,
    };
  }

  // Instanced sprite quad VAO (stride 20 floats = 80 bytes: 5 vec4 attributes)
  const MAX_SPRITES = 32;
  const spriteInstData = new Float32Array(MAX_SPRITES * 20);
  const spriteVao = gl.createVertexArray();
  gl.bindVertexArray(spriteVao);
  const spQuadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, spQuadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const spInstBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, spInstBuf);
  gl.bufferData(gl.ARRAY_BUFFER, spriteInstData.byteLength, gl.DYNAMIC_DRAW);
  for (let attr = 1; attr <= 5; attr++) {
    gl.enableVertexAttribArray(attr);
    gl.vertexAttribPointer(attr, 4, gl.FLOAT, false, 80, (attr - 1) * 16);
    gl.vertexAttribDivisor(attr, 1);
  }

  // Procedural 3-layer wooded shore bluffs (Ardia terrainFs material weights: near forest, mid sage-forest, far ridge)
  const createBluffVao = (mesh) => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    return { vao, count: mesh.indices.length, mesh };
  };

  // Drawn near -> far for early-Z rejection!
  const bluffs = [
    { ...createBluffVao(buildBluffMesh(9.1, 66, -78, 86, 12.2, 2, 21)), mat: new Float32Array([1.0, 0.0, 0.0]), parallax: 0.85 },
    { ...createBluffVao(buildBluffMesh(4.7, 90, -96, 106, 13.6, 6, 19)), mat: new Float32Array([0.55, 0.45, 0.0]), parallax: 0.48 },
    { ...createBluffVao(buildBluffMesh(1.3, 118, -110, 120, 16.8, 4, 22)), mat: new Float32Array([0.0, 0.30, 0.70]), parallax: 0.22 },
  ];

  // Helper: estimate highest bluff ridge elevation angle at the sun's azimuth for uSunVisible
  const sampleRidgeElevAtAzim = (azimRad, camY) => {
    const tanA = Math.tan(azimRad);
    let maxElev = -0.05;
    for (let bi = 0; bi < bluffs.length; bi++) {
      const m = bluffs[bi].mesh;
      const x = tanA * m.zCenter;
      const u = clamp((x - m.xMin) / (m.xMax - m.xMin), 0, 1);
      const idx = Math.min(m.segments, Math.round(u * m.segments));
      const elev = Math.atan2(m.ridgeProfile[idx] - camY, m.zCenter);
      if (elev > maxElev) maxElev = elev;
    }
    return maxElev;
  };

  // Subdivided water plane
  const wCols = 32, wRows = 20;
  const wVerts = [];
  const wIdx = [];
  for (let r = 0; r <= wRows; r++) for (let c = 0; c <= wCols; c++) wVerts.push(c / wCols, r / wRows);
  for (let r = 0; r < wRows; r++) {
    for (let c = 0; c < wCols; c++) {
      const a = r * (wCols + 1) + c;
      wIdx.push(a, a + 1, a + wCols + 1, a + 1, a + wCols + 2, a + wCols + 1);
    }
  }
  const waterVao = gl.createVertexArray();
  gl.bindVertexArray(waterVao);
  const waterVbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, waterVbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(wVerts), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const waterIbo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, waterIbo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(wIdx), gl.STATIC_DRAW);

  // Pure Ardia Grass (5-segment blade + precomputed static per-blade instance attributes, blades only)
  const bladeVerts = [];
  for (let s = 0; s <= 5; s++) bladeVerts.push(s, -1, s, 1);
  const grassVao = gl.createVertexArray();
  gl.bindVertexArray(grassVao);
  const bladeBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, bladeBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(bladeVerts), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const grassInstBuf = gl.createBuffer();
  let grassInstCount = 0;
  let builtGrassMobile = null;

  const h12 = (x, y) => {
    const a = ((x * 0.1031) % 1 + 1) % 1;
    const b = ((y * 0.1031) % 1 + 1) % 1;
    const d = a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33);
    const p0 = a + d, p1 = b + d, p2 = a + d;
    return ((((p0 + p1) * p2) % 1) + 1) % 1;
  };
  const vNoise2 = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const n00 = h12(ix, iy), n10 = h12(ix + 1, iy), n01 = h12(ix, iy + 1), n11 = h12(ix + 1, iy + 1);
    return lerp(lerp(n00, n10, ux), lerp(n01, n11, ux), uy) * 2 - 1;
  };
  const GRASS_AREA = {
    desktop: { nearZ: 2.6, farZ: 10.4, shoreZ: 10.0, shoreAmp: 0.8, ramp: 2.6, rootW: 0.95, slopeW: 0.78, hMin: 0.44, hMax: 0.96 },
    mobile:  { nearZ: 2.6, farZ: 10.0, shoreZ: 9.6,  shoreAmp: 0.7, ramp: 2.4, rootW: 0.55, slopeW: 0.42, hMin: 0.40, hMax: 0.90 },
  };
  const jsShoreZAt = (x, ga) =>
    ga.shoreZ + ga.shoreAmp * (0.7 * vNoise2(x * 0.11 + 3.1, 0.5) + 0.3 * vNoise2(x * 0.37 + 9.2, 1.5));
  const jsBankHeight = (x, z, ga) => {
    const sz = jsShoreZAt(x, ga);
    const roll = 0.06 * vNoise2(x * 0.10 + 1.7, z * 0.10 + 3.1) * (1 - smoothstep(sz - 1.5, sz, z));
    const rise = smoothstep(ga.shoreZ + 1.0, 2.2, z) * 0.30;
    const dip = smoothstep(sz - 0.3, sz + 0.9, z) * 0.14;
    return rise + roll + 0.04 - dip;
  };

  const rebuildGrassInstances = (mobile) => {
    if (builtGrassMobile === mobile) return;
    builtGrassMobile = mobile;
    const ga = mobile ? GRASS_AREA.mobile : GRASS_AREA.desktop;
    const cols = mobile ? 120 : 164;
    const rows = mobile ? 32 : 44;
    const { nearZ, farZ, ramp, rootW, slopeW, hMin, hMax } = ga;
    const data = new Float32Array(cols * rows * 11);
    let o = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const h1 = h12(c + 0.37, r + 0.37);
        const h2 = h12(c + 17.3, r + 17.3);
        const h3 = h12(c + 41.7, r + 41.7);
        const h5 = h12(c + 5.9, r + 5.9);
        const cellU = (c + h1) / cols;
        const cellV = (r + h2) / rows;
        const depthT = Math.pow(cellV, 1.35);
        const z = 1 / lerp(1 / nearZ, 1 / farZ, depthT);
        const rx = (cellU * 2 - 1) * (rootW + z * slopeW);
        const sz = jsShoreZAt(rx, ga);
        if (z > sz) continue;
        const groundY = jsBankHeight(rx, z, ga) - 0.03;
        const clump = vNoise2(rx * 1.6, z * 1.6) * 0.5 + 0.5;
        const meadowPatch = vNoise2(rx * 0.21 + 11.0, z * 0.21 + 11.0) * 0.5 + 0.5;
        let height = lerp(hMin, hMax, h3) * lerp(0.70, 1.20, clump) * lerp(0.82, 1.14, meadowPatch);
        height *= lerp(1.0, 0.60, smoothstep(farZ * 0.55, farZ, z));
        // Short sedge right at the waterline, rising smoothly inland
        height *= lerp(0.32, 1.0, smoothstep(sz, sz - ramp, z));
        // Gentle cove rise on outer edges so the lake opens wide in the center
        const cove = smoothstep(0.36, 0.50, Math.abs(cellU - 0.5));
        height *= 1.0 + cove * (cellU < 0.5 ? 0.18 : 0.12);
        const facing = h5 * Math.PI * 2;
        const widthBase = (mobile ? lerp(0.036, 0.072, h1) : lerp(0.052, 0.104, h1)) * lerp(1.0, 0.56, depthT);

        data[o++] = rx; data[o++] = z; data[o++] = groundY; data[o++] = height;
        data[o++] = cellU; data[o++] = depthT; data[o++] = facing; data[o++] = widthBase;
        data[o++] = h1; data[o++] = h2; data[o++] = meadowPatch;
      }
    }
    grassInstCount = o / 11;
    gl.bindVertexArray(grassVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, grassInstBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, o), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 44, 0); gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 44, 16); gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 44, 32); gl.vertexAttribDivisor(3, 1);
  };

  // Subdivided 40x16 shoreline bank mesh so bankHeight() dips organically under the lake plane!
  const bCols = 40, bRows = 16;
  const bVerts = [];
  const bIdx = [];
  for (let r = 0; r <= bRows; r++) {
    for (let c = 0; c <= bCols; c++) bVerts.push(c / bCols, r / bRows);
  }
  for (let r = 0; r < bRows; r++) {
    for (let c = 0; c < bCols; c++) {
      const a = r * (bCols + 1) + c, b = a + 1, d = a + bCols + 1, e = d + 1;
      bIdx.push(a, d, b, b, d, e);
    }
  }
  const bedVao = gl.createVertexArray();
  gl.bindVertexArray(bedVao);
  const bedBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, bedBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(bVerts), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const bedIbo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bedIbo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(bIdx), gl.STATIC_DRAW);

  const quadVao = gl.createVertexArray();

  const ribbonScratch = new Float32Array(2400);
  const ribbonVao = gl.createVertexArray();
  gl.bindVertexArray(ribbonVao);
  const ribbonVbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, ribbonVbo);
  gl.bufferData(gl.ARRAY_BUFFER, ribbonScratch.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 24, 20);

  const MAX_SPRAY = 90;
  const spX = new Float32Array(MAX_SPRAY), spY = new Float32Array(MAX_SPRAY), spZ = new Float32Array(MAX_SPRAY);
  const spVx = new Float32Array(MAX_SPRAY), spVy = new Float32Array(MAX_SPRAY), spVz = new Float32Array(MAX_SPRAY);
  const spSize = new Float32Array(MAX_SPRAY), spRot = new Float32Array(MAX_SPRAY);
  const spLife = new Float32Array(MAX_SPRAY), spMax = new Float32Array(MAX_SPRAY);
  let sprayHead = 0;

  const sprayVao = gl.createVertexArray();
  gl.bindVertexArray(sprayVao);
  const sprayQuadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, sprayQuadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const sprayInstBuf = gl.createBuffer();
  const sprayInstData = new Float32Array(MAX_SPRAY * 6);
  gl.bindBuffer(gl.ARRAY_BUFFER, sprayInstBuf);
  gl.bufferData(gl.ARRAY_BUFFER, sprayInstData.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 24, 0); gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 24, 16); gl.vertexAttribDivisor(2, 1);

  const addSpray = (x, y, z, vx, vy, vz, size, rot, life) => {
    const i = sprayHead;
    sprayHead = (sprayHead + 1) % MAX_SPRAY;
    spX[i] = x; spY[i] = y; spZ[i] = z;
    spVx[i] = vx; spVy[i] = vy; spVz[i] = vz;
    spSize[i] = size; spRot[i] = rot;
    spLife[i] = life; spMax[i] = life;
  };

  // Interactive spring grass brush field (56 x 28)
  const BW = 56, BH = 28;
  const bPosX = new Float32Array(BW * BH), bPosY = new Float32Array(BW * BH);
  const bVelX = new Float32Array(BW * BH), bVelY = new Float32Array(BW * BH);
  const bBytes = new Uint8Array(BW * BH * 4);
  for (let i = 0; i < BW * BH; i++) { bBytes[i * 4] = 128; bBytes[i * 4 + 1] = 128; bBytes[i * 4 + 3] = 255; }
  const brushTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, brushTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, BW, BH, 0, gl.RGBA, gl.UNSIGNED_BYTE, bBytes);

  // Offscreen FBOs: 0.62x MRT scene (sceneColor + sceneFlow + DEPTH24), 0.62x paint, and Ardia cell table!
  const makeTex = (nearest = false) => {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  };
  const sceneColorTex = makeTex(false);
  const sceneFlowTex = makeTex(false);
  const sceneDepth = gl.createRenderbuffer();
  const sceneFbo = gl.createFramebuffer();
  const paintTex = makeTex(false);
  const paintFbo = gl.createFramebuffer();

  let cellTable = null; // { fbo, shapeTex, strokeTex, cols, rows }
  const destroyCellTable = () => {
    if (!cellTable) return;
    gl.deleteTexture(cellTable.shapeTex);
    gl.deleteTexture(cellTable.strokeTex);
    gl.deleteFramebuffer(cellTable.fbo);
    cellTable = null;
  };

  const allocCellTable = (w, h, effDpr) => {
    destroyCellTable();
    if (!floatRT) return;
    const cols = Math.ceil(w / Math.max(1, 16 * effDpr)) + 15;
    const rows = Math.ceil(h / Math.max(1, 16 * effDpr)) + 15;
    for (const fmt of [gl.RGBA32F, gl.RGBA16F]) {
      const shapeTex = makeTex(true);
      const strokeTex = makeTex(true);
      gl.bindTexture(gl.TEXTURE_2D, shapeTex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, cols, rows);
      gl.bindTexture(gl.TEXTURE_2D, strokeTex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, cols, rows);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, shapeTex, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, strokeTex, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
        cellTable = { fbo, shapeTex, strokeTex, cols, rows };
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return;
      }
      gl.deleteTexture(shapeTex);
      gl.deleteTexture(strokeTex);
      gl.deleteFramebuffer(fbo);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };

  let cw = 1, ch = 1, dpr = 1, fboW = 0, fboH = 0, sceneW = 0, sceneH = 0;
  let dprScale = 1.0; // Ardia adaptive DPR governor (0.5..1.0)
  let cachedRect = { left: 0, top: 0, width: 1, height: 1 };
  let solvedLayout = null;
  let titleSkyRows = [0.62, 0.45, 0.30];

  const uiRects = {
    measured: false, leftColRight: 0, headlineRight: 0, blurbRight: 0,
    cardLeft: 0, cardBottom: 0, actionsTop: 0,
  };

  const skyHFromScreenY = (cam, py) => {
    const ndcY = 1 - (py / Math.max(1, ch)) * 2;
    const rcy = ndcY / cam.f;
    const dirY = rcy * Math.cos(cam.pitch) - Math.sin(cam.pitch);
    const len = Math.hypot(rcy, 1.0) || 1;
    return clamp((dirY / len) * 2.05, 0, 1);
  };

  const measureLayout = () => {
    const r = canvas.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    cachedRect = { left: r.left, top: r.top, width: r.width, height: r.height };
    cw = Math.round(r.width);
    ch = Math.round(r.height);
    const mobile = cw <= 640 || ch > cw * 1.15;

    const copy = hero.querySelector(".asnm-hero__copy");
    const title = hero.querySelector(".asnm-hero__title");
    const pill = hero.querySelector(".asnm-hero__pill");
    const card = hero.querySelector(".beta-card");
    const actions = hero.querySelector(".asnm-hero__actions");

    if (copy || card || pill) {
      uiRects.measured = true;
      uiRects.leftColRight = copy ? copy.getBoundingClientRect().right - r.left : 0;
      uiRects.headlineRight = title ? title.getBoundingClientRect().right - r.left : 0;
      uiRects.blurbRight = pill ? pill.getBoundingClientRect().right - r.left : 0;
      uiRects.cardLeft = card ? card.getBoundingClientRect().left - r.left : 0;
      uiRects.cardBottom = mobile
        ? (pill ? pill.getBoundingClientRect().bottom - r.top : 0)
        : (card ? card.getBoundingClientRect().bottom - r.top : 0);
      uiRects.actionsTop = actions ? actions.getBoundingClientRect().top - r.top : 0;
    } else {
      uiRects.measured = false;
    }

    solvedLayout = solveRigPlacement(cw, ch, uiRects, mobile);
    if (title) {
      const tr = title.getBoundingClientRect();
      const topY = tr.top - r.top;
      const botY = tr.bottom - r.top;
      titleSkyRows = [
        skyHFromScreenY(solvedLayout.cam, topY + (botY - topY) * 0.18),
        skyHFromScreenY(solvedLayout.cam, topY + (botY - topY) * 0.52),
        skyHFromScreenY(solvedLayout.cam, topY + (botY - topY) * 0.86),
      ];
    }
  };

  const allocTargets = () => {
    sceneW = Math.max(160, Math.round(fboW * SCENE_SCALE));
    sceneH = Math.max(120, Math.round(fboH * SCENE_SCALE));

    gl.bindTexture(gl.TEXTURE_2D, sceneColorTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, sceneW, sceneH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindTexture(gl.TEXTURE_2D, sceneFlowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, sceneW, sceneH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, sceneDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, sceneW, sceneH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sceneColorTex, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, sceneFlowTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, sceneDepth);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);

    gl.bindTexture(gl.TEXTURE_2D, paintTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, sceneW, sceneH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, paintFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, paintTex, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);

    allocCellTable(fboW, fboH, dpr);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };

  const applyCanvasSize = () => {
    const mobile = cw <= 640 || ch > cw * 1.15;
    const pixelBudget = mobile ? 1.55e6 : 2.3e6;
    const dprCap = mobile ? 2.5 : 1.6;
    const baseDpr = Math.min(window.devicePixelRatio || 1, dprCap, Math.sqrt(pixelBudget / Math.max(1, cw * ch)));
    const nextDpr = Math.max(0.5, baseDpr * dprScale);
    const nw = Math.max(2, Math.round(cw * nextDpr));
    const nh = Math.max(2, Math.round(ch * nextDpr));
    if (nw === fboW && nh === fboH) return;
    dpr = nextDpr;
    fboW = nw;
    fboH = nh;
    canvas.width = fboW;
    canvas.height = fboH;
    allocTargets();
  };

  const resize = () => {
    measureLayout();
    if (cw < 2 || ch < 2) return;
    rebuildGrassInstances(cw <= 640);
    applyCanvasSize();
  };

  // Ardia DPR governor (GPU timer query + CPU fallback)
  const timerExt = !options.manual ? gl.getExtension("EXT_disjoint_timer_query_webgl2") : null;
  const pendingQueries = [];
  let activeQuery = null;
  const gpuSamples = [];
  const cpuFrames = [];
  let lastScaleChangeMs = 0;

  const updateGovernor = (nowMs, sampleMs, isGpu) => {
    const arr = isGpu ? gpuSamples : cpuFrames;
    arr.push(sampleMs);
    if (arr.length < (isGpu ? 16 : 40)) return;
    const med = median(arr);
    arr.length = 0;
    if (isGpu) {
      if (med > 12.0 && dprScale > 0.50 && nowMs - lastScaleChangeMs > 2000) {
        dprScale = Math.max(0.50, dprScale * clamp(Math.sqrt(9.0 / med), 0.60, 0.92));
        lastScaleChangeMs = nowMs;
        applyCanvasSize();
      } else if (med < 4.5 && dprScale < 1.0 && nowMs - lastScaleChangeMs > 4000) {
        dprScale = Math.min(1.0, dprScale * Math.min(1.25, Math.sqrt(9.0 / Math.max(1, med))));
        lastScaleChangeMs = nowMs;
        applyCanvasSize();
      }
    } else if (med > 24.0 && dprScale > 0.60 && nowMs - lastScaleChangeMs > 2500) {
      dprScale = Math.max(0.60, dprScale * 0.85);
      lastScaleChangeMs = nowMs;
      applyCanvasSize();
    }
  };

  let gpuFence = null;
  let skippedFrames = 0;
  let currentSkyTone = "dark";

  const ptr = { active: false, fine: false, px: 0, py: 0, nx: 0, ny: 0, vx: 0, vy: 0, down: false };
  let lastInputMs = 0;
  let brushActive = false;

  const stepBrush = (dt, cam) => {
    const mobile = cw <= 640 || ch > cw * 1.15;
    const ga = mobile ? GRASS_AREA.mobile : GRASS_AREA.desktop;
    let energy = 0;
    let activeWorld = null;
    if (ptr.active && ptr.py > ch * (mobile ? 0.66 : 0.74)) {
      const hit = unprojectToPlane(cam, ptr.px, ptr.py, cw, ch, 0.24);
      if (hit && hit.z >= 2.2 && hit.z <= ga.farZ + 0.6) activeWorld = hit;
    }
    if (!activeWorld && !brushActive) return;

    const { nearZ, farZ, rootW, slopeW } = ga;
    const k = 34.0, damp = Math.exp(-7.2 * dt);

    for (let y = 0; y < BH; y++) {
      const depthT = Math.pow((y + 0.5) / BH, 1.35);
      const wz = 1 / lerp(1 / nearZ, 1 / farZ, depthT);
      const halfW = rootW + wz * slopeW;
      for (let x = 0; x < BW; x++) {
        const idx = y * BW + x;
        const wx = (((x + 0.5) / BW) * 2 - 1) * halfW;
        if (activeWorld) {
          const dx = wx - activeWorld.x;
          const dz = wz - activeWorld.z;
          const dist2 = dx * dx + dz * dz;
          const rad = ptr.down ? 1.55 : 1.05;
          if (dist2 < rad * rad) {
            const w = Math.pow(1 - Math.sqrt(dist2) / rad, 1.6);
            const len = Math.sqrt(dist2) || 0.01;
            const push = ptr.down ? 2.4 : 1.45;
            bVelX[idx] += ((dx / len) * push + clamp(ptr.vx * 0.018, -1.6, 1.6)) * w * dt * 18;
            bVelY[idx] += ((dz / len) * push + clamp(ptr.vy * 0.014, -1.4, 1.4)) * w * dt * 18;
          }
        }
        bVelX[idx] = (bVelX[idx] - bPosX[idx] * k * dt) * damp;
        bVelY[idx] = (bVelY[idx] - bPosY[idx] * k * dt) * damp;
        bPosX[idx] = clamp(bPosX[idx] + bVelX[idx] * dt, -1.35, 1.35);
        bPosY[idx] = clamp(bPosY[idx] + bVelY[idx] * dt, -1.35, 1.35);
        energy += Math.abs(bPosX[idx]) + Math.abs(bPosY[idx]);
        bBytes[idx * 4] = clamp(Math.round(128 + bPosX[idx] * 80), 0, 255);
        bBytes[idx * 4 + 1] = clamp(Math.round(128 + bPosY[idx] * 80), 0, 255);
      }
    }
    brushActive = energy > 0.05 || Boolean(activeWorld);
    gl.bindTexture(gl.TEXTURE_2D, brushTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, BW, BH, gl.RGBA, gl.UNSIGNED_BYTE, bBytes);
  };

  // Preallocated scratch buffers (ZERO per-frame JS allocations!)
  const sky = createSkyBuffer();
  const camPosArr = new Float32Array(3);
  const lightDirArr = new Float32Array(3);
  const specColorArr = new Float32Array(3);
  const shadowColorArr = new Float32Array([0.08, 0.14, 0.18]);
  const ropeColorLin = new Float32Array(hexToLinear("#f4eedc")); // crisp continuous off-white ski rope!

  const dockPlankTopY = manifest.dockPlankTopY ?? 0.56;
  const dockSeats = manifest.dockSeats || [];
  const PERSON_KINDS = { person_a: "adult", person_b: "kid", person_c: "wheelchair", person_d: "crutch" };
  const seatKinds = dockSeats.map((s) => PERSON_KINDS[s.name] || "adult");
  const seatFootX = new Float32Array(dockSeats.length);
  const seatFootZ = new Float32Array(dockSeats.length);
  const seatHops = new Float32Array(dockSeats.length);

  const seenBefore = (() => {
    if (options.ignoreSession) return false;
    try { return sessionStorage.getItem("asnm_hero_seen") === "1"; } catch { return false; }
  })();

  let elapsed = 0;
  let simTime = 0;
  let revealMs = options.manual || seenBefore ? 4000 : 0;
  let burstEnergy = 0;
  let cheerTriggeredAt = -10;
  let crossingCount = 0;
  let prevSlalomSign = 1;
  let spawnAcc = 0;
  let smoothParX = 0;
  let smoothParY = 0;
  let hasMarkedSeen = false;

  const pushSprite = (count, name, wx, wy, wz, depthBias, rotRad, shearX, squashY, strokeScale, flowAng) => {
    const info = spInfo[name];
    if (!info || count >= MAX_SPRITES) return count;
    const o = count * 20;
    spriteInstData[o] = info.u;
    spriteInstData[o + 1] = info.v;
    spriteInstData[o + 2] = info.uw;
    spriteInstData[o + 3] = info.vh;
    spriteInstData[o + 4] = wx;
    spriteInstData[o + 5] = wy;
    spriteInstData[o + 6] = wz;
    spriteInstData[o + 7] = depthBias;
    spriteInstData[o + 8] = info.wM;
    spriteInstData[o + 9] = info.hM;
    spriteInstData[o + 10] = info.ax;
    spriteInstData[o + 11] = info.ay;
    spriteInstData[o + 12] = rotRad;
    spriteInstData[o + 13] = shearX;
    spriteInstData[o + 14] = squashY;
    spriteInstData[o + 15] = 0;
    spriteInstData[o + 16] = strokeScale;
    spriteInstData[o + 17] = flowAng;
    spriteInstData[o + 18] = 0;
    spriteInstData[o + 19] = 0;
    return count + 1;
  };

  const renderFrame = (dt, forcedState = null) => {
    if (fboW < 2 || fboH < 2 || gl.isContextLost()) return;
    if (!solvedLayout) measureLayout();

    const mobile = cw <= 640 || ch > cw * 1.15;
    const hold = hero.dataset.sunrise === "hold";

    const tl = forcedState
      ? evalDayTimeline(forcedState.elapsed || 0, { overrideP: forcedState.p })
      : evalDayTimeline(elapsed, { seenBefore, hold });

    evalSkyInto(tl.p, sky, 1.0);

    // Analytic banded headline tone flip (1 us/frame, zero GPU readback!)
    let lumMin = 10, lumMax = -10;
    for (let i = 0; i < titleSkyRows.length; i++) {
      const l = evalSkyLuminanceAtH(sky, titleSkyRows[i]);
      if (l < lumMin) lumMin = l;
      if (l > lumMax) lumMax = l;
    }
    const nextTone = pickTone(currentSkyTone, lumMin, lumMax);
    if (nextTone !== currentSkyTone || hero.dataset.sky !== nextTone) {
      currentSkyTone = nextTone;
      hero.dataset.sky = nextTone;
    }

    const targetParX = ptr.active && ptr.fine ? ptr.nx * 0.55 : 0;
    const targetParY = ptr.active && ptr.fine ? ptr.ny * 0.12 : 0;
    const parLerp = Math.min(1, dt * 4.0);
    smoothParX += (targetParX - smoothParX) * parLerp;
    smoothParY += (targetParY - smoothParY) * parLerp;

    const layout = solvedLayout;
    const { cam } = layout;
    camPosArr[0] = 0; camPosArr[1] = cam.camY; camPosArr[2] = 0;

    const sun = evalSunState(tl.sunT, { mobile, aspect: cam.aspect, sunXNorm: layout.sunXNorm });
    const sunScreen = projectPoint(
      cam.viewProj, sun.dir[0] * 180, cam.camY + sun.dir[1] * 180, sun.dir[2] * 180, cw, ch,
    );
    const sunNdcX = (sunScreen.x / Math.max(1, cw)) * 2 - 1;
    const sunNdcY = 1 - (sunScreen.y / Math.max(1, ch)) * 2;
    const sunRadiusRad = mobile ? 0.034 : 0.046;
    const sunRadiusPxCss = Math.tan(sunRadiusRad) * cam.f * (ch * 0.5);
    const sunDiscNdc = sunRadiusPxCss / Math.max(1, ch * 0.5);
    const sunDirLen = Math.hypot(sun.dir[0], sun.dir[1]) || 1;
    const ridgeElev = sampleRidgeElevAtAzim(sun.azimRad, cam.camY);
    const sunVisible = smoothstep(-0.03, 0.06, sun.elevRad - ridgeElev) * (1 - smoothstep(0.35, 0.85, sky.night));

    stepBrush(dt, cam);

    // ---- Stage A: Rig Kinematics & Instanced Cast Assembly ----
    const tSim = forcedState ? (forcedState.simTime ?? 3.6) : simTime;
    const tElap = forcedState ? (forcedState.elapsed ?? 10.0) : elapsed;
    const slalom = evalSlalom(tSim);

    if (!forcedState) {
      const sign = slalom.pos >= 0 ? 1 : -1;
      if (sign !== prevSlalomSign && tl.boatEnter > 0.82) {
        crossingCount++;
        burstEnergy = 1.0;
        if (crossingCount === 1 || crossingCount % 3 === 0) cheerTriggeredAt = tElap;
      }
      prevSlalomSign = sign;
      burstEnergy = Math.max(0, burstEnergy - dt * 1.4);
    } else if (tl.day >= 0.45) {
      cheerTriggeredAt = tElap - 1.15;
      burstEnergy = 0.55;
    }

    const restBoatX = layout.boatX;
    const leftEdgeWorldX = -(layout.boatZ * cam.aspect) / cam.f;
    const offscreenOffsetX = Math.min(mobile ? -12.5 : -28.0, leftEdgeWorldX - 4.2 - restBoatX);
    const enterOffsetX = (1 - tl.boatEnter) * offscreenOffsetX;
    const rigVisible = tl.boatEnter > 0.008;
    const carveScale = smoothstep(0.55, 1.0, tl.boatEnter);

    const surge = Math.sin(tSim * 0.36) * 0.30 * carveScale;
    const boatHeave = Math.sin(tSim * 2.05) * 0.042 + Math.sin(tSim * 4.35) * 0.010;
    const boatPitch = Math.sin(tSim * 2.05 - 0.6) * 0.015;
    const boatX = restBoatX + enterOffsetX + surge;
    const boatZ = layout.boatZ;

    const bSp = spInfo.boat;
    const sSp = spInfo.skier;
    const bPylon = bSp.raw.anchorsWorld?.pylon || [-0.05, 1.24, 0.0];
    const bStern = bSp.raw.anchorsWorld?.stern || [-2.28, 0.0, 0.0];
    const sHandle = sSp.raw.anchorsWorld?.handle || [0.42, 0.56, 0.0];
    const sTail = sSp.raw.anchorsWorld?.tail || [-0.9606, 0.0, 0.0];

    const pylonWX = boatX + bPylon[0];
    const pylonWY = boatHeave + bPylon[1];
    const pylonWZ = boatZ;
    const sternWX = boatX + bStern[0];
    const sternWZ = boatZ;

    const carveAngle = layout.carveBase + layout.carveAmp * slalom.pos * carveScale;
    const skierHopY = Math.max(0.0, slalom.hop * carveScale);
    const handleWX = pylonWX - Math.cos(carveAngle) * layout.ropeLen;
    const handleWZ = pylonWZ - Math.sin(carveAngle) * layout.ropeLen;
    const skierX = handleWX - sHandle[0];
    const skierY = skierHopY;
    const skierZ = handleWZ - sHandle[2];
    const handleWY = skierY + sHandle[1];
    const tailWX = skierX + sTail[0];
    const tailWY = skierY;
    const tailWZ = skierZ;

    // Build instanced cast list back-to-front with per-actor strokeScale & flowAngle
    let spCount = 0;
    spCount = pushSprite(spCount, "dock", layout.dockX, 0, layout.dockZ, 0.05, 0, 0, 1, 0.14, 0.0);

    const HALF_PI = Math.PI * 0.5;
    for (let si = 0; si < dockSeats.length; si++) {
      const seat = dockSeats[si];
      const kind = seatKinds[si];
      const pose = evalCrowdPose(tSim, tElap, cheerTriggeredAt, si, kind, 1.0);
      seatHops[si] = pose.hop;

      let localX = seat.pos[0];
      let localZ = seat.pos[2];
      if (kind === "wheelchair" && manifest.wheelchairRollStart) {
        localX = lerp(manifest.wheelchairRollStart[0], seat.pos[0], tl.wheelchairRoll);
      }
      const px = layout.dockX + localX;
      const py = dockPlankTopY + pose.hop;
      const pz = layout.dockZ + localZ;
      seatFootX[si] = px;
      seatFootZ[si] = pz;

      const bodyKey = `${seat.sprite}_body`;
      const bodyInfo = spInfo[bodyKey];
      if (!bodyInfo) continue;

      const arms = bodyInfo.raw.arms || [];
      const shoulders = bodyInfo.raw.shoulders || {};
      const [, , bwPx, bhPx] = bodyInfo.raw.rect;

      const drawArm = (armKey, depthBias) => {
        const aInfo = spInfo[armKey];
        const shPx = shoulders[armKey];
        if (!aInfo || !shPx) return;
        const dxM = (shPx[0] / bwPx - bodyInfo.ax) * bodyInfo.wM;
        const dyM = (1 - shPx[1] / bhPx) * bodyInfo.hM * pose.squashY;
        const shearDx = dyM * pose.torsoLean;
        const isLeft = armKey.endsWith("armL");
        const ang = -(isLeft ? pose.armL : pose.armR);
        spCount = pushSprite(spCount, armKey, px + dxM + shearDx, py + dyM, pz, depthBias, ang, 0, 1, 0.10, ang + HALF_PI);
      };

      for (let ai = 0; ai < arms.length; ai++) {
        const ak = arms[ai];
        if (spInfo[ak]?.raw.layer === "behind") drawArm(ak, 0.02);
      }
      const bodyRot = kind === "wheelchair" ? -pose.wheelRock : 0;
      spCount = pushSprite(spCount, bodyKey, px, py, pz, 0.0, bodyRot, pose.torsoLean, pose.squashY, 0.10, HALF_PI);
      for (let ai = 0; ai < arms.length; ai++) {
        const ak = arms[ai];
        if (spInfo[ak]?.raw.layer === "front") drawArm(ak, -0.02);
      }
    }

    if (rigVisible) {
      spCount = pushSprite(spCount, "boat", boatX, boatHeave, boatZ, 0.0, boatPitch, 0, 1, 0.14, 0.0);
      const skierLean = slalom.edgeRoll * 0.25 * carveScale;
      spCount = pushSprite(spCount, "skier", skierX, skierY, skierZ, -0.02, 0.03 + skierHopY * 0.12, skierLean, 1, 0.08, 0.35);
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, spInstBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, spriteInstData, 0, spCount * 20);

    // Update sweeping rooster-tail spray fan directly behind the ski tail!
    if (forcedState) {
      for (let i = 0; i < 32; i++) {
        const u = i / 32;
        spLife[i] = (1 - u) * 0.65; spMax[i] = 0.65;
        spX[i] = tailWX - 0.08 - u * 2.4 - Math.sin(i * 4.1) * 0.10;
        spY[i] = 0.05 + Math.sin(u * Math.PI * 0.85) * 0.36 + (i % 3) * 0.035;
        spZ[i] = tailWZ + 0.12 + Math.sin(i * 7.3) * (0.10 + u * 0.28);
        spSize[i] = 0.11 + u * 0.10; spRot[i] = -0.26 + Math.sin(i * 2.1) * 0.18;
      }
      for (let i = 32; i < MAX_SPRAY; i++) spLife[i] = 0;
    } else if (rigVisible) {
      const rate = burstEnergy > 0.15 ? 0.024 : 0.046;
      spawnAcc += dt;
      while (spawnAcc >= rate) {
        spawnAcc -= rate;
        const boost = 1 + burstEnergy * 0.75;
        const count = burstEnergy > 0.25 ? 2 : 1;
        for (let k = 0; k < count; k++) {
          addSpray(
            tailWX + (Math.random() - 0.5) * 0.14, tailWY + 0.06, tailWZ + 0.12 + (Math.random() - 0.5) * 0.14,
            -(3.5 + Math.random() * 2.4) * boost, (0.95 + Math.random() * 0.85) * boost,
            (0.35 + Math.random() * 0.55) * (slalom.pos >= 0 ? 1 : -1),
            0.10 + Math.random() * 0.12, -0.25 + (Math.random() - 0.5) * 0.5, 0.46 + Math.random() * 0.24,
          );
        }
      }
      for (let i = 0; i < MAX_SPRAY; i++) {
        if (spLife[i] <= 0) continue;
        spLife[i] -= dt;
        spX[i] += spVx[i] * dt; spY[i] += spVy[i] * dt; spZ[i] += spVz[i] * dt;
        spVy[i] -= 3.6 * dt; spVx[i] *= 0.96;
        if (spY[i] < 0.02) spY[i] = 0.02;
      }
    }

    // ---- STAGE B: 0.62x MRT Scene Pass (C0=sceneColor, C1=sceneFlow, DEPTH24, NO MSAA) ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, sceneW, sceneH);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.disable(gl.BLEND);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    // B1: Three Wooded Shore Bluffs (near -> far)
    const ga = mobile ? GRASS_AREA.mobile : GRASS_AREA.desktop;
    gl.useProgram(progs.bluff);
    bindAtmoUniforms(gl, U.bluff, sky, sun.dir, camPosArr);
    gl.uniformMatrix4fv(U.bluff.uViewProj, false, cam.viewProj);
    gl.uniform1f(U.bluff.uMirror, 0.0);
    gl.uniform1f(U.bluff.uTime, tSim);
    for (let bi = 0; bi < bluffs.length; bi++) {
      const b = bluffs[bi];
      gl.uniform2f(U.bluff.uParallax, smoothParX * b.parallax, smoothParY * b.parallax * 0.4);
      gl.uniform3fv(U.bluff.uMat, b.mat);
      gl.bindVertexArray(b.vao);
      gl.drawElements(gl.TRIANGLES, b.count, gl.UNSIGNED_SHORT, 0);
    }

    // B2: Calm Luminous Turquoise-Cerulean Lauderdale Lakes Water (extends under shoreline to z=7m)
    gl.useProgram(progs.water);
    bindAtmoUniforms(gl, U.water, sky, sun.dir, camPosArr);
    gl.uniformMatrix4fv(U.water.uViewProj, false, cam.viewProj);
    gl.uniform4f(U.water.uWaterBounds, 14.0, 145.0, 7.0, 122.0);
    gl.uniform3fv(U.water.uSunCore, sky.sunCore);
    gl.uniform1f(U.water.uTime, tSim);
    gl.uniform1f(U.water.uDay, tl.day);
    gl.uniform1f(U.water.uGlintReveal, tl.glintReveal);
    gl.uniform4f(U.water.uBoatShadow, boatX, boatZ, rigVisible ? 2.65 : 0.001, rigVisible ? 1.15 : 0.001);
    gl.uniform4f(U.water.uDockShadow, layout.dockX + 0.3, layout.dockZ, 3.3, 1.35);
    gl.uniform2f(U.water.uShore, ga.shoreZ, ga.shoreAmp);
    gl.bindVertexArray(waterVao);
    gl.drawElements(gl.TRIANGLES, wIdx.length, gl.UNSIGNED_SHORT, 0);

    // B3: Water-Surface Layer (depth OFF so mirrored hills, cast reflections & wake paint right onto water!)
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);

    // B3-hills: Soft rippled pine-hill reflections in WATER_REGION (3 small draws)
    gl.useProgram(progs.bluff);
    bindAtmoUniforms(gl, U.bluff, sky, sun.dir, camPosArr);
    gl.uniformMatrix4fv(U.bluff.uViewProj, false, cam.viewProj);
    gl.uniform1f(U.bluff.uMirror, 1.0);
    gl.uniform1f(U.bluff.uTime, tSim);
    for (let bi = bluffs.length - 1; bi >= 0; bi--) {
      const b = bluffs[bi];
      gl.uniform2f(U.bluff.uParallax, smoothParX * b.parallax, -smoothParY * b.parallax * 0.4);
      gl.uniform3fv(U.bluff.uMat, b.mat);
      gl.bindVertexArray(b.vao);
      gl.drawElements(gl.TRIANGLES, b.count, gl.UNSIGNED_SHORT, 0);
    }

    // B3a: Opaque stochastic mirrored reflections in WATER_REGION (broken into horizontal oil strokes!)
    gl.useProgram(progs.sprite);
    bindAtmoUniforms(gl, U.sprite, sky, sun.dir, camPosArr);
    gl.uniformMatrix4fv(U.sprite.uViewProj, false, cam.viewProj);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.uniform1i(U.sprite.uAtlas, 0);
    gl.uniform2f(U.sprite.uSunScreenDir, sun.dir[0] / sunDirLen, sun.dir[1] / sunDirLen);
    gl.uniform1f(U.sprite.uMirror, 1.0);
    gl.uniform1f(U.sprite.uTime, tSim);
    gl.bindVertexArray(spriteVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, spCount);

    // B3b: Wake foam + dock foot shadows written to COLOR0 ONLY so water flow stays horizontal!
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(progs.ribbon);
    bindAtmoUniforms(gl, U.ribbon, sky, sun.dir, camPosArr);
    gl.uniformMatrix4fv(U.ribbon.uViewProj, false, cam.viewProj);
    gl.uniform1f(U.ribbon.uTime, tSim);
    gl.bindVertexArray(ribbonVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, ribbonVbo);

    if (rigVisible) {
      let wOff = 0;
      const wakeLen = mobile ? 12.0 : 16.0;
      const wakeSegs = 12;
      for (let si = 0; si < 2; si++) {
        const side = SIDES[si];
        for (let i = 0; i < wakeSegs; i++) {
          const u0 = i / wakeSegs, u1 = (i + 1) / wakeSegs;
          const sp0 = (0.35 + u0 * wakeLen * 0.24) * side;
          const sp1 = (0.35 + u1 * wakeLen * 0.24) * side;
          const w0 = 0.28 + u0 * 0.66, w1 = 0.28 + u1 * 0.66;
          const x0 = sternWX - u0 * wakeLen, x1 = sternWX - u1 * wakeLen;
          const z0 = sternWZ + sp0, z1 = sternWZ + sp1;
          const a0 = (1 - u0 * 0.66) * 0.90, a1 = (1 - u1 * 0.66) * 0.90;
          ribbonScratch[wOff++] = x0; ribbonScratch[wOff++] = 0.04; ribbonScratch[wOff++] = z0 - w0; ribbonScratch[wOff++] = u0; ribbonScratch[wOff++] = 0; ribbonScratch[wOff++] = a0;
          ribbonScratch[wOff++] = x0; ribbonScratch[wOff++] = 0.04; ribbonScratch[wOff++] = z0 + w0; ribbonScratch[wOff++] = u0; ribbonScratch[wOff++] = 1; ribbonScratch[wOff++] = a0;
          ribbonScratch[wOff++] = x1; ribbonScratch[wOff++] = 0.04; ribbonScratch[wOff++] = z1 - w1; ribbonScratch[wOff++] = u1; ribbonScratch[wOff++] = 0; ribbonScratch[wOff++] = a1;
          ribbonScratch[wOff++] = x0; ribbonScratch[wOff++] = 0.04; ribbonScratch[wOff++] = z0 + w0; ribbonScratch[wOff++] = u0; ribbonScratch[wOff++] = 1; ribbonScratch[wOff++] = a0;
          ribbonScratch[wOff++] = x1; ribbonScratch[wOff++] = 0.04; ribbonScratch[wOff++] = z1 + w1; ribbonScratch[wOff++] = u1; ribbonScratch[wOff++] = 1; ribbonScratch[wOff++] = a1;
          ribbonScratch[wOff++] = x1; ribbonScratch[wOff++] = 0.04; ribbonScratch[wOff++] = z1 - w1; ribbonScratch[wOff++] = u1; ribbonScratch[wOff++] = 0; ribbonScratch[wOff++] = a1;
        }
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, ribbonScratch, 0, wOff);
      gl.uniform3f(U.ribbon.uColor, 1, 1, 1);
      gl.uniform1f(U.ribbon.uMode, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, wOff / 6);
    }

    // Restore both MRT buffers & opaque depth state
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);

    // B4: Upright Cast Painted INTO the Oil Canvas (CREATURE_REGION 0.62, opaque discard a<0.5)
    gl.useProgram(progs.sprite);
    gl.uniform1f(U.sprite.uMirror, 0.0);
    gl.bindVertexArray(spriteVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, spCount);

    if (rigVisible) {
      // Tow rope (opaque CREATURE_REGION, clamped >= 0.9 scene texels thick so Kuwahara preserves it cleanly!)
      let rOff = 0;
      const ropeSegs = 8;
      const pixelWorldAtRig = (2 * Math.tan(cam.fovY * 0.5) * layout.rigZ) / Math.max(1, sceneH);
      const ropeThick = Math.max(0.028, 0.95 * pixelWorldAtRig);
      for (let i = 0; i < ropeSegs; i++) {
        const u0 = i / ropeSegs, u1 = (i + 1) / ropeSegs;
        const p0x = lerp(handleWX, pylonWX, u0);
        const p0y = lerp(handleWY, pylonWY, u0) - Math.sin(u0 * Math.PI) * 0.04;
        const p0z = lerp(handleWZ, pylonWZ, u0);
        const p1x = lerp(handleWX, pylonWX, u1);
        const p1y = lerp(handleWY, pylonWY, u1) - Math.sin(u1 * Math.PI) * 0.04;
        const p1z = lerp(handleWZ, pylonWZ, u1);
        ribbonScratch[rOff++] = p0x; ribbonScratch[rOff++] = p0y - ropeThick; ribbonScratch[rOff++] = p0z; ribbonScratch[rOff++] = u0; ribbonScratch[rOff++] = 0; ribbonScratch[rOff++] = 1.0;
        ribbonScratch[rOff++] = p0x; ribbonScratch[rOff++] = p0y + ropeThick; ribbonScratch[rOff++] = p0z; ribbonScratch[rOff++] = u0; ribbonScratch[rOff++] = 1; ribbonScratch[rOff++] = 1.0;
        ribbonScratch[rOff++] = p1x; ribbonScratch[rOff++] = p1y - ropeThick; ribbonScratch[rOff++] = p1z; ribbonScratch[rOff++] = u1; ribbonScratch[rOff++] = 0; ribbonScratch[rOff++] = 1.0;
        ribbonScratch[rOff++] = p0x; ribbonScratch[rOff++] = p0y + ropeThick; ribbonScratch[rOff++] = p0z; ribbonScratch[rOff++] = u0; ribbonScratch[rOff++] = 1; ribbonScratch[rOff++] = 1.0;
        ribbonScratch[rOff++] = p1x; ribbonScratch[rOff++] = p1y + ropeThick; ribbonScratch[rOff++] = p1z; ribbonScratch[rOff++] = u1; ribbonScratch[rOff++] = 1; ribbonScratch[rOff++] = 1.0;
        ribbonScratch[rOff++] = p1x; ribbonScratch[rOff++] = p1y - ropeThick; ribbonScratch[rOff++] = p1z; ribbonScratch[rOff++] = u1; ribbonScratch[rOff++] = 0; ribbonScratch[rOff++] = 1.0;
      }
      gl.useProgram(progs.ribbon);
      gl.bindVertexArray(ribbonVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, ribbonVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, ribbonScratch, 0, rOff);
      gl.uniform3fv(U.ribbon.uColor, ropeColorLin);
      gl.uniform1f(U.ribbon.uMode, 1.0);
      gl.drawArrays(gl.TRIANGLES, 0, rOff / 6);

      // Rooster-tail spray dabs (opaque stochastic discard in CREATURE_REGION)
      let activeSprays = 0;
      for (let i = 0; i < MAX_SPRAY; i++) {
        if (spLife[i] <= 0) continue;
        const u = 1 - spLife[i] / spMax[i];
        const o = activeSprays * 6;
        sprayInstData[o] = spX[i]; sprayInstData[o + 1] = spY[i]; sprayInstData[o + 2] = spZ[i];
        sprayInstData[o + 3] = spSize[i] * (1 + u * 0.45);
        sprayInstData[o + 4] = spRot[i];
        sprayInstData[o + 5] = (1 - u) * (1 - u) * 0.90;
        activeSprays++;
      }
      if (activeSprays > 0) {
        gl.useProgram(progs.spray);
        bindAtmoUniforms(gl, U.spray, sky, sun.dir, camPosArr);
        gl.uniformMatrix4fv(U.spray.uViewProj, false, cam.viewProj);
        gl.uniform3f(U.spray.uCamRight, 1, 0, 0);
        gl.uniform3f(U.spray.uCamUp, 0, Math.cos(cam.pitch), Math.sin(cam.pitch));
        gl.bindBuffer(gl.ARRAY_BUFFER, sprayInstBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, sprayInstData, 0, activeSprays * 6);
        gl.bindVertexArray(sprayVao);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, activeSprays);
      }
    }

    // B5: Pure Lush Sunlit Ardia Lakeside Grass (organic dipping shoreline, region 1.0)
    gl.useProgram(progs.bed);
    bindAtmoUniforms(gl, U.bed, sky, sun.dir, camPosArr);
    gl.uniformMatrix4fv(U.bed.uViewProj, false, cam.viewProj);
    gl.uniform4f(U.bed.uGrassArea, ga.nearZ, ga.farZ, ga.rootW, ga.slopeW);
    gl.uniform2f(U.bed.uShore, ga.shoreZ, ga.shoreAmp);
    gl.bindVertexArray(bedVao);
    gl.drawElements(gl.TRIANGLES, bIdx.length, gl.UNSIGNED_SHORT, 0);

    gl.useProgram(progs.grass);
    bindAtmoUniforms(gl, U.grass, sky, sun.dir, camPosArr);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, brushTex);
    gl.uniform1i(U.grass.uBrushTex, 0);
    gl.uniformMatrix4fv(U.grass.uViewProj, false, cam.viewProj);
    gl.uniform4f(U.grass.uGrassArea, ga.nearZ, ga.farZ, ga.rootW, ga.slopeW);
    gl.uniform1f(U.grass.uTime, tSim);
    gl.uniform2f(U.grass.uWindDir, 0.92, -0.38);
    gl.uniform1f(U.grass.uWindScale, tl.windFactor);
    gl.uniform1f(U.grass.uMobileFade, mobile ? 1.0 : 0.0);
    gl.uniform1f(U.grass.uPixelAngle, (2 * Math.tan(cam.fovY * 0.5)) / Math.max(1, sceneH));
    gl.bindVertexArray(grassVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 11, grassInstCount);

    // B6: Sky + 7 Posterized Wobbled Bands + Clouds + Stars + Painted Sun Disc (drawn LAST with LEQUAL)
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.useProgram(progs.sky);
    bindAtmoUniforms(gl, U.sky, sky, sun.dir, camPosArr);
    gl.uniform1f(U.sky.uTime, tSim);
    gl.uniform1f(U.sky.uAspect, cam.aspect);
    gl.uniform1f(U.sky.uFovF, cam.f);
    gl.uniform1f(U.sky.uPitch, cam.pitch);
    gl.uniform1f(U.sky.uSunRadius, sunRadiusRad);
    gl.uniform2f(U.sky.uSunNdc, sunNdcX, sunNdcY);
    gl.uniform1f(U.sky.uSunDiscNdc, sunDiscNdc);
    gl.bindVertexArray(quadVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);

    // ---- STAGE C: 0.62x Ardia 37-Tap Kuwahara + Pigment Quantization + Cast Proximity Ring ----
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, paintFbo);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    gl.viewport(0, 0, sceneW, sceneH);
    gl.useProgram(progs.paint);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, sceneColorTex); gl.uniform1i(U.paint.uScene, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, sceneFlowTex); gl.uniform1i(U.paint.uFlow, 1);
    gl.uniform2f(U.paint.uTexel, 1 / sceneW, 1 / sceneH);
    gl.uniform1f(U.paint.uRadius, 2.3 * (sceneW / Math.max(1, cw)));
    gl.uniform1f(U.paint.uCastRing, 7.0 * dpr * SCENE_SCALE);
    gl.bindVertexArray(quadVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // ---- STAGE D: Ardia Cell-Descriptor Table (~40x72 mobile / ~105x71 desktop) ----
    if (cellTable) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, cellTable.fbo);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.viewport(0, 0, cellTable.cols, cellTable.rows);
      gl.useProgram(progs.cell);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, sceneFlowTex); gl.uniform1i(U.cell.uFlow, 1);
      gl.uniform2f(U.cell.uResolution, fboW, fboH);
      gl.uniform1f(U.cell.uDpr, dpr);
      gl.uniform2f(U.cell.uCellOrigin, CELL_ORIGIN, CELL_ORIGIN);
      gl.bindVertexArray(quadVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // ---- STAGE E: Full-Res Ardia Impasto Oil Composite + Cast Micro-Lattice ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, fboW, fboH);
    gl.useProgram(progs.final);
    bindAtmoUniforms(gl, U.final, sky, sun.dir, camPosArr);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, paintTex); gl.uniform1i(U.final.uPaint, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, sceneFlowTex); gl.uniform1i(U.final.uFlow, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, smearTex); gl.uniform1i(U.final.uSmear, 2);
    if (cellTable) {
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, cellTable.shapeTex); gl.uniform1i(U.final.uCellShape, 4);
      gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, cellTable.strokeTex); gl.uniform1i(U.final.uCellStroke, 5);
      gl.uniform1i(U.final.uCellTable, 1);
      gl.uniform2i(U.final.uCellCount, cellTable.cols, cellTable.rows);
    } else {
      gl.uniform1i(U.final.uCellTable, 0);
      gl.uniform2i(U.final.uCellCount, 0, 0);
    }
    gl.uniform2f(U.final.uCellOrigin, CELL_ORIGIN, CELL_ORIGIN);
    gl.uniform2f(U.final.uResolution, fboW, fboH);
    gl.uniform1f(U.final.uDpr, dpr);

    // Ardia exact sun-aimed impasto directional light + glossy oil specular color
    const nightW = smooth01(clamp((sky.night - 0.35) / 0.30, 0, 1));
    const sunTheta = Math.atan2(ch * 0.5 - sunScreen.y, sunScreen.x - cw * 0.5);
    lightDirArr[0] = Math.cos(sunTheta) * 0.62;
    lightDirArr[1] = Math.sin(sunTheta) * 0.62;
    lightDirArr[2] = 0.78;
    specColorArr[0] = lerp(1.0, 0.45, nightW);
    specColorArr[1] = lerp(0.90, 0.55, nightW);
    specColorArr[2] = lerp(0.72, 0.75, nightW);
    gl.uniform3fv(U.final.uLight, lightDirArr);
    gl.uniform3fv(U.final.uSpecColor, specColorArr);
    gl.uniform2f(U.final.uSunPx, sunScreen.x * dpr, (ch - sunScreen.y) * dpr);
    gl.uniform1f(U.final.uSunRadiusPx, sunRadiusPxCss * dpr);
    gl.uniform1f(U.final.uSunVisible, sunVisible);
    gl.uniform1f(U.final.uRelief, RELIEF);

    // Ardia 2.85s cosine linen-canvas reveal after 300ms (instant on return visits / manual capture)
    const revFrac = forcedState ? 1.0 : clamp((revealMs - 300) / 2850, 0, 1);
    const uReveal = forcedState ? 1.0 : 0.5 * (1 - Math.cos(Math.PI * revFrac));
    gl.uniform1f(U.final.uReveal, uReveal);
    gl.uniform1f(U.final.uTime, tSim);
    gl.uniform1i(U.final.uDebugFlow, debugFlow ? 1 : 0);

    gl.bindVertexArray(quadVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // ---- STAGE F: Full-Retina Complementary Matte Fine-Gouache Cast Layer ----
    // Crisp adaptive sit-skier, boat, continuous rope, rooster-tail spray & cheering dock over thick oil!
    if (!debugFlow) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, sceneFlowTex);

      gl.useProgram(progs.castOverlay);
      bindAtmoUniforms(gl, U.castOverlay, sky, sun.dir, camPosArr);
      gl.uniformMatrix4fv(U.castOverlay.uViewProj, false, cam.viewProj);
      gl.uniform1i(U.castOverlay.uAtlas, 0);
      gl.uniform1i(U.castOverlay.uFlow, 1);
      gl.uniform2f(U.castOverlay.uResolution, fboW, fboH);
      gl.uniform2f(U.castOverlay.uSunScreenDir, sun.dir[0] / sunDirLen, sun.dir[1] / sunDirLen);
      gl.uniform3fv(U.castOverlay.uLight, lightDirArr);
      gl.uniform1f(U.castOverlay.uMirror, 0.0);
      gl.uniform1f(U.castOverlay.uDpr, dpr);
      gl.uniform1f(U.castOverlay.uReveal, uReveal);
      gl.bindVertexArray(spriteVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, spCount);

      if (rigVisible) {
        let rOff = 0;
        const ropeSegs = 8;
        const pixelWorldAtRig = (2 * Math.tan(cam.fovY * 0.5) * layout.rigZ) / Math.max(1, fboH);
        const ropeThick = Math.max(0.022, 1.35 * pixelWorldAtRig);
        for (let i = 0; i < ropeSegs; i++) {
          const u0 = i / ropeSegs, u1 = (i + 1) / ropeSegs;
          const p0x = lerp(handleWX, pylonWX, u0);
          const p0y = lerp(handleWY, pylonWY, u0) - Math.sin(u0 * Math.PI) * 0.035;
          const p0z = lerp(handleWZ, pylonWZ, u0);
          const p1x = lerp(handleWX, pylonWX, u1);
          const p1y = lerp(handleWY, pylonWY, u1) - Math.sin(u1 * Math.PI) * 0.035;
          const p1z = lerp(handleWZ, pylonWZ, u1);
          ribbonScratch[rOff++] = p0x; ribbonScratch[rOff++] = p0y - ropeThick; ribbonScratch[rOff++] = p0z; ribbonScratch[rOff++] = u0; ribbonScratch[rOff++] = 0; ribbonScratch[rOff++] = 0.94;
          ribbonScratch[rOff++] = p0x; ribbonScratch[rOff++] = p0y + ropeThick; ribbonScratch[rOff++] = p0z; ribbonScratch[rOff++] = u0; ribbonScratch[rOff++] = 1; ribbonScratch[rOff++] = 0.94;
          ribbonScratch[rOff++] = p1x; ribbonScratch[rOff++] = p1y - ropeThick; ribbonScratch[rOff++] = p1z; ribbonScratch[rOff++] = u1; ribbonScratch[rOff++] = 0; ribbonScratch[rOff++] = 0.94;
          ribbonScratch[rOff++] = p0x; ribbonScratch[rOff++] = p0y + ropeThick; ribbonScratch[rOff++] = p0z; ribbonScratch[rOff++] = u0; ribbonScratch[rOff++] = 1; ribbonScratch[rOff++] = 0.94;
          ribbonScratch[rOff++] = p1x; ribbonScratch[rOff++] = p1y + ropeThick; ribbonScratch[rOff++] = p1z; ribbonScratch[rOff++] = u1; ribbonScratch[rOff++] = 1; ribbonScratch[rOff++] = 0.94;
          ribbonScratch[rOff++] = p1x; ribbonScratch[rOff++] = p1y - ropeThick; ribbonScratch[rOff++] = p1z; ribbonScratch[rOff++] = u1; ribbonScratch[rOff++] = 0; ribbonScratch[rOff++] = 0.94;
        }
        gl.useProgram(progs.ropeOverlay);
        bindAtmoUniforms(gl, U.ropeOverlay, sky, sun.dir, camPosArr);
        gl.uniformMatrix4fv(U.ropeOverlay.uViewProj, false, cam.viewProj);
        gl.uniform1i(U.ropeOverlay.uFlow, 1);
        gl.uniform2f(U.ropeOverlay.uResolution, fboW, fboH);
        gl.uniform3fv(U.ropeOverlay.uColor, ropeColorLin);
        gl.uniform1f(U.ropeOverlay.uDpr, dpr);
        gl.uniform1f(U.ropeOverlay.uReveal, uReveal);
        gl.bindVertexArray(ribbonVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, ribbonVbo);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, ribbonScratch, 0, rOff);
        gl.drawArrays(gl.TRIANGLES, 0, rOff / 6);

        let activeSprays = 0;
        for (let i = 0; i < MAX_SPRAY; i++) {
          if (spLife[i] <= 0) continue;
          const u = 1 - spLife[i] / spMax[i];
          const o = activeSprays * 6;
          sprayInstData[o] = spX[i]; sprayInstData[o + 1] = spY[i]; sprayInstData[o + 2] = spZ[i];
          sprayInstData[o + 3] = spSize[i] * (1 + u * 0.42);
          sprayInstData[o + 4] = spRot[i];
          sprayInstData[o + 5] = (1 - u) * (1 - u) * 0.88;
          activeSprays++;
        }
        if (activeSprays > 0) {
          gl.useProgram(progs.sprayOverlay);
          bindAtmoUniforms(gl, U.sprayOverlay, sky, sun.dir, camPosArr);
          gl.uniformMatrix4fv(U.sprayOverlay.uViewProj, false, cam.viewProj);
          gl.uniform3f(U.sprayOverlay.uCamRight, 1, 0, 0);
          gl.uniform3f(U.sprayOverlay.uCamUp, 0, Math.cos(cam.pitch), Math.sin(cam.pitch));
          gl.uniform1i(U.sprayOverlay.uFlow, 1);
          gl.uniform2f(U.sprayOverlay.uResolution, fboW, fboH);
          gl.uniform1f(U.sprayOverlay.uDpr, dpr);
          gl.uniform1f(U.sprayOverlay.uReveal, uReveal);
          gl.bindBuffer(gl.ARRAY_BUFFER, sprayInstBuf);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, sprayInstData, 0, activeSprays * 6);
          gl.bindVertexArray(sprayVao);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, activeSprays);
        }
      }
      gl.disable(gl.BLEND);
    }
  };

  // ---- Ardia-Grade Frame Scheduler (60fps active / 30fps ambient / 0fps offscreen) ----
  let rafId = 0, timerId = 0, visible = true, lastTs = 0;

  const scheduleNext = (nowMs) => {
    if (!visible || document.hidden) return;
    const active = elapsed < 10.5 || revealMs < 3300 || brushActive || (nowMs - lastInputMs) < 700;
    if (active) {
      rafId = requestAnimationFrame(tick);
    } else {
      timerId = window.setTimeout(() => {
        timerId = 0;
        if (visible && !document.hidden) rafId = requestAnimationFrame(tick);
      }, 33);
    }
  };

  const tick = (ts) => {
    rafId = 0;
    if (!visible || document.hidden) return;

    if (timerExt && pendingQueries.length) {
      while (pendingQueries.length) {
        const q = pendingQueries[0];
        if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
        const disjoint = gl.getParameter(timerExt.GPU_DISJOINT_EXT);
        const ns = gl.getQueryParameter(q, gl.QUERY_RESULT);
        gl.deleteQuery(q);
        pendingQueries.shift();
        if (!disjoint) updateGovernor(ts, ns / 1e6, true);
      }
    }

    if (gpuFence) {
      if (gl.getSyncParameter(gpuFence, gl.SYNC_STATUS) !== gl.SIGNALED && skippedFrames < 2) {
        skippedFrames++;
        scheduleNext(ts);
        return;
      }
      gl.deleteSync(gpuFence);
      gpuFence = null;
      skippedFrames = 0;
    }

    if (!lastTs) lastTs = ts;
    const rawDt = (ts - lastTs) / 1000;
    if (rawDt < 0.0145 && elapsed > 0.05) {
      rafId = requestAnimationFrame(tick);
      return;
    }
    const dt = clamp(rawDt, 0.004, 0.05);
    lastTs = ts;
    if (!timerExt) updateGovernor(ts, rawDt * 1000, false);

    revealMs += dt * 1000;
    elapsed += dt;
    simTime += dt;

    if (!hasMarkedSeen && elapsed > 6.5) {
      hasMarkedSeen = true;
      try { sessionStorage.setItem("asnm_hero_seen", "1"); } catch {}
    }

    if (timerExt && !activeQuery && pendingQueries.length < 4 && !gl.getQuery(timerExt.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) {
      const q = gl.createQuery();
      if (q) { gl.beginQuery(timerExt.TIME_ELAPSED_EXT, q); activeQuery = q; }
    }

    renderFrame(dt, null);

    if (timerExt && activeQuery) {
      gl.endQuery(timerExt.TIME_ELAPSED_EXT);
      pendingQueries.push(activeQuery);
      activeQuery = null;
    }

    gpuFence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!hero.classList.contains("is-live")) hero.classList.add("is-live");
    scheduleNext(ts);
  };

  const start = () => {
    if (rafId || timerId || !visible || document.hidden) return;
    lastTs = performance.now();
    rafId = requestAnimationFrame(tick);
  };
  const stop = () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (timerId) { clearTimeout(timerId); timerId = 0; }
  };

  resize();

  if (options.manual) {
    hero.classList.add("is-live");
    return {
      renderAt(dayFrac, simT = 3.6, elap = 10.0) {
        resize();
        const p = lerp(0.0, 0.58, clamp(dayFrac, 0, 1));
        renderFrame(0.016, { p, simTime: simT, elapsed: elap });
        gl.finish();
      },
      resize,
      stop,
    };
  }

  let resizeTimer = 0;
  new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => { resize(); lastInputMs = performance.now(); }, 150);
  }).observe(hero);

  const updatePointer = (e) => {
    const px = e.clientX - cachedRect.left;
    const py = e.clientY - cachedRect.top;
    ptr.vx = (px - ptr.px) * 60; ptr.vy = (py - ptr.py) * 60;
    ptr.px = px; ptr.py = py;
    ptr.nx = clamp((px / cachedRect.width) * 2 - 1, -1, 1);
    ptr.ny = clamp((py / cachedRect.height) * 2 - 1, -1, 1);
    ptr.fine = e.pointerType === "mouse";
    ptr.active = true;
    lastInputMs = performance.now();
  };
  hero.addEventListener("pointermove", updatePointer, { passive: true });
  hero.addEventListener("pointerdown", (e) => { ptr.down = true; updatePointer(e); }, { passive: true });
  window.addEventListener("pointerup", () => { ptr.down = false; }, { passive: true });
  hero.addEventListener("pointerleave", () => { ptr.active = false; ptr.down = false; }, { passive: true });
  window.addEventListener("scroll", () => {
    const r = canvas.getBoundingClientRect();
    cachedRect.left = r.left; cachedRect.top = r.top;
  }, { passive: true });

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) start(); else stop();
  }, { rootMargin: "120px" }).observe(hero);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop(); else start();
  });

  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    stop();
    hero.classList.remove("is-live");
  });
  canvas.addEventListener("webglcontextrestored", () => { resize(); start(); });
  document.fonts?.ready?.then(() => { measureLayout(); });

  renderFrame(0.016, null);
  hero.classList.add("is-live");
  start();

  return { start, stop, resize };
}
