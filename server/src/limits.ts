/**
 * Schutz gegen Missbrauch: Anfragen pro Minute und hochgeladene Datenmenge pro Stunde.
 * Die Zähler liegen im Arbeitsspeicher – das genügt für eine einzelne Instanz.
 */
import type { Request, RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";

import { config } from "./config.js";

const message = (text: string) => ({ error: text });

/** Anmeldung: pro IP-Adresse (bremst Durchprobieren und Endlosschleifen). */
export const loginLimiter: RequestHandler = rateLimit({
  windowMs: 60_000,
  limit: config.loginRateLimitPerMin,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: message("Zu viele Anmeldeversuche – bitte eine Minute warten."),
});

/** API: pro angemeldetem Benutzer, damit viele Kollegen hinter einer Firmen-IP sich nicht gegenseitig ausbremsen. */
export const apiLimiter: RequestHandler = rateLimit({
  windowMs: 60_000,
  limit: config.apiRateLimitPerMin,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req: Request) => `u:${req.user?.principal ?? "anon"}`,
  message: message("Zu viele Anfragen – bitte kurz warten."),
});

const HOUR = 3_600_000;
const uploads = new Map<string, { start: number; bytes: number }>();

/**
 * Bucht hochgeladene Bytes auf das Stundenkonto eines Benutzers.
 * Gibt false zurück, wenn das Konto voll ist (dann nichts speichern).
 */
export function takeUploadBudget(principal: string, bytes: number, now = Date.now()): boolean {
  let entry = uploads.get(principal);
  if (!entry || now - entry.start >= HOUR) {
    entry = { start: now, bytes: 0 };
    uploads.set(principal, entry);
  }
  if (entry.bytes + bytes > config.uploadBytesPerHour) return false;
  entry.bytes += bytes;
  return true;
}

export const uploadLimitText = () =>
  `Upload-Grenze erreicht (${Math.round(config.uploadBytesPerHour / 1024 / 1024)} MB pro Stunde) – bitte später erneut versuchen.`;

// Abgelaufene Einträge regelmäßig wegräumen
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of uploads) if (now - entry.start >= HOUR) uploads.delete(key);
}, 10 * 60_000).unref();
