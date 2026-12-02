// Kopiert die Excalidraw-Schriften in den Frontend-Ordner, damit sie vom eigenen Server
// geladen werden und kein externes CDN nötig ist (wichtig im Intranet).
import { cpSync, existsSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "node_modules/@excalidraw/excalidraw/dist/prod/fonts");
const target = path.join(root, "client/public/fonts");

if (!existsSync(source)) {
  console.error(`Excalidraw-Schriften nicht gefunden: ${source}`);
  process.exit(1);
}
rmSync(target, { recursive: true, force: true });
cpSync(source, target, { recursive: true });
console.log(`Excalidraw-Schriften kopiert nach ${path.relative(root, target)}`);
