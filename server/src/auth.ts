import connectPgSimple from "connect-pg-simple";
import express, { type NextFunction, type Request, type Response } from "express";
import session from "express-session";
import * as oidc from "openid-client";

import { config } from "./config.js";
import { pool } from "./db.js";
import { log } from "./log.js";
import { adoptAliasMemberships, getUserById, upsertUser, type LoginIdentity, type User } from "./users.js";

declare module "express-session" {
  interface SessionData {
    userId?: string;
    idToken?: string;
    oidc?: { codeVerifier: string; state: string; nonce: string; returnTo: string };
  }
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

export const SESSION_COOKIE = "makaboard.sid";

const PgStore = connectPgSimple(session);

export const sessionMiddleware = session({
  store: new PgStore({ pool, tableName: "session", createTableIfMissing: false, pruneSessionInterval: 15 * 60 }),
  name: SESSION_COOKIE,
  secret: config.sessionSecret,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: config.secureCookies,
    maxAge: config.sessionMaxAgeMs,
  },
});

let oidcConfig: Promise<oidc.Configuration> | null = null;

function getOidcConfig(): Promise<oidc.Configuration> {
  if (!oidcConfig) {
    const options = config.oidc.allowInsecure ? { execute: [oidc.allowInsecureRequests] } : undefined;
    oidcConfig = oidc
      .discovery(new URL(config.oidc.issuerUrl), config.oidc.clientId, config.oidc.clientSecret, undefined, options)
      .catch((err: unknown) => {
        oidcConfig = null;
        throw err;
      });
  }
  return oidcConfig;
}

/** Nur relative Pfade derselben Anwendung zulassen (kein Open Redirect). */
function safeReturnTo(value: unknown): string {
  if (typeof value !== "string") return "/";
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  return value;
}

