import type { FlowKind } from "../flow";
import { wrapToWidth } from "../textwrap";
import { BOLD, HEAD, header, INK, MUTED, type Layout } from "./builder";

/** Zeilen eines Textes bei gegebener Breite (Schriften sind beim Einfügen geladen). */
const lines = (text: string, size: number, family: number, width: number) => wrapToWidth(text, size, family, width).split("\n").length;

/**
 * Schichtenmodelle für IT-Architektur: OSI-Referenzmodell (leer und als ausgefülltes Beispiel) und ein
 * Data-Lakehouse-Referenzmodell. Aufbau: links die Schicht (Farbe, Symbol, Bedeutung, Dateneinheit,
 * Beispiele), rechts daneben Spalten für eure Systeme bzw. Domänen – Spalten lassen sich einfügen und
 * entfernen (grid.ts), alles rechts davon rückt nach. Ganz außen: Richtung des Datenflusses.
 */

/* ---------- Symbole (weiße Linien, 64×64) ---------- */

const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="128" height="128" fill="none" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS: Record<string, string> = {
  // OSI
  app: svg(
    '<rect x="7" y="11" width="50" height="40" rx="5"/><path d="M7 21h50"/><circle cx="13.5" cy="16" r="1.2" fill="#fff"/><circle cx="18.5" cy="16" r="1.2" fill="#fff"/><circle cx="23.5" cy="16" r="1.2" fill="#fff"/><path d="M15 30h14M15 37h18M15 44h10"/><rect x="38" y="28" width="12" height="16" rx="2"/>',
  ),
  presentation: svg(
    '<rect x="21" y="31" width="22" height="19" rx="3"/><path d="M25 31v-6a7 7 0 0 1 14 0v6"/><path d="M32 39v4"/><path d="M13 18c-3 0-4 2-4 5v5c0 2-1 3-3 3c2 0 3 1 3 3v5c0 3 1 5 4 5"/><path d="M51 18c3 0 4 2 4 5v5c0 2 1 3 3 3c-2 0-3 1-3 3v5c0 3-1 5-4 5"/>',
  ),
  session: svg(
    '<rect x="5" y="34" width="15" height="17" rx="2.5"/><rect x="44" y="34" width="15" height="17" rx="2.5"/><path d="M12.5 34c3-15 36-15 39 0" stroke-dasharray="4 5"/><path d="M20 43h24"/><path d="M27 16l5-5 5 5M32 11v12"/>',
  ),
  transport: svg(
    '<rect x="6" y="18" width="14" height="14" rx="2"/><rect x="25" y="18" width="14" height="14" rx="2"/><rect x="44" y="18" width="14" height="14" rx="2"/><path d="M10 25h6M29 25h6M48 25h6" stroke-width="2.4"/><path d="M8 44h46"/><path d="M47 38l7 6-7 6"/>',
  ),
  network: svg(
    '<circle cx="32" cy="32" r="8"/><circle cx="10" cy="13" r="4.5"/><circle cx="54" cy="13" r="4.5"/><circle cx="10" cy="51" r="4.5"/><circle cx="54" cy="51" r="4.5"/><path d="M13.5 16l12 10M50.5 16l-12 10M13.5 48l12-10M50.5 48l-12-10"/><path d="M28 32h8M32 28v8" stroke-width="2.4"/>',
  ),
  datalink: svg(
    '<rect x="7" y="35" width="50" height="16" rx="3"/><path d="M14 43h4M23 43h4M32 43h4M41 43h4" stroke-width="2.8"/><rect x="10" y="9" width="17" height="12" rx="2"/><rect x="37" y="9" width="17" height="12" rx="2"/><path d="M18.5 21v14M45.5 21v14"/>',
  ),
  physical: svg('<path d="M5 22h8v-9h9v9h9v-9h9v9h9v-9h9"/><path d="M5 44h24"/><rect x="29" y="37" width="15" height="14" rx="2"/><path d="M44 41h7M44 47h7"/>'),
  // Lakehouse
  use: svg('<rect x="7" y="9" width="50" height="38" rx="4"/><path d="M16 39v-9M25 39V22M34 39v-6M43 39V17"/><path d="M22 57h20M32 47v10"/>'),
  serve: svg('<rect x="7" y="12" width="25" height="40" rx="3"/><path d="M13 22h13M13 30h13M13 38h9"/><path d="M37 22h17M48 16l6 6-6 6"/><path d="M37 42h17M48 36l6 6-6 6"/>'),
  gold: svg('<circle cx="32" cy="40" r="15"/><path d="M23 7l9 17 9-17"/><path d="M32 32.5l2.5 5 5.5.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.5-.8z" stroke-width="2.4"/>'),
  silver: svg('<path d="M7 11h50L38 33v15l-12 7V33z"/><path d="M50 44l4 4M54 44l-4 4" stroke-width="2.4"/>'),
  bronze: svg('<ellipse cx="32" cy="13" rx="20" ry="6"/><path d="M12 13v37c0 3.3 9 6 20 6s20-2.7 20-6V13"/><path d="M12 25.5c0 3.3 9 6 20 6s20-2.7 20-6M12 38c0 3.3 9 6 20 6s20-2.7 20-6"/>'),
  ingest: svg('<path d="M20 6v20M14 20l6 6 6-6"/><path d="M44 6v20M38 20l6 6 6-6"/><path d="M6 36h14l4 8h16l4-8h14v18H6z"/>'),
  sources: svg('<path d="M6 55V31l12 8v-8l12 8v-8l12 8V13h9v42z"/><path d="M14 47h4M26 47h4M38 47h4"/>'),
};

