import { createServer } from "node:http";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import compression from "compression";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";

import { apiRouter, meResponse, publicConfig } from "./api.js";
import { authRouter, loadUser, requireUser, sameOriginOnly, sessionMiddleware } from "./auth.js";
import { config } from "./config.js";
import { migrate, pool } from "./db.js";
import { cleanupAttachments } from "./files.js";
import { apiLimiter, loginLimiter } from "./limits.js";
import { log } from "./log.js";
import { realtime, setupRealtime } from "./realtime.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(here, "../../client/dist");

async function main() {
  await migrate();

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy);

  const wsOrigin = new URL(config.baseUrl).origin.replace(/^http/, "ws");
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          "default-src": ["'self'"],
          "script-src": ["'self'"],
          "style-src": ["'self'", "'unsafe-inline'"],
          "img-src": ["'self'", "data:", "blob:"],
          "font-src": ["'self'", "data:"],
          "connect-src": ["'self'", wsOrigin],
          "worker-src": ["'self'", "blob:"],
          "frame-src": ["'self'", "https:"],
          "object-src": ["'none'"],
          "base-uri": ["'self'"],
          "form-action": ["'self'"],
          "frame-ancestors": ["'self'"],
          "upgrade-insecure-requests": config.secureCookies ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
      // YouTube & Co. verlangen beim Einbetten einen Referer (nur die Herkunft, kein Pfad).
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
      strictTransportSecurity: config.secureCookies ? undefined : false,
    }),
  );
  app.use(compression());

  app.get("/healthz", async (_req, res) => {
    try {
      await pool.query("select 1");
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  app.use(sessionMiddleware);
  app.use(loadUser);
  app.use(["/auth/login", "/auth/callback", "/auth/dev-login"], loginLimiter);
  app.use(authRouter);

  app.get("/api/config", (_req, res) => {
    res.json(publicConfig());
  });
  // Für die Startseite: Konfiguration + angemeldeter Benutzer (oder null) in einem Aufruf, ohne 401.
  app.get("/api/session", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ ...publicConfig(), user: req.user ? meResponse(req.user) : null });
  });
  app.use("/api", sameOriginOnly, express.json({ limit: "1mb" }), requireUser, apiLimiter, apiRouter);
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Nicht gefunden" });
  });

  if (existsSync(clientDist)) {
    app.use(
      "/assets",
      express.static(path.join(clientDist, "assets"), { immutable: true, maxAge: "365d", index: false }),
    );
    app.use("/fonts", express.static(path.join(clientDist, "fonts"), { maxAge: "30d", index: false }));
    app.use(express.static(clientDist, { index: false, maxAge: "1h" }));
    app.use((req, res, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") return next();
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.join(clientDist, "index.html"));
    });
  } else {
    log.warn(`Kein Frontend-Build gefunden unter ${clientDist} – nur API aktiv`);
  }

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    if ((err as { status?: number })?.status === 413) {
      res.status(413).json({ error: "Anfrage zu groß" });
      return;
    }
    log.error(`Fehler bei ${req.method} ${req.originalUrl}`, err);
    if (req.originalUrl.startsWith("/api")) res.status(500).json({ error: "Interner Fehler" });
    else res.status(500).type("text").send("Interner Fehler");
  });

  void cleanupAttachments();
  setInterval(() => void cleanupAttachments(), 6 * 60 * 60 * 1000).unref();

  const server = createServer(app);
  setupRealtime(server);

  server.listen(config.port, () => {
    log.info(`${config.appName} läuft auf Port ${config.port} (${config.baseUrl}), Anmeldung: ${config.authMode === "oidc" ? "Keycloak/OIDC" : "TEST-MODUS"}`);
    if (config.authMode === "dev") log.warn("AUTH_MODE=dev ist aktiv: Jeder kann sich ohne Passwort anmelden. Nur für Tests verwenden!");
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info(`${signal} empfangen – speichere offene Boards und beende`);
    try {
      await realtime.flushAll();
    } catch (err) {
      log.error("Speichern beim Beenden fehlgeschlagen", err);
    }
    server.close();
    await pool.end().catch(() => undefined);
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err) => {
  log.error("Start fehlgeschlagen", err);
  process.exit(1);
});
