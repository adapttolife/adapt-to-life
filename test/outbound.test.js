// The partner click counter: /api/out (src/outbound.js) and the links that use it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { handleOutbound, parseClick } from "../src/outbound.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const good = { link: "per4max-chair-hero", page: "/per4max" };

function setup({ broken = false } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec(read("schema/outbound.sql"));
  const waits = [];
  const env = {
    WAIVERS_DB: {
      prepare: (sql) => ({
        bind: (...args) => ({
          run: async () => {
            if (broken) throw new Error("D1_ERROR: down");
            return db.prepare(sql).run(...args);
          },
        }),
      }),
    },
  };
  const send = async (body, init = {}) => {
    const res = await handleOutbound(
      new Request("https://adapttolife.org/api/out", {
        method: "POST",
        headers: { Origin: "https://adapttolife.org", ...init.headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
      env,
      { waitUntil: (p) => waits.push(p) },
    );
    await Promise.all(waits);
    return res;
  };
  return { send, env, rows: () => db.prepare("SELECT * FROM outbound_clicks").all() };
}

test("a click is stored with its link, its page and the database's time", async () => {
  const { send, rows } = setup();
  assert.equal((await send(good)).status, 204);
  const [row, ...rest] = rows();
  assert.equal(rest.length, 0);
  assert.equal(row.link, good.link);
  assert.equal(row.page, good.page);
  assert.match(row.clicked_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
});

test("nothing about the visitor is kept", () => {
  const { rows, send } = setup();
  return send(good).then(() =>
    assert.deepEqual(Object.keys(rows()[0]).sort(), [
      "clicked_at",
      "id",
      "link",
      "page",
    ]),
  );
});

test("another site's click, or one with no origin, is not counted", async () => {
  for (const headers of [{ Origin: "https://example.com" }, { Origin: "" }]) {
    const { send, rows } = setup();
    assert.equal((await send(good, { headers })).status, 204);
    assert.equal(rows().length, 0);
  }
});

test("anything that is not one of our link names is dropped quietly", async () => {
  const { send, rows } = setup();
  for (const bad of [
    "not json",
    "null",
    { link: "per4max", page: "/per4max" },
    { link: "PER4MAX-<b>", page: "/per4max" },
    { link: good.link, page: "https://example.com/" },
    { link: good.link },
    { ...good, pad: "x".repeat(400) },
  ])
    assert.equal((await send(bad)).status, 204);
  assert.equal(rows().length, 0);
});

test("a database that is down never reaches the visitor", async () => {
  const { send } = setup({ broken: true });
  const quiet = console.error;
  console.error = () => {};
  try {
    assert.equal((await send(good)).status, 204);
  } finally {
    console.error = quiet;
  }
});

test("only POST", async () => {
  const { env } = setup();
  const res = await handleOutbound(
    new Request("https://adapttolife.org/api/out"),
    env,
    {},
  );
  assert.equal(res.status, 405);
});

test("every counted link has a name the counter keeps, utm tags, and its script", () => {
  let links = 0;
  for (const file of readdirSync(new URL("../public/", import.meta.url))) {
    if (!file.endsWith(".html")) continue;
    const html = read(`public/${file}`);
    const tags = html.match(/<a\b[^>]*\bdata-out="[^"]*"[^>]*>/g) || [];
    if (!tags.length) continue;
    assert.match(html, /src="\/js\/outbound\.js/, `${file} loads outbound.js`);
    const page = "/" + file.replace(/\.html$/, "");
    for (const tag of tags) {
      links++;
      const link = tag.match(/data-out="([^"]*)"/)[1];
      assert.ok(parseClick(JSON.stringify({ link, page })), `${file}: ${link}`);
      const url = new URL(tag.match(/href="([^"]*)"/)[1].replaceAll("&amp;", "&"));
      assert.equal(
        url.searchParams.get("utm_source"),
        "adapttolife",
        `${file}: ${link}`,
      );
      assert.equal(url.searchParams.get("utm_medium"), "partner", `${file}: ${link}`);
      assert.ok(url.searchParams.get("utm_campaign"), `${file}: ${link}`);
    }
  }
  assert.ok(links > 0);
});
