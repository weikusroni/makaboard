/* Reine Logik für das Produktvideo (ohne Browser, ohne ffmpeg) – getestet in tests/unit/demovideo.test.ts.
 * Zeitachse, Untertitel (SRT), Tonmischung und Bildfolge für ffmpeg. */

export interface SceneText {
  id: string;
  /** Untertitel (und Sprechertext, wenn `speak` fehlt). Kurz halten: ein bis zwei Sätze. */
  say: string;
  /** Wie die Sprachsynthese es aussprechen soll (z. B. „Lien“ für „Lean“) – nur für die Stimme */
  speak?: string;
}

/** Ein gesprochener Abschnitt im fertigen Video (Millisekunden ab Videoanfang). */
export interface Cue {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
  /** Tondatei der Sprecherstimme (fehlt, wenn ohne Stimme aufgenommen wird) */
  audio?: string;
}

/** Ein Einzelbild der Aufnahme mit Zeitstempel in Sekunden (CDP-Screencast). */
export interface Frame {
  file: string;
  t: number;
}

export const MAX_SAY_CHARS = 160;

/** Prüft das Drehbuch: eindeutige Ids, Text vorhanden und nicht zu lang. Liefert Fehlermeldungen. */
export function validateScenes(scenes: SceneText[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const s of scenes) {
    if (!/^[a-z0-9-]+$/.test(s.id)) errors.push(`Szene „${s.id}“: Id nur aus a–z, 0–9 und Bindestrich`);
    if (seen.has(s.id)) errors.push(`Szene „${s.id}“ doppelt`);
    seen.add(s.id);
    const text = s.say.trim();
    if (!text) errors.push(`Szene „${s.id}“: Sprechertext fehlt`);
    if (text.length > MAX_SAY_CHARS) errors.push(`Szene „${s.id}“: Text zu lang (${text.length} > ${MAX_SAY_CHARS} Zeichen) – Szene teilen`);
  }
  if (scenes.length === 0) errors.push("Drehbuch ist leer");
  return errors;
}

/** Grobe Sprechdauer für Deutsch (ruhiges Tempo ~13 Zeichen/s) – nur, wenn keine Tondatei da ist. */
export function estimateSpeechMs(text: string): number {
  const chars = text.trim().length;
  const pauses = (text.match(/[.,:;!?–]/g) ?? []).length;
  return Math.round(600 + (chars / 13) * 1000 + pauses * 150);
}

/** Wie lange eine Szene mindestens stehen bleibt: Sprechdauer plus Atempause. */
export function sceneHoldMs(speechMs: number, breathMs = 500): number {
  return Math.max(1500, Math.round(speechMs + breathMs));
}

/** Zeitachse auf den Schnitt verschieben: alles vor `trimMs` fällt weg. */
export function shiftCues(cues: Cue[], trimMs: number): Cue[] {
  return cues.map((c) => ({ ...c, startMs: Math.max(0, c.startMs - trimMs), endMs: Math.max(0, c.endMs - trimMs) }));
}

const two = (n: number, w = 2) => String(n).padStart(w, "0");
export function srtTime(ms: number): string {
  const v = Math.max(0, Math.round(ms));
  return `${two(Math.floor(v / 3_600_000))}:${two(Math.floor(v / 60_000) % 60)}:${two(Math.floor(v / 1000) % 60)},${two(v % 1000, 3)}`;
}

/** Untertiteldatei (SRT) – z. B. zum Hochladen auf YouTube. */
export function buildSrt(cues: Cue[]): string {
  return cues
    .filter((c) => c.endMs > c.startMs && c.text.trim())
    .map((c, i) => `${i + 1}\n${srtTime(c.startMs)} --> ${srtTime(c.endMs)}\n${c.text.trim()}\n`)
    .join("\n");
}

/** Klangbearbeitung je Stimme: Rumpeln weg, etwas Präsenz, sanft verdichtet – klingt voller als die rohe Synthese. */
export const VOICE_FX = "highpass=f=75,equalizer=f=180:t=q:w=1:g=1.5,equalizer=f=3200:t=q:w=1.2:g=2.5,acompressor=threshold=-20dB:ratio=3:attack=5:release=150:makeup=2";

