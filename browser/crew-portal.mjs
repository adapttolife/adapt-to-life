// The athlete portal on this machine, for browser/crew.spec.mjs: the real page,
// the real Worker code and a real database held in memory, with made-up people.
// HTTPS, because the sign-in cookie is Secure and Safari's engine will not keep
// one over plain http.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolvePanels, stripCss } from "../scripts/build-css.mjs";
import { membersSql, postRow, postSql } from "../scripts/lib/crew-pack.mjs";
import worker from "../src/index.js";
import { sqliteD1 } from "../test/helpers/form-db.js";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (file) => readFileSync(path.join(ROOT, file));
export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export const VIDEO = randomBytes(1_400_000);
export const COVER = read("public/images/apple-touch-icon-v2-option2.png");

const PEOPLE = [
  {
    slug: "sam-example",
    name: "Sam Example",
    emails: ["sam@example.com"],
    ig_account: "public",
  },
  {
    slug: "pat-example",
    name: "Pat Example",
    emails: ["pat@example.com"],
    ig_account: "private",
  },
  { slug: "kit-example", name: "Kit Example", emails: ["kit@example.com"] },
];
const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
const POSTS = [
  {
    id: "hybrid",
    kind: "pack",
    title: "Learn to Play Hybrid",
    video_slug: "made-up-hybrid",
    caption:
      "Come play with the crew. Learn to Play Hybrid is Saturday, January 30, 1 to 3 p.m. at The Picklr Mount Prospect. It’s free and every level is welcome.",
    location_tip: "Mount Prospect, Illinois",
    live_at: daysAgo(1),
  },
  {
    id: "lottery",
    kind: "pack",
    title: "The US Open lottery",
    video_slug: "made-up-lottery",
    caption:
      "The 2027 US Open Pickleball lottery is open January 13 to 19. It’s free to enter and every entry gets the same shot. Link in the @adapt_to_life_org bio.",
    location_tip: "Naples, Florida",
    live_at: daysAgo(2),
  },
  {
    id: "coming",
    kind: "update",
    title: "The US Open lottery",
    body: "Open January 13 to 19. It’s free to enter.",
    link: "https://adapttolife.org/us-open-2027",
    link_label: "Dates and how to enter",
    live_at: daysAgo(1),
  },
];

export function addPost(db, post) {
  const { row, problems } = postRow(post);
  if (problems.length) throw new Error(problems.join("; "));
  db.sql.exec(postSql({ ...row, video_bytes: VIDEO.length }));
}

let certificate;
function selfSigned() {
  const dir = mkdtempSync(path.join(tmpdir(), "crew-cert-"));
  const [key, cert] = [path.join(dir, "key.pem"), path.join(dir, "cert.pem")];
  try {
    execFileSync(
      "openssl",
      `req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 2 -subj /CN=localhost -keyout ${key} -out ${cert}`.split(
        " ",
      ),
      { stdio: "ignore" },
    );
    return { key: readFileSync(key), cert: readFileSync(cert) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};
// As the deploy serves it: /crew is crew.html, and stylesheets come from src/css.
function asset(pathname) {
  const file = pathname === "/crew" ? "/crew.html" : pathname;
  const type = TYPES[path.extname(file)];
  if (!type || file.includes("..")) return null;
  try {
    if (!file.startsWith("/css/")) return { type, body: read(`public${file}`) };
    const hashes = JSON.parse(read("public/images/hero/panels/hashes.json"));
    const css = resolvePanels(read(`src${file}`).toString(), file, hashes);
    return { type, body: stripCss(css) };
  } catch {
    return null;
  }
}

export async function startPortal() {
  const db = sqliteD1(read("schema/crew.sql").toString());
  db.sql.exec(membersSql(PEOPLE).sql);
  for (const post of POSTS) addPost(db, post);
  const portal = { db, tooManyPosts: false };
  const env = {
    CREW_DB: db,
    TURNSTILE_SECRET_KEY: "made up",
    FORM_LIMITER: { limit: async () => ({ success: !portal.tooManyPosts }) },
    MAIL_TRANSPORT: "none",
    INTAKE_INBOX: "hello@example.com",
  };

  // The Worker may ask Cloudflare whether the bot check passed, and nothing
  // else. As with the real one, each token works once.
  const realFetch = globalThis.fetch;
  const spent = new Set();
  globalThis.fetch = async (url, init) => {
    if (!String(url).endsWith("/turnstile/v0/siteverify"))
      throw new Error(`the portal called ${url}`);
    const token = JSON.parse(init.body).response;
    const success = token.startsWith("pass") && !spent.has(token);
    spent.add(token);
    return Response.json({ success });
  };

  certificate ||= selfSigned();
  const server = createServer(certificate, async (req, res) => {
    const url = new URL(req.url, portal.url);
    if (!url.pathname.startsWith("/api/")) {
      const found = asset(url.pathname);
      res.writeHead(found ? 200 : 404, { "Content-Type": found?.type || "text/plain" });
      return res.end(found?.body);
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const answer = await worker.fetch(
      new Request(url, {
        method: req.method,
        headers: { ...req.headers, "CF-Connecting-IP": "203.0.113.5" },
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      }),
      env,
      { waitUntil: (work) => work.catch(() => {}) },
    );
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    res.end(Buffer.from(await answer.arrayBuffer()));
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  portal.url = `https://localhost:${server.address().port}`;
  portal.close = async () => {
    globalThis.fetch = realFetch;
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  };
  return portal;
}
