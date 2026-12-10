import type { ReactNode, SVGProps } from "react";

/** Schlichte Linien-Symbole (24er Raster), Farbe über currentColor. */
function Icon({ children, size = 20, ...rest }: SVGProps<SVGSVGElement> & { size?: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

type P = SVGProps<SVGSVGElement> & { size?: number };

export const IconBack = (p: P) => (
  <Icon {...p}>
    <path d="M15 18l-6-6 6-6" />
  </Icon>
);
export const IconPencil = (p: P) => (
  <Icon {...p}>
    <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z" />
    <path d="M13.5 6.5l4 4" />
  </Icon>
);
export const IconPlus = (p: P) => (
  <Icon {...p}>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);
export const IconLink = (p: P) => (
  <Icon {...p}>
    <path d="M10 14a4.2 4.2 0 0 0 6 0l3-3a4.2 4.2 0 0 0-6-6l-1 1" />
    <path d="M14 10a4.2 4.2 0 0 0-6 0l-3 3a4.2 4.2 0 0 0 6 6l1-1" />
  </Icon>
);
export const IconPaperclip = (p: P) => (
  <Icon {...p}>
    <path d="M20 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.4 8.4a1.7 1.7 0 0 1-2.4-2.4l7.7-7.7" />
  </Icon>
);
export const IconMindmap = (p: P) => (
  <Icon {...p}>
    <rect x="9" y="9.5" width="6" height="5" rx="1.6" />
    <rect x="2.5" y="3.5" width="5" height="4" rx="1.3" />
    <rect x="16.5" y="3.5" width="5" height="4" rx="1.3" />
    <rect x="16.5" y="16.5" width="5" height="4" rx="1.3" />
    <path d="M9 11c-2 0-2.5-3.5-4-3.5M15 11c2 0 2.5-3.5 4-3.5M15 13c2 0 2.5 3.5 4 3.5" />
  </Icon>
);
export const IconDownload = (p: P) => (
  <Icon {...p}>
    <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />
  </Icon>
);
export const IconExternal = (p: P) => (
  <Icon {...p}>
    <path d="M14 4h6v6M20 4l-9 9" />
    <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
  </Icon>
);
export const IconOpen = (p: P) => (
  <Icon {...p}>
    <path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="2.8" />
  </Icon>
);
export const IconClose = (p: P) => (
  <Icon {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);
export const IconShare = (p: P) => (
  <Icon {...p}>
    <circle cx="9" cy="8" r="3.2" />
    <path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" />
    <path d="M18 8v6M15 11h6" />
  </Icon>
);
export const IconUsers = (p: P) => (
  <Icon {...p}>
    <circle cx="9" cy="8.5" r="3" />
    <path d="M3.5 19c.6-3 2.7-4.7 5.5-4.7s4.9 1.7 5.5 4.7" />
    <path d="M15.5 5.8a3 3 0 0 1 0 5.4M17.5 14.6c1.6.6 2.6 2.1 3 4.4" />
  </Icon>
);
export const IconSettings = (p: P) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </Icon>
);
export const IconTrash = (p: P) => (
  <Icon {...p}>
    <path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 12a2 2 0 0 0 2 1.8h7a2 2 0 0 0 2-1.8l1-12M9 7V4.8a.8.8 0 0 1 .8-.8h4.4a.8.8 0 0 1 .8.8V7" />
  </Icon>
);
export const IconChild = (p: P) => (
  <Icon {...p}>
    <rect x="3" y="4" width="7" height="5" rx="1.5" />
    <rect x="14" y="15" width="7" height="5" rx="1.5" />
    <path d="M6.5 9v3.5a5 5 0 0 0 5 5H14" />
  </Icon>
);
export const IconSibling = (p: P) => (
  <Icon {...p}>
    <rect x="13" y="3.5" width="8" height="5" rx="1.5" />
    <rect x="13" y="15.5" width="8" height="5" rx="1.5" />
    <path d="M3 12h4.5M7.5 12c2.5 0 2.5-6 5.5-6M7.5 12c2.5 0 2.5 6 5.5 6" />
  </Icon>
);
export const IconTidy = (p: P) => (
  <Icon {...p}>
    <path d="M4 6h10M4 12h16M4 18h7" />
  </Icon>
);
export const IconPlay = (p: P) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M10 8.8v6.4l5.2-3.2z" fill="currentColor" stroke="none" />
  </Icon>
);
export const IconCopy = (p: P) => (
  <Icon {...p}>
    <rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2" />
    <path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" />
  </Icon>
);
export const IconLogout = (p: P) => (
  <Icon {...p}>
    <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16.5L14.5 12 10 7.5M14.5 12H4" />
  </Icon>
);
export const IconChevronDown = (p: P) => (
  <Icon {...p}>
    <path d="M7 10l5 5 5-5" />
  </Icon>
);

export const IconTable = (p: P) => (
  <Icon {...p}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
    <path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10M15 9.5v10" />
  </Icon>
);

export const IconValueStream = (p: P) => (
  <Icon {...p}>
    <path d="M3 20v-8l4-3v3l4-3v3l4-3v3h6v8z" />
    <path d="M3 20h18" />
  </Icon>
);

export const IconCursor = (p: P) => (
  <Icon {...p}>
    <path d="M5 3l14 8-6 2-3 6z" />
  </Icon>
);
export const IconHand = (p: P) => (
  <Icon {...p}>
    <path d="M8 13V5.5a1.5 1.5 0 013 0V11m0-1V4.5a1.5 1.5 0 013 0V11m0-4.5a1.5 1.5 0 013 0V14a6 6 0 01-6 6h-1a6 6 0 01-5-2.7L3.6 14a1.5 1.5 0 012.5-1.6L8 15" />
  </Icon>
);
export const IconText = (p: P) => (
  <Icon {...p}>
    <path d="M5 6V4h14v2M12 4v16M9 20h6" />
  </Icon>
);
export const IconShapes = (p: P) => (
  <Icon {...p}>
    <rect x="3.5" y="10" width="10" height="10" rx="1.5" />
    <circle cx="15.5" cy="8.5" r="5" />
  </Icon>
);
export const IconRect = (p: P) => (
  <Icon {...p}>
    <rect x="4" y="5" width="16" height="14" rx="2" />
  </Icon>
);
export const IconEllipse = (p: P) => (
  <Icon {...p}>
    <ellipse cx="12" cy="12" rx="8.5" ry="7" />
  </Icon>
);
export const IconDiamond = (p: P) => (
  <Icon {...p}>
    <path d="M12 3l9 9-9 9-9-9z" />
  </Icon>
);
export const IconArrowTool = (p: P) => (
  <Icon {...p}>
    <path d="M5 19C9 9 14 15 19 5M14 5h5v5" />
  </Icon>
);
export const IconLine = (p: P) => (
  <Icon {...p}>
    <path d="M5 19L19 5" />
  </Icon>
);
export const IconPen = (p: P) => (
  <Icon {...p}>
    <path d="M4 20l4-1 11-11-3-3L5 16zM14 7l3 3" />
  </Icon>
);
export const IconFrame = (p: P) => (
  <Icon {...p}>
    <path d="M7 3v18M17 3v18M3 7h18M3 17h18" />
  </Icon>
);
export const IconEraser = (p: P) => (
  <Icon {...p}>
    <path d="M8 20h12M5.5 15.5l9-9a2 2 0 012.8 0l1.2 1.2a2 2 0 010 2.8L11 18H8z" />
  </Icon>
);
/* Ausrichten/Verteilen: Linie = Bezugskante, Balken = Objekte */
export const IconArrangeLeft = (p: P) => (
  <Icon {...p}>
    <path d="M4 3v18M8 7h9v3H8zM8 14h12v3H8z" />
  </Icon>
);
export const IconArrangeHCenter = (p: P) => (
  <Icon {...p}>
    <path d="M12 3v18M7 7h10v3H7zM5 14h14v3H5z" />
  </Icon>
);
export const IconArrangeRight = (p: P) => (
  <Icon {...p}>
    <path d="M20 3v18M7 7h9v3H7zM4 14h12v3H4z" />
  </Icon>
);
export const IconArrangeTop = (p: P) => (
  <Icon {...p}>
    <path d="M3 4h18M7 8v9h3V8zM14 8v12h3V8z" />
  </Icon>
);
export const IconArrangeVCenter = (p: P) => (
  <Icon {...p}>
    <path d="M3 12h18M7 7v10h3V7zM14 5v14h3V5z" />
  </Icon>
);
export const IconArrangeBottom = (p: P) => (
  <Icon {...p}>
    <path d="M3 20h18M7 7v9h3V7zM14 4v12h3V4z" />
  </Icon>
);
export const IconDistributeH = (p: P) => (
  <Icon {...p}>
    <path d="M3 4v16M21 4v16M8 8h3v8H8zM13 8h3v8h-3z" />
  </Icon>
);
export const IconDistributeV = (p: P) => (
  <Icon {...p}>
    <path d="M4 3h16M4 21h16M8 8h8v3H8zM8 13h8v3H8z" />
  </Icon>
);
/* Ebenen und Aktionen (Mehr-Menü der Kontextleiste) */
export const IconMore = (p: P) => (
  <Icon {...p}>
    <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={3} />
  </Icon>
);
export const IconLayerTop = (p: P) => (
  <Icon {...p}>
    <path d="M5 4h14M12 20V8M7.5 12.5L12 8l4.5 4.5" />
  </Icon>
);
export const IconLayerUp = (p: P) => (
  <Icon {...p}>
    <path d="M12 19V6M7.5 10.5L12 6l4.5 4.5" />
  </Icon>
);
export const IconLayerDown = (p: P) => (
  <Icon {...p}>
    <path d="M12 5v13M7.5 13.5L12 18l4.5-4.5" />
  </Icon>
);
export const IconLayerBottom = (p: P) => (
  <Icon {...p}>
    <path d="M5 20h14M12 4v12M7.5 11.5L12 16l4.5-4.5" />
  </Icon>
);
export const IconDuplicate = (p: P) => (
  <Icon {...p}>
    <path d="M9 9h10v10H9zM5 15V5h10" />
  </Icon>
);
export const IconSearch = (p: P) => (
  <Icon {...p}>
    <path d="M10.5 17a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM15.5 15.5L20 20" />
  </Icon>
);
export const IconLaser = (p: P) => (
  <Icon {...p}>
    <path d="M4 20l7-7M13.5 10.5a2.5 2.5 0 103.5-3.5 2.5 2.5 0 00-3.5 3.5zM18.5 4.5l1-1M20 9h1.5M15 3V1.5" />
  </Icon>
);
export const IconAlignLeft = (p: P) => (
  <Icon {...p}>
    <path d="M4 6h16M4 10h10M4 14h16M4 18h10" />
  </Icon>
);
export const IconAlignCenter = (p: P) => (
  <Icon {...p}>
    <path d="M4 6h16M7 10h10M4 14h16M7 18h10" />
  </Icon>
);
export const IconAlignRight = (p: P) => (
  <Icon {...p}>
    <path d="M4 6h16M10 10h10M4 14h16M10 18h10" />
  </Icon>
);
/** Textmarker (Hervorheben) */
export const IconHighlighter = (p: P) => (
  <Icon {...p}>
    <path d="M9 14l-3 3v3h3l3-3" />
    <path d="M9 14l6.5-9.5a2 2 0 0 1 2.8-.4l1.6 1.2a2 2 0 0 1 .4 2.8L14 17z" />
  </Icon>
);
/** Bleistift (spitz, mit Hülse) */
export const IconPencilTip = (p: P) => (
  <Icon {...p}>
    <path d="M4 20l1.5-5L16 4.5a2.1 2.1 0 0 1 3 3L8.5 18z" />
    <path d="M4 20l3.5-1.2M14 6.5l3 3" />
  </Icon>
);
/** Filzstift */
export const IconMarker = (p: P) => (
  <Icon {...p}>
    <path d="M6 18l-2 2h4l1.5-1.5" />
    <path d="M6 18l2-5 8.5-8.5a2.1 2.1 0 0 1 3 3L11 16z" />
  </Icon>
);
/** Unterprozess-/Formen-Symbol für Flussdiagramme */
export const IconFlowchart = (p: P) => (
  <Icon {...p}>
    <rect x="3" y="3" width="8" height="6" rx="1.5" />
    <path d="M17 13l4 4-4 4-4-4z" />
    <path d="M7 9v4a2 2 0 0 0 2 2h4" />
  </Icon>
);

export const IconLean = (p: P) => (
  <Icon {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M12 4v16M3 12h18" />
    <path d="M6 8h3M15 8h3M6 16h3" />
  </Icon>
);

export const IconFitView = (p: P) => (
  <Icon {...p}>
    <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />
    <rect x="8.5" y="8.5" width="7" height="7" rx="1.5" />
  </Icon>
);

/** Stil: Deckkraft (halb gefüllter Kreis) */
export const IconOpacity = (p: P) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none" />
  </Icon>
);
/** Kante rund */
export const IconCornerRound = (p: P) => (
  <Icon {...p}>
    <path d="M5 19V11a6 6 0 0 1 6-6h8" />
  </Icon>
);
/** Kante eckig */
export const IconCornerSharp = (p: P) => (
  <Icon {...p}>
    <path d="M5 19V5h14" />
  </Icon>
);

export const IconCalendar = (p: P) => (
  <Icon {...p}>
    <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
    <path d="M3.5 10h17M8 3v4M16 3v4M7.5 14h4M10 17h6" />
  </Icon>
);

export const IconTimer = (p: P) => (
  <Icon {...p}>
    <circle cx="12" cy="13.5" r="7.5" />
    <path d="M12 9.5v4l2.6 1.6M9.5 2.5h5M12 2.5V6" />
  </Icon>
);

/** Alle zu mir holen: Personen ziehen zu einem Punkt */
export const IconGather = (p: P) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="2.6" />
    <path d="M3.5 5.5l4 4M20.5 5.5l-4 4M3.5 18.5l4-4M20.5 18.5l-4-4" />
    <path d="M7.5 6.5v3h-3M16.5 6.5v3h3M7.5 17.5v-3h-3M16.5 17.5v-3h3" />
  </Icon>
);

