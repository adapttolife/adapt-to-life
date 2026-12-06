export default function Login() {
  const authIssue = new URLSearchParams(location.search).get("auth");
  const message =
    authIssue === "failed"
      ? "Google sign-in failed. Use an approved Google Workspace account and try again."
      : authIssue === "unconfigured"
        ? "Google Workspace sign-in is not configured for this environment yet."
        : "";

  return (
    <div className="lapsed">
      <h1>Admin dashboard</h1>
      <a className="btn google-sign-in" href="/admin/auth/google">
        Continue with Google
      </a>
      <p className="admin-login-domains">
        Restricted to Adapt To Life accounts.
      </p>
      <p className="admin-login-status" role="status">
        {message}
      </p>
      <div className="legacy-login" hidden aria-hidden="true">
        <fieldset disabled>
          <form>
            <label htmlFor="admin-email">Email address</label>
            <input
              id="admin-email"
              name="email"
              type="email"
              required
              autoComplete="email"
            />
            <button className="btn" type="submit">
              Email me a sign-in link
            </button>
          </form>
        </fieldset>
      </div>
    </div>
  );
}