/* ---------- Schichtenmodell (gemeinsamer Aufbau) ---------- */

interface LayerDef {
  no: number;
  name: string;
  en?: string;
  desc: string;
  unit: string;
  unitLabel: string;
  examples: string;
  color: string;
  icon: keyof typeof ICONS;
}

interface Span {
  from: number;
  to: number;
  title: string;
  hint: string;
}

interface Strip {
  dir: "down" | "up";
  title: string;
  text: string;
}

interface Card {
  col: number;
  layer: number;
  kind: FlowKind | "postit";
  text: string;
  /** Lage in der Zelle: Mitte (Standard), links oder rechts */
  slot?: "center" | "left" | "right";
  fill?: string;
  id?: string;
}

interface LayeredConfig {
  name: string;
  title: string;
  fields: [string, number, string][];
  intro: string;
  colLabel: string;
  colHint: string;
  columns: string[];
  colPlaceholder: string;
  layers: LayerDef[];
  right: { title: string; spans: Span[] };
  left: Strip;
  outer: Strip | { blocks: [string, string][]; title: string };
  footer: [string, string][];
  footnote: string;
  cards?: Card[];
  /** Verbindungen zwischen Karten (über ihre id) */
  flow?: [string, string][];
}

const WHITE = "#ffffff";

const mix = (hex: string, to: string, t: number) => {
  const a = hex.replace("#", "");
  const b = to.replace("#", "");
  const ch = (i: number) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t);
  return `#${[0, 2, 4].map((i) => ch(i).toString(16).padStart(2, "0")).join("")}`;
};

