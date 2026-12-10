import "@excalidraw/excalidraw/index.css";

import { convertToExcalidrawElements, Excalidraw, FONT_FAMILY, MainMenu } from "@excalidraw/excalidraw";
import type { ClipboardData } from "@excalidraw/excalidraw/clipboard";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { api, attachmentUrl, canEdit, loginUrl, type BoardInfo } from "../api";
import { useSession } from "../App";
import { AttachmentViewer, canView, LinkDialog } from "../board/dialogs";
import { MindmapDialog } from "../board/MindmapDialog";
import { ConnectHandles } from "../board/ConnectHandles";
import { SnapPoints, useConnectors } from "../board/Connectors";
import { Toolbar, ViewerToolbar } from "../board/Toolbar";
import { insertFiles, insertLink, type BoardContext, type CardData, type FileCardData, type Point, type Toast } from "../board/insert";
import { isHtmlAttachmentUrl, isPowerBiEmbedUrl, parseHttpUrl, powerBiEmbed } from "../board/kinds";
import { PresenceTags, ReactionLayer } from "../board/Overlays";
import { PaperLayer } from "../board/PaperLayer";
import { SelectionBar } from "../board/SelectionBar";
import { ShareDialog } from "../board/ShareDialog";
import { useBoardInteractions, useThumbnailUpload } from "../board/useBoardInteractions";
import { editCell, useTables } from "../board/useTables";
import { useTypeToEdit } from "../board/useTypeToEdit";
import { useBoardCollab, type CollabStatus } from "../collab/useBoardCollab";
import { IconBack, IconLink, IconMindmap, IconPaperclip, IconShare } from "../components/icons";
import { MembersDialog } from "../components/MembersDialog";
import { PromptDialog } from "../components/Modal";
import { addMindmapNode, insertMindmap, parseOutline } from "../tools/mindmap";
import { boardFontsReady } from "../tools/fonts";
import { insertFlowShape } from "../tools/flow";
import { insertPostit, insertPostitWithText, lastPostitColor } from "../tools/postit";
import { insertTable, isTableCell, parseTsv, tableIdOf, tableLines, tableSelection } from "../tools/table";
import { insertVsmSymbol, insertVsmTemplate } from "../tools/vsm";
import { insertLean, retimeGantt } from "../tools/lean";
import { isGanttFrame, outsideCount, type GanttMeta } from "../tools/lean/gantt";
import { GanttDialog } from "../board/GanttDialog";
import { focusBoard } from "../board/focus";
import { connectElements } from "../tools/connectors";
import { useLeanFrames } from "../board/useLeanFrames";
import { GridHandles } from "../board/GridHandles";
import { TableHandles } from "../board/TableHandles";
import { ZoomFit } from "../board/ZoomFit";
import { useLibrary } from "../board/useLibrary";
import { SearchPanel } from "../board/SearchPanel";
import { PrintDialog } from "../board/PrintDialog";
import { usePostitStamps } from "../board/usePostitStamps";
import { setStampAuthor } from "../tools/stamp";
import { RoomTools, TimerBadge } from "../board/SessionTools";
import { FrameBadges } from "../board/FrameBadges";
import { fitView, isDark } from "../collab/session";

const STATUS_TEXT: Record<CollabStatus, string> = {
  connecting: "Verbinde …",
  connected: "Live",
  offline: "Offline – Änderungen werden nachgereicht",
};

const INITIAL_DATA = {
  appState: {
    viewBackgroundColor: "transparent",
    currentItemRoughness: 0,
    currentItemFontFamily: FONT_FAMILY.Nunito,
    currentItemRoundness: "round" as const,
  },
};

/** Power-BI-Berichte dürfen eingebettet werden; alles andere entscheidet Excalidraw (YouTube, Vimeo …). */
const validateEmbeddable = (link: string) => (isPowerBiEmbedUrl(link) || isHtmlAttachmentUrl(link) ? true : undefined);

const UI_OPTIONS = { canvasActions: { loadScene: false, saveToActiveFile: false, changeViewBackgroundColor: false, toggleTheme: false } };

