import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { api } from "../api";
import { useSession } from "../App";
import { IconLogout } from "./icons";

export function Avatar({ name, color, title }: { name: string; color: { background: string; stroke: string }; title?: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
  return (
    <span className="avatar" style={{ background: color.background, borderColor: color.stroke, color: color.stroke }} title={title ?? name}>
      {initials || "?"}
    </span>
  );
}

/** Bildmarke: der Fuchskopf aus dem MakaBoard-Logo. */
export function Logo({ size = 28 }: { size?: number }) {
  return <img src="/favicon.svg" alt="" width={size} height={size} className="logo" />;
}

/** Schriftzug wie im Logo („Maka“ dunkel, „Board“ orange); ein eigener App-Name bleibt einfarbig. */
export function Wordmark({ name }: { name: string }) {
  if (name !== "MakaBoard") return <span>{name}</span>;
  return (
    <span className="wordmark">
      Maka<span className="wordmark-accent">Board</span>
    </span>
  );
}

export function TopBar({ children }: { children?: ReactNode }) {
  const { me, config } = useSession();
  const [busy, setBusy] = useState(false);

  const logout = async () => {
    setBusy(true);
    try {
      const { logoutUrl } = await api.logout();
      window.location.href = logoutUrl || "/";
    } catch {
      window.location.href = "/";
    }
  };

  return (
    <header className="topbar">
      <Link to="/" className="brand">
        <Logo size={34} />
        <Wordmark name={config.appName} />
      </Link>
      <div className="topbar-middle">{children}</div>
      <div className="topbar-user">
        <Avatar name={me.displayName} color={me.color} />
        <span className="user-name" title={me.displayName}>{me.displayName}</span>
        {me.isAdmin && <span className="badge">Admin</span>}
        <button className="btn ghost small" onClick={logout} disabled={busy} title="Abmelden">
          <IconLogout size={17} /> Abmelden
        </button>
      </div>
    </header>
  );
}
