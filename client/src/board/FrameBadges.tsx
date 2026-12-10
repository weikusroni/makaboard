import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useState } from "react";

import { IconEye, IconEyeOff, IconLock, IconUnlock } from "../components/icons";
import { isHiddenFrame, isLockedArea, lockAreas, setFramesHidden } from "../tools/moderation";

interface Badge {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
  locked: boolean;
  hidden: boolean;
}

/**
 * Plaketten an gesperrten und verborgenen Rahmen. Die Moderation entsperrt bzw. blendet hier ein
 * (gesperrte Rahmen lassen sich nicht mehr anklicken). Verborgene Rahmen sieht nur die Moderation –
 * mit Schraffur, damit klar ist, dass Leser und Gäste sie nicht sehen.
 */
export function FrameBadges({ api, canModerate }: { api: ExcalidrawImperativeAPI | null; canModerate: boolean }) {
  const [badges, setBadges] = useState<Badge[]>([]);
  useEffect(() => {
    if (!api) return;
    let frame = 0;
    let last = "";
    const update = () => {
      frame = 0;
      const s = api.getAppState();
      const z = s.zoom.value;
      const next: Badge[] = [];
      for (const el of api.getSceneElements()) {
        if (el.type !== "frame") continue;
        const locked = isLockedArea(el);
        const hidden = isHiddenFrame(el);
        if (!locked && !hidden) continue;
        const left = (el.x + s.scrollX) * z;
        const top = (el.y + s.scrollY) * z;
        const width = el.width * z;
        const height = el.height * z;
        if (left > s.width || top > s.height || left + width < 0 || top + height < 0) continue;
        next.push({ id: el.id, left, top, width, height, locked, hidden });
      }
      const key = JSON.stringify(next.map((b) => [b.id, Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height), b.locked, b.hidden]));
      if (key !== last) {
        last = key;
        setBadges(next);
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const off = api.onChange(schedule);
    schedule();
    return () => {
      off();
      cancelAnimationFrame(frame);
    };
  }, [api]);

  if (!api || !badges.length) return null;
  return (
    <div className="frame-badges">
      {badges.map((b) => (
        <div key={b.id}>
          {b.hidden && <div className="frame-veil" style={{ left: b.left, top: b.top, width: b.width, height: b.height }} aria-hidden="true" />}
          <div className="frame-badge" style={{ left: b.left + b.width, top: b.top }}>
            {b.hidden && (
              <span className="frame-badge-pill hidden" title="Leser und Gäste sehen diesen Rahmen nicht">
                <IconEyeOff size={14} /> Verborgen
                {canModerate && (
                  <button type="button" className="frame-badge-btn" onClick={() => setFramesHidden(api, [b.id], false)} aria-label="Rahmen für alle einblenden">
                    <IconEye size={14} /> Einblenden
                  </button>
                )}
              </span>
            )}
            {b.locked && (
              <span className="frame-badge-pill locked" title="Gesperrter Bereich – lässt sich nicht verschieben">
                <IconLock size={14} /> Gesperrt
                {canModerate && (
                  <button type="button" className="frame-badge-btn" onClick={() => lockAreas(api, [b.id], false)} aria-label="Bereich entsperren">
                    <IconUnlock size={14} /> Entsperren
                  </button>
                )}
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
