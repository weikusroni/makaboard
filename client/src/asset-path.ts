// Excalidraw lädt Schriften sonst von einem externen CDN. Wir liefern sie selbst aus (/fonts/…).
declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string | string[];
  }
}

window.EXCALIDRAW_ASSET_PATH = "/";

export {};
