# Admin dashboard Google sign-in

The `/admin` dashboard uses Google OpenID Connect. The Worker accepts only a verified Google Workspace account with an email address and hosted domain in this allowlist:

- `adapttolife.org`
- `adaptivesportsnearme.com`
- `faisaln.com`

The backend validates Google's ID-token signature, issuer, client audience, expiry, nonce, verified email, and hosted-domain claim before creating the existing revocable admin session.

## Google OAuth client

Create a Google OAuth **Web application** client. Add each deployed callback URL to its authorized redirect URIs:

- `https://adapttolife.org/admin/auth/google/callback`
- `https://adapt-to-life-staging.adapt-to-life.workers.dev/admin/auth/google/callback`
- `http://127.0.0.1:8787/admin/auth/google/callback` for local Wrangler development

Add `http://localhost:8787/admin/auth/google/callback` too if developers use `localhost` rather than `127.0.0.1`. Google OAuth may require the local HTTP redirect URI to use one of Google's permitted localhost forms.

Set these Worker secrets in production and separately in the staging environment:

```powershell
npx wrangler secret put ADMIN_GOOGLE_CLIENT_ID
npx wrangler secret put ADMIN_GOOGLE_CLIENT_SECRET
npx wrangler secret put ADMIN_GOOGLE_CLIENT_ID --env staging
npx wrangler secret put ADMIN_GOOGLE_CLIENT_SECRET --env staging
```

`ADMIN_AUTH_SIGNING_KEY` must also be set in both environments; it signs the OAuth state and admin session cookies. For local development, add all three values to `.dev.vars`. When running `wrangler dev --env staging`, put the three values in `.dev.vars.staging`; Wrangler loads that environment-specific file instead of the generic file. For local OAuth through Wrangler's remote preview, also set `ADMIN_LOCAL_AUTH_ORIGIN=http://127.0.0.1:8787` in `.dev.vars.staging` so the Google callback returns to the local browser. This override is accepted only for a loopback address. Use a separate local OAuth client if the deployed staging callback and local callback need to be authorized independently.

The old `/admin/auth/request-link` and `/admin/auth/verify` implementations remain in the codebase, but the routes return `410 Gone`. They are not available as an alternate login path.

## Troubleshooting token exchange

If Wrangler logs `google-code-exchange-failed:invalid_client`, Google rejected the OAuth client credentials before checking the account's email domain. For `wrangler dev --env staging`, verify that `.dev.vars.staging` contains `ADMIN_GOOGLE_CLIENT_ID` and `ADMIN_GOOGLE_CLIENT_SECRET` from the same Google OAuth Web application client. The environment-specific file is selected on its own, so do not expect values from `.dev.vars` or shell environment variables to fill missing entries. For the deployed staging Worker, set both as staging secrets with `wrangler secret put ... --env staging`. Never paste the client secret into logs or issue reports.

`google-code-exchange-failed:redirect_uri_mismatch` means the callback URL used for that login is not listed exactly in the OAuth client's authorized redirect URIs. `google-code-exchange-failed:invalid_grant` usually means the authorization code expired, was already used, or was issued for a different client or callback; start a fresh sign-in after confirming the client settings.
