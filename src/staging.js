// Staging runs the same HTTP application on its own databases (F-002).
// Export fetch only: scheduled work and email events remain production-owned.
import application from "./index.js";

// Routes that never run on staging, because they reach real people or outside
// systems directly from the request. Staging has its own databases and no mail,
// so this is a second wall, and it holds if a production binding or secret is
// ever put back by mistake:
// - /api/givebutter-webhook: a replayed signed payload would write a real donor
//   row and send a real thank-you. Givebutter only posts to production.
// - /api/subscribe: adds a real contact to the Resend segment and starts the
//   welcome series to that address.
// - /api/waiver: signing uploads the release to the production Google Shared
//   Drive archive.
// - /unsubscribe: changes the real contact in the production Resend team.
// - /api/shop-contact: the storefront posts only to production.
// - /api/contact, /api/apply, /api/volunteer: closed since staging shared
//   production's form tables. Reopening them needs the intake table on
//   atl-intake-staging and is its own PR (docs/EMAIL.md, "Testing before it
//   counts").
// - /admin/api/sync: pulls real gifts from Givebutter into the database, with
//   the read key staging holds for the fundraising total.
// - /api/agent-mail/*: agents' real mail, sent through its own transport
//   whatever MAIL_TRANSPORT says (src/index.js, agentMailEnv).
const PRODUCTION_ONLY = new Set([
  "/api/givebutter-webhook",
  "/api/subscribe",
  "/api/waiver",
  "/unsubscribe",
  "/api/shop-contact",
  "/api/contact",
  "/api/apply",
  "/api/volunteer",
  "/admin/api/sync",
]);

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const trimmedPath = url.pathname.replace(/\/+$/, "");
    if (
      PRODUCTION_ONLY.has(trimmedPath) ||
      trimmedPath === "/gov" ||
      trimmedPath.startsWith("/gov/") ||
      trimmedPath === "/api/agent-mail" ||
      trimmedPath.startsWith("/api/agent-mail/")
    ) {
      return new Response("Not found", {
        status: 404,
        headers: {
          "Content-Type": "text/plain",
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow, noarchive",
        },
      });
    }
    if (url.pathname === "/robots.txt") {
      return new Response("User-agent: *\nDisallow: /\n", {
        headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" },
      });
    }
    const response = await application.fetch(request, env, ctx);
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-store");
    headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    let body = response.body;
    // The committed pages carry production's Turnstile sitekey, which refuses
    // this hostname and would not match the test secret staging verifies with.
    if (
      env.TURNSTILE_SITE_KEY &&
      request.method === "GET" &&
      response.status === 200 &&
      /^text\/html\b/i.test(headers.get("Content-Type") || "")
    ) {
      body = (await response.text()).replace(
        /data-sitekey="[^"]*"/g,
        `data-sitekey="${env.TURNSTILE_SITE_KEY}"`,
      );
      headers.delete("Content-Encoding"); // text() already decoded it
      headers.delete("Content-Length");
      headers.delete("ETag");
    }
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
};
