import { defineConfig } from "vitest/config";

// Schnelle Einzeltests für reine Logik (ohne Browser und ohne Datenbank).
export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
    setupFiles: ["tests/unit/setup-dom.ts"],
    // Excalidraw nutzt Importe ohne Dateiendung – Vite muss es selbst übersetzen
    server: { deps: { inline: ["@excalidraw/excalidraw"] } },
    env: {
      APP_BASE_URL: "http://localhost:3000",
      DATABASE_URL: "postgres://unused@localhost:1/unused",
      SESSION_SECRET: "unit-test-secret-unit-test-secret-0123",
      AUTH_MODE: "dev",
      UPLOAD_MB_PER_HOUR: "10",
    },
  },
});
