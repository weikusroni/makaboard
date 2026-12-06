/* Gemeinsam für Produktvideo und Screenshots: anmelden (Mock-OIDC oder AUTH_MODE=dev) und Team-Raum vorbereiten. */
import type { Browser, BrowserContext, Page } from "playwright";

export interface User {
  /** „vorname.nachname“ – wird zur E-Mail <login>@example.com */
  login: string;
  name: string;
}

export async function loginAs(
  browser: Browser,
  app: string,
  user: User,
  opts: { viewport: { width: number; height: number }; scale: number; overlay?: string },
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport: opts.viewport, deviceScaleFactor: opts.scale, locale: "de-DE", reducedMotion: "no-preference" });
  // window.__tb (Board-API) wie im Endetest freischalten – für Kamerafahrten und Platzierung
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem("makaboard-debug", "1");
    } catch {
      // eingebettete Seiten ohne localStorage
    }
  });
  if (opts.overlay) await context.addInitScript({ content: opts.overlay });
  const page = await context.newPage();
  await page.goto(`${app}/auth/login`);
  if (await page.locator('input[name="email"]').count()) {
    // AUTH_MODE=dev
    await page.fill('input[name="name"]', user.name);
    await page.fill('input[name="email"]', `${user.login}@example.com`);
    await page.click('button[type="submit"]');
  } else {
    // Mock-OIDC aus tests/mock-oidc.mjs („vorname.nachname“ → „Vorname Nachname“)
    await page.waitForSelector('input[name="login"]');
    await page.fill('input[name="login"]', user.login);
    await page.fill('input[name="password"]', "egal");
    await page.click('button[type="submit"]');
    for (let i = 0; i < 3 && !page.url().startsWith(app); i += 1) {
      await page.waitForLoadState("networkidle");
      if (page.url().startsWith(app)) break;
      const btn = page.locator('button[type="submit"]');
      if (await btn.count()) await btn.first().click();
    }
  }
  await page.waitForURL((u) => u.href.startsWith(app), { timeout: 15000 });
  await page.waitForSelector(".topbar", { timeout: 15000 });
  return { context, page };
}

/** Raum anlegen (gleichnamige eigene Räume früherer Läufe vorher löschen) und ein Mitglied als Bearbeiter hinzufügen. */
export async function setupTeamRoom(page: Page, name: string, member: string): Promise<string> {
  await page.evaluate(async (n) => {
    const rooms = (await (await fetch("/api/rooms")).json()) as { id: string; name: string; role: string; personal: boolean }[];
    for (const r of rooms) if (r.name === n && r.role === "owner" && !r.personal) await fetch(`/api/rooms/${r.id}`, { method: "DELETE" });
  }, name);
  await page.reload();
  await page.getByRole("button", { name: "Neuer Raum" }).click();
  await page.fill('input[placeholder="z. B. Instandhaltung"]', name);
  await page.getByRole("button", { name: "Anlegen", exact: true }).click();
  await page.waitForSelector("text=Deine Rolle: Besitzer");
  const roomId = page.url().split("/r/")[1];
  await page.getByRole("button", { name: "Mitglieder" }).click();
  await page.locator('input[placeholder="E-Mail oder Benutzername"]').fill(member);
  await page.selectOption('select[aria-label="Rolle"]', "editor");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await page.waitForSelector(`text=${member}`);
  await page.getByRole("button", { name: "Schließen" }).click();
  return roomId;
}
