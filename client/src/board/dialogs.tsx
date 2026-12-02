import { useMemo, useState, type FormEvent } from "react";

import { attachmentUrl, formatBytes } from "../api";
import { IconDownload, IconExternal } from "../components/icons";
import { Modal } from "../components/Modal";
import { MINDMAP_EXAMPLE, parseOutline } from "../tools/mindmap";
import type { FileCardData } from "./insert";
import { KIND_META, linkKind, parseHttpUrl, powerBiEmbed, titleFromUrl, type FileKind } from "./kinds";

export function MindmapDialog({ onInsert, onClose }: { onInsert: (text: string) => void; onClose: () => void }) {
  const [text, setText] = useState(MINDMAP_EXAMPLE);
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!parseOutline(text)) {
      setError("Bitte mindestens eine Zeile eingeben.");
      return;
    }
    onInsert(text);
    onClose();
  };
  return (
    <Modal title="Mindmap erstellen" subtitle="Eine Zeile pro Punkt. Einrücken (Tab oder Leerzeichen) macht einen Unterpunkt." onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <label>
          Gliederung
          <textarea
            className="mono"
            rows={14}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Tab") {
                e.preventDefault();
                const el = e.currentTarget;
                const { selectionStart, selectionEnd } = el;
                const next = `${text.slice(0, selectionStart)}  ${text.slice(selectionEnd)}`;
                setText(next);
                requestAnimationFrame(() => el.setSelectionRange(selectionStart + 2, selectionStart + 2));
              }
            }}
            autoFocus
          />
        </label>
        <p className="hint">
          Später erweitern: Knoten anklicken, dann <kbd>Alt</kbd>+<kbd>→</kbd> für einen Unterpunkt oder <kbd>Alt</kbd>+<kbd>↓</kbd> für einen
          Nachbarpunkt. Text ändern mit Doppelklick.
        </p>
        {error && <p className="error">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="btn primary">
            Einfügen
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function LinkDialog({ onInsert, onClose }: { onInsert: (url: string, title: string) => void; onClose: () => void }) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const powerBi = useMemo(() => powerBiEmbed(url), [url]);
  const parsed = useMemo(() => (powerBi ? null : parseHttpUrl(url)), [url, powerBi]);
  const kind = parsed ? linkKind(parsed) : null;
  const hint = powerBi
    ? "Power-BI-Bericht – wird eingebettet. Jeder sieht ihn mit dem eigenen Konto und den eigenen Power-BI-Rechten."
    : !url.trim()
    ? "Videos (YouTube, Vimeo) und Power-BI-Berichte werden direkt auf dem Board angezeigt. Für Power BI: Berichts-Link aus dem Browser oder „Bericht einbetten → Website oder Portal“."
    : !parsed
      ? "Bitte eine vollständige Adresse mit https:// eingeben."
      : kind === "video"
        ? "Video – wird direkt auf dem Board abgespielt."
        : kind === "web"
          ? `Webseite auf ${parsed.hostname.replace(/^www\./, "")}`
          : `${KIND_META[kind as FileKind].label} als Link`;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (powerBi) {
      onInsert(url.trim(), "");
      onClose();
      return;
    }
    if (!parsed) return;
    onInsert(parsed.href, title);
    onClose();
  };

  return (
    <Modal title="Link einfügen" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label>
          Adresse
          <input
            inputMode="url"
            placeholder="https://… (YouTube, SharePoint, Power BI)"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            autoFocus
          />
        </label>
        <p className={`hint${url.trim() && !parsed && !powerBi ? " error" : ""}`}>{hint}</p>
        {kind && kind !== "video" && (
          <label>
            Titel <span className="muted">(optional)</span>
            <input placeholder={parsed ? titleFromUrl(parsed) : ""} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} />
          </label>
        )}
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="btn primary" disabled={!parsed && !powerBi}>
            Einfügen
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function copyText(text: string, fallbackInput: HTMLInputElement | null): boolean {
  if (navigator.clipboard && window.isSecureContext) {
    void navigator.clipboard.writeText(text);
    return true;
  }
  if (!fallbackInput) return false;
  fallbackInput.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  }
}

const VIEWABLE = /^(application\/pdf|image\/(png|jpeg|gif|webp)|video\/(mp4|webm)|text\/plain)$/;

export const canView = (mimeType: string) => VIEWABLE.test(mimeType);

/** Vorschau-Fenster für PDFs, Bilder, Videos und Text direkt im Board. */
export function AttachmentViewer({ file, boardId, onClose }: { file: FileCardData; boardId: string; onClose: () => void }) {
  const url = attachmentUrl(file.attachmentId, boardId);
  const download = attachmentUrl(file.attachmentId, boardId, true);
  const meta = KIND_META[file.kind] ?? KIND_META.other;
  return (
    <Modal
      title={file.name}
      subtitle={`${meta.label}, ${formatBytes(file.size)}`}
      onClose={onClose}
      viewer
      actions={
        <>
          <a className="btn small" href={download} download={file.name}>
            <IconDownload size={16} /> Herunterladen
          </a>
          <a className="btn small ghost" href={url} target="_blank" rel="noopener">
            <IconExternal size={16} /> Neuer Tab
          </a>
        </>
      }
    >
      <div className="viewer-body">
        {file.mimeType.startsWith("image/") ? (
          <img src={url} alt={file.name} />
        ) : file.mimeType.startsWith("video/") ? (
          <video src={url} controls autoPlay />
        ) : (
          <iframe src={url} title={file.name} />
        )}
      </div>
    </Modal>
  );
}
