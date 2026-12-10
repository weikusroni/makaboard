import { describe, expect, it } from "vitest";

import { applyTimer, liveTimer, parsePaper, parseTimerAction, parseView, TIMER_SHOW_DONE_MS } from "../../server/src/session";

describe("Hintergrund", () => {
  it("nimmt nur bekannte Muster und #rrggbb-Farben", () => {
    expect(parsePaper({ pattern: "grid", color: "#E7F5FF" })).toEqual({ pattern: "grid", color: "#e7f5ff" });
    expect(parsePaper({ pattern: "plain", color: "#ffffff" })).toEqual({ pattern: "plain", color: "#ffffff" });
    expect(parsePaper({ pattern: "stripes", color: "#ffffff" })).toBeNull();
    expect(parsePaper({ pattern: "dots", color: "red" })).toBeNull();
    expect(parsePaper({ pattern: "dots", color: "url(javascript:alert(1))" })).toBeNull();
    expect(parsePaper(null)).toBeNull();
  });
});

describe("Timer", () => {
  const t0 = 1_000_000;
  const start = applyTimer(null, { action: "start", seconds: 300 }, t0, "Markus")!;

  it("läuft ab Start mit Ende in Server-Zeit", () => {
    expect(start).toEqual({ status: "running", total: 300_000, endsAt: t0 + 300_000, remaining: 300_000, by: "Markus" });
  });

  it("Pause hält die Restzeit fest, Weiter setzt das Ende neu", () => {
    const paused = applyTimer(start, { action: "pause" }, t0 + 60_000, "Anna")!;
    expect(paused.status).toBe("paused");
    expect(paused.remaining).toBe(240_000);
    expect(paused.endsAt).toBeNull();
    const resumed = applyTimer(paused, { action: "resume" }, t0 + 500_000, "Anna")!;
    expect(resumed.endsAt).toBe(t0 + 500_000 + 240_000);
  });

  it("+1 min verlängert laufende und pausierte Timer, nie unter 1 s", () => {
    expect(applyTimer(start, { action: "add", seconds: 60 }, t0 + 10_000, "M")!.endsAt).toBe(t0 + 360_000);
    expect(applyTimer(start, { action: "add", seconds: -600 }, t0, "M")!.remaining).toBe(1000);
    const paused = applyTimer(start, { action: "pause" }, t0, "M")!;
    expect(applyTimer(paused, { action: "add", seconds: 60 }, t0, "M")!.remaining).toBe(360_000);
  });

  it("Stopp beendet, Aktionen ohne Timer ändern nichts", () => {
    expect(applyTimer(start, { action: "stop" }, t0, "M")).toBeNull();
    expect(applyTimer(null, { action: "pause" }, t0, "M")).toBeNull();
    expect(applyTimer(null, { action: "add", seconds: 60 }, t0, "M")).toBeNull();
  });

  it("abgelaufene Timer verschwinden nach kurzer Zeit", () => {
    expect(liveTimer(start, t0 + 300_000 + TIMER_SHOW_DONE_MS - 1)).not.toBeNull();
    expect(liveTimer(start, t0 + 300_000 + TIMER_SHOW_DONE_MS + 1)).toBeNull();
  });

  it("prüft Eingaben", () => {
    expect(parseTimerAction({ action: "start", seconds: 90 })).toEqual({ action: "start", seconds: 90 });
    expect(parseTimerAction({ action: "start", seconds: 0 })).toBeNull();
    expect(parseTimerAction({ action: "start", seconds: 99999 })).toBeNull();
    expect(parseTimerAction({ action: "start", seconds: 1.5 })).toBeNull();
    expect(parseTimerAction({ action: "explode" })).toBeNull();
    expect(parseTimerAction({ action: "pause" })).toEqual({ action: "pause" });
  });
});

describe("Ansicht teilen", () => {
  it("nimmt nur endliche, sinnvolle Ausschnitte", () => {
    expect(parseView({ x: -100, y: 20, width: 1400, height: 800 })).toEqual({ x: -100, y: 20, width: 1400, height: 800 });
    expect(parseView({ x: 0, y: 0, width: 0, height: 800 })).toBeNull();
    expect(parseView({ x: Infinity, y: 0, width: 10, height: 10 })).toBeNull();
    expect(parseView({ x: "1", y: 0, width: 10, height: 10 })).toEqual({ x: 1, y: 0, width: 10, height: 10 });
  });
});
