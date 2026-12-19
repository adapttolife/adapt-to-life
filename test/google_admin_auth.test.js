import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import worker from "../src/index.js";
import {
  beginGoogleAdminLogin,
  completeGoogleAdminLogin,
  googleAdminCallbackUrl,
} from "../src/google_admin_auth.js";

function base64Url(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

async function signedIdToken(pair, jwk, claims) {
  const header = base64Url({ alg: "RS256", kid: jwk.kid, typ: "JWT" });
  const payload = base64Url(claims);
  const signingInput = `${header}.${payload}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    pair.privateKey,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${Buffer.from(signature).toString("base64url")}`;
}

async function authorizationFixture(email = "admin@adapttolife.org") {
  const clientId = "atl-admin-client.apps.googleusercontent.com";
  const origin = "https://adapttolife.org";
  const start = await beginGoogleAdminLogin({
    origin,
    clientId,
    signingKey: "admin-signing-test-key",
  });
  const cookiePair = start.cookie.split(";")[0];
  const signedState = cookiePair.slice(cookiePair.indexOf("=") + 1);
  const payload = JSON.parse(
    Buffer.from(signedState.split(".")[0], "base64url").toString("utf8"),
  );
  const pair = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  jwk.kid = crypto.randomUUID();
  jwk.alg = "RS256";
  jwk.use = "sig";
  const now = Math.floor(Date.now() / 1000);
  const idToken = await signedIdToken(pair, jwk, {
    iss: "https://accounts.google.com",
    aud: clientId,
    sub: "google-user-123",
    exp: now + 300,
    iat: now,
    nonce: payload.nonce,
    email,
    email_verified: true,
    hd: email.split("@")[1],
  });
  const calls = [];
  let tokenRequest = null;
  const fetcher = async (url, options) => {
    calls.push(String(url));
    if (String(url) === "https://oauth2.googleapis.com/token") {
      tokenRequest = options;
      return Response.json({ id_token: idToken });
    }
    if (String(url) === "https://www.googleapis.com/oauth2/v3/certs")
      return Response.json(
        { keys: [jwk] },
        { headers: { "Cache-Control": "public, max-age=60" } },
      );
    throw new Error(`Unexpected request: ${url}`);
  };
  const callbackUrl = new URL(
    `/admin/auth/google/callback?code=auth-code&state=${payload.state}`,
    origin,
  );
  const request = new Request(callbackUrl, {
    headers: { Cookie: cookiePair },
  });

  return {
    callbackUrl,
    clientId,
    cookiePair,
    fetcher,
    origin,
    request,
    start,
    calls,
    get tokenRequest() {
      return tokenRequest;
    },
  };
}

test("Google admin login starts with state, nonce, and PKCE", async () => {
  const result = await beginGoogleAdminLogin({
    origin: "https://adapttolife.org",
    clientId: "client-id",
    signingKey: "test-signing-key",
  });
  const authorizationUrl = new URL(result.authorizationUrl);

  assert.equal(authorizationUrl.origin, "https://accounts.google.com");
  assert.equal(authorizationUrl.searchParams.get("response_type"), "code");
  assert.equal(authorizationUrl.searchParams.get("scope"), "openid email profile");
  assert.equal(authorizationUrl.searchParams.get("code_challenge_method"), "S256");
  assert.ok(authorizationUrl.searchParams.get("state"));
  assert.ok(authorizationUrl.searchParams.get("nonce"));
  assert.match(result.cookie, /HttpOnly/);
  assert.match(result.cookie, /SameSite=Lax/);
});

test("Google callback verifies Workspace ID token and state before returning email", async () => {
  const fixture = await authorizationFixture();
  const result = await completeGoogleAdminLogin({
    request: fixture.request,
    url: fixture.callbackUrl,
    clientId: fixture.clientId,
    clientSecret: "google-client-secret",
    signingKey: "admin-signing-test-key",
    fetcher: fixture.fetcher,
  });

  assert.deepEqual(result, {
    email: "admin@adapttolife.org",
    origin: fixture.origin,
  });
  assert.deepEqual(fixture.calls, [
    "https://oauth2.googleapis.com/token",
    "https://www.googleapis.com/oauth2/v3/certs",
  ]);
  assert.equal(
    new URLSearchParams(fixture.tokenRequest.body).get("redirect_uri"),
    `${fixture.origin}/admin/auth/google/callback`,
  );
  assert.ok(new URLSearchParams(fixture.tokenRequest.body).get("code_verifier"));
});

test("Google callback preserves the provider error code for token exchange failures", async () => {
  const fixture = await authorizationFixture();

  await assert.rejects(
    completeGoogleAdminLogin({
      request: fixture.request,
      url: fixture.callbackUrl,
      clientId: fixture.clientId,
      clientSecret: "google-client-secret",
      signingKey: "admin-signing-test-key",
      fetcher: async () =>
        Response.json(
          {
            error: "invalid_client",
            error_description: "Sensitive provider detail is not logged.",
          },
          { status: 400 },
        ),
    }),
    /google-code-exchange-failed:invalid_client/,
  );
});

test("Google callback accepts the browser-facing origin when Wrangler proxies the callback", async () => {
  const fixture = await authorizationFixture();
  const incoming = new URL(
    `${fixture.callbackUrl.pathname}${fixture.callbackUrl.search}`,
    "https://adapt-to-life-staging.adapt-to-life.workers.dev",
  );
  const callback = googleAdminCallbackUrl(incoming, fixture.origin);
  const result = await completeGoogleAdminLogin({
    request: fixture.request,
    url: callback,
    clientId: fixture.clientId,
    clientSecret: "google-client-secret",
    signingKey: "admin-signing-test-key",
    fetcher: fixture.fetcher,
  });

  assert.equal(callback.origin, fixture.origin);
  assert.deepEqual(result, {
    email: "admin@adapttolife.org",
    origin: fixture.origin,
  });
});

test("Google callback rejects an account outside the allowed Workspace domains", async () => {
  const fixture = await authorizationFixture("admin@example.com");

  await assert.rejects(
    completeGoogleAdminLogin({
      request: fixture.request,
      url: fixture.callbackUrl,
      clientId: fixture.clientId,
      clientSecret: "google-client-secret",
      signingKey: "admin-signing-test-key",
      fetcher: fixture.fetcher,
    }),
    /google-admin-account-not-allowed/,
  );
});

test("admin passwordless endpoints are disabled while their implementation remains available", async () => {
  for (const path of ["/admin/auth/request-link", "/admin/auth/verify"]) {
    const response = await worker.fetch(
      new Request(`https://adapttolife.org${path}`, { method: "POST" }),
      {},
      {},
    );
    assert.equal(response.status, 410, path);
  }
});

test("the admin login displays Google SSO and keeps the legacy form hidden and disabled", () => {
  const login = readFileSync(
    new URL("../admin-app/src/components/Login.tsx", import.meta.url),
    "utf8",
  );

  assert.match(login, /href="\/admin\/auth\/google"/);
  assert.match(login, /Continue with Google/);
  assert.match(login, /className="legacy-login" hidden aria-hidden="true"/);
  assert.match(login, /<fieldset disabled>/);
});

test("Google sign-in reports missing OAuth configuration on the login page", async () => {
  const response = await worker.fetch(
    new Request("https://adapttolife.org/admin/auth/google"),
    {},
    {},
  );

  assert.equal(response.status, 303);
  assert.match(response.headers.get("Location"), /\/admin\?auth=unconfigured$/);
});

test("local staging Google sign-in uses the configured localhost callback", async () => {
  const response = await worker.fetch(
    new Request(
      "https://adapt-to-life-staging.adapt-to-life.workers.dev/admin/auth/google",
      {
        headers: {
          Host: "127.0.0.1:8787",
          "X-Forwarded-Host": "adapt-to-life-staging.adapt-to-life.workers.dev",
          "X-Forwarded-Proto": "http",
        },
      },
    ),
    {
      ADMIN_GOOGLE_CLIENT_ID: "local-client.apps.googleusercontent.com",
      ADMIN_GOOGLE_CLIENT_SECRET: "local-client-secret",
      ADMIN_AUTH_SIGNING_KEY: "local-signing-key",
      ADMIN_LOCAL_AUTH_ORIGIN: "http://127.0.0.1:8787",
      ASNM_DB: {},
    },
    {},
  );

  assert.equal(response.status, 302);
  const authorizationUrl = new URL(response.headers.get("Location"));
  assert.equal(authorizationUrl.origin, "https://accounts.google.com");
  assert.equal(
    authorizationUrl.searchParams.get("redirect_uri"),
    "http://127.0.0.1:8787/admin/auth/google/callback",
  );
});

test("Google callback logs client/crawler rejections with console.warn instead of console.error", async (t) => {
  const warnings = [];
  const errors = [];
  t.mock.method(console, "warn", (...args) => warnings.push(args));
  t.mock.method(console, "error", (...args) => errors.push(args));

  const env = {
    ADMIN_GOOGLE_CLIENT_ID: "atl-admin-client.apps.googleusercontent.com",
    ADMIN_GOOGLE_CLIENT_SECRET: "google-client-secret",
    ADMIN_AUTH_SIGNING_KEY: "admin-signing-test-key",
    ASNM_DB: {},
  };

  for (const [url, expectedReason] of [
    [
      "https://adapttolife.org/admin/auth/google/callback",
      "google-login-state-missing",
    ],
    [
      "https://adapttolife.org/admin/auth/google/callback?error=access_denied",
      "google-sign-in-cancelled",
    ],
  ]) {
    const response = await worker.fetch(new Request(url), env, {});
    assert.equal(response.status, 303);
    assert.equal(
      response.headers.get("Location"),
      "https://adapttolife.org/admin?auth=failed",
    );
    assert.deepEqual(warnings.at(-1), [
      "Google admin sign-in rejected",
      { reason: expectedReason },
    ]);
  }
  assert.equal(errors.length, 0);
});

test("Google callback still logs upstream OAuth failures with console.error", async (t) => {
  const fixture = await authorizationFixture();
  const warnings = [];
  const errors = [];
  t.mock.method(console, "warn", (...args) => warnings.push(args));
  t.mock.method(console, "error", (...args) => errors.push(args));
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: "invalid_client" }, { status: 400 }),
  );

  const response = await worker.fetch(
    fixture.request,
    {
      ADMIN_GOOGLE_CLIENT_ID: fixture.clientId,
      ADMIN_GOOGLE_CLIENT_SECRET: "google-client-secret",
      ADMIN_AUTH_SIGNING_KEY: "admin-signing-test-key",
      ASNM_DB: {},
    },
    {},
  );

  assert.equal(response.status, 303);
  assert.equal(warnings.length, 0);
  assert.deepEqual(errors, [
    [
      "Google admin sign-in failed",
      { reason: "google-code-exchange-failed:invalid_client" },
    ],
  ]);
});

test("robots.txt keeps /admin off crawler paths", () => {
  const robots = readFileSync(new URL("../public/robots.txt", import.meta.url), "utf8");
  assert.match(robots, /^Disallow: \/admin$/m);
});