/**
 * ffmpeg-Argumente für die Tonspur: jede Stimme an ihrem Startpunkt, darunter Musik, die leiser wird,
 * solange gesprochen wird (Sidechain-Ducking), am Ende auf Sendelautstärke (−16 LUFS) gebracht.
 * `firstInput` = Index der ersten Tondatei unter den ffmpeg-Eingängen (0 ist meist das Bild).
 * Ohne Stimme und Musik: Stille in Videolänge.
 */
export function buildAudioMix(
  cues: Cue[],
  totalMs: number,
  firstInput = 1,
  music?: { file: string; volume?: number; loop?: boolean },
): { inputs: string[]; filter: string; label: string } {
  const withAudio = cues.filter((c) => c.audio);
  const total = (Math.max(0, totalMs) / 1000).toFixed(3);
  if (withAudio.length === 0 && !music) {
    return { inputs: ["-f", "lavfi", "-t", total, "-i", "anullsrc=r=48000:cl=stereo"], filter: "", label: `${firstInput}:a` };
  }
  const inputs = withAudio.flatMap((c) => ["-i", c.audio as string]);
  const parts: string[] = [];
  withAudio.forEach((c, i) => {
    const d = Math.max(0, Math.round(c.startMs));
    parts.push(`[${firstInput + i}:a]aresample=48000,aformat=channel_layouts=stereo,${VOICE_FX},adelay=${d}|${d}[v${i}]`);
  });
  const fadeOut = Math.max(0, totalMs / 1000 - 2.5).toFixed(3);
  let musicLabel = "";
  if (music) {
    const m = firstInput + withAudio.length;
    inputs.push(...(music.loop === false ? [] : ["-stream_loop", "-1"]), "-i", music.file);
    parts.push(
      `[${m}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${total},asetpts=N/SR/TB,volume=${music.volume ?? 0.3},afade=t=in:st=0:d=1.5,afade=t=out:st=${fadeOut}:d=2.5[mus]`,
    );
    musicLabel = "[mus]";
  }
  // normalize=0: Lautstärke nicht durch die Anzahl der Spuren teilen (Stimmen überlappen nicht)
  const finish = `apad,atrim=0:${total},loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[aout]`;
  if (withAudio.length === 0) {
    parts.push(`${musicLabel}${finish}`);
  } else {
    const labels = withAudio.map((_, i) => `[v${i}]`).join("");
    if (!music) {
      parts.push(`${labels}amix=inputs=${withAudio.length}:normalize=0:dropout_transition=0,${finish}`);
    } else {
      parts.push(`${labels}amix=inputs=${withAudio.length}:normalize=0:dropout_transition=0,apad,atrim=0:${total},asplit=2[voice][sc]`);
      // Musik wird unter der Stimme leiser und kommt in den Pausen wieder hoch
      parts.push(`${musicLabel}[sc]sidechaincompress=threshold=0.02:ratio=8:attack=40:release=600:makeup=1[duck]`);
      parts.push(`[voice][duck]amix=inputs=2:normalize=0:dropout_transition=0,${finish}`);
    }
  }
  return { inputs, filter: parts.join(";"), label: "[aout]" };
}

/**
 * Bildfolge für ffmpegs concat-Demuxer: jedes Bild so lange, bis das nächste kommt.
 * Bilder vor `fromS` fallen weg (das letzte davor wird Startbild), nach `toS` wird abgeschnitten.
 */
export function buildFrameList(frames: Frame[], fromS: number, toS: number): string {
  const sorted = [...frames].sort((a, b) => a.t - b.t);
  if (sorted.length === 0 || toS <= fromS) return "ffconcat version 1.0\n";
  let start = 0;
  for (let i = 0; i < sorted.length; i += 1) if (sorted[i].t <= fromS) start = i;
  const lines = ["ffconcat version 1.0"];
  let last = "";
  for (let i = start; i < sorted.length; i += 1) {
    const t0 = Math.max(fromS, sorted[i].t);
    if (t0 >= toS) break;
    const t1 = Math.min(toS, i + 1 < sorted.length ? sorted[i + 1].t : toS);
    if (t1 <= t0) continue;
    last = sorted[i].file;
    lines.push(`file '${last.replace(/'/g, "'\\''")}'`, `duration ${(t1 - t0).toFixed(4)}`);
  }
  // concat-Demuxer übernimmt die Dauer des letzten Eintrags nur, wenn er wiederholt wird
  if (last) lines.push(`file '${last.replace(/'/g, "'\\''")}'`);
  return `${lines.join("\n")}\n`;
}
