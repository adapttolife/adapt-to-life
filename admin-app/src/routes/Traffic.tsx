import { useEffect, useState } from "react";
import { api, AuthLapsed, type KN, type TrafficSummary } from "../lib/api";
import { Panel, Stat, Empty, Loading } from "../components/Bits";
import { Bars, Sparkline } from "../components/Charts";
import { Split } from "../components/Split";
import { ago, count, plural } from "../lib/format";
import "../styles/traffic.css";

// ASNM traffic and the feedback loop on one page. The D1 half (beta testers,
// feedback) always answers; the Umami half fills in once the Worker has the
// Umami settings, and says so plainly until then instead of drawing zeros.

export const UMAMI_URL = "https://analytics.adaptivesportsnearme.com";

// The bar chart's label gutter fits about 16 monospace characters; a long
// page path or referrer is shortened so it never runs off the panel.
const short = (k: string) => (k.length > 16 ? `${k.slice(0, 15)}…` : k);
const bars = (rows: KN[] | undefined) =>
  (rows || []).map((r, i) => ({ k: short(r.k) || `#${i + 1}`, v: r.n }));

const duration = (s: number) => {
  if (!s) return "0s";
  const m = Math.floor(s / 60);
  return m ? `${m}m ${s % 60}s` : `${s}s`;
};

const STATUS_WORD: Record<string, string> = {
  new: "submitted",
  in_progress: "in progress",
  complete: "shipped",
  closed: "closed",
  wont_fix: "won’t fix",
};