function layered(cfg: LayeredConfig): Layout {
  const PAD = 20;
  const LS = 104; // Streifen links (Datenfluss)
  const IW = 740; // Schicht: Symbol, Name, Bedeutung
  const CW = 380; // je System / Domäne
  const TW = 220; // Zuordnung rechts (TCP/IP bzw. Medallion)
  const RS = "blocks" in cfg.outer ? 230 : 104; // Streifen rechts
  const GAP = 12;
  const N = cfg.columns.length;
  const W = PAD + LS + GAP + IW + N * CW + TW + GAP + RS + PAD;
  const HH = 110;
  const NOTE = 100;
  const COLH = 66;
  const BAND = 196;
  const BG = 8; // Abstand zwischen Schichten
  const BANDS = cfg.layers.length * BAND + (cfg.layers.length - 1) * BG;
  const FOOT = 176;
  const H = HH + NOTE + COLH + BANDS + 16 + FOOT + PAD;
  return {
    name: cfg.name,
    width: W,
    height: H,
    grid: { cols: true },
    build: (b, x, y) => {
      header(b, x, y, cfg.title, cfg.fields, HH, W);
      let yy = y + HH;
      b.field(x, yy, W, NOTE, { bg: HEAD });
      b.text(x + 22, yy + 14, cfg.intro, { size: 15, color: MUTED, wrap: W - 44 });
      yy += NOTE;

      const lx = x + PAD;
      const ix = lx + LS + GAP;
      const gx = ix + IW;
      const tx = gx + N * CW;
      const rx = tx + TW + GAP;

      // Spaltenköpfe
      b.field(ix, yy + 8, IW, COLH - 8, { bg: HEAD, stroke: "transparent" });
      b.text(ix + 22, yy + 14, cfg.colLabel, { size: 18, bold: true });
      b.text(ix + 22, yy + 40, cfg.colHint, { size: 13, color: MUTED });
      cfg.columns.forEach((name, i) => {
        const cx = gx + i * CW;
        b.field(cx, yy + 8, CW, COLH - 8, { bg: "#f8f7f2", stroke: "#dedad0", data: { g: "col" } });
        b.text(cx + 16, yy + 22, name, { size: 19, bold: true, locked: false, wrap: CW - 32, data: { ph: cfg.colPlaceholder } });
      });
      b.field(tx, yy + 8, TW, COLH - 8, { bg: HEAD, stroke: "transparent" });
      b.text(tx + 16, yy + 24, cfg.right.title, { size: 16, bold: true });
      yy += COLH;

      // Schichten
      const top = yy;
      const bandY = new Map<number, number>();
      cfg.layers.forEach((L, j) => {
        const by = top + j * (BAND + BG);
        bandY.set(L.no, by);
        const tint = mix(L.color, WHITE, 0.9);
        b.field(ix, by, IW, BAND, { bg: L.color, stroke: "transparent" });
        b.field(ix + 22, by + 28, 140, 140, { bg: mix(L.color, "#000000", 0.2), stroke: "transparent", round: true });
        b.image(ix + 42, by + 48, 100, 100, `mb-icon-${L.icon}-v1`, ICONS[L.icon]!);
        const tx0 = ix + 186;
        const tw = IW - 206;
        b.text(tx0, by + 16, `${L.no}  ${L.name}`, { size: 27, bold: true, color: WHITE });
        if (L.en) b.text(tx0, by + 55, L.en, { size: 15, color: mix(L.color, WHITE, 0.82) });
        b.text(tx0, by + (L.en ? 80 : 62), L.desc, { size: 16, color: WHITE, wrap: tw });
        b.text(tx0, by + BAND - 54, `${L.unitLabel}: ${L.unit}`, { size: 14, bold: true, color: mix(L.color, WHITE, 0.82) });
        b.text(tx0, by + BAND - 31, `z. B. ${L.examples}`, { size: 14, color: WHITE, wrap: tw });
        // je System eine Zelle (so rücken Spalten beim Einfügen sauber nach)
        for (let i = 0; i < N; i++) b.field(gx + i * CW, by, CW, BAND, { bg: tint, stroke: mix(L.color, WHITE, 0.72) });
      });
      const bottom = top + BANDS;

      // Zuordnung rechts (z. B. TCP/IP-Modell)
      for (const s of cfg.right.spans) {
        const y0 = bandY.get(s.from)!;
        const y1 = bandY.get(s.to)! + BAND;
        b.field(tx + 8, y0, TW - 8, y1 - y0, { bg: "#f1f3f5", stroke: "#ced4da", round: true });
        // Titel und Hinweis als Block senkrecht mittig – Zeilen vorher zählen, damit nichts übereinander liegt
        const th = lines(s.title, 18, BOLD, TW - 44) * 18 * 1.25;
        const hh = lines(s.hint, 13, 6, TW - 44) * 13 * 1.25;
        const ty = y0 + (y1 - y0 - th - 6 - hh) / 2;
        b.text(tx + 26, ty, s.title, { size: 18, bold: true, wrap: TW - 44 });
        b.text(tx + 26, ty + th + 6, s.hint, { size: 13, color: MUTED, wrap: TW - 44 });
      }

      // Datenfluss links (und rechts)
      const strip = (sx: number, s: Strip) => {
        b.field(sx, top, LS, BANDS, { bg: "#f8f9fa", stroke: "#dee2e6", round: true });
        const ax = sx + 30;
        const down = s.dir === "down";
        b.arrow(ax, down ? top + 24 : bottom - 24, [[0, 0], [0, down ? BANDS - 48 : -(BANDS - 48)]], { color: "#495057", width: 4, head: "triangle" });
        b.vtext(sx + 72, top + BANDS / 2, `${s.title}  ·  ${s.text}`, { size: 17, bold: true, color: INK });
      };
      strip(lx, cfg.left);
      if ("blocks" in cfg.outer) {
        const blocks = cfg.outer.blocks;
        b.field(rx, top, RS, BANDS, { bg: "#f8f9fa", stroke: "#dee2e6", round: true });
        b.text(rx + 16, top + 14, cfg.outer.title, { size: 16, bold: true, wrap: RS - 32 });
        const bh = (BANDS - 60 - (blocks.length - 1) * 10) / blocks.length;
        blocks.forEach(([t, h], i) => {
          const by = top + 50 + i * (bh + 10);
          b.field(rx + 10, by, RS - 20, bh, { bg: WHITE, stroke: "#ced4da", round: true });
          b.text(rx + 24, by + 14, t, { size: 15, bold: true, wrap: RS - 48 });
          b.text(rx + 24, by + 58, h, { size: 13, color: MUTED, wrap: RS - 48 });
        });
      } else strip(rx, cfg.outer);

      // So nutzt ihr das Modell
      const fy = bottom + 16;
      b.field(x, fy, W, FOOT, { bg: HEAD });
      const colW = (W - 44 - 2 * 24) / 3;
      cfg.footer.forEach(([t, h], i) => {
        const fx = x + 22 + i * (colW + 24);
        b.text(fx, fy + 16, t, { size: 17, bold: true });
        b.text(fx, fy + 44, h, { size: 14, color: MUTED, wrap: colW });
      });
      b.text(x + 22, fy + FOOT - 30, cfg.footnote, { size: 13, color: MUTED, wrap: W - 44 });

      // Beispiel-Karten (Flussdiagramm-Formen) und der Weg der Daten
      const ids = new Map<string, string>();
      for (const c of cfg.cards ?? []) {
        const by = bandY.get(c.layer)!;
        const cx = gx + c.col * CW;
        const person = c.kind === "person";
        // Person links/rechts neben einer Karte: 18 + 148 + 16 Abstand + 180 + 18 = CW
        const w = person ? 148 : c.slot && c.slot !== "center" ? 180 : 300;
        const h = person ? 150 : c.kind === "database" ? 96 : 70;
        const px = c.slot === "left" ? cx + 18 : c.slot === "right" ? cx + CW - 18 - w : cx + (CW - w) / 2;
        const py = by + (BAND - h) / 2;
        // Karten in Nunito wie die Vorlage – sauberer als Handschrift, bleiben ganz normal bearbeitbar
        const id = c.kind === "postit" ? b.postit(px, py, w, h, "#fff27a", c.text, 18) : b.flow(c.kind, px, py, c.text, { w, h, fill: c.fill, font: 6, size: person ? 15 : 16 });
        if (c.id) ids.set(c.id, id);
      }
      for (const [from, to] of cfg.flow ?? []) {
        const a = ids.get(from);
        const z = ids.get(to);
        if (a && z) b.link(a, z, "curve", true);
      }
      return [];
    },
  };
}

