// One client for /admin/api/*. Every call goes through here so auth failure,
// loading and error handling are answered once rather than per component.
//
// The Worker verifies the Cloudflare Access JWT on every one of these, so a
// 403 here means the session lapsed — the honest response is to send the
// person back through Access, not to render an empty dashboard that looks
// like "no data".

export class AuthLapsed extends Error {}

async function get<T>(path: string): Promise<T> {
  const r = await fetch(`/admin/api${path}`, {
    headers: { Accept: "application/json" },
  });
  if (r.status === 401 || r.status === 403) throw new AuthLapsed("session expired");
  const body = await r.json().catch(() => ({ error: "unreadable response" }));
  if (!r.ok || (body as { ok?: boolean }).ok === false) {
    throw new Error((body as { error?: string }).error || `HTTP ${r.status}`);
  }
  return body as T;
}

async function post<T>(path: string): Promise<T> {
  const r = await fetch(`/admin/api${path}`, { method: "POST" });
  if (r.status === 401 || r.status === 403) throw new AuthLapsed("session expired");
  const body = await r.json().catch(() => ({ error: "unreadable response" }));
  if (!r.ok || (body as { ok?: boolean }).ok === false) {
    throw new Error((body as { error?: string }).error || `HTTP ${r.status}`);
  }
  return body as T;
}

// A failed call that the server explained. `code` carries the machine reason
// (for example "public-title-required") so a form can point at the field.
export class ApiError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

async function patch<T>(path: string, data: unknown): Promise<T> {
  const r = await fetch(`/admin/api${path}`, {
    method: "PATCH",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (r.status === 401 || r.status === 403) throw new AuthLapsed("session expired");
  const body = (await r.json().catch(() => ({ error: "unreadable response" }))) as {
    ok?: boolean;
    error?: string;
    code?: string;
  };
  if (!r.ok || body.ok === false) {
    throw new ApiError(body.error || `HTTP ${r.status}`, body.code);
  }
  return body as T;
}

export interface Code {
  slug: string;
  dest: string;
  rule: string | null;
  label: string;
  surface: string | null;
  notes: string | null;
  active: boolean;
  url: string;
  scans: {
    scans: number;
    days: number;
    ios: number;
    android: number;
    other: number;
    last_scan: string | null;
  };
  money: { gifts: number; dollars: number; last_gift: string | null };
}
export interface Analytics {
  days: number;
  since: string;
  daily: { day: string; n: number }[];
  byCode: { slug: string; n: number }[];
  byCity: {
    city: string;
    region: string;
    country: string;
    lat: string;
    lon: string;
    n: number;
  }[];
  byDevice: { k: string; n: number }[];
  byBrowser: { k: string; n: number }[];
  byOs: { k: string; n: number }[];
  gifts: { slug: string; gifts: number; dollars: number }[];
  totals: { scans: number; cities: number; days: number; likely_bots: number };
}
export interface HistoryEvent {
  slug: string;
  action: string;
  old_dest: string | null;
  new_dest: string | null;
  actor: string | null;
  at: string;
}

// ---- ASNM feedback (proxied to the ASNM admin API) -------------------------

export type FeedbackIntent = "bug" | "feature" | "suggestion";
export type FeedbackStatus =
  "new" | "open" | "in_progress" | "complete" | "closed" | "wont_fix";
export type Severity = "critical" | "high" | "medium" | "low";

export interface FeedbackAttachment {
  attachment_id: string;
  file_name: string;
  original_file_name: string;
  file_type: string;
  file_size_bytes: number;
  description: string | null;
  uploaded_at: string;
}

export interface FeedbackItem {
  id: string;
  ticket_code: string;
  item_type: string;
  intent: FeedbackIntent;
  title: string;
  description: string;
  status: FeedbackStatus;
  priority: Severity;
  severity: Severity;
  reported_by_email: string | null;
  reported_by_name: string;
  reporter_kind: "tester" | "public" | "admin";
  component: string;
  environment: string;
  page_url: string | null;
  listing_id: string | null;
  listing_name: string | null;
  browser_device: string | null;
  reproduction_steps: string | null;
  expected_result: string | null;
  actual_result: string | null;
  video_url: string | null;
  root_cause: string | null;
  resolution: string | null;
  release_version: string;
  fix_version: string | null;
  clickup_task_id: string | null;
  clickup_url: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  closed_at: string | null;
  source: string | null;
  context_json: string | null;
  build_id: string | null;
  is_public: 0 | 1;
  public_title: string | null;
  public_note: string | null;
  planned_at: string | null;
  vote_count: number;
  public_status: string;
  attachment_count: number;
  attachments: FeedbackAttachment[];
}

export interface FeedbackCounts {
  total: number;
  published: number;
  new: number;
  open: number;
  in_progress: number;
  complete: number;
  closed: number;
  wont_fix: number;
}

export interface FeedbackFilters {
  intent?: string;
  status?: string;
  reporter_kind?: string;
  published?: string;
}

export interface FeedbackPatch {
  status?: FeedbackStatus;
  severity?: Severity;
  planned?: boolean;
  is_public?: boolean;
  public_title?: string;
  public_note?: string;
  fix_version?: string;
  clickup_task_id?: string;
  root_cause?: string;
  resolution?: string;
}

const query = (filters: FeedbackFilters) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) if (v && v !== "all") q.set(k, v);
  q.set("limit", "500");
  return `?${q}`;
};

