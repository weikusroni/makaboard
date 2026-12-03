<p align="center"><img src="client/public/logo.svg" alt="MakaBoard" width="440"></p>

<p align="center"><b>A self-hosted, open-source whiteboard for teams – a lightweight alternative to Miro.</b><br>
Sticky notes, tables, mind maps, flowcharts, files, videos and Power BI reports on one infinite canvas,
live with your colleagues, on your own server, with single sign-on via Keycloak.</p>

Deutsch: [README.de.md](README.de.md)

![Board](docs/screenshots/board.png)

## Features

- **Infinite canvas** built on [Excalidraw](https://github.com/excalidraw/excalidraw): shapes, arrows, frames, flowcharts, freehand, text, images
- **Sticky notes that look like sticky notes**: dotted paper, soft shadows, handwriting font, 8 colours, drag them from the toolbark
- **Tables like in Miro**: double-click or just start typing in a cell, Tab to the next one (a new row appears at the end), arrow keys between cells, rows/columns from the toolbar, paste a range from Excel to get a table
- **Miro-style handling**: one toolbar on the left, connection dots on sticky notes and shapes – drag to connect with a curved arrow that follows when you move things, or drop in empty space to create the next note
- **Value stream mapping**: all common VSM symbols (process, data box, inventory, push/pull, supermarket, FIFO, kanbans, heijunka, kaizen burst, timeline …) and a ready-made current-state skeleton
- **See who is working on what**: live cursors with names, coloured outlines and name tags on what others have selected (with a pencil while they type), text appears as they type
- **Reactions** 👍 ❤️ 😂 😮 🎉 👀 ✅ ❓ 👎 🔥 on sticky notes and cards – also for read-only users, e.g. as a read receipt
- **Files with real previews**: PDF (first page), Word (text), Excel (table), PowerPoint (first slide); open PDFs, images and videos on the board
- **Links, videos, Power BI**: YouTube/Vimeo play on the board, Power BI reports are embedded live (everyone signs in with their own account), SharePoint/Office and web links become cards
- **Mind maps** from a plain outline, extend with Alt + → / Alt + ↓
- **Share each board** with people as viewer or editor; "My boards" and "Shared with me"; optional team rooms with owner/editor/viewer roles. Enforced on the server for every request and every live change, changes apply instantly
- **Single sign-on** with Keycloak (OpenID Connect, PKCE), sessions in PostgreSQL
- **One `docker compose up`**: app + PostgreSQL, automatic migrations, backup/restore scripts

| Tables | Reactions | Who is typing |
|---|---|---|
| ![Table](docs/screenshots/table.png) | ![Reactions](docs/screenshots/reactions.png) | ![Presence](docs/screenshots/presence.png) |

| Sticky notes | Files |
|---|---|
| ![Sticky notes](docs/screenshots/sticky-notes.png) | ![Files](docs/screenshots/files.png) |

## Quick start

```bash
cp .env.example .env      # set APP_BASE_URL, SESSION_SECRET, POSTGRES_PASSWORD, OIDC_*
docker compose up -d --build
```

Put a reverse proxy with HTTPS and WebSocket support in front of it (examples in `deploy/`).
Keycloak client setup, operations and troubleshooting are described step by step in the German guide [README.de.md](README.de.md).
Without Keycloak you can try it locally with `AUTH_MODE=dev` (no passwords – never in production).

## Development

```bash
npm install
cp .env.dev.example .env.dev   # local PostgreSQL, AUTH_MODE=dev
npm run dev:server
npm run dev:client   # http://localhost:5173
npm run build
```

End-to-end tests: 87 checks in real Chrome with four users and a mock OIDC provider – see `tests/e2e.cjs` and README.de.md.
The repository ships an agent skill in `.claude/skills/` (Emil Kowalski's `apple-design`, MIT) that Claude Code and GitHub Copilot pick up automatically.

Stack: Node.js 22, Express 5, Socket.IO, openid-client, PostgreSQL, React 19, Vite, Excalidraw 0.18, pdf.js.

## Where it is heading

The idea is a whiteboard for **lean teams** on the shop floor, not just another Miro copy:

1. **Lean toolkit** (value stream mapping is in) – problem-solving story (4 quadrants, A1/B1 print), 5-Why tree, Ishikawa, SIPOC, Kata coaching card, Makigami, process map
2. **AI assistant (optional)** – any OpenAI-compatible endpoint (Open WebUI, Ollama, Azure): review a problem-solving story, rephrase text
3. **Problem database** – problem-solving stories stored as structured data with embeddings (pgvector): "have we had this before?"
4. **Actions to tasks** – export, then one connector (Planner or Jira)

Issues and pull requests are welcome – see [CONTRIBUTING.md](CONTRIBUTING.md).

## Status

A working version covered by automated end-to-end tests, written with heavy help from an AI assistant (Claude).
Shared as-is, without guaranteed maintenance.

## License

MIT – see [LICENSE](LICENSE). Uses Excalidraw (MIT), pdf.js (Apache 2.0) and the Archivo font (SIL OFL), among others.

Miro is a trademark of its respective owner. MakaBoard is an independent project and is not affiliated with or endorsed by Miro.
