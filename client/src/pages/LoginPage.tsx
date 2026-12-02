import { loginUrl, type PublicConfig } from "../api";
import { Logo, Wordmark } from "../components/TopBar";

/** Ausschnitt eines Boards als Bühne neben der Anmeldung – reines HTML/CSS, keine Bilder. */
function SceneSample() {
  return (
    <div className="login-scene" aria-hidden="true">
      <div className="ls-postit" style={{ left: "6%", top: "9%", background: "#fff27a", ["--r" as string]: "-4deg", ["--i" as string]: 0 }}>
        Rüstzeit an Linie 3 halbieren?
      </div>
      <div className="ls-postit" style={{ left: "43%", top: "4%", background: "#ffc4da", ["--r" as string]: "3deg", ["--i" as string]: 1 }}>
        Ersatzteile früher bestellen
      </div>
      <div className="ls-postit" style={{ left: "27%", top: "41%", background: "#bcdcff", ["--r" as string]: "-1.5deg", ["--i" as string]: 2 }}>
        Schicht&shy;übergabe digital machen
      </div>
      <svg className="ls-arrow" viewBox="0 0 160 120" style={{ left: "17%", top: "34%" }}>
        <path d="M8 6c10 40 40 78 118 92" />
        <path d="M112 86l15 12-18 5" />
      </svg>
      <div className="ls-card ls-doc" style={{ left: "61%", top: "36%", ["--r" as string]: "2.5deg", ["--i" as string]: 3 }}>
        <div className="ls-doc-page">
          <b>Wartungsplan KW 49</b>
          <i />
          <i />
          <i className="short" />
          <i />
          <i className="short" />
        </div>
        <div className="ls-card-foot">
          <span className="ls-badge pdf">PDF</span>
          <span>
            <strong>Wartungsplan_KW49.pdf</strong>
            <small>PDF, 4 Seiten</small>
          </span>
        </div>
      </div>
      <div className="ls-card ls-compact" style={{ left: "5%", top: "72%", ["--r" as string]: "-2deg", ["--i" as string]: 4 }}>
        <span className="ls-badge xlsx">XLSX</span>
        <span>
          <strong>Stillstände Oktober.xlsx</strong>
          <small>Excel-Tabelle</small>
        </span>
      </div>
      <div className="ls-cursor" style={{ left: "66%", top: "22%", ["--c" as string]: "#d9480f" }}>
        <svg viewBox="0 0 16 20">
          <path d="M1 1l13 8.5-6 1.4L5.2 18z" />
        </svg>
        <span>Anna</span>
      </div>
      <div className="ls-cursor" style={{ left: "47%", top: "68%", ["--c" as string]: "#0c8599" }}>
        <svg viewBox="0 0 16 20">
          <path d="M1 1l13 8.5-6 1.4L5.2 18z" />
        </svg>
        <span>Jonas</span>
      </div>
    </div>
  );
}

export function LoginPage({ config }: { config: PublicConfig }) {
  const dev = config.authMode === "dev";
  return (
    <div className="login">
      <main className="login-panel">
        {config.appName === "MakaBoard" ? (
          <img className="login-logo" src="/logo.svg" alt="MakaBoard" width={300} height={163} />
        ) : (
          <div className="brand-lockup">
            <Logo size={34} />
            <Wordmark name={config.appName} />
          </div>
        )}
        <h1>Ideen sammeln, Abläufe skizzieren, Dateien teilen.</h1>
        <p className="lead">Das Whiteboard für eure Teams – live zusammen am selben Board, betrieben auf euren eigenen Servern.</p>
        <div className="login-actions">
          <a className="btn primary large" href={loginUrl()}>
            {dev ? "Test-Anmeldung" : "Mit Firmenkonto anmelden"}
          </a>
          <p className="muted small">{dev ? "Testmodus aktiv – nicht für den Echtbetrieb." : "Single Sign-on über Keycloak."}</p>
        </div>
      </main>
      <SceneSample />
    </div>
  );
}
