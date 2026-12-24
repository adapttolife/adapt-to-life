#!/usr/bin/env node
// scripts/shoot-per4max-lineup.mjs — renders the 720x720 dark-studio stills for
// /per4max's "Every sport bends the chair." lineup directly from the realistic
// 3D GLB models, using the exact same Three.js PMREM studio lighting, neutral
// tone mapping, #100e0c obsidian backdrop and warm orange wheel-glow floor
// shader as chair-court.webp.
//
// Usage:
//   node scripts/shoot-per4max-lineup.mjs [--rugby /tmp/per4max-lineup/rugby.glb]
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "/home/agentos/pw/node_modules/playwright/index.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PUB = join(ROOT, "public");
const OUT = join(PUB, "images/per4max");

const rugbyArgIdx = process.argv.indexOf("--rugby");
const RUGBY_GLB =
  rugbyArgIdx >= 0 ? process.argv[rugbyArgIdx + 1] : "/tmp/per4max-lineup/rugby.glb";

const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".gz": "application/octet-stream",
  ".glb": "application/octet-stream",
};

// Minimal capture harness page replicating chair-stage.js's exact studio room,
// NeutralToneMapping, #100e0c obsidian backdrop and floor wheel-glow shader.
const HARNESS_HTML = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<style>
  html, body { margin:0; padding:0; width:720px; height:720px; overflow:hidden; background:#100e0c; }
  canvas { display:block; width:720px; height:720px; }
</style>
<script type="importmap">
{
  "imports": {
    "three": "/js/vendor/three-0.170.0/three.module.min.js"
  }
}
</script>
</head><body>
<canvas id="c" width="1440" height="1440"></canvas>
<script type="module">
import * as THREE from "three";
import { GLTFLoader, MeshoptDecoder } from "/js/vendor/three-0.170.0/gltf-loader.min.js";

const RAD = Math.PI / 180;
const canvas = document.getElementById("c");
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: false,
  powerPreference: "high-performance",
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(2);
renderer.setSize(720, 720, false);
renderer.setClearColor(0x100e0c, 1);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.04;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(24, 1, 10, 900);

// Exact studio() PMREM environment from chair-stage.js
function studio() {
  const room = new THREE.Scene();
  const box = new THREE.BoxGeometry(1, 1, 1);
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
  for (const [x, z, w, d] of [
    [-16, -7, 0.4, 5],
    [16, -8, 0.4, 5],
    [-8, 16, 4, 0.4],
    [10, -15, 5, 0.4],
  ]) {
    put("#060606", 1, [x, 4, z], [w, 12, d]);
  }
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(room, 0.04).texture;
  pm.dispose();
  box.dispose();
  return env;
}
scene.environment = studio();

// Exact floor wheel-glow shader from chair-stage.js (uGrid = 0 for clean studio still)
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(320, 320),
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTouch: { value: new THREE.Vector4(18.0, 0, 0, 1.0) },
      uIn: { value: 1.0 },
    },
    vertexShader: "varying vec2 vP; void main(){ vP = position.xy * vec2(1.0, -1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: \`
      uniform vec4 uTouch; uniform float uIn; varying vec2 vP;
      void main(){
        float r = length(vP);
        float touch = 0.0;
        for (int i = 0; i < 2; i++) {
          vec2 q = vP - vec2(i == 0 ? uTouch.x : -uTouch.x, 0.0);
          touch += exp(-dot(q * vec2(1.0, 0.42), q * vec2(1.0, 0.42)) * 0.12) * uTouch.w;
        }
        float pool = exp(-pow(r / 26.0, 2.0)) * 0.1;
        vec3 c = mix(vec3(0.98, 0.9, 0.82), vec3(1.0, 0.36, 0.22), 0.78);
        gl_FragColor = vec4(c, (touch * 0.5 + pool) * uIn);
      }\`,
  }),
);
floor.rotation.x = -Math.PI / 2;
floor.renderOrder = -2;
scene.add(floor);

let currentRoot = null;
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

window.__shootLineup = async ({ url, yaw = 36, pitch = 15, across = 44, lookY = 13.6, lookZ = 2.0, touchX = 18.0, frameColor = null }) => {
  if (currentRoot) {
    scene.remove(currentRoot);
    currentRoot = null;
  }
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(url + ": " + resp.status);
  let data = await resp.arrayBuffer();
  if (new Uint8Array(data, 0, 2)[0] === 0x1f) {
    data = await new Response(
      new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer();
  }
  const gltf = await loader.parseAsync(data, "");
  const root = gltf.scene;
  // Convert meters to inches to match chair-stage.js world coordinates
  root.scale.setScalar(39.3701);

  // Strip wireframe __lines objects completely and normalize material look
  const drop = [];
  root.traverse((o) => {
    if (o.name.endsWith("__lines") || o.isLine || o.isLineSegments) {
      drop.push(o);
    } else if (o.isMesh && o.material) {
      o.material = o.material.clone();
      o.material.envMapIntensity = 1.05;
      if (frameColor && (o.material.name === "frame" || o.material.name === "weld")) {
        o.material.color.set(frameColor.hex);
        if (frameColor.metal != null) o.material.metalness = frameColor.metal;
        if (frameColor.rough != null) o.material.roughness = frameColor.rough;
      }
    }
  });
  for (const o of drop) o.parent?.remove(o);

  scene.add(root);
  currentRoot = root;
  floor.material.uniforms.uTouch.value.x = touchX;

  const tan = Math.tan((camera.fov * RAD) / 2);
  const d = across / (2 * tan);
  const look = new THREE.Vector3(0, lookY, lookZ);
  camera.position.set(
    look.x + Math.sin(yaw * RAD) * Math.cos(pitch * RAD) * d,
    look.y + Math.sin(pitch * RAD) * d,
    look.z + Math.cos(yaw * RAD) * Math.cos(pitch * RAD) * d,
  );
  camera.lookAt(look);
  camera.updateMatrixWorld();

  renderer.render(scene, camera);
  return canvas.toDataURL("image/png").split(",")[1];
};

document.documentElement.dataset.ready = "1";
</script>
</body></html>`;

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path === "/__harness") {
    res.writeHead(200, { "content-type": "text/html" });
    return res.end(HARNESS_HTML);
  }
  if (path === "/__rugby.glb") {
    if (!existsSync(RUGBY_GLB)) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": "application/octet-stream" });
    return res.end(readFileSync(RUGBY_GLB));
  }
  const file = join(PUB, path);
  if (!file.startsWith(PUB) || !extname(file) || !existsSync(file))
    return res.writeHead(404).end();
  res.writeHead(200, {
    "content-type": TYPES[extname(file)] || "application/octet-stream",
  });
  res.end(readFileSync(file));
});

