/* Hintergrundmusik für das Produktvideo – selbst erzeugt (keine Lizenzfragen), ruhig und freundlich:
 * C-Dur, 84 BPM, Akkordfolge Cmaj7 – Am7 – Fmaj7 – G6. Flächen, gezupfte Arpeggios, weicher Beat.
 * Lieber eigene Musik? Datei als demo-video-out/musik.mp3 (oder .wav/.m4a) ablegen – sie hat Vorrang. */
import { writeFileSync } from "node:fs";

const SR = 48000;
const BPM = 84;
const BEAT = 60 / BPM;
const BAR = 4 * BEAT;

const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);
// Akkorde als MIDI-Noten (Grundton tief, darüber Akkordtöne)
const CHORDS = [
  { bass: 36, notes: [60, 64, 67, 71] }, // Cmaj7
  { bass: 33, notes: [57, 60, 64, 67] }, // Am7
  { bass: 29, notes: [57, 60, 64, 65] }, // Fmaj7 (A C E F)
  { bass: 31, notes: [55, 59, 62, 64] }, // G6
];

/** Kleiner deterministischer Zufall, damit jede Aufnahme gleich klingt */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function renderMusic(file: string, seconds: number): void {
  const n = Math.ceil(seconds * SR);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const rand = rng(7);
  const add = (i: number, v: number, pan = 0) => {
    if (i < 0 || i >= n) return;
    L[i] += v * Math.cos(((pan + 1) * Math.PI) / 4);
    R[i] += v * Math.sin(((pan + 1) * Math.PI) / 4);
  };

  const bars = Math.ceil(seconds / BAR) + 1;
  for (let bar = 0; bar < bars; bar += 1) {
    const chord = CHORDS[bar % CHORDS.length];
    const t0 = bar * BAR;
    const i0 = Math.floor(t0 * SR);
    // 1) Fläche: leicht verstimmte Dreiecke, langsamer Ein-/Ausklang, überlappt in den nächsten Takt
    const padLen = Math.floor((BAR + 1.2) * SR);
    chord.notes.forEach((note, k) => {
      for (const det of [-0.12, 0.12]) {
        const f = midi(note + det);
        let ph = rand();
        for (let j = 0; j < padLen; j += 1) {
          const t = j / SR;
          const env = Math.min(1, t / 0.9) * Math.min(1, (padLen / SR - t) / 1.2);
          ph += f / SR;
          const tri = 2 * Math.abs(2 * (ph % 1) - 1) - 1;
          add(i0 + j, tri * env * 0.018, k % 2 ? 0.35 : -0.35);
        }
      }
    });
    // 2) Bass: weicher Sinus auf 1 und 3
    for (const beat of [0, 2]) {
      const f = midi(chord.bass + 12);
      const len = Math.floor(BEAT * 1.8 * SR);
      const s0 = Math.floor((t0 + beat * BEAT) * SR);
      for (let j = 0; j < len; j += 1) {
        const t = j / SR;
        const env = Math.min(1, t / 0.02) * Math.exp(-t * 1.6);
        add(s0 + j, Math.sin(2 * Math.PI * f * t) * env * 0.06, 0);
      }
    }
    // 3) Arpeggio: Achtel, gezupft (Sinus + Obertöne, schnell abklingend), wechselnd links/rechts
    const pattern = [0, 1, 2, 3, 2, 1, 2, 3];
    pattern.forEach((p, step) => {
      if (bar % 8 === 7 && step > 4) return; // kleine Atempause alle acht Takte
      const note = chord.notes[p] + 12;
      const f = midi(note);
      const s0 = Math.floor((t0 + (step * BEAT) / 2) * SR);
      const len = Math.floor(0.9 * SR);
      const vel = 0.045 * (step % 2 ? 0.75 : 1) * (0.9 + rand() * 0.2);
      for (let j = 0; j < len; j += 1) {
        const t = j / SR;
        const env = Math.min(1, t / 0.004) * Math.exp(-t * 5.5);
        const v = Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(4 * Math.PI * f * t) * Math.exp(-t * 9) + 0.15 * Math.sin(6 * Math.PI * f * t) * Math.exp(-t * 14);
        add(s0 + j, v * env * vel, step % 2 ? 0.45 : -0.45);
      }
    });
    // 4) Weicher Beat ab Takt 2: Kick auf 1 und 3, Shaker auf den Achteln dazwischen
    if (bar >= 1) {
      for (const beat of [0, 2]) {
        const s0 = Math.floor((t0 + beat * BEAT) * SR);
        const len = Math.floor(0.35 * SR);
        let ph = 0;
        for (let j = 0; j < len; j += 1) {
          const t = j / SR;
          const f = 48 + 70 * Math.exp(-t * 28);
          ph += f / SR;
          add(s0 + j, Math.sin(2 * Math.PI * ph) * Math.exp(-t * 9) * 0.09, 0);
        }
      }
      for (let e = 0; e < 8; e += 1) {
        if (e % 2 === 0) continue;
        const s0 = Math.floor((t0 + (e * BEAT) / 2) * SR);
        const len = Math.floor(0.08 * SR);
        let lp = 0;
        let prev = 0;
        for (let j = 0; j < len; j += 1) {
          const t = j / SR;
          const noise = rand() * 2 - 1;
          lp += 0.5 * (noise - lp);
          const hp = noise - lp; // grob hochpassgefiltert = "tss"
          prev = hp;
          add(s0 + j, prev * Math.exp(-t * 45) * 0.03, 0.2);
        }
      }
    }
  }

  // Raum: einfache Rückkopplungs-Echos (Ping-Pong), danach sanfter Tiefpass und Pegel
  const d1 = Math.floor(BEAT * 0.75 * SR);
  for (let i = d1; i < n; i += 1) {
    L[i] += R[i - d1] * 0.22;
    R[i] += L[i - d1] * 0.22;
  }
  let lpL = 0;
  let lpR = 0;
  let peak = 0;
  for (let i = 0; i < n; i += 1) {
    lpL += 0.35 * (L[i] - lpL);
    lpR += 0.35 * (R[i] - lpR);
    L[i] = lpL;
    R[i] = lpR;
    peak = Math.max(peak, Math.abs(lpL), Math.abs(lpR));
  }
  const gain = peak > 0 ? 0.7 / peak : 1;

  // WAV 16 Bit Stereo schreiben
  const buf = Buffer.alloc(44 + n * 4);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * 4, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i += 1) {
    const l = Math.max(-1, Math.min(1, L[i] * gain));
    const r = Math.max(-1, Math.min(1, R[i] * gain));
    buf.writeInt16LE(Math.round(l * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(r * 32767), 46 + i * 4);
  }
  writeFileSync(file, buf);
}
