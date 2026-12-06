import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  api,
  ApiError,
  AuthLapsed,
  type FeedbackCounts,
  type FeedbackFilters,
  type FeedbackItem,
  type FeedbackPatch,
  type FeedbackStatus,
  type Severity,
} from "../lib/api";
import { Panel, Stat, Empty, Loading } from "../components/Bits";
import { Bars } from "../components/Charts";
import { ago, count } from "../lib/format";
import "../styles/feedback.css";

// ASNM feedback triage: every bug report, feature request and suggestion from
// testers, the public and admins, in one queue. The list loads once and filters
// in the browser, so changing a filter or saving a ticket never loses your
// place. Past 500 items the queue asks the server for each filter instead.

const INTENTS = [
  ["all", "All intents"],
  ["bug", "Bugs"],
  ["feature", "Features"],
  ["suggestion", "Suggestions"],
] as const;
const STATUSES: [FeedbackStatus, string][] = [
  ["new", "New"],
  ["open", "Open"],
  ["in_progress", "In progress"],
  ["complete", "Shipped"],
  ["closed", "Closed"],
  ["wont_fix", "Won’t fix"],
];
const AUDIENCES = [
  ["all", "All reporters"],
  ["tester", "Testers"],
  ["public", "Public"],
  ["admin", "Admins"],
] as const;
const VISIBILITY = [
  ["all", "Board: any"],
  ["published", "Published"],
  ["unpublished", "Unpublished"],
] as const;
const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];

const STATUS_LABEL = Object.fromEntries(STATUSES) as Record<string, string>;
const REPORTER_LABEL: Record<string, string> = {
  tester: "Tester",
  public: "Public",
  admin: "Admin",
};
const INTENT_LABEL: Record<string, string> = {
  bug: "Bug",
  feature: "Feature",
  suggestion: "Suggestion",
};

