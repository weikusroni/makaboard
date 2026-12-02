import { createContext, lazy, Suspense, useContext, useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";

import { api, type Me, type PublicConfig } from "./api";
import { HomePage } from "./pages/HomePage";
import { LoginPage } from "./pages/LoginPage";

const BoardPage = lazy(() => import("./pages/BoardPage"));

interface Session {
  me: Me;
  config: PublicConfig;
}

const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("Keine Sitzung");
  return session;
}

type State =
  | { status: "loading" }
  | { status: "anonymous"; config: PublicConfig }
  | { status: "ready"; session: Session }
  | { status: "error"; message: string };

export function App() {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { user, ...config } = await api.session();
        document.title = config.appName;
        if (cancelled) return;
        setState(user ? { status: "ready", session: { me: user, config } } : { status: "anonymous", config });
      } catch (err) {
        if (!cancelled) setState({ status: "error", message: err instanceof Error ? err.message : String(err) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === "loading") return <div className="center-screen muted">Lädt …</div>;
  if (state.status === "error")
    return (
      <div className="center-screen">
        <div className="card narrow">
          <h1>Server nicht erreichbar</h1>
          <p className="muted">{state.message}</p>
          <button className="btn primary" onClick={() => window.location.reload()}>
            Erneut versuchen
          </button>
        </div>
      </div>
    );
  if (state.status === "anonymous") return <LoginPage config={state.config} />;

  return (
    <SessionContext.Provider value={state.session}>
      <Suspense fallback={<div className="center-screen muted">Lädt …</div>}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/r/:roomId" element={<HomePage />} />
          <Route path="/shared" element={<HomePage />} />
          <Route path="/b/:boardId" element={<BoardPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </SessionContext.Provider>
  );
}