type Dialog =
  | { kind: "mindmap" }
  | { kind: "rename" }
  | { kind: "link" }
  | { kind: "share" }
  | { kind: "members" }
  | { kind: "viewer"; file: FileCardData }
  | { kind: "print"; frameId?: string }
  | { kind: "gantt"; frameId?: string }
  | null;

/** Rechts oben: Teilen. Die Avatare der anderen zeigt Excalidraw selbst daneben (Klick = Ansicht folgen). */
function TopRight({ onShare, tools }: { onShare: () => void; tools?: ReactNode }) {
  return (
    <div className="board-topright">
      {tools}
      <button type="button" className="btn primary small share-btn" onClick={onShare}>
        <IconShare size={17} /> Teilen
      </button>
    </div>
  );
}

export default function BoardPage() {
  const { boardId = "" } = useParams();
  const navigate = useNavigate();
  const { me, config } = useSession();
  const [info, setInfo] = useState<BoardInfo | null>(null);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [excalidraw, setExcalidraw] = useState<ExcalidrawImperativeAPI | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const openSearch = useCallback(() => setSearchOpen(true), []);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  // Strg+P druckt das Board (Vektor-PDF über den Druckdialog) statt der App-Oberfläche
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "p") return;
      e.preventDefault();
      e.stopPropagation();
      setDialog({ kind: "print" });
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [empty, setEmpty] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const lastPointer = useRef<Point | null>(null);
  const collab = useBoardCollab(boardId, excalidraw);

  const role = collab.role ?? info?.role ?? null;
  const editable = canEdit(role) && collab.loaded;
  const name = collab.renamedTo ?? info?.name ?? "";
  // Zurück dorthin, wo das Board in der eigenen Übersicht steht: eigener Raum, „Mit mir geteilt“ –
  // oder (nur Admins, fremder persönlicher Bereich ohne Freigabe) zur Startseite.
  const via = info ? (info.via ?? (info.viaRoom ? "room" : "shared")) : null;
  const backTo = via === "room" ? `/r/${info!.roomId}` : via === "shared" ? "/shared" : "/";
  const placeName = via === "room" ? info!.roomName : via === "shared" ? "Mit mir geteilt" : via === "admin" ? `${info!.roomName} · Admin-Zugriff` : "";

  useEffect(() => {
    let cancelled = false;
    api
      .board(boardId)
      .then((b) => !cancelled && setInfo(b))
      .catch((err: unknown) => !cancelled && setInfoError(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
    };
  }, [boardId]);

  useEffect(() => {
    document.title = name ? `${name} – ${config.appName}` : config.appName;
  }, [name, config.appName]);

  const notify = useCallback((toast: Toast) => {
    if (toast.kind === "done") {
      setToasts((list) => list.filter((t) => t.key !== toast.key));
      return;
    }
    setToasts((list) => [...list.filter((t) => t.key !== toast.key), toast]);
    if (toast.kind !== "progress") {
      window.setTimeout(() => setToasts((list) => list.filter((t) => t !== toast)), toast.kind === "error" ? 9000 : 3500);
    }
  }, []);

  const libraryError = useCallback((text: string) => notify({ key: "library", kind: "error", text }), [notify]);
  useLibrary(excalidraw, libraryError);

  const context = useMemo<BoardContext | null>(
    () => (excalidraw ? { api: excalidraw, boardId, maxBytes: config.maxAttachmentMb * 1024 * 1024, notify } : null),
    [excalidraw, boardId, config.maxAttachmentMb, notify],
  );

  const openCard = useCallback(
    (data: CardData, download = false) => {
      if (data.tb === "file") {
        if (!download && canView(data.mimeType)) {
          setDialog({ kind: "viewer", file: data });
          return;
        }
        const a = document.createElement("a");
        a.href = attachmentUrl(data.attachmentId, boardId, true);
        a.download = data.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        return;
      }
      // Nur echte Webadressen öffnen – Kartendaten kommen von anderen Nutzern (kein javascript: o. Ä.)
      const url = parseHttpUrl(data.tb === "embed" ? data.source : data.url);
      if (url) window.open(url.href, "_blank", "noopener,noreferrer");
    },
    [boardId],
  );

  const { dragActive } = useBoardInteractions({ wrapperRef, api: excalidraw, context, editable, lastPointer, onOpenCard: openCard });
  useThumbnailUpload(excalidraw, boardId, editable, collab.notice?.kind === "fatal");
  useTables(excalidraw, wrapperRef, editable);
  useTypeToEdit(excalidraw, wrapperRef, editable);
  useConnectors(excalidraw, editable);
  useLeanFrames(excalidraw, editable);
  usePostitStamps(excalidraw, editable);
  useEffect(() => setStampAuthor(me.displayName || me.email || me.principal), [me.displayName, me.email, me.principal]);

  // Neue, leere Tabelle: gleich in die erste Zelle schreiben
  const addTable = useCallback(async () => {
    if (!excalidraw) return;
    const id = await insertTable(excalidraw);
    const first = excalidraw.getSceneElements().find((el) => isTableCell(el) && tableIdOf(el) === id && (el.customData as { r: number; c: number }).r === 0 && (el.customData as { c: number }).c === 0);
    if (first) editCell(excalidraw, first);
  }, [excalidraw]);

  useEffect(() => {
    if (excalidraw) void boardFontsReady();
  }, [excalidraw]);

  // Leeres Board erkennen (für den Einstiegshinweis)
  useEffect(() => {
    if (!excalidraw) return;
    let frame = 0;
    const check = () => {
      frame = 0;
      setEmpty(excalidraw.getSceneElements().length === 0);
    };
    const unsubscribe = excalidraw.onChange(() => {
      if (!frame) frame = requestAnimationFrame(check);
    });
    check();
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
    };
  }, [excalidraw]);

  // Nur für automatisierte Tests: Zugriff auf die Zeichenfläche, wenn localStorage "makaboard-debug" = "1".
  useEffect(() => {
    if (!excalidraw || !context) return;
    try {
      if (window.localStorage.getItem("makaboard-debug") === "1") {
        (window as unknown as { __tb?: unknown }).__tb = {
          api: excalidraw,
          addMindmapNode,
          insertLink: (url: string, title?: string, x?: number, y?: number) =>
            insertLink(excalidraw, url, title, x !== undefined && y !== undefined ? { x, y } : undefined),
          insertPostit: (color: string, x: number, y: number, text: string) => insertPostitWithText(excalidraw, color, { x, y }, text),
          insertFiles: (files: File[]) => insertFiles(context, files),
          insertTable: (rows?: string[][], x?: number, y?: number) => insertTable(excalidraw, rows, x !== undefined && y !== undefined ? { x, y } : undefined),
          convertToExcalidrawElements,
          connect: (from: string, to: string, opts?: Parameters<typeof connectElements>[3]) => connectElements(excalidraw, from, to, opts),
          tableSelection: () => tableSelection(excalidraw),
          tableLines: (id: string) => tableLines(excalidraw.getSceneElements(), id),
        };
      }
    } catch {
      // localStorage nicht verfügbar
    }
  }, [excalidraw, context]);

  // Tastenkürzel für Mindmaps: Alt+→/← = Unterpunkt, Alt+↓ = Nachbar.
  useEffect(() => {
    if (!excalidraw || !editable) return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      if (excalidraw.getAppState().editingTextElement) return;
      const mode = e.key === "ArrowRight" || e.key === "ArrowLeft" ? "child" : e.key === "ArrowDown" ? "sibling" : null;
      if (mode && addMindmapNode(excalidraw, mode)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [excalidraw, editable]);

  const collabPointer = collab.onPointerUpdate;
  const onPointerUpdate = useCallback(
    (payload: { pointer: { x: number; y: number; tool: "pointer" | "laser" }; button: "down" | "up" }) => {
      lastPointer.current = { x: payload.pointer.x, y: payload.pointer.y };
      collabPointer(payload);
    },
    [collabPointer],
  );

  // Eingefügte Adressen werden zu Linkkarten bzw. Videos
  const editableRef = useRef(editable);
  editableRef.current = editable;
  const onPaste = useCallback(
    (data: ClipboardData) => {
      if (!editableRef.current || !excalidraw || data.elements || !data.text) return true;
      // Aus Excel/Sheets kopierte Zellen werden eine Tabelle
      const rows = parseTsv(data.text);
      if (rows) {
        void insertTable(excalidraw, rows, lastPointer.current ?? undefined);
        return false;
      }
      if (data.spreadsheet) return true;
      const text = data.text.trim();
      if (!parseHttpUrl(text) && !powerBiEmbed(text)) return true;
      insertLink(excalidraw, text, undefined, lastPointer.current ?? undefined);
      return false;
    },
    [excalidraw],
  );

  // Moderation: alle auf meinen Ausschnitt holen
  const summonAll = collab.summonAll;
  const onSummon = useCallback(() => {
    if (!excalidraw) return;
    const s = excalidraw.getAppState();
    summonAll({ x: -s.scrollX, y: -s.scrollY, width: s.width / s.zoom.value, height: s.height / s.zoom.value });
  }, [excalidraw, summonAll]);
  // Geholt werden: auf den Ausschnitt der moderierenden Person springen
  const summoned = collab.summon;
  useEffect(() => {
    if (!summoned || !excalidraw) return;
    const s = excalidraw.getAppState();
    const next = fitView(summoned.view, s.width, s.height);
    excalidraw.updateScene({ appState: { scrollX: next.scrollX, scrollY: next.scrollY, zoom: { value: next.zoom as never } } });
    notify({ key: "summon", kind: "info", text: `${summoned.name} hat alle zu sich geholt.` });
  }, [summoned, excalidraw, notify]);

  const roomTools = editable ? (
    <RoomTools api={excalidraw} paper={collab.paper} onPaper={collab.setPaper} timer={collab.timer} onTimer={collab.timerAction} onSummon={onSummon} />
  ) : null;
  const renderTopRightUI = useCallback(() => <TopRight onShare={() => setDialog({ kind: "share" })} tools={roomTools} />, [roomTools]);

  const fatal = collab.notice?.kind === "fatal" ? collab.notice : infoError ? { kind: "fatal" as const, text: infoError } : null;
  const collabToast = collab.notice && collab.notice.kind !== "fatal" ? collab.notice : null;

  return (
    <div className="board-page">
      <div className={`board-canvas${isDark(collab.paper.color) ? " dark-paper" : ""}`} ref={wrapperRef} style={{ backgroundColor: collab.paper.color }}>
        <PaperLayer api={excalidraw} paper={{ pattern: collab.paper.pattern, dark: isDark(collab.paper.color) }} />
        <Excalidraw
          excalidrawAPI={setExcalidraw}
          initialData={INITIAL_DATA}
          onChange={collab.onChange}
          onPointerUpdate={onPointerUpdate}
          onPaste={onPaste}
          validateEmbeddable={validateEmbeddable}
          isCollaborating
          viewModeEnabled={!editable}
          theme="light"
          langCode="de-DE"
          name={name || "Board"}
          UIOptions={UI_OPTIONS}
          renderTopRightUI={renderTopRightUI}
        >
          <MainMenu>
            <MainMenu.Item onSelect={() => navigate(backTo)}>Zurück zur Übersicht</MainMenu.Item>
            <MainMenu.Item onSelect={() => setDialog({ kind: "share" })}>Board teilen</MainMenu.Item>
            <MainMenu.Item onSelect={openSearch} shortcut="Strg+F">
              Auf dem Board suchen
            </MainMenu.Item>
            <MainMenu.Item onSelect={() => setDialog({ kind: "print" })} shortcut="Strg+P">
              Drucken / als PDF …
            </MainMenu.Item>
            <MainMenu.Separator />
            <MainMenu.DefaultItems.SaveAsImage />
            <MainMenu.DefaultItems.Export />
            <MainMenu.Separator />
            <MainMenu.DefaultItems.Help />
          </MainMenu>
        </Excalidraw>

        <PresenceTags api={excalidraw} />
        {editable && <ConnectHandles api={excalidraw} />}
        {editable && <TableHandles api={excalidraw} />}
        {editable && <GridHandles api={excalidraw} />}
        <ZoomFit api={excalidraw} />
        <TimerBadge timer={collab.timer} canControl={editable} onTimer={collab.timerAction} />
        <FrameBadges api={collab.loaded ? excalidraw : null} canModerate={editable} />
        {editable && <SnapPoints api={excalidraw} />}
        <ReactionLayer api={collab.loaded ? excalidraw : null} wrapperRef={wrapperRef} meId={me.id} hoverAdd={!editable} onReact={collab.react} />

        <div className="board-title" role="navigation" aria-label="Board">
          <Link to={backTo} className="board-title-back" title={`Zurück zu ${placeName || "Übersicht"}`} aria-label="Zurück zur Übersicht">
            <IconBack size={18} />
          </Link>
          <div className="board-title-text">
            {editable ? (
              <button type="button" className="board-title-name" onClick={() => setDialog({ kind: "rename" })} title={`${name} – anklicken zum Umbenennen`} aria-label={`Board umbenennen: ${name}`}>
                {name}
              </button>
            ) : (
              <span className="board-title-name static" title={name}>{name}</span>
            )}
            <span className="board-title-room">{placeName}</span>
          </div>
          {role === "viewer" && <span className="chip">Nur lesen</span>}
          <span className={`status ${collab.status}`} title={STATUS_TEXT[collab.status]}>
            <span className={`status-dot ${collab.status}`} />
            <span className="status-text">{collab.status === "connected" ? "Live" : collab.status === "offline" ? "Offline" : "Verbinde …"}</span>
          </span>
        </div>

        <SelectionBar
          api={editable ? excalidraw : null}
          onOpenCard={openCard}
          meId={me.id}
          onReact={collab.react}
          onPrintFrame={(frameId) => setDialog({ kind: "print", frameId })}
          onGanttAxis={(frameId) => setDialog({ kind: "gantt", frameId })}
        />

        {editable && empty && (
          <div className="empty-board">
            <div className="empty-board-card">
              <p className="empty-board-hand">Hier ist noch Platz.</p>
              <p className="muted">Leg ein Post-it an, erstell eine Mindmap oder zieh Dateien einfach aufs Board.</p>
              <div className="empty-board-actions">
                <button type="button" className="btn" onClick={() => excalidraw && insertPostit(excalidraw, lastPostitColor())}>
                  <span className="mini-postit" aria-hidden="true" /> Post-it
                </button>
                <button type="button" className="btn" onClick={() => setDialog({ kind: "mindmap" })}>
                  <IconMindmap size={18} /> Mindmap
                </button>
                <button type="button" className="btn" onClick={() => setDialog({ kind: "link" })}>
                  <IconLink size={18} /> Link
                </button>
              </div>
              <p className="empty-board-tip">
                <IconPaperclip size={16} /> PDF, Word, Excel und PowerPoint bekommen eine Vorschau.
              </p>
            </div>
          </div>
        )}

        {editable && excalidraw && context && (
          <Toolbar
            api={excalidraw}
            onPostit={(color) => insertPostit(excalidraw, color)}
            onFlow={(kind) => insertFlowShape(excalidraw, kind)}
            onMindmap={() => setDialog({ kind: "mindmap" })}
            onFiles={(files) => void insertFiles(context, files)}
            onLink={() => setDialog({ kind: "link" })}
            onTable={() => void addTable()}
            onVsm={(kind) => {
              if (!excalidraw) return;
              void (typeof kind === "object" ? insertVsmTemplate(excalidraw, kind.template) : insertVsmSymbol(excalidraw, kind));
            }}
            onLean={(kind) => (kind === "gantt" ? setDialog({ kind: "gantt" }) : void insertLean(excalidraw, kind))}
          />
        )}
        {!editable && excalidraw && <ViewerToolbar api={excalidraw} />}
        <SearchPanel api={collab.loaded ? excalidraw : null} editable={editable} open={searchOpen} onOpen={openSearch} onClose={closeSearch} />

        {(toasts.length > 0 || collabToast) && (
          <div className="toasts" aria-live="polite">
            {collabToast && (
              <div className={`toast ${collabToast.kind}`}>
                <span>{collabToast.text}</span>
                <button className="toast-close" onClick={collab.dismissNotice} aria-label="Hinweis schließen">
                  ×
                </button>
              </div>
            )}
            {toasts.map((t) => (
              <div key={t.key} className={`toast ${t.kind}`}>
                <span>{t.text}</span>
                {t.kind === "progress" && (
                  <span className="toast-progress" aria-hidden="true">
                    <span style={{ width: `${Math.round((t.progress ?? 0) * 100)}%` }} />
                  </span>
                )}
              </div>
            ))}
          </div>
        )}

        {dragActive && (
          <div className="drop-overlay" aria-hidden="true">
            <div className="drop-overlay-label">Loslassen, um die Dateien aufs Board zu legen</div>
          </div>
        )}
        {!collab.loaded && !fatal && (
          <div className="board-loading">
            <span className="spinner" aria-hidden="true" /> Board wird geladen
          </div>
        )}
      </div>

      {fatal && (
        <div className="overlay">
          <div className="card narrow">
            <h2>{fatal.text}</h2>
            <div className="form-actions">
              {fatal.text.includes("Sitzung") ? (
                <a className="btn primary" href={loginUrl()}>
                  Neu anmelden
                </a>
              ) : (
                <Link className="btn primary" to={backTo}>
                  Zur Übersicht
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      {dialog?.kind === "mindmap" && excalidraw && (
        <MindmapDialog
          onClose={() => setDialog(null)}
          onInsert={(text) => {
            const outline = parseOutline(text);
            if (outline) void boardFontsReady().then(() => insertMindmap(excalidraw, outline));
          }}
        />
      )}
      {dialog?.kind === "link" && excalidraw && (
        <LinkDialog onClose={() => setDialog(null)} onInsert={(url, title) => insertLink(excalidraw, url, title)} />
      )}
      {dialog?.kind === "print" && excalidraw && <PrintDialog api={excalidraw} boardName={name} frameId={dialog.frameId} onClose={() => setDialog(null)} />}
      {dialog?.kind === "gantt" && excalidraw && (() => {
        const frameId = dialog.frameId;
        const frame = frameId ? excalidraw.getSceneElements().find((el) => el.id === frameId) : undefined;
        const meta = frame && isGanttFrame(frame) ? ((frame.customData as { gantt: GanttMeta }).gantt) : null;
        if (frameId && !meta) return null;
        const close = () => {
          setDialog(null);
          focusBoard();
        };
        return (
          <GanttDialog
            initial={meta ? { scale: meta.scale, from: meta.from, to: meta.to } : undefined}
            outside={frameId ? (opts) => outsideCount(excalidraw.getSceneElements(), frameId, opts) : undefined}
            onClose={close}
            onSubmit={(opts) => {
              close();
              if (frameId) void retimeGantt(excalidraw, frameId, opts);
              else void insertLean(excalidraw, "gantt", undefined, { gantt: opts });
            }}
          />
        );
      })()}
      {dialog?.kind === "viewer" && <AttachmentViewer file={dialog.file} boardId={boardId} onClose={() => setDialog(null)} />}
      {dialog?.kind === "share" && (
        <ShareDialog
          boardId={boardId}
          boardName={name}
          onManageRoom={info?.viaRoom ? () => setDialog({ kind: "members" }) : null}
          onLeft={() => navigate("/shared", { replace: true })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "members" && info && (
        <MembersDialog roomId={info.roomId} canManage={role === "owner"} onClose={() => setDialog(null)} onLeft={() => navigate("/", { replace: true })} />
      )}
      {dialog?.kind === "rename" && (
        <PromptDialog
          title="Board umbenennen"
          label="Neuer Name"
          initial={name}
          onClose={() => setDialog(null)}
          onSubmit={async (value) => {
            await api.renameBoard(boardId, value);
            setInfo((prev) => (prev ? { ...prev, name: value } : prev));
          }}
        />
      )}
    </div>
  );
}
