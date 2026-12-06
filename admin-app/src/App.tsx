import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { session } from "./lib/auth";

const Dashboard = lazy(() => import("./Dashboard"));
const Login = lazy(() => import("./components/Login"));

export default function App() {
  const [you, setYou] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [lapsed, setLapsed] = useState(false);

  useEffect(() => {
    session()
      .then((email) => setYou(email))
      .catch(() => setLapsed(true))
      .finally(() => setChecking(false));
  }, []);

  const onFail = useCallback(() => setLapsed(true), []);
  const onSignedOut = useCallback(() => {
    setYou(null);
    setLapsed(true);
  }, []);

  if (checking) return <div className="lapsed">Checking your session…</div>;

  if (lapsed) {
    return (
      <Suspense fallback={<div className="lapsed">Loading sign in…</div>}>
        <Login />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<div className="lapsed">Loading dashboard…</div>}>
      <Dashboard you={you ?? ""} onFail={onFail} onSignedOut={onSignedOut} />
    </Suspense>
  );
}
