import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { Shell, NAV } from "./components/Shell";
import { TimeRange } from "./components/TimeRange";
import { api } from "./lib/api";

const Activity = lazy(() =>
  import("./routes/Activity").then((module) => ({ default: module.Activity })),
);
const Qr = lazy(() => import("./routes/Qr").then((module) => ({ default: module.Qr })));
const Directory = lazy(() =>
  import("./routes/Directory").then((module) => ({ default: module.Directory })),
);

const routeFromPath = () => {
  const match = location.pathname.match(/^\/admin(?:\/app)?\/?(\w+)?/);
  const id = match?.[1] ?? "activity";
  return NAV.some((item) => item.id === id && item.ready) ? id : "activity";
};

export default function Dashboard({
  you,
  onFail,
  onSignedOut,
}: {
  you: string;
  onFail: () => void;
  onSignedOut: () => void;
}) {
  const [route, setRoute] = useState(routeFromPath);
  const [days, setDays] = useState(90);

  useEffect(() => {
    const onPop = () => setRoute(routeFromPath());
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);

  const go = useCallback((id: string) => {
    history.pushState(null, "", id === "activity" ? "/admin" : `/admin/${id}`);
    setRoute(id);
  }, []);

  const onSignOut = useCallback(async () => {
    try {
      await api.signOut();
      onSignedOut();
    } catch (error) {
      console.error("Could not sign out of the admin dashboard.", error);
    }
  }, [onSignedOut]);

  const meta: Record<string, { title: string; sub?: string }> = {
    activity: { title: "Activity", sub: "What happened, and what it produced." },
    qr: {
      title: "QR codes",
      sub: "Printed matter. The destination is data; the code never changes.",
    },
    directory: { title: "Adaptive Sports Near Me", sub: "Directory administration." },
  };
  const current = meta[route] ?? { title: route };

  return (
    <Shell
      route={route}
      onRoute={go}
      onSignOut={onSignOut}
      you={you}
      title={current.title}
      subtitle={current.sub}
      actions={
        route === "activity" ? <TimeRange days={days} onChange={setDays} /> : null
      }
    >
      <Suspense fallback={<div className="empty">Loading…</div>}>
        {route === "activity" && <Activity days={days} onFail={onFail} />}
        {route === "qr" && <Qr onFail={onFail} />}
        {route === "directory" && <Directory onFail={onFail} />}
        {!(["activity", "qr", "directory"].includes(route)) && (
          <div className="empty">Not built yet.</div>
        )}
      </Suspense>
    </Shell>
  );
}
