export async function session(): Promise<string> {
  const response = await fetch("/admin/auth/session", {
    headers: { Accept: "application/json" },
  });
  const body = await response.json().catch(() => ({}));

  if (!response.ok || typeof body.email !== "string") {
    throw new Error("Admin session is unavailable");
  }

  return body.email;
}
