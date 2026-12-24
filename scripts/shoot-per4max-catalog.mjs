#!/usr/bin/env node
// scripts/shoot-per4max-catalog.mjs: the still pictures on /per4max-catalog, all
// taken from the page's own 3D stage, so a picture never disagrees with the model.
//
//   node scripts/shoot-per4max-catalog.mjs            every picture
//   node scripts/shoot-per4max-catalog.mjs skye       that model and the comparisons
//
// Run it by hand after a model, a finish or the light changes. Not part of any
// build. Media is cached for 30 days, so once the page is live a changed picture
// needs a new name.
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "/home/agentos/pw/node_modules/playwright/index.mjs";
import { MODELS } from "../data/per4max-catalog.mjs";

const PUB = fileURLToPath(new URL("../public/", import.meta.url));
const OUT = join(PUB, "images/per4max/catalog");
const only = process.argv.slice(2);
const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
};

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const file = [join(PUB, path), join(PUB, `${path}.html`)].find(
    (f) => f.startsWith(PUB) && extname(f) && existsSync(f),
  );
  if (!file) return res.writeHead(404).end();
  res.writeHead(200, {
    "content-type": TYPES[extname(file)] || "application/octet-stream",
  });
  res.end(readFileSync(file));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));

// Everyday frames and court chairs are framed by hand, so that two pictures side
// by side share one camera and one scale.
const FRAME = {
  floor: false,
  only: ["frame", "swingarm", "shock"],
  yaw: 52,
  pitch: 12,
  look: [0, 14.5, 4],
  dist: 104,
};
const LEAN = { sun: false, yaw: 0, pitch: 3, look: [0, 13.4, 0], dist: 118 };
const REAR = { sun: false, yaw: 180, pitch: 13, look: [0, 12.6, 0], dist: 120 };
const SIDE = { sun: false, yaw: 90, pitch: 4, look: [0, 13.6, 3], dist: 122 };
const PUSH = { sun: false, yaw: 74, pitch: 7, look: [0, 16, 14], dist: 150 };
const COMPARE = [
  ["frame-skye", 800, 640, { model: "skye", ...FRAME }],
  ["frame-lightning", 800, 640, { model: "lightning", paint: "royal-blue", ...FRAME }],
  ["frame-shockwave", 800, 640, { model: "shockwave", paint: "ruby-red", ...FRAME }],
  ["lean-skye", 900, 720, { model: "skye", ...LEAN }],
  ["lean-tennis", 900, 720, { model: "thunder-tennis", ...LEAN }],
  ["rear-tennis", 900, 720, { model: "thunder-tennis", ...REAR }],
  ["rear-basketball", 900, 720, { model: "thunder-basketball", ...REAR }],
  ["size-thunder", 900, 720, { model: "thunder-basketball", ...SIDE }],
  ["size-mini", 900, 720, { model: "thunder-mini", ...SIDE }],
  ["push-skye", 900, 640, { model: "skye", ...PUSH, look: [3.2, 16, 2.7] }],
  ["push-batec", 900, 640, { model: "batec-electric-2-electric-handbike", ...PUSH }],
];
const jobs = [
  ...MODELS.filter((m) => !only.length || only.includes(m.handle)).map((m) => [
    m.handle,
    1200,
    900,
    { model: m.handle },
  ]),
  ...COMPARE.map(([n, ...rest]) => [`compare/${n}`, ...rest]),
  // The share card's chair, not a picture on the page (scripts/make-og.mjs).
  ["card", 1320, 1386, { model: "thunder-basketball", paint: "royal-blue", t: 1 }],
];
mkdirSync(join(OUT, "compare"), { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), "p4x-shoot-"));
const browser = await chromium.launch({
  args: [
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
  ],
});
const worker = async () => {
  const page = await browser.newPage({
    viewport: { width: 1300, height: 1000 },
    deviceScaleFactor: 1,
  });
  page.on("pageerror", (e) => console.error(String(e)));
  await page.goto(`http://127.0.0.1:${server.address().port}/per4max-catalog?capture`);
  await page.waitForFunction(
    () => document.documentElement.dataset.catalogReady,
    null,
    { timeout: 90000 },
  );
  for (let job; (job = jobs.shift());) {
    const [name, w, h, how] = job;
    const png = await page.evaluate(
      async ([w, h, how]) => {
        const canvas = document.querySelector("[data-catalog] canvas");
        canvas.style.cssText = `position:fixed;inset:0 auto auto 0;width:${w}px;height:${h}px;z-index:99`;
        await window.__catalog.shot(how);
        return canvas.toDataURL("image/png").split(",")[1];
      },
      [w, h, how],
    );
    const raw = join(tmp, `${name.replace("/", "-")}.png`);
    writeFileSync(raw, Buffer.from(png, "base64"));
    const save = (file, ...args) =>
      execFileSync("convert", [
        raw,
        ...args,
        "-define",
        "webp:method=6",
        join(OUT, `${file}.webp`),
      ]);
    if (name === "card") {
      const card = "../../../../assets/3d/per4max-catalog/card";
      save(card, "-quality", "90");
      continue;
    }
    save(name, "-quality", "82");
    if (!name.includes("/")) save(`${name}-sm`, "-resize", "320x240", "-quality", "80");
    console.log(name);
  }
};
await Promise.all([worker(), worker(), worker()]);
await browser.close();
server.close();
rmSync(tmp, { recursive: true });