// ---- ASNM traffic summary (src/asnm_analytics.js) ---------------------------

export interface KN {
  k: string;
  n: number;
}

export interface TrafficSummary {
  days: number;
  since: string;
  generated_at: string;
  beta: {
    total: number;
    enabled: number;
    active7: number;
    active30: number;
    lastSeenTracked: boolean;
    newest: {
      email: string;
      name: string;
      organization: string | null;
      enabled: boolean;
      created_at: string;
      last_seen_at: string | null;
    }[];
  } | null;
  feedback: {
    community: boolean;
    total: number;
    bugs: number;
    features: number;
    suggestions: number;
    shipped: number;
    published: number;
    intents: KN[];
    components: KN[];
    daily: { day: string; n: number }[];
    topVoted: {
      id: string;
      ticket_code: string;
      title: string;
      intent: string;
      status: string;
      planned_at: string | null;
      vote_count: number;
    }[];
  } | null;
  umami: {
    connected: boolean;
    configured: boolean;
    host: string | null;
    error?: string;
    partial?: string[];
    stats?: {
      pageviews: number;
      visitors: number;
      visits: number;
      bounces: number;
      totaltime: number;
      avgVisitSeconds: number;
    };
    daily?: { day: string; n: number }[];
    pages?: KN[];
    referrers?: KN[];
    devices?: KN[];
    browsers?: KN[];
    events?: KN[];
    otherEvents?: KN[];
  };
}

export const api = {
  session: () => get<{ email: string }>("/../auth/session"),
  signOut: () => post<{ ok: true }>("/../auth/logout"),
  codes: () => get<{ you: string; codes: Code[] }>("/codes"),
  analytics: (days: number) => get<Analytics>(`/analytics?days=${days}`),
  history: () => get<{ events: HistoryEvent[] }>("/history"),
  feedback: (filters: FeedbackFilters = {}) =>
    get<{ items: FeedbackItem[]; counts: FeedbackCounts }>(
      `/asnm/admin-data/feedback${query(filters)}`,
    ),
  feedbackCounts: () =>
    get<{ counts: FeedbackCounts }>("/asnm/admin-data/feedback?summary=1"),
  updateFeedback: (id: string, data: FeedbackPatch) =>
    patch<{ item: FeedbackItem }>(
      `/asnm/admin-data/feedback/${encodeURIComponent(id)}`,
      data,
    ),
  traffic: (days: number) =>
    get<TrafficSummary>(`/asnm/analytics/summary?days=${days}`),
};