function decodeJwtPayload(token: string | undefined): Record<string, unknown> {
  if (!token) return {};
  const part = token.split(".")[1];
  if (!part) return {};
  try {
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Rollen und Gruppen aus Keycloak-Tokens einsammeln (Realm-Rollen, Client-Rollen, Gruppen). */
function collectRoles(...sources: Record<string, unknown>[]): string[] {
  const roles = new Set<string>();
  for (const src of sources) {
    const realm = src["realm_access"] as { roles?: unknown } | undefined;
    if (Array.isArray(realm?.roles)) realm.roles.forEach((r) => typeof r === "string" && roles.add(r));
    const resource = src["resource_access"] as Record<string, { roles?: unknown }> | undefined;
    const clientRoles = resource?.[config.oidc.clientId]?.roles;
    if (Array.isArray(clientRoles)) clientRoles.forEach((r) => typeof r === "string" && roles.add(r));
    const groups = src["groups"];
    if (Array.isArray(groups)) groups.forEach((g) => typeof g === "string" && roles.add(g));
    const plainRoles = src["roles"];
    if (Array.isArray(plainRoles)) plainRoles.forEach((r) => typeof r === "string" && roles.add(r));
  }
  return [...roles];
}

const str = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function errorPage(res: Response, status: number, title: string, detail: string) {
  res
    .status(status)
    .type("html")
    .send(
      `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${esc(title)}</title>` +
        `<style>body{font-family:system-ui,sans-serif;max-width:640px;margin:15vh auto;padding:0 24px;color:#1e1e1e}a{color:#1971c2}</style></head>` +
        `<body><h1>${esc(title)}</h1><p>${esc(detail)}</p><p><a href="/">Zur Startseite</a></p></body></html>`,
    );
}

/** email_verified kann als true/false oder als Text kommen; fehlt es, bleibt es offen (undefined). */
function verifiedFlag(value: unknown): boolean | undefined {
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  return undefined;
}

async function establishSession(req: Request, identity: LoginIdentity, idToken: string | undefined, returnTo: string) {
  const user = await upsertUser(identity);
  await adoptAliasMemberships(user).catch((err: unknown) => log.warn(`Freigaben übernehmen fehlgeschlagen: ${String(err)}`));
  await new Promise<void>((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
  req.session.userId = user.id;
  req.session.idToken = idToken;
  await new Promise<void>((resolve, reject) => req.session.save((err) => (err ? reject(err) : resolve())));
  log.info(`Anmeldung: ${user.displayName} (${user.principal})${user.isAdmin ? " [Admin]" : ""}`);
  return returnTo;
}

export const authRouter = express.Router();

authRouter.get("/auth/login", async (req, res) => {
  const returnTo = safeReturnTo(req.query["returnTo"]);
  if (config.authMode === "dev") {
    res.type("html").send(
      `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Test-Anmeldung</title>` +
        `<style>body{font-family:system-ui,sans-serif;max-width:420px;margin:15vh auto;padding:0 24px}input,button{font:inherit;padding:8px;width:100%;margin:6px 0;box-sizing:border-box}</style></head>` +
        `<body><h1>Test-Anmeldung</h1><p><strong>Nur für Tests!</strong> AUTH_MODE=dev ist aktiv.</p>` +
        `<form method="post" action="/auth/dev-login"><input type="hidden" name="returnTo" value="${esc(returnTo)}">` +
        `<input name="name" placeholder="Name" required><input name="email" type="email" placeholder="E-Mail" required>` +
        `<button type="submit">Anmelden</button></form></body></html>`,
    );
    return;
  }
  try {
    const cfg = await getOidcConfig();
    const codeVerifier = oidc.randomPKCECodeVerifier();
    const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier);
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    req.session.oidc = { codeVerifier, state, nonce, returnTo };
    const url = oidc.buildAuthorizationUrl(cfg, {
      redirect_uri: `${config.baseUrl}/auth/callback`,
      scope: config.oidc.scopes,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      state,
      nonce,
    });
    req.session.save((err) => {
      if (err) {
        log.error("Session konnte nicht gespeichert werden", err);
        errorPage(res, 500, "Anmeldung nicht möglich", "Die Sitzung konnte nicht gespeichert werden.");
        return;
      }
      res.redirect(url.href);
    });
  } catch (err) {
    log.error("Keycloak/OIDC nicht erreichbar", err);
    errorPage(res, 502, "Anmeldung nicht möglich", "Der Anmeldedienst (Keycloak) ist nicht erreichbar. Bitte später erneut versuchen oder die IT informieren.");
  }
});

authRouter.get("/auth/callback", async (req, res) => {
  const pending = req.session.oidc;
  if (!pending) {
    res.redirect("/auth/login");
    return;
  }
  try {
    const cfg = await getOidcConfig();
    const currentUrl = new URL(req.originalUrl, `${config.baseUrl}/`);
    const tokens = await oidc.authorizationCodeGrant(cfg, currentUrl, {
      pkceCodeVerifier: pending.codeVerifier,
      expectedState: pending.state,
      expectedNonce: pending.nonce,
      idTokenExpected: true,
    });
    const claims = (tokens.claims() ?? {}) as Record<string, unknown>;
    const sub = str(claims["sub"]);
    if (!sub) throw new Error("ID-Token ohne sub");
    let userinfo: Record<string, unknown> = {};
    try {
      userinfo = (await oidc.fetchUserInfo(cfg, tokens.access_token, sub)) as Record<string, unknown>;
    } catch (err) {
      log.warn("Userinfo konnte nicht geladen werden, nutze nur ID-Token", err);
    }
    const merged = { ...claims, ...userinfo };
    const accessPayload = decodeJwtPayload(tokens.access_token);
    const identity: LoginIdentity = {
      sub,
      email: str(merged["email"]),
      emailVerified: verifiedFlag(merged["email_verified"]),
      username: str(merged["preferred_username"]),
      name:
        str(merged["name"]) ??
        ([str(merged["given_name"]), str(merged["family_name"])].filter(Boolean).join(" ") || null),
      roles: collectRoles(claims, userinfo, accessPayload),
    };
    const target = await establishSession(req, identity, tokens.id_token, pending.returnTo);
    res.redirect(target);
  } catch (err) {
    log.error("Anmeldung fehlgeschlagen", err);
    delete req.session.oidc;
    errorPage(res, 401, "Anmeldung fehlgeschlagen", "Die Anmeldung über Keycloak hat nicht geklappt. Bitte erneut versuchen.");
  }
});

if (config.authMode === "dev") {
  authRouter.post("/auth/dev-login", express.urlencoded({ extended: false }), async (req, res) => {
    const name = str(req.body?.name);
    const email = str(req.body?.email)?.toLowerCase() ?? null;
    if (!name || !email) {
      errorPage(res, 400, "Angaben fehlen", "Bitte Name und E-Mail angeben.");
      return;
    }
    const target = await establishSession(req, { sub: `dev:${email}`, email, emailVerified: true, name, username: email.split("@")[0] }, undefined, safeReturnTo(req.body?.returnTo));
    res.redirect(target);
  });
}

authRouter.post("/auth/logout", async (req, res) => {
  const idToken = req.session.idToken;
  let logoutUrl = "/";
  if (config.authMode === "oidc") {
    try {
      const cfg = await getOidcConfig();
      if (cfg.serverMetadata().end_session_endpoint) {
        const params: Record<string, string> = { post_logout_redirect_uri: `${config.baseUrl}/` };
        if (idToken) params["id_token_hint"] = idToken;
        else params["client_id"] = config.oidc.clientId;
        logoutUrl = oidc.buildEndSessionUrl(cfg, params).href;
      }
    } catch (err) {
      log.warn("Keycloak-Abmeldung nicht möglich, nur lokale Sitzung wird beendet", err);
    }
  }
  req.session.destroy(() => {
    res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: "lax", secure: config.secureCookies });
    res.json({ logoutUrl });
  });
});

/** Lädt den angemeldeten Benutzer aus der Sitzung. */
export async function loadUser(req: Request, _res: Response, next: NextFunction) {
  const userId = req.session?.userId;
  if (userId) {
    const user = await getUserById(userId);
    if (user) req.user = user;
  }
  next();
}

export function requireUser(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ error: "Nicht angemeldet" });
    return;
  }
  next();
}

/** Schutz gegen Cross-Site-Requests: schreibende API-Aufrufe nur von der eigenen Adresse. */
export function sameOriginOnly(req: Request, res: Response, next: NextFunction) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.get("origin");
  if (origin && !config.allowedOrigins.includes(origin)) {
    log.warn(`Anfrage von fremder Herkunft abgelehnt: ${origin} (erlaubt: ${config.allowedOrigins.join(", ")}; ggf. ALLOWED_ORIGINS setzen)`);
    res.status(403).json({ error: "Anfrage von fremder Herkunft abgelehnt" });
    return;
  }
  next();
}