/* ---------- OSI ---------- */

const OSI_LAYERS: LayerDef[] = [
  {
    no: 7,
    name: "Anwendungsschicht",
    en: "Application Layer",
    desc: "Schnittstelle zu den Anwendungen: Dienste wie Web, E-Mail, Dateien, Namensauflösung.",
    unitLabel: "Dateneinheit",
    unit: "Daten",
    examples: "HTTP(S), DNS, SMTP, FTP, SSH, MQTT",
    color: "#5a2d8c",
    icon: "app",
  },
  {
    no: 6,
    name: "Darstellungsschicht",
    en: "Presentation Layer",
    desc: "Bringt Daten in ein gemeinsames Format: Zeichensatz, Kodierung, Kompression, Verschlüsselung.",
    unitLabel: "Dateneinheit",
    unit: "Daten",
    examples: "TLS, UTF-8, JSON/XML, JPEG, ASN.1",
    color: "#7c3aa8",
    icon: "presentation",
  },
  {
    no: 5,
    name: "Sitzungsschicht",
    en: "Session Layer",
    desc: "Baut die Sitzung zwischen zwei Prozessen auf, steuert sie und setzt nach Abbrüchen wieder auf.",
    unitLabel: "Dateneinheit",
    unit: "Daten",
    examples: "RPC, NetBIOS, Sitzungs-Token, SMB-Sitzung",
    color: "#b4305e",
    icon: "session",
  },
  {
    no: 4,
    name: "Transportschicht",
    en: "Transport Layer",
    desc: "Ende-zu-Ende zwischen Programmen (Ports): zerlegt in Segmente, sichert oder beschleunigt die Übertragung.",
    unitLabel: "Dateneinheit",
    unit: "Segment (TCP) / Datagramm (UDP)",
    examples: "TCP, UDP, QUIC – Ports 443, 5432",
    color: "#8a5d12",
    icon: "transport",
  },
  {
    no: 3,
    name: "Vermittlungsschicht",
    en: "Network Layer",
    desc: "Logische Adressen (IP) und Wegewahl zwischen Netzen – Pakete finden ihr Ziel über Router.",
    unitLabel: "Dateneinheit",
    unit: "Paket",
    examples: "IPv4, IPv6, ICMP, IPsec · Router, Firewall",
    color: "#0d7268",
    icon: "network",
  },
  {
    no: 2,
    name: "Sicherungsschicht",
    en: "Data Link Layer",
    desc: "Rahmen im lokalen Netz: physische Adressen (MAC), Fehlererkennung, Zugriff aufs Medium, VLANs.",
    unitLabel: "Dateneinheit",
    unit: "Rahmen (Frame)",
    examples: "Ethernet, WLAN, VLAN, ARP · Switch, Bridge",
    color: "#1c5a94",
    icon: "datalink",
  },
  {
    no: 1,
    name: "Bitübertragungsschicht",
    en: "Physical Layer",
    desc: "Überträgt Bits als Signale: Kabel, Glasfaser, Funk, Stecker, Spannungen und Takt.",
    unitLabel: "Dateneinheit",
    unit: "Bits / Signale",
    examples: "Kupfer (Cat 6), Glasfaser, Funk · Hub, Repeater",
    color: "#2468a8",
    icon: "physical",
  },
];

