#!/usr/bin/env python3
"""
Erzeugt die Schriftschnitte fett / kursiv / unterstrichen für MakaBoard.

Excalidraw zeichnet Text mit einer Schrift pro Textelement (ohne Fett/Kursiv/Unterstrichen). MakaBoard
meldet deshalb eigene Schriften an, die so aussehen wie die Varianten von Nunito („Standard“) und
Arimo/Liberation Sans („Klar“). Für unterstrichene Schnitte bekommt jedes Zeichen einen Unterstrich
über seine volle Breite – so ist die Linie durchgehend, auch auf der Zeichenfläche und im Export.

Excalidraw kennt die Maße dieser Schriften nicht und setzt sie mit Ersatzwerten; die Glyphen werden
daher um die Differenz verschoben, damit sie genau auf derselben Grundlinie stehen wie die Originalschrift.

Aufruf (einmalig, Ergebnis liegt im Repository):  python3 scripts/make-font-variants.py
Braucht: pip install fonttools  sowie npm install (Quelle: @fontsource/nunito und @fontsource/arimo)
Lizenz der Schriften: SIL Open Font License 1.1 (client/src/fonts/OFL.txt)
"""
import os

from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "client", "src", "fonts")

# Ersatzmaße, mit denen Excalidraw unbekannte Schriften setzt (Virgil): Oberlänge/Unterlänge je em
FALLBACK_ASCENT, FALLBACK_DESCENT = 0.886, 0.374

FAMILIES = {
    # Name: (Quelle, Excalidraw-Maße der Originalschrift als (ascender, descender) je em)
    "nunito": ("node_modules/@fontsource/nunito/files/nunito-latin-{w}-{s}.woff", (1011 / 1000, 353 / 1000)),
    "arimo": ("node_modules/@fontsource/arimo/files/arimo-latin-{w}-{s}.woff", (1854 / 2048, 434 / 2048)),
}
STYLES = {
    "b": ("700", "normal", False),
    "i": ("400", "italic", False),
    "bi": ("700", "italic", False),
    "u": ("400", "normal", True),
    "bu": ("700", "normal", True),
    "iu": ("400", "italic", True),
    "biu": ("700", "italic", True),
}


def build(family, style):
    pattern, (asc, desc) = FAMILIES[family]
    weight, slant, underline = STYLES[style]
    font = TTFont(os.path.join(ROOT, pattern.format(w=weight, s=slant)))
    upem = font["head"].unitsPerEm
    # Grundlinie: Excalidraw setzt sie bei (asc - desc)/2 + Zeilenhöhe/2; Differenz zur Ersatzschrift ausgleichen
    shift = round(((asc - desc) - (FALLBACK_ASCENT - FALLBACK_DESCENT)) / 2 * upem)
    glyph_set = font.getGlyphSet()
    glyf = font["glyf"]
    hmtx = font["hmtx"]
    post = font["post"]
    thickness = max(post.underlineThickness, round(upem * (0.075 if weight == "700" else 0.06)))
    top = post.underlinePosition
    overlap = round(upem * 0.02)  # Überlappung, damit keine Lücken zwischen den Zeichen entstehen

    new_glyphs = {}
    for name in font.getGlyphOrder():
        advance, _ = hmtx[name]
        recording = DecomposingRecordingPen(glyph_set)
        glyph_set[name].draw(recording)
        pen = TTGlyphPen(None)
        moved = TransformPen(pen, (1, 0, 0, 1, 0, -shift))
        recording.replay(moved)
        if underline and advance > 0 and name != ".notdef":
            x0, x1 = -overlap, advance + overlap
            y0, y1 = top - thickness, top
            moved.moveTo((x0, y0))
            moved.lineTo((x0, y1))
            moved.lineTo((x1, y1))
            moved.lineTo((x1, y0))
            moved.closePath()
        new_glyphs[name] = pen.glyph()
    for name, glyph in new_glyphs.items():
        glyf[name] = glyph
        glyph.recalcBounds(glyf)
        advance, _ = hmtx[name]
        hmtx[name] = (advance, glyph.xMin if hasattr(glyph, "xMin") else 0)

    # Hinting passt nicht mehr zu den veränderten Umrissen
    for tag in ("fpgm", "prep", "cvt ", "hdmx", "LTSH", "VDMX"):
        if tag in font:
            del font[tag]

    label = {"nunito": "Nunito", "arimo": "Arimo"}[family]
    full = f"MakaBoard {label} {style.upper()}"
    for record in font["name"].names:
        if record.nameID in (1, 3, 4, 16):
            record.string = full
        elif record.nameID == 6:
            record.string = full.replace(" ", "-")
    font.flavor = "woff"
    path = os.path.join(OUT, f"mb-{family}-{style}.woff")
    font.save(path)
    return path, os.path.getsize(path)


def main():
    os.makedirs(OUT, exist_ok=True)
    for family in FAMILIES:
        for style in STYLES:
            path, size = build(family, style)
            print(f"{os.path.relpath(path, ROOT)}  {size // 1024} KB")
    # Lizenz: beide Copyright-Zeilen + Text der SIL Open Font License
    nunito = open(os.path.join(ROOT, "node_modules/@fontsource/nunito/LICENSE"), encoding="utf-8").read()
    arimo = open(os.path.join(ROOT, "node_modules/@fontsource/arimo/LICENSE"), encoding="utf-8").read()
    head = "MakaBoard-Schnitte (mb-nunito-*, mb-arimo-*): abgeleitet von Nunito und Arimo, verschoben und unterstrichen.\n\n"
    with open(os.path.join(OUT, "OFL.txt"), "w", encoding="utf-8") as out:
        out.write(head + arimo.splitlines()[0] + "\n" + nunito)


if __name__ == "__main__":
    main()