const isHttps = (u: string | null | undefined): u is string =>
  !!u && /^https:\/\/[^\s"<>]+$/i.test(u);

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "unknown";

function Badge({ kind, children }: { kind: string; children: ReactNode }) {
  return <span className={`fb-badge fb-${kind}`}>{children}</span>;
}

type Filters = Required<FeedbackFilters> & { q: string };
const NO_FILTERS: Filters = {
  intent: "all",
  status: "all",
  reporter_kind: "all",
  published: "all",
  q: "",
};

function matches(item: FeedbackItem, f: Filters) {
  if (f.intent !== "all" && item.intent !== f.intent) return false;
  if (f.status !== "all" && item.status !== f.status) return false;
  if (f.reporter_kind !== "all" && item.reporter_kind !== f.reporter_kind) return false;
  if (f.published === "published" && item.is_public !== 1) return false;
  if (f.published === "unpublished" && item.is_public === 1) return false;
  const q = f.q.trim().toLowerCase();
  if (!q) return true;
  return [
    item.ticket_code,
    item.title,
    item.public_title,
    item.description,
    item.reported_by_email,
  ]
    .filter(Boolean)
    .some((v) => String(v).toLowerCase().includes(q));
}

// Keep the server's totals honest after a save without refetching them.
function recount(c: FeedbackCounts, before: FeedbackItem, after: FeedbackItem) {
  const next = { ...c };
  if (before.status !== after.status) {
    next[before.status] = Math.max(0, (next[before.status] || 0) - 1);
    next[after.status] = (next[after.status] || 0) + 1;
  }
  if (before.is_public !== after.is_public)
    next.published = Math.max(0, next.published + (after.is_public ? 1 : -1));
  return next;
}

export function Feedback({ onFail }: { onFail: () => void }) {
  const [items, setItems] = useState<FeedbackItem[] | null>(null);
  const [counts, setCounts] = useState<FeedbackCounts | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [serverItems, setServerItems] = useState<FeedbackItem[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .feedback()
      .then((d) => {
        if (!live) return;
        setItems(d.items);
        setCounts(d.counts);
        setSelectedId((id) => id ?? d.items[0]?.id ?? null);
      })
      .catch((e) => {
        if (e instanceof AuthLapsed) onFail();
        else if (live) setErr(String(e.message));
      });
    return () => {
      live = false;
    };
  }, [onFail]);

  const truncated = !!items && !!counts && counts.total > items.length;
  const { intent, status, reporter_kind, published } = filters;
  useEffect(() => {
    if (!truncated) return;
    let live = true;
    api
      .feedback({ intent, status, reporter_kind, published })
      .then((d) => live && setServerItems(d.items))
      .catch((e) => {
        if (e instanceof AuthLapsed) onFail();
        else if (live) setErr(String(e.message));
      });
    return () => {
      live = false;
    };
  }, [truncated, intent, status, reporter_kind, published, onFail]);

  const queue = useMemo(
    () => ((truncated ? serverItems : items) || []).filter((i) => matches(i, filters)),
    [truncated, serverItems, items, filters],
  );
  const selected = useMemo(
    () =>
      items?.find((i) => i.id === selectedId) ||
      serverItems?.find((i) => i.id === selectedId) ||
      null,
    [items, serverItems, selectedId],
  );

  if (err) return <Empty>Could not load feedback: {err}</Empty>;
  if (!items || !counts) return <Loading what="feedback" />;

  const all = items;
  const underReview = all.filter((i) => i.status === "open" && !i.planned_at).length;
  const planned = all.filter((i) => i.status === "open" && i.planned_at).length;
  const byIntent = (["bug", "feature", "suggestion"] as const).map((k) => ({
    k: INTENT_LABEL[k] + "s",
    v: all.filter((i) => i.intent === k).length,
  }));
  const components = Object.entries(
    all.reduce<Record<string, number>>((m, i) => {
      m[i.component || "other"] = (m[i.component || "other"] || 0) + 1;
      return m;
    }, {}),
  )
    .map(([k, v]) => ({ k, v }))
    .sort((a, b) => b.v - a.v)
    .slice(0, 6);

  const onSaved = (before: FeedbackItem, after: FeedbackItem) => {
    const swap = (list: FeedbackItem[] | null) =>
      list && list.map((i) => (i.id === after.id ? after : i));
    setItems(swap);
    setServerItems(swap);
    setCounts((c) => (c ? recount(c, before, after) : c));
  };

  const set = (k: keyof Filters) => (v: string) =>
    setFilters((f) => ({ ...f, [k]: v }));
  const sample = truncated ? `of the latest ${count(all.length)}` : undefined;

  return (
    <>
      <div className="stats">
        <Stat value={count(counts.new)} label="New" sub="waiting for a first look" />
        <Stat
          value={count(underReview)}
          label="Under review"
          sub={sample ?? "open, not planned"}
        />
        <Stat
          value={count(planned)}
          label="Planned"
          sub={sample ?? "open and planned"}
        />
        <Stat value={count(counts.in_progress)} label="In progress" />
        <Stat value={count(counts.complete)} label="Shipped" sub="status complete" />
        <Stat
          value={count(counts.published)}
          label="On the board"
          sub="published to the community"
        />
      </div>

      {all.length > 0 && (
        <div className="grid-2">
          <Panel title="By intent" caption={`All ${count(counts.total)} items.`}>
            <Bars rows={byIntent} />
          </Panel>
          <Panel title="Top components" caption="Where reports point.">
            {components.length ? (
              <Bars rows={components} />
            ) : (
              <Empty>No components yet.</Empty>
            )}
          </Panel>
        </div>
      )}

      <div className="fb-filters" role="search">
        <Select
          label="Intent"
          value={intent}
          onChange={set("intent")}
          options={INTENTS}
        />
        <Select
          label="Status"
          value={status}
          onChange={set("status")}
          options={[["all", "All statuses"], ...STATUSES]}
        />
        <Select
          label="Audience"
          value={reporter_kind}
          onChange={set("reporter_kind")}
          options={AUDIENCES}
        />
        <Select
          label="Board"
          value={published}
          onChange={set("published")}
          options={VISIBILITY}
        />
        <label className="fb-search">
          <span className="sr-only">Search feedback</span>
          <input
            type="search"
            placeholder="Search code, title, description, email"
            value={filters.q}
            onChange={(e) => set("q")(e.target.value)}
          />
        </label>
      </div>

      {counts.total === 0 ? (
        <Empty>
          No feedback yet. Reports from the ASNM feedback button, the map, listings,
          zero-result searches and error pages land here as they come in.
        </Empty>
      ) : (
        <div className="fb-split">
          <section className="fb-queue" aria-label="Feedback queue">
            <p className="fb-queue-count">
              {count(queue.length)} shown
              {truncated && serverItems === null ? " · loading…" : ""}
            </p>
            {queue.length === 0 && <Empty>Nothing matches these filters.</Empty>}
            {queue.map((i) => (
              <button
                key={i.id}
                type="button"
                className={"fb-row" + (i.id === selectedId ? " on" : "")}
                onClick={() => setSelectedId(i.id)}
                aria-pressed={i.id === selectedId}
              >
                <span className="fb-row-top">
                  <code>{i.ticket_code}</code>
                  {i.is_public === 1 && (
                    <span className="fb-pub" title="Published on the community board">
                      ● board
                    </span>
                  )}
                  <span className="fb-row-when">{ago(i.created_at)}</span>
                </span>
                <span className="fb-row-title">{i.public_title || i.title}</span>
                <span className="fb-row-tags">
                  <Badge kind={`intent-${i.intent}`}>
                    {INTENT_LABEL[i.intent] || i.intent}
                  </Badge>
                  <Badge kind={`status-${i.status}`}>
                    {STATUS_LABEL[i.status] || i.status}
                  </Badge>
                  <Badge kind={`sev-${i.severity}`}>{i.severity}</Badge>
                  {i.source && <span className="fb-src">{i.source}</span>}
                  {i.vote_count > 0 && (
                    <span className="fb-votes">▲ {count(i.vote_count)}</span>
                  )}
                </span>
              </button>
            ))}
          </section>
          <section className="fb-detail" aria-label="Selected feedback">
            {selected ? (
              <Detail
                key={selected.id}
                item={selected}
                onSaved={onSaved}
                onFail={onFail}
              />
            ) : (
              <Empty>Pick a ticket on the left to read and triage it.</Empty>
            )}
          </section>
        </div>
      )}
    </>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly (readonly [string, string])[];
}) {
  return (
    <label className="fb-select">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={`Filter by ${label.toLowerCase()}`}
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

function Detail({
  item,
  onSaved,
  onFail,
}: {
  item: FeedbackItem;
  onSaved: (before: FeedbackItem, after: FeedbackItem) => void;
  onFail: () => void;
}) {
  const listingHref = isHttps(item.page_url) ? item.page_url : null;
  return (
    <article className="fb-card">
      <header className="fb-head">
        <div className="fb-head-top">
          <code className="fb-code">{item.ticket_code}</code>
          <Badge kind={`intent-${item.intent}`}>
            {INTENT_LABEL[item.intent] || item.intent}
          </Badge>
          <Badge kind={`status-${item.status}`}>
            {STATUS_LABEL[item.status] || item.status}
          </Badge>
          <Badge kind={`sev-${item.severity}`}>{item.severity}</Badge>
          <Badge kind="reporter">
            {REPORTER_LABEL[item.reporter_kind] || item.reporter_kind}
          </Badge>
          {item.planned_at && <Badge kind="planned">Planned</Badge>}
          {item.is_public === 1 && <Badge kind="board">On board</Badge>}
        </div>
        <h2>{item.title}</h2>
        <dl className="fb-meta">
          <dt>Reporter</dt>
          <dd>
            {item.reported_by_name || "Anonymous"}
            {item.reported_by_email && (
              <>
                {" · "}
                <a href={`mailto:${item.reported_by_email}`}>
                  {item.reported_by_email}
                </a>
              </>
            )}
          </dd>
          <dt>Filed</dt>
          <dd>
            {when(item.created_at)} · updated {ago(item.updated_at)}
          </dd>
          <dt>Where</dt>
          <dd>
            {item.component}
            {item.source ? ` · via ${item.source}` : ""} · {item.environment}
            {item.vote_count > 0 ? ` · ${count(item.vote_count)} votes` : ""}
          </dd>
          {(item.build_id || item.release_version) && (
            <>
              <dt>Build</dt>
              <dd className="mono">{item.build_id || item.release_version}</dd>
            </>
          )}
          {(item.listing_name || item.listing_id) && (
            <>
              <dt>Listing</dt>
              <dd>
                {listingHref ? (
                  <a href={listingHref} target="_blank" rel="noopener">
                    {item.listing_name || item.listing_id} ↗
                  </a>
                ) : (
                  item.listing_name || item.listing_id
                )}
                {item.listing_name && item.listing_id && (
                  <span className="mono dim"> {item.listing_id}</span>
                )}
              </dd>
            </>
          )}
          {!item.listing_id && listingHref && (
            <>
              <dt>Page</dt>
              <dd>
                <a href={listingHref} target="_blank" rel="noopener">
                  {listingHref.replace(/^https:\/\//, "")} ↗
                </a>
              </dd>
            </>
          )}
          {item.browser_device && (
            <>
              <dt>Device</dt>
              <dd>{item.browser_device}</dd>
            </>
          )}
          {isHttps(item.video_url) && (
            <>
              <dt>Video</dt>
              <dd>
                <a href={item.video_url} target="_blank" rel="noopener noreferrer">
                  Watch the recording ↗
                </a>
              </dd>
            </>
          )}
          {item.attachment_count > 0 && (
            <>
              <dt>Attachments</dt>
              <dd>
                {count(item.attachment_count)}:{" "}
                {item.attachments
                  .map((a) => a.original_file_name || a.file_name)
                  .join(", ")}
              </dd>
            </>
          )}
        </dl>
      </header>

      <Prose title="Description" text={item.description} />
      <Prose title="Steps to reproduce" text={item.reproduction_steps} />
      {(item.expected_result || item.actual_result) && (
        <div className="fb-compare">
          <Prose title="Expected" text={item.expected_result} />
          <Prose title="Actual" text={item.actual_result} />
        </div>
      )}

      <Context raw={item.context_json} />

      <Triage item={item} onSaved={onSaved} onFail={onFail} />
    </article>
  );
}

function Prose({ title, text }: { title: string; text: string | null }) {
  if (!text) return null;
  return (
    <section className="fb-prose">
      <h3>{title}</h3>
      <p>{text}</p>
    </section>
  );
}

// ---- captured context -------------------------------------------------------

interface Ctx {
  route?: {
    path?: string;
    view?: string;
    tpl?: string;
    query?: Record<string, string>;
  };
  listing?: { id?: string; name?: string };
  device?: Record<string, string | number | boolean>;
  crumbs?: { t?: number | string; k: string; v?: string }[];
  errors?: {
    t?: number | string;
    msg: string;
    src?: string;
    line?: number;
    col?: number;
  }[];
  api?: { t?: number | string; path: string; status?: number; ms?: number }[];
}

function parseContext(raw: string | null): Ctx | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Ctx) : null;
  } catch {
    return null;
  }
}

const stamp = (t: number | string | undefined) => {
  if (t === undefined) return "";
  if (typeof t === "number")
    return t > 1e11 ? new Date(t).toLocaleTimeString("en-US") : `+${Math.round(t)}ms`;
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? t : d.toLocaleTimeString("en-US");
};

function Context({ raw }: { raw: string | null }) {
  const ctx = parseContext(raw);
  if (!raw) return null;
  const route = ctx?.route;
  const query = route?.query ? new URLSearchParams(route.query).toString() : "";
  const device = ctx?.device ? Object.entries(ctx.device) : [];
  return (
    <details className="fb-ctx">
      <summary>Captured context and breadcrumbs</summary>
      {!ctx && (
        <p className="dim">
          The saved context could not be read; the raw text is below.
        </p>
      )}
      {route && (
        <section>
          <h4>Route</h4>
          <p className="mono">
            {route.path || "/"}
            {query ? `?${query}` : ""}
            {route.view ? ` · view ${route.view}` : ""}
            {route.tpl ? ` · ${route.tpl}` : ""}
          </p>
        </section>
      )}
      {device.length > 0 && (
        <section>
          <h4>Device</h4>
          <p className="fb-chips">
            {device.map(([k, v]) => (
              <span key={k}>
                {k} <b>{String(v)}</b>
              </span>
            ))}
          </p>
        </section>
      )}
      {!!ctx?.crumbs?.length && (
        <section>
          <h4>Breadcrumbs</h4>
          <ol className="fb-timeline">
            {ctx.crumbs.map((c, i) => (
              <li key={i}>
                <span className="mono dim">{stamp(c.t)}</span> <b>{c.k}</b>
                {c.v ? ` ${c.v}` : ""}
              </li>
            ))}
          </ol>
        </section>
      )}
      {!!ctx?.errors?.length && (
        <section>
          <h4>Recent JS errors</h4>
          <ul className="fb-timeline fb-errors">
            {ctx.errors.map((e, i) => (
              <li key={i}>
                <span className="mono dim">{stamp(e.t)}</span> {e.msg}
                {e.src && (
                  <span className="mono dim">
                    {" "}
                    {e.src}
                    {e.line ? `:${e.line}` : ""}
                    {e.col ? `:${e.col}` : ""}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!ctx?.api?.length && (
        <section>
          <h4>Failed API calls</h4>
          <ul className="fb-timeline">
            {ctx.api.map((a, i) => (
              <li key={i}>
                <span className="mono dim">{stamp(a.t)}</span>{" "}
                <span className="mono">{a.path}</span>
                {a.status !== undefined && <b> {a.status}</b>}
                {a.ms !== undefined && <span className="dim"> {count(a.ms)}ms</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <details className="fb-raw">
        <summary>Raw JSON</summary>
        <pre>{ctx ? JSON.stringify(ctx, null, 2) : raw}</pre>
      </details>
    </details>
  );
}

// ---- triage form ------------------------------------------------------------

interface Draft {
  status: FeedbackStatus;
  severity: Severity;
  planned: boolean;
  is_public: boolean;
  public_title: string;
  public_note: string;
  fix_version: string;
  clickup_task_id: string;
  root_cause: string;
  resolution: string;
}

const draftOf = (i: FeedbackItem): Draft => ({
  status: i.status,
  severity: i.severity,
  planned: !!i.planned_at,
  is_public: i.is_public === 1,
  public_title: i.public_title || "",
  public_note: i.public_note || "",
  fix_version: i.fix_version || "",
  clickup_task_id: i.clickup_task_id || "",
  root_cause: i.root_cause || "",
  resolution: i.resolution || "",
});

function Triage({
  item,
  onSaved,
  onFail,
}: {
  item: FeedbackItem;
  onSaved: (before: FeedbackItem, after: FeedbackItem) => void;
  onFail: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(item));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [fieldError, setFieldError] = useState<{ field: string; text: string } | null>(
    null,
  );
  const base = draftOf(item);
  const changes = (Object.keys(draft) as (keyof Draft)[]).filter(
    (k) => draft[k] !== base[k],
  );

  const set =
    <K extends keyof Draft>(k: K) =>
    (v: Draft[K]) => {
      setDraft((d) => ({ ...d, [k]: v }));
      setMessage("");
      if (fieldError && (fieldError.field === k || k === "is_public"))
        setFieldError(null);
    };

  const save = async () => {
    if (draft.is_public && !draft.public_title.trim()) {
      setFieldError({
        field: "public_title",
        text: "Add a public title before publishing this item.",
      });
      setMessage("Not saved: the board needs a public title.");
      return;
    }
    if (!changes.length) {
      setMessage("Nothing changed.");
      return;
    }
    const patch: FeedbackPatch = {};
    for (const k of changes) (patch as Record<string, unknown>)[k] = draft[k];
    setSaving(true);
    setMessage("Saving…");
    try {
      const { item: next } = await api.updateFeedback(item.id, patch);
      onSaved(item, next);
      setDraft(draftOf(next));
      setFieldError(null);
      setMessage(`Saved ${next.ticket_code}.`);
    } catch (e) {
      if (e instanceof AuthLapsed) return onFail();
      const code = e instanceof ApiError ? e.code : undefined;
      const text = e instanceof Error ? e.message : String(e);
      if (code === "public-title-required")
        setFieldError({ field: "public_title", text });
      else if (code === "clickup-invalid")
        setFieldError({ field: "clickup_task_id", text });
      setMessage(`Not saved: ${text}`);
    } finally {
      setSaving(false);
    }
  };

  const err = (field: string) =>
    fieldError?.field === field ? (
      <small className="fb-field-error" id={`fb-${field}-error`}>
        {fieldError.text}
      </small>
    ) : null;

  return (
    <form
      className="fb-triage"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <h3>Triage and community board</h3>
      <div className="fb-grid">
        <label className="form-field">
          Status
          <select
            value={draft.status}
            onChange={(e) => set("status")(e.target.value as FeedbackStatus)}
          >
            {STATUSES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="form-field">
          Severity
          <select
            value={draft.severity}
            onChange={(e) => set("severity")(e.target.value as Severity)}
          >
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="switch-field">
          <span>Planned</span>
          <input
            type="checkbox"
            checked={draft.planned}
            onChange={(e) => set("planned")(e.target.checked)}
          />
          <i aria-hidden="true" />
        </label>
        <label className="switch-field">
          <span>Publish to community board</span>
          <input
            type="checkbox"
            checked={draft.is_public}
            onChange={(e) => set("is_public")(e.target.checked)}
          />
          <i aria-hidden="true" />
        </label>
        <label className="form-field wide">
          Public title
          <input
            value={draft.public_title}
            maxLength={140}
            onChange={(e) => set("public_title")(e.target.value)}
            aria-invalid={fieldError?.field === "public_title" || undefined}
            aria-describedby={
              fieldError?.field === "public_title" ? "fb-public_title-error" : undefined
            }
            placeholder="What the community board shows"
          />
          {err("public_title")}
        </label>
        <label className="form-field wide">
          Public note
          <textarea
            rows={2}
            maxLength={1000}
            value={draft.public_note}
            onChange={(e) => set("public_note")(e.target.value)}
          />
        </label>
        <label className="form-field">
          Fix version
          <input
            value={draft.fix_version}
            maxLength={60}
            onChange={(e) => set("fix_version")(e.target.value)}
          />
        </label>
        <label className="form-field">
          ClickUp task
          <input
            value={draft.clickup_task_id}
            onChange={(e) => set("clickup_task_id")(e.target.value)}
            aria-invalid={fieldError?.field === "clickup_task_id" || undefined}
            placeholder="Task ID or app.clickup.com link"
          />
          {err("clickup_task_id")}
          {item.clickup_url && isHttps(item.clickup_url) && (
            <small>
              <a href={item.clickup_url} target="_blank" rel="noopener">
                Open {item.clickup_task_id} in ClickUp ↗
              </a>
            </small>
          )}
        </label>
        <label className="form-field wide">
          Root cause <small>internal</small>
          <textarea
            rows={2}
            maxLength={2000}
            value={draft.root_cause}
            onChange={(e) => set("root_cause")(e.target.value)}
          />
        </label>
        <label className="form-field wide">
          Resolution <small>internal</small>
          <textarea
            rows={2}
            maxLength={2000}
            value={draft.resolution}
            onChange={(e) => set("resolution")(e.target.value)}
          />
        </label>
      </div>
      <div className="fb-actions">
        <button className="btn" type="submit" disabled={saving}>
          {saving ? "Saving…" : "Save triage"}
        </button>
        <p role="status" className="fb-status">
          {message}
        </p>
      </div>
    </form>
  );
}