/** OSI-Referenzmodell – leer oder als Beispiel (Web-App mit Datenbank, mit Flussdiagramm-Formen). */
export function osi(example: boolean): Layout {
  const cards: Card[] = example
    ? [
        // Client: Mensch und Browser, dann die Schichten hinunter
        { col: 0, layer: 7, kind: "person", text: "Sachbearbeitung", slot: "left", fill: "#fff4e6", id: "user" },
        { col: 0, layer: 7, kind: "process", text: "Browser: Web-App", slot: "right", id: "c7" },
        { col: 0, layer: 6, kind: "document", text: "JSON · TLS-verschlüsselt", id: "c6" },
        { col: 0, layer: 5, kind: "process", text: "Login-Sitzung (Token)", id: "c5" },
        { col: 0, layer: 4, kind: "process", text: "TCP · Port 443 (HTTPS)", id: "c4" },
        { col: 0, layer: 3, kind: "process", text: "IP 10.20.1.15", id: "c3" },
        { col: 0, layer: 2, kind: "process", text: "WLAN · MAC-Adresse", id: "c2" },
        { col: 0, layer: 1, kind: "process", text: "Funk 5 GHz", id: "c1" },
        // Netzwerk: hinauf bis zur Vermittlung (Router/Firewall)
        { col: 1, layer: 1, kind: "predefined", text: "Glasfaser / Kupfer", id: "n1", fill: "#f1f3f5" },
        { col: 1, layer: 2, kind: "predefined", text: "Switch · VLAN 20", id: "n2", fill: "#f1f3f5" },
        { col: 1, layer: 3, kind: "predefined", text: "Router / Firewall", id: "n3", fill: "#f1f3f5" },
        { col: 1, layer: 4, kind: "decision", text: "Regel: 443 erlaubt?", fill: "#fff9db" },
        // Server: wieder hinauf bis zur Anwendung
        { col: 2, layer: 3, kind: "process", text: "IP 10.30.5.20", id: "s3" },
        { col: 2, layer: 4, kind: "process", text: "TCP 443 annehmen", id: "s4" },
        { col: 2, layer: 5, kind: "process", text: "Sitzung prüfen", id: "s5" },
        { col: 2, layer: 6, kind: "process", text: "TLS entschlüsseln · JSON lesen", id: "s6" },
        { col: 2, layer: 7, kind: "process", text: "Web-Server / API", id: "s7" },
        { col: 2, layer: 2, kind: "process", text: "Ethernet (VM-Netz)" },
        { col: 2, layer: 1, kind: "predefined", text: "Rechenzentrum: Glasfaser", fill: "#f1f3f5" },
        // Datenbank
        { col: 3, layer: 7, kind: "database", text: "PostgreSQL-Datenbank", id: "db", fill: "#fff3bf" },
        { col: 3, layer: 4, kind: "process", text: "TCP · Port 5432" },
        { col: 3, layer: 3, kind: "process", text: "IP 10.30.5.30" },
      ]
    : [];
  const flow: [string, string][] = example
    ? [
        ["user", "c7"],
        ["c7", "c6"],
        ["c6", "c5"],
        ["c5", "c4"],
        ["c4", "c3"],
        ["c3", "c2"],
        ["c2", "c1"],
        ["c1", "n1"],
        ["n1", "n2"],
        ["n2", "n3"],
        ["n3", "s3"],
        ["s3", "s4"],
        ["s4", "s5"],
        ["s5", "s6"],
        ["s6", "s7"],
        ["s7", "db"],
      ]
    : [];
  return layered({
    name: example ? "OSI-Beispiel" : "OSI-Referenzmodell",
    title: example ? "OSI-Beispiel: Web-App" : "OSI-Referenzmodell",
    fields: [
      ["System / Projekt", 820, example ? "Bestell-App (Beispiel)" : "System eintragen"],
      ["Team", 420, "Namen"],
      ["Datum", 300, "TT.MM.JJJJ"],
      ["Stand", 200, "Version"],
    ],
    intro: example
      ? "Beispiel: Eine Sachbearbeiterin öffnet die Web-App. Beim Sender laufen die Daten die Schichten hinunter (jede packt ihren Kopf dazu), über Funk, Kabel und Router zum Server und dort wieder hinauf bis zur Anwendung, die die Datenbank fragt. Karten sind normale Flussdiagramm-Formen: verschieben, umbenennen, eigene dazulegen. Spalten einfügen/entfernen: Rahmen anklicken (Name oben links), dann + / −."
      : "Sieben Schichten vom Kabel (1) bis zur Anwendung (7). Je Spalte ein System (z. B. Client, Netzwerk, Server, Datenbank): Komponenten, Protokolle und Geräte als Karten in die passende Schicht legen und den Weg der Daten mit Pfeilen zeigen. Spalten einfügen/entfernen: Rahmen anklicken (Name oben links), dann + / − – alles rechts davon rückt nach.",
    colLabel: "Schicht",
    colHint: "Aufgabe · Dateneinheit · Beispiele",
    columns: example ? ["Nutzer & Browser", "Netzwerk", "Web-Server / API", "Datenbank"] : ["System 1", "System 2", "System 3", "System 4"],
    colPlaceholder: "System",
    layers: OSI_LAYERS,
    right: {
      title: "TCP/IP-Modell",
      spans: [
        { from: 7, to: 5, title: "Anwendung", hint: "HTTP, DNS, TLS, MQTT …" },
        { from: 4, to: 4, title: "Transport", hint: "TCP, UDP" },
        { from: 3, to: 3, title: "Internet", hint: "IP, ICMP" },
        { from: 2, to: 1, title: "Netzzugang", hint: "Ethernet, WLAN" },
      ],
    },
    left: { dir: "down", title: "SENDEN", text: "Kapselung: jede Schicht packt ihren Kopf dazu" },
    outer: { dir: "up", title: "EMPFANGEN", text: "Entkapselung: jede Schicht nimmt ihren Kopf wieder ab" },
    footer: [
      ["Systeme einordnen", "Je Spalte ein System. Komponenten, Protokolle und Geräte als Karten in ihre Schicht legen – Server, Switch, Firewall, App, Datenbank."],
      ["Mit Flussdiagramm-Formen", "Mensch, Datenbank, Prozess, Dokument aus dem Formen-Menü nutzen und verbinden: beim Sender nach unten, über das Medium, beim Empfänger nach oben."],
      ["Fehler von unten suchen", "Kabel/Funk (1) → Switch/VLAN (2) → IP/Route (3) → Port/Firewall (4) → Sitzung (5) → Format/Zertifikat (6) → Anwendung (7)."],
    ],
    footnote: "Merkhilfe von 1 nach 7: „Please Do Not Throw Salami Pizza Away“ (Physical, Data Link, Network, Transport, Session, Presentation, Application). Grundlage: ISO/IEC 7498-1. Im Alltag zählt meist das TCP/IP-Modell rechts.",
    cards,
    flow,
  });
}

