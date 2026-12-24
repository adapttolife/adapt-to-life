// Clicks from our pages to a partner's site (public/js/outbound.js).
//
// A link carrying data-out="per4max-chair-hero" posts its name here on its way
// out. One row per click, in outbound_clicks (schema/outbound.sql), read back
// by `cfrun npm run traffic`. This counts the visits we send a partner. It says
// nothing about what they sell: a sale can only be matched by the partner, with
// a referral code or their own report.
//
// Rules, the same as a QR scan's (src/qr.js):
//   1. Nothing about the visitor is kept: no address, no cookie, no id.
//   2. The answer is always an empty 204, and a click that can't be stored is
//      dropped. The visitor has already left for the partner's page.

// partner, then the part of the page: per4max-chair-hero
const LINK = /^[a-z0-9]{2,24}(-[a-z0-9]{1,24}){1,4}$/;
const PAGE = /^\/[a-z0-9/-]{0,79}$/;
const MAX_BODY = 256;

export function parseClick(text) {
  if (typeof text !== "string" || text.length > MAX_BODY) return null;
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  const link = body && body.link;
  const page = body && body.page;
  if (typeof link !== "string" || !LINK.test(link)) return null;
  if (typeof page !== "string" || !PAGE.test(page)) return null;
  return { link, page };
}

async function store(env, click) {
  try {
    if (!env.WAIVERS_DB) return;
    // The database stamps the time: an idle isolate's clock stands still.
    await env.WAIVERS_DB.prepare(
      `INSERT INTO outbound_clicks (link, page) VALUES (?, ?)`,
    )
      .bind(click.link, click.page)
      .run();
  } catch (err) {
    console.error("outbound: click not stored:", err);
  }
}

export async function handleOutbound(request, env, ctx) {
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const done = () =>
    new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  // Browsers send Origin with every beacon and POST, so a click with another
  // site's, or none, did not come from one of our pages.
  if (request.headers.get("Origin") !== new URL(request.url).origin) return done();
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY) return done();
  const click = parseClick(await request.text().catch(() => ""));
  if (click) ctx.waitUntil(store(env, click));
  return done();
}
