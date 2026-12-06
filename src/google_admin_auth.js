const STATE_COOKIE = "atl_admin_google_state";
const STATE_MAX_AGE_SECONDS = 600;
const ALLOWED_DOMAINS = new Set([
  "adapttolife.org",
  "adaptivesportsnearme.com",
  "faisaln.com",
]);

let cachedJwks = null;
let cachedJwksUntil = 0;

function base64UrlEncode(bytes) {
  let value = "";
  for (const byte of bytes) value += String.fromCharCode(byte);
  return btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function randomToken(size = 32) {
  const bytes = new Uint8Array(size);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

async function hmac(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(value),
  );
  return base64UrlEncode(new Uint8Array(signature));
}

function timingSafeEqual(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++)
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

function cookieValue(request) {
  const prefix = `${STATE_COOKIE}=`;
  const item = String(request.headers.get("Cookie") || "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  return item ? item.slice(prefix.length) : "";
}

function serializeStateCookie(value, secure) {
  const secureAttribute = secure ? "; Secure" : "";
  return `${STATE_COOKIE}=${value}; HttpOnly${secureAttribute}; SameSite=Lax; Path=/admin/auth/google/callback; Max-Age=${STATE_MAX_AGE_SECONDS}`;
}

export function clearGoogleStateCookie({ secure = true } = {}) {
  const secureAttribute = secure ? "; Secure" : "";
  return `${STATE_COOKIE}=; HttpOnly${secureAttribute}; SameSite=Lax; Path=/admin/auth/google/callback; Max-Age=0`;
}

export function googleAdminCallbackUrl(url, origin) {
  if (url.origin === origin) return url;
  return new URL(`${url.pathname}${url.search}`, origin);
}

function encodeJson(value) {
  return base64UrlEncode(new TextEncoder().encode(JSON.stringify(value)));
}

function decodeJson(value) {
  return JSON.parse(new TextDecoder().decode(base64UrlDecode(value)));
}

export async function beginGoogleAdminLogin({ origin, clientId, signingKey }) {
  if (!origin || !clientId || !signingKey)
    throw new Error("google-admin-login-not-configured");

  const state = randomToken();
  const nonce = randomToken();
  const verifier = randomToken(48);
  const createdAt = Date.now();
  const payload = encodeJson({ state, nonce, verifier, origin, createdAt });
  const signedValue = `${payload}.${await hmac(payload, signingKey)}`;
  const challenge = base64UrlEncode(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );
  const redirectUri = `${origin}/admin/auth/google/callback`;
  const authorizationUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authorizationUrl.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();

  return {
    authorizationUrl: authorizationUrl.toString(),
    cookie: serializeStateCookie(signedValue, origin.startsWith("https:")),
  };
}

function parseJwtPart(value) {
  return decodeJson(value);
}

async function googleJwks(fetcher) {
  if (cachedJwks && cachedJwksUntil > Date.now()) return cachedJwks;
  const response = await fetcher("https://www.googleapis.com/oauth2/v3/certs", {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error("google-signing-keys-unavailable");
  const body = await response.json();
  if (!Array.isArray(body.keys)) throw new Error("google-signing-keys-invalid");
  const cacheControl = response.headers.get("Cache-Control") || "";
  const maxAge = Number(cacheControl.match(/max-age=(\d+)/i)?.[1] || 300);
  cachedJwks = body.keys;
  cachedJwksUntil = Date.now() + Math.min(Math.max(maxAge, 60), 3600) * 1000;
  return cachedJwks;
}

async function verifyIdToken(idToken, { clientId, nonce, fetcher }) {
  const parts = String(idToken || "").split(".");
  if (parts.length !== 3) throw new Error("google-id-token-invalid");

  const header = parseJwtPart(parts[0]);
  const claims = parseJwtPart(parts[1]);
  if (header.alg !== "RS256" || !header.kid)
    throw new Error("google-id-token-algorithm-invalid");

  let keys = await googleJwks(fetcher);
  let key = keys.find(
    (candidate) => candidate.kid === header.kid && candidate.kty === "RSA",
  );
  if (!key) {
    cachedJwks = null;
    cachedJwksUntil = 0;
    keys = await googleJwks(fetcher);
    key = keys.find(
      (candidate) => candidate.kid === header.kid && candidate.kty === "RSA",
    );
  }
  if (!key) throw new Error("google-id-token-key-not-found");
  const publicKey = await crypto.subtle.importKey(
    "jwk",
    key,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const signature = base64UrlDecode(parts[2]);
  const signedBytes = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const validSignature = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    signature,
    signedBytes,
  );
  if (!validSignature) throw new Error("google-id-token-signature-invalid");

  const now = Math.floor(Date.now() / 1000);
  const audienceValid = Array.isArray(claims.aud)
    ? claims.aud.includes(clientId) &&
      (claims.aud.length === 1 || claims.azp === clientId)
    : claims.aud === clientId;
  const email = String(claims.email || "")
    .trim()
    .toLowerCase();
  const emailDomain = email.split("@")[1] || "";
  const hostedDomain = String(claims.hd || "").toLowerCase();
  const emailVerified =
    claims.email_verified === true || claims.email_verified === "true";

  if (
    !["accounts.google.com", "https://accounts.google.com"].includes(claims.iss) ||
    !audienceValid ||
    !claims.sub ||
    !Number.isFinite(Number(claims.exp)) ||
    Number(claims.exp) <= now ||
    !Number.isFinite(Number(claims.iat)) ||
    Number(claims.iat) > now + 60 ||
    claims.nonce !== nonce ||
    !emailVerified ||
    !ALLOWED_DOMAINS.has(emailDomain) ||
    !ALLOWED_DOMAINS.has(hostedDomain)
  ) {
    throw new Error("google-admin-account-not-allowed");
  }

  return email;
}

export async function completeGoogleAdminLogin({
  request,
  url,
  clientId,
  clientSecret,
  signingKey,
  fetcher = fetch,
}) {
  const [payload, suppliedSignature] = cookieValue(request).split(".");
  if (!payload || !suppliedSignature) throw new Error("google-login-state-missing");
  const expectedSignature = await hmac(payload, signingKey);
  if (!timingSafeEqual(suppliedSignature, expectedSignature))
    throw new Error("google-login-state-signature-invalid");

  const state = decodeJson(payload);
  if (
    !state.state ||
    !state.nonce ||
    !state.verifier ||
    !state.origin ||
    !Number.isFinite(Number(state.createdAt)) ||
    Date.now() - Number(state.createdAt) > STATE_MAX_AGE_SECONDS * 1000 ||
    Date.now() < Number(state.createdAt) ||
    url.origin !== state.origin ||
    url.searchParams.get("state") !== state.state
  ) {
    throw new Error("google-login-state-claims-invalid");
  }

  const code = url.searchParams.get("code");
  if (!code) throw new Error("google-authorization-code-missing");

  const redirectUri = `${state.origin}/admin/auth/google/callback`;
  const tokenResponse = await fetcher("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code_verifier: state.verifier,
    }),
  });
  if (!tokenResponse.ok) {
    const errorBody = await tokenResponse.json().catch(() => ({}));
    const providerCode = String(errorBody.error || "")
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "")
      .slice(0, 64);
    throw new Error(
      providerCode
        ? `google-code-exchange-failed:${providerCode}`
        : "google-code-exchange-failed",
    );
  }
  const tokenBody = await tokenResponse.json();
  const email = await verifyIdToken(tokenBody.id_token, {
    clientId,
    nonce: state.nonce,
    fetcher,
  });
  return { email, origin: state.origin };
}
