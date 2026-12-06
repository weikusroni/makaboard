/* Sprecherstimme je Szene. Reihenfolge:
 * 1. eigene Aufnahme  <out>/stimme/<id>.wav (oder .mp3/.m4a) – z. B. selbst eingesprochen
 * 2. Piper (lokale Open-Source-Sprachsynthese), wenn DEMO_VOICE_MODEL auf ein .onnx-Modell zeigt
 * 3. keine Stimme: nur Untertitel, Szenenlänge geschätzt */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { estimateSpeechMs, type SceneText } from "./plan.ts";
import type { Voice } from "./stage.mts";

export function probeMs(file: string): number {
  const out = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file], { encoding: "utf8" });
  return Math.round(parseFloat(out) * 1000);
}

function piper(text: string, file: string, model: string): void {
  const speed = process.env.DEMO_VOICE_SPEED || "1.08"; // > 1 = langsamer (length_scale)
  const cmd = process.env.DEMO_VOICE_CMD ? process.env.DEMO_VOICE_CMD.split(" ") : ["python3", "-m", "piper"];
  const res = spawnSync(cmd[0], [...cmd.slice(1), "-m", model, "--length-scale", speed, "--sentence-silence", "0.25", "-f", file], { input: text, encoding: "utf8" });
  if (res.status !== 0 || !existsSync(file)) throw new Error(`Piper fehlgeschlagen: ${res.stderr || res.error}`);
}

export function prepareVoice(scenes: SceneText[], outDir: string, opts: { enabled: boolean }): { voice: Voice; mode: string } {
  const own = path.join(outDir, "stimme");
  const cache = path.join(outDir, "tts");
  mkdirSync(cache, { recursive: true });
  // Modell: DEMO_VOICE_MODEL oder das erste .onnx in demo-video-out/stimme-modell/
  const modelDir = path.join(outDir, "stimme-modell");
  const found = existsSync(modelDir) ? readdirSync(modelDir).find((f) => f.endsWith(".onnx")) : undefined;
  const model = process.env.DEMO_VOICE_MODEL || (found ? path.join(modelDir, found) : undefined);
  const map = new Map<string, { ms: number; audio?: string }>();
  const modes = new Set<string>();
  for (const s of scenes) {
    const ownFile = ["wav", "mp3", "m4a"].map((ext) => path.join(own, `${s.id}.${ext}`)).find((f) => existsSync(f));
    if (opts.enabled && ownFile) {
      map.set(s.id, { ms: probeMs(ownFile), audio: ownFile });
      modes.add("eigene Aufnahme");
    } else if (opts.enabled && model) {
      const text = s.speak ?? s.say;
      const hash = createHash("sha1").update(`${model}|${process.env.DEMO_VOICE_SPEED || ""}|${text}`).digest("hex").slice(0, 10);
      const file = path.join(cache, `${s.id}-${hash}.wav`);
      if (!existsSync(file)) piper(text, file, model);
      map.set(s.id, { ms: probeMs(file), audio: file });
      modes.add("Piper");
    } else {
      map.set(s.id, { ms: estimateSpeechMs(s.say) });
      modes.add("ohne Stimme");
    }
  }
  return {
    mode: [...modes].join(" + "),
    voice: {
      get(id) {
        const v = map.get(id);
        if (!v) throw new Error(`Keine Stimme für Szene „${id}“`);
        return v;
      },
    },
  };
}