export function Traffic({ days, onFail }: { days: number; onFail: () => void }) {
  const [t, setT] = useState<TrafficSummary | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setT(null);
    setErr(null);
    api
      .traffic(days)
      .then((d) => live && setT(d))
      .catch((e) => {
        if (e instanceof AuthLapsed) onFail();
        else if (live) setErr(String(e.message));
      });
    return () => {
      live = false;
    };
  }, [days, onFail]);

  if (err) return <Empty>Could not load traffic: {err}</Empty>;
  if (!t) return <Loading what="traffic" />;

  const u = t.umami;
  const on = u.connected && !!u.stats;
  const fb = t.feedback;
  const beta = t.beta;
  const busiest = (rows: { day: string; n: number }[]) =>
    rows.reduce((m, r) => (r.n > m.n ? r : m), rows[0] || { day: "", n: 0 });
  const fbPeak = fb?.daily.length ? busiest(fb.daily) : null;
  const pvPeak = u.daily?.length ? busiest(u.daily) : null;
  const window = `last ${t.days} days`;

  return (
    <>
      {!on && (
        <div className="tr-banner" role="note">
          <div>
            <b>
              {u.configured ? "Umami is not answering." : "Umami is not connected yet."}
            </b>{" "}
            {u.configured
              ? "Pageviews, referrers and events come back on their own once it answers. Beta and feedback numbers below are live."
              : "Pageviews, referrers, devices and product events fill in here once the Worker has the Umami settings. Beta and feedback numbers below are live."}
          </div>
          <a className="btn tr-btn" href={UMAMI_URL} target="_blank" rel="noopener">
            Open Umami ↗
          </a>
        </div>
      )}

      <div className="stats">
        <Stat
          value={on ? count(u.stats!.pageviews) : "n/a"}
          label="Pageviews"
          sub={on ? window : "Umami connecting"}
        />
        <Stat
          value={on ? count(u.stats!.visitors) : "n/a"}
          label="Visitors"
          sub={on ? `${plural(u.stats!.visits, "visit")}` : "Umami connecting"}
        />
        <Stat
          value={beta ? `${count(beta.active7)} / ${count(beta.total)}` : "n/a"}
          label="Active beta testers"
          sub={
            beta
              ? beta.lastSeenTracked
                ? `seen in 7 days · ${count(beta.active30)} in 30`
                : "activity tracking not live yet"
              : "beta testers unavailable"
          }
        />
        <Stat
          value={fb ? count(fb.total) : "n/a"}
          label="Feedback submitted"
          sub={fb ? window : "feedback unavailable"}
        />
        <Stat
          value={fb ? count(fb.shipped) : "n/a"}
          label="Shipped"
          sub={fb ? `marked complete, ${window}` : undefined}
        />
        <Stat
          value={on ? duration(u.stats!.avgVisitSeconds) : "n/a"}
          label="Avg. visit"
          sub={on ? "time on site per visit" : "Umami connecting"}
        />
      </div>

      {on && u.daily && u.daily.length > 1 && (
        <Panel
          title="ASNM pageviews per day"
          caption={
            pvPeak ? `Busiest was ${pvPeak.day} with ${count(pvPeak.n)}.` : window
          }
        >
          <Sparkline rows={u.daily} />
        </Panel>
      )}

      <Panel
        title="Feedback submitted per day"
        caption={
          fbPeak && fbPeak.n
            ? `Busiest was ${fbPeak.day} with ${count(fbPeak.n)}.`
            : `Nothing submitted in the ${window}.`
        }
      >
        {fb && fb.daily.length > 1 && fb.total > 0 ? (
          <Sparkline rows={fb.daily} />
        ) : (
          <Empty>
            No feedback in this window. Reports from the ASNM feedback button land here
            as they come in.
          </Empty>
        )}
      </Panel>

      {on && (
        <div className="grid-2">
          <Panel title="Top pages" caption="Where visitors spend their pageviews.">
            {u.pages?.length ? (
              <Bars rows={bars(u.pages)} />
            ) : (
              <Empty>No pages yet.</Empty>
            )}
          </Panel>
          <Panel title="Top referrers" caption="Where visitors came from.">
            {u.referrers?.length ? (
              <Bars rows={bars(u.referrers)} />
            ) : (
              <Empty>No referrers yet. Direct visits do not carry one.</Empty>
            )}
          </Panel>
        </div>
      )}

      <div className="grid-2">
        <Panel
          title="Product and feedback signals"
          caption="Umami custom events: feedback opened and sent, zero-result searches, outbound clicks, map opens."
        >
          {on && u.events ? (
            u.events.some((e) => e.n > 0) ? (
              <Bars rows={bars(u.events)} />
            ) : (
              <Empty>No tracked events in this window yet.</Empty>
            )
          ) : (
            <Empty>Events fill in once Umami is connected.</Empty>
          )}
        </Panel>
        <Panel
          title="Feedback by intent"
          caption={`From the ASNM database, ${window}.`}
        >
          {fb && fb.total > 0 ? (
            <>
              <Bars rows={bars(fb.intents)} />
              {!fb.community && (
                <p className="foot">
                  Feature requests are counted once the community feedback migration is
                  live.
                </p>
              )}
            </>
          ) : (
            <Empty>No feedback in this window.</Empty>
          )}
        </Panel>
      </div>

      <div className="grid-2">
        <Panel
          title="Feedback by component"
          caption="Which part of ASNM reports point at."
        >
          {fb?.components.length ? (
            <Bars rows={bars(fb.components)} />
          ) : (
            <Empty>No feedback in this window.</Empty>
          )}
        </Panel>
        <Panel
          title="Top community-voted items"
          caption="Published on the board, all time, by votes."
        >
          {fb?.topVoted.length ? (
            <table className="dt">
              <tbody>
                {fb.topVoted.map((i) => (
                  <tr key={i.id}>
                    <td className="nowrap">
                      <code>{i.ticket_code}</code>
                    </td>
                    <td className="break">
                      {i.title}
                      <span className="tag tr-tag">
                        {i.status === "open"
                          ? i.planned_at
                            ? "planned"
                            : "under review"
                          : STATUS_WORD[i.status] || i.status}
                      </span>
                    </td>
                    <td className="num">▲ {count(i.vote_count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty>
              {fb && !fb.community
                ? "The community board arrives with the feedback migration."
                : "Nothing published on the community board yet. Publish items from the Feedback page."}
            </Empty>
          )}
        </Panel>
      </div>

      {on && (
        <div className="grid-2">
          <Panel title="Devices" caption="What visitors browse ASNM on.">
            {u.devices?.length ? (
              <Split rows={u.devices} />
            ) : (
              <Empty>No device data yet.</Empty>
            )}
          </Panel>
          <Panel title="Browsers">
            {u.browsers?.length ? (
              <Split rows={u.browsers} />
            ) : (
              <Empty>No browser data yet.</Empty>
            )}
          </Panel>
        </div>
      )}

      {beta && beta.newest.length > 0 && (
        <Panel
          title="Newest beta testers"
          caption={`${count(beta.enabled)} of ${count(beta.total)} have access.`}
        >
          <table className="dt">
            <tbody>
              {beta.newest.map((b) => (
                <tr key={b.email}>
                  <td className="strong">{b.name || b.email}</td>
                  <td className="dim break">
                    {b.organization || (b.name ? b.email : "")}
                  </td>
                  <td className="nowrap">joined {ago(b.created_at)}</td>
                  <td className="nowrap dim">
                    {beta.lastSeenTracked
                      ? b.last_seen_at
                        ? `seen ${ago(b.last_seen_at)}`
                        : "not seen yet"
                      : ""}
                    {!b.enabled && <span className="tag">no access</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      {on && !!u.partial?.length && (
        <p className="foot">Umami did not return: {u.partial.join(", ")}.</p>
      )}
    </>
  );
}
