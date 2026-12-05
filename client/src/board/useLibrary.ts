import { useHandleLibrary } from "@excalidraw/excalidraw";
import type { LibraryItems, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useMemo } from "react";

import { api } from "../api";

/**
 * Persönliche Bibliothek: Excalidraw verwaltet die Bausteine, gespeichert wird pro Person auf dem Server
 * (gilt in allen Boards). Bilder in Bausteinen werden nicht mitgespeichert – die liegen am Board.
 */
export function useLibrary(excalidraw: ExcalidrawImperativeAPI | null, onError: (text: string) => void) {
  const adapter = useMemo(
    () => ({
      load: async () => {
        try {
          const { libraryItems } = await api.library();
          return { libraryItems: libraryItems as LibraryItems };
        } catch {
          return null;
        }
      },
      save: async ({ libraryItems }: { libraryItems: LibraryItems }) => {
        try {
          await api.saveLibrary(libraryItems);
        } catch (err) {
          onError(err instanceof Error ? err.message : "Bibliothek konnte nicht gespeichert werden");
          throw err;
        }
      },
    }),
    [onError],
  );
  useHandleLibrary({ excalidrawAPI: excalidraw, adapter });
}