/* ---------- Data Lakehouse ---------- */

const LAKE_LAYERS: LayerDef[] = [
  {
    no: 7,
    name: "Nutzung",
    en: "Consumption",
    desc: "Wer nutzt die Daten wofür: Berichte, Self-Service-Analysen, Data Science, KI-Anwendungen.",
    unitLabel: "Ergebnis",
    unit: "Entscheidungen, Prognosen, Antworten",
    examples: "Power BI, Excel, Notebooks, ML-Modelle, KI-Assistent",
    color: "#5a2d8c",
    icon: "use",
  },
  {
    no: 6,
    name: "Bereitstellung",
    en: "Serving / Semantik",
    desc: "Ein Zugang für alle: SQL-Endpunkt, semantisches Modell mit festen Kennzahlen, APIs, Feature Store.",
    unitLabel: "Liefert",
    unit: "Datenprodukte mit Vertrag",
    examples: "SQL-Endpunkt, Semantikmodell, REST-API",
    color: "#1c5a94",
    icon: "serve",
  },
  {
    no: 5,
    name: "Gold – geschäftsfertig",
    en: "Gold",
    desc: "Kennzahlen und Modelle für einen Zweck: Fakten und Dimensionen, Aggregate, fertig berechnet.",
    unitLabel: "Form",
    unit: "Sternschema, Aggregate",
    examples: "OEE je Linie, Umsatz je Kunde, Liefertreue",
    color: "#8a6200",
    icon: "gold",
  },
  {
    no: 4,
    name: "Silber – bereinigt",
    en: "Silver",
    desc: "Geprüft, vereinheitlicht und verknüpft: Dubletten raus, Stammdaten abgeglichen, Qualitätsregeln.",
    unitLabel: "Form",
    unit: "bereinigte Tabellen je Geschäftsobjekt",
    examples: "Auftrag, Material, Maschine, Kunde",
    color: "#4f5b66",
    icon: "silver",
  },
  {
    no: 3,
    name: "Bronze – Rohdaten",
    en: "Bronze",
    desc: "Unverändert gespeichert und historisiert (nur anhängen) – Grundlage, um jederzeit neu zu rechnen.",
    unitLabel: "Form",
    unit: "Rohtabellen je Quelle",
    examples: "JSON, CSV, Parquet · Delta Lake / Iceberg",
    color: "#8a4b1c",
    icon: "bronze",
  },
  {
    no: 2,
    name: "Erfassung",
    en: "Ingestion",
    desc: "Daten hereinholen: im Batch (ETL/ELT), als Strom (Streaming) oder nur die Änderungen (CDC).",
    unitLabel: "Takt",
    unit: "nächtlich, stündlich, in Echtzeit",
    examples: "Nachtlauf, Kafka / Event Hub, CDC, SFTP, API",
    color: "#0d7268",
    icon: "ingest",
  },
  {
    no: 1,
    name: "Quellen",
    en: "Sources",
    desc: "Operative Systeme, Maschinen und Dateien, in denen die Daten entstehen.",
    unitLabel: "Art",
    unit: "Datenbanken, Ereignisse, Dateien",
    examples: "ERP, MES, CRM, Sensoren / IoT, Excel",
    color: "#3d4349",
    icon: "sources",
  },
];

