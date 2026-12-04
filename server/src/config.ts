import { z } from "zod";

const truthy = (value: string | undefined): boolean | undefined => {
  if (value === undefined || value.trim() === "") return undefined;
  return ["1", "true", "yes", "on", "ja"].includes(value.trim().toLowerCase());
};

const schema = z
  .object({
    PORT: z.coerce.number().int().positive().default(3000),
    APP_BASE_URL: z.url({ message: "APP_BASE_URL muss eine vollständige URL sein, z. B. https://board.example.com" }),
    APP_NAME: z.string().min(1).default("MakaBoard"),
    DATABASE_URL: z.string().min(1, "DATABASE_URL fehlt"),
    SESSION_SECRET: z.string().min(32, "SESSION_SECRET muss mindestens 32 Zeichen lang sein"),
    SESSION_MAX_AGE_HOURS: z.coerce.number().positive().default(12),
    AUTH_MODE: z.enum(["oidc", "dev"]).default("oidc"),
    OIDC_ISSUER_URL: z.string().optional(),
    OIDC_CLIENT_ID: z.string().optional(),
    OIDC_CLIENT_SECRET: z.string().optional(),
    OIDC_SCOPES: z.string().default("openid profile email"),
    OIDC_ADMIN_ROLE: z.string().optional(),
    OIDC_ALLOW_INSECURE: z.string().optional(),
    ADMIN_USERS: z.string().default(""),
    TRUST_PROXY: z.string().optional(),
    /** Weitere erlaubte Browser-Herkünfte, kommagetrennt (z. B. hinter Proxies, die den Origin umschreiben) */
    ALLOWED_ORIGINS: z.string().optional(),
    MAX_FILE_MB: z.coerce.number().positive().default(10),
    MAX_ATTACHMENT_MB: z.coerce.number().positive().max(500).default(25),
    /** Schutz gegen Missbrauch (pro Minute bzw. pro Stunde und Benutzer) */
    LOGIN_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(30),
    API_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(600),
    UPLOAD_MB_PER_HOUR: z.coerce.number().positive().default(500),
  })
  .superRefine((cfg, ctx) => {
    if (cfg.AUTH_MODE === "oidc") {
      if (!cfg.OIDC_ISSUER_URL) ctx.addIssue({ code: "custom", path: ["OIDC_ISSUER_URL"], message: "OIDC_ISSUER_URL fehlt (z. B. https://keycloak.example.com/realms/meinrealm)" });
      if (!cfg.OIDC_CLIENT_ID) ctx.addIssue({ code: "custom", path: ["OIDC_CLIENT_ID"], message: "OIDC_CLIENT_ID fehlt" });
    }
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Konfiguration ungültig:");
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
  }
  process.exit(1);
}

const env = parsed.data;
const baseUrl = env.APP_BASE_URL.replace(/\/+$/, "");
const secureCookies = baseUrl.startsWith("https://");

function trustProxySetting(): boolean | number | string {
  const raw = env.TRUST_PROXY?.trim();
  if (!raw) return secureCookies ? 1 : false;
  if (/^\d+$/.test(raw)) return Number(raw);
  const bool = truthy(raw);
  return bool ?? raw;
}

export const config = {
  port: env.PORT,
  baseUrl,
  appName: env.APP_NAME,
  databaseUrl: env.DATABASE_URL,
  sessionSecret: env.SESSION_SECRET,
  sessionMaxAgeMs: env.SESSION_MAX_AGE_HOURS * 60 * 60 * 1000,
  secureCookies,
  allowedOrigins: [new URL(baseUrl).origin, ...(env.ALLOWED_ORIGINS ?? "").split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean)],
  trustProxy: trustProxySetting(),
  authMode: env.AUTH_MODE,
  oidc: {
    issuerUrl: env.OIDC_ISSUER_URL ?? "",
    clientId: env.OIDC_CLIENT_ID ?? "",
    clientSecret: env.OIDC_CLIENT_SECRET || undefined,
    scopes: env.OIDC_SCOPES,
    adminRole: env.OIDC_ADMIN_ROLE?.trim() || undefined,
    allowInsecure: truthy(env.OIDC_ALLOW_INSECURE) ?? false,
  },
  adminUsers: env.ADMIN_USERS.split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean),
  maxFileBytes: Math.round(env.MAX_FILE_MB * 1024 * 1024),
  maxAttachmentBytes: Math.round(env.MAX_ATTACHMENT_MB * 1024 * 1024),
  loginRateLimitPerMin: env.LOGIN_RATE_LIMIT_PER_MIN,
  apiRateLimitPerMin: env.API_RATE_LIMIT_PER_MIN,
  uploadBytesPerHour: Math.round(env.UPLOAD_MB_PER_HOUR * 1024 * 1024),
};

export type AppConfig = typeof config;