/** Hintergrund (Papier mit Punktraster) */
export const IconPaper = (p: P) => (
  <Icon {...p}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
    <path d="M8 8h.01M12 8h.01M16 8h.01M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01" strokeWidth={2.6} />
  </Icon>
);

export const IconPause = (p: P) => (
  <Icon {...p}>
    <path d="M9 6v12M15 6v12" strokeWidth={2.4} />
  </Icon>
);

export const IconStop = (p: P) => (
  <Icon {...p}>
    <rect x="6.5" y="6.5" width="11" height="11" rx="2" />
  </Icon>
);

export const IconLock = (p: P) => (
  <Icon {...p}>
    <rect x="5" y="10.5" width="14" height="10" rx="2.2" />
    <path d="M8.5 10.5V7.8a3.5 3.5 0 0 1 7 0v2.7" />
  </Icon>
);

export const IconUnlock = (p: P) => (
  <Icon {...p}>
    <rect x="5" y="10.5" width="14" height="10" rx="2.2" />
    <path d="M8.5 10.5V7.8a3.5 3.5 0 0 1 6.6-1.6" />
  </Icon>
);

export const IconEye = (p: P) => (
  <Icon {...p}>
    <path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="2.8" />
  </Icon>
);

export const IconEyeOff = (p: P) => (
  <Icon {...p}>
    <path d="M4 4l16 16" />
    <path d="M9.9 6.1A9.4 9.4 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.9 3.7M6.4 7.5A16.5 16.5 0 0 0 2.5 12S6 18.5 12 18.5a9 9 0 0 0 4.1-1" />
  </Icon>
);
