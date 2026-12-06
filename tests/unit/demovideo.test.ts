import { describe, expect, it } from "vitest";
import { buildAudioMix, buildFrameList, buildSrt, estimateSpeechMs, MAX_SAY_CHARS, sceneHoldMs, shiftCues, srtTime, validateScenes, VOICE_FX } from "../../scripts/demo-video/plan";

describe("Produktvideo: Drehbuch", () => {
  it("findet doppelte Ids, leere und zu lange Texte, ungültige Ids", () => {
    const errors = validateScenes([
      { id: "a", say: "Hallo" },
      { id: "a", say: "Noch mal" },
      { id: "b", say: "  " },
      { id: "c", say: "x".repeat(MAX_SAY_CHARS + 1) },
      { id: "Groß", say: "Text" },
    ]);
    expect(errors.join("\n")).toMatch(/doppelt/);
    expect(errors.join("\n")).toMatch(/Sprechertext fehlt/);
    expect(errors.join("\n")).toMatch(/zu lang/);
    expect(errors.join("\n")).toMatch(/Id nur aus/);
    expect(validateScenes([])).toEqual(["Drehbuch ist leer"]);
  });
});

describe("Produktvideo: Zeitachse", () => {
  it("Sprechdauer wächst mit dem Text, Szene steht mindestens 1,5 s", () => {
    expect(estimateSpeechMs("Kurz.")).toBeLessThan(estimateSpeechMs("Ein deutlich längerer Satz, mit Komma und mehr Inhalt."));
    expect(sceneHoldMs(0)).toBe(1500);
    expect(sceneHoldMs(4000)).toBe(4500);
  });

  it("Schnitt verschiebt alle Zeitpunkte, nichts wird negativ", () => {
    const cues = shiftCues([{ id: "a", text: "A", startMs: 1000, endMs: 3000 }, { id: "b", text: "B", startMs: 500, endMs: 800 }], 900);
    expect(cues.map((c) => [c.startMs, c.endMs])).toEqual([[100, 2100], [0, 0]]);
  });

  it("SRT: Zeitformat, Nummerierung, leere Abschnitte entfallen", () => {
    expect(srtTime(3_723_045)).toBe("01:02:03,045");
    const srt = buildSrt([
      { id: "a", text: "Erster", startMs: 0, endMs: 1500 },
      { id: "x", text: "Leer", startMs: 2000, endMs: 2000 },
      { id: "b", text: "Zweiter", startMs: 2000, endMs: 4250 },
    ]);
    expect(srt).toBe("1\n00:00:00,000 --> 00:00:01,500\nErster\n\n2\n00:00:02,000 --> 00:00:04,250\nZweiter\n");
  });
});

describe("Produktvideo: ffmpeg", () => {
  it("Tonspur: jede Stimme an ihrem Startpunkt, auf Videolänge geschnitten", () => {
    const mix = buildAudioMix(
      [
        { id: "a", text: "A", startMs: 0, endMs: 1000, audio: "/t/a.wav" },
        { id: "b", text: "B", startMs: 2500, endMs: 3000 },
        { id: "c", text: "C", startMs: 4200, endMs: 5000, audio: "/t/c wav.wav" },
      ],
      6000,
    );
    expect(mix.inputs).toEqual(["-i", "/t/a.wav", "-i", "/t/c wav.wav"]);
    expect(mix.filter).toContain(`[1:a]aresample=48000,aformat=channel_layouts=stereo,${VOICE_FX},adelay=0|0[v0]`);
    expect(mix.filter).toContain(`[2:a]aresample=48000,aformat=channel_layouts=stereo,${VOICE_FX},adelay=4200|4200[v1]`);
    expect(mix.filter).toContain("amix=inputs=2:normalize=0");
    expect(mix.filter).toMatch(/atrim=0:6\.000,loudnorm=I=-16:TP=-1\.5:LRA=11,aresample=48000\[aout\]$/);
    expect(mix.filter).not.toContain("sidechaincompress");
    expect(mix.label).toBe("[aout]");
  });

  it("mit Musik: als letzter Eingang in Schleife, wird unter der Stimme leiser, blendet aus", () => {
    const mix = buildAudioMix([{ id: "a", text: "A", startMs: 500, endMs: 2000, audio: "/t/a.wav" }], 10000, 1, { file: "/t/m.wav", volume: 0.4 });
    expect(mix.inputs).toEqual(["-i", "/t/a.wav", "-stream_loop", "-1", "-i", "/t/m.wav"]);
    expect(mix.filter).toContain("[2:a]aresample=48000");
    expect(mix.filter).toContain("volume=0.4,afade=t=in:st=0:d=1.5,afade=t=out:st=7.500:d=2.5[mus]");
    expect(mix.filter).toContain("asplit=2[voice][sc]");
    expect(mix.filter).toContain("[mus][sc]sidechaincompress");
    expect(mix.filter).toContain("[voice][duck]amix=inputs=2");
  });

  it("nur Musik ohne Stimme: Musik direkt auf Sendelautstärke", () => {
    const mix = buildAudioMix([{ id: "a", text: "A", startMs: 0, endMs: 1000 }], 4000, 1, { file: "/t/m.wav" });
    expect(mix.inputs).toEqual(["-stream_loop", "-1", "-i", "/t/m.wav"]);
    expect(mix.filter).toMatch(/\[mus\]apad,atrim=0:4\.000,loudnorm/);
    expect(mix.label).toBe("[aout]");
  });

  it("ohne Stimme: stille Tonspur in Videolänge", () => {
    const mix = buildAudioMix([{ id: "a", text: "A", startMs: 0, endMs: 1000 }], 2500);
    expect(mix.inputs).toEqual(["-f", "lavfi", "-t", "2.500", "-i", "anullsrc=r=48000:cl=stereo"]);
    expect(mix.filter).toBe("");
    expect(mix.label).toBe("1:a");
  });

  it("Bildfolge: Dauer bis zum nächsten Bild, Vorlauf und Ende abgeschnitten", () => {
    const list = buildFrameList(
      [
        { file: "/f/3.jpg", t: 12.0 },
        { file: "/f/1.jpg", t: 9.0 },
        { file: "/f/2.jpg", t: 10.5 },
        { file: "/f/4.jpg", t: 15.0 },
      ],
      10,
      13,
    );
    // 1.jpg ist das Startbild (zeigt bis 10,5), 2.jpg bis 12, 3.jpg bis zum Ende 13; 4.jpg liegt danach
    expect(list).toBe(
      "ffconcat version 1.0\nfile '/f/1.jpg'\nduration 0.5000\nfile '/f/2.jpg'\nduration 1.5000\nfile '/f/3.jpg'\nduration 1.0000\nfile '/f/3.jpg'\n",
    );
    expect(buildFrameList([], 0, 1)).toBe("ffconcat version 1.0\n");
  });
});