/** Data Lakehouse als Schichtenmodell – mit Beispielen je Domäne (Spalten einfügen/entfernen). */
export function lakehouse(): Layout {
  const domain = (col: number, items: [number, FlowKind | "postit", string, string?][], person?: string): { cards: Card[]; flow: [string, string][] } => {
    const cards: Card[] = [];
    const flow: [string, string][] = [];
    let prev: string | null = null;
    for (const [layer, kind, text, fill] of items) {
      const id = `d${col}-${layer}`;
      cards.push({ col, layer, kind, text, id, fill, slot: layer === 7 && person ? "left" : "center" });
      if (prev) flow.push([prev, id]);
      prev = id;
    }
    if (person) {
      cards.push({ col, layer: 7, kind: "person", text: person, slot: "right", id: `p${col}`, fill: "#fff4e6" });
      flow.push([`d${col}-7`, `p${col}`]);
    }
    return { cards, flow };
  };
  const parts = [
    domain(
      0,
      [
        [1, "database", "MES", "#fff3bf"],
        [2, "process", "Streaming (Kafka)"],
        [3, "document", "roh_maschinendaten", "#f8f0e8"],
        [4, "process", "Maschinenzustand bereinigt"],
        [5, "process", "OEE je Linie und Schicht", "#fff9db"],
        [6, "predefined", "Semantikmodell Produktion", "#e7f5ff"],
        [7, "process", "Shopfloor-Dashboard"],
      ],
      "Schichtleitung",
    ),
    domain(
      1,
      [
        [1, "database", "Prüfdaten (CAQ)", "#fff3bf"],
        [2, "process", "Nachtlauf (ELT)"],
        [3, "document", "roh_prüfmerkmale", "#f8f0e8"],
        [4, "process", "Prüfergebnis je Teil"],
        [5, "process", "Ausschussquote, Fehlerbilder", "#fff9db"],
        [6, "predefined", "Feature Store", "#e7f5ff"],
        [7, "process", "Ausschussprognose (ML)"],
      ],
      "Qualität",
    ),
    domain(
      2,
      [
        [1, "database", "ERP / CRM", "#fff3bf"],
        [2, "process", "Änderungsdaten (CDC)"],
        [3, "document", "roh_aufträge", "#f8f0e8"],
        [4, "process", "Kunde, Auftrag (bereinigt)"],
        [5, "process", "Umsatz je Kunde, Liefertreue", "#fff9db"],
        [6, "predefined", "SQL-Endpunkt / API", "#e7f5ff"],
        [7, "process", "Power-BI-Bericht"],
      ],
      "Vertrieb",
    ),
  ];
  return layered({
    name: "Data Lakehouse",
    title: "Data Lakehouse",
    fields: [
      ["Vorhaben", 820, "Datenplattform (Beispiel)"],
      ["Team", 420, "Namen"],
      ["Datum", 300, "TT.MM.JJJJ"],
      ["Stand", 200, "Version"],
    ],
    intro:
      "Referenzmodell in Schichten wie beim OSI-Modell: unten die Quellen, oben die Nutzung. Dazwischen die Medallion-Architektur – Bronze (roh), Silber (bereinigt), Gold (geschäftsfertig) – auf einem Objektspeicher mit offenem Tabellenformat. Je Spalte eine Domäne bzw. ein Datenprodukt; die Karten sind Beispiele zum Anpassen. Spalten einfügen/entfernen: Rahmen anklicken (Name oben links), dann + / −.",
    colLabel: "Schicht",
    colHint: "Aufgabe · Form der Daten · Beispiele",
    columns: ["Produktion", "Qualität", "Vertrieb", "Einkauf"],
    colPlaceholder: "Domäne",
    layers: LAKE_LAYERS,
    right: {
      title: "Bereich",
      spans: [
        { from: 7, to: 6, title: "Nutzen & bereitstellen", hint: "Ein Zugang, feste Kennzahlen" },
        { from: 5, to: 3, title: "Medallion-Architektur", hint: "Objektspeicher + offenes Tabellenformat (Delta Lake, Apache Iceberg): ACID, Zeitreise, Schema" },
        { from: 2, to: 1, title: "Integration", hint: "Batch, Streaming, CDC" },
      ],
    },
    left: { dir: "up", title: "DATENFLUSS", text: "von der Quelle zur Nutzung – Schicht für Schicht veredelt" },
    outer: {
      title: "Quer über alle Schichten",
      blocks: [
        ["Katalog & Herkunft", "Datenkatalog, Lineage: woher kommt jede Zahl?"],
        ["Zugriff & Datenschutz", "Rollen, Freigaben, Maskierung, Verschlüsselung"],
        ["Datenqualität", "Regeln, Prüfungen, Warnungen bei Abweichungen"],
        ["Betrieb", "Orchestrierung, Überwachung, Kosten, CI/CD"],
      ],
    },
    footer: [
      ["Domänen einordnen", "Je Spalte eine Domäne oder ein Datenprodukt. Quellen unten anlegen und den Weg nach oben verbinden – jede Stufe macht die Daten verlässlicher."],
      ["Medallion statt Datenfriedhof", "Bronze bleibt unverändert (neu rechnen jederzeit möglich), Silber ist die gemeinsame Wahrheit, Gold ist für genau einen Zweck gebaut."],
      ["Mit Flussdiagramm-Formen", "Datenbank für Quellen, Dokument für Rohdaten, Prozess für Schritte, Mensch für Nutzer. Fehlt eine Domäne: Spalte einfügen."],
    ],
    footnote:
      "Angelehnt an gängige Lakehouse-Referenzarchitekturen (Quellen, Erfassung, Speicher, Verarbeitung, Bereitstellung, Nutzung; Governance quer dazu) und die Medallion-Architektur. Werkzeuge sind Beispiele, keine Empfehlung.",
    cards: parts.flatMap((p) => p.cards),
    flow: parts.flatMap((p) => p.flow),
  });
}