await new Promise((ok) => server.listen(0, "127.0.0.1", ok));

const SHOTS = [
  {
    out: "chair-everyday-v2.webp",
    url: "/models/per4max/skye-v1.glb.gz",
    yaw: 36,
    pitch: 15,
    across: 46,
    lookY: 13.5,
    lookZ: 1.4,
    touchX: 11.4,
  },
  {
    out: "chair-basketball-v2.webp",
    url: "/models/per4max/thunder-basketball-v1.glb.gz",
    yaw: 36,
    pitch: 15,
    across: 50,
    lookY: 13.4,
    lookZ: 1.5,
    touchX: 17.8,
  },
  {
    out: "chair-rugby-v2.webp",
    url: "/__rugby.glb",
    yaw: 36,
    pitch: 15,
    across: 52,
    lookY: 13.0,
    lookZ: 2.0,
    touchX: 18.2,
  },
];

const tmp = mkdtempSync(join(tmpdir(), "p4x-lineup-"));
const browser = await chromium.launch({
  args: [
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
  ],
});

try {
  const page = await browser.newPage({
    viewport: { width: 720, height: 720 },
    deviceScaleFactor: 2,
  });
  page.on("pageerror", (e) => console.error("PAGEERROR:", e));
  await page.goto(`http://127.0.0.1:${server.address().port}/__harness`);
  await page.waitForFunction(
    () => document.documentElement.dataset.ready === "1",
    null,
    {
      timeout: 30000,
    },
  );

  for (const s of SHOTS) {
    const b64 = await page.evaluate((cfg) => window.__shootLineup(cfg), s);
    const raw = join(tmp, `${s.out}.png`);
    writeFileSync(raw, Buffer.from(b64, "base64"));
    execFileSync("convert", [
      raw,
      "-resize",
      "720x720",
      "-strip",
      "-quality",
      "90",
      "-define",
      "webp:method=6",
      join(OUT, s.out),
    ]);
    console.log("SHOT:", s.out);
  }
} finally {
  await browser.close();
  server.close();
  rmSync(tmp, { recursive: true, force: true });
}
