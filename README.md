<p align="center"><img src="client/public/logo.svg" alt="MakaBoard" width="440"></p>

<p align="center"><b>A self-hosted, open-source whiteboard for teams – a lightweight alternative to Miro.</b><br>
Sticky notes, tables, mind maps, flowcharts, files, videos and Power BI reports on one infinite canvas,
live with your colleagues, on your own server, with single sign-on via Keycloak.</p>

Deutsch: [README.de.md](README.de.md)

![Board](docs/screenshots/board.png)

**MakaBoard in 70 seconds** (German voice-over and subtitles) – click the picture to play:

[![MakaBoard product video](docs/media/makaboard-demo.jpg)](docs/media/makaboard-demo.mp4)

## Features

- **Infinite canvas** built on [Excalidraw](https://github.com/excalidraw/excalidraw): shapes, arrows, frames (with fill colour – the fill never swallows clicks; frames are picked at their edge or title), freehand, text, images with a frame style (line, passe-partout, instant photo, shadow, lifted)
- **Facilitation** (top right, for editors): a **timer** everyone sees (presets or custom, pause, +1 min, gong at the end), **bring everyone to me**, and the **board background** (dots, grid or plain, ten colours or your own). On frames: **lock** an area and **hide** a frame from viewers to reveal it step by step while presenting – hidden content is never sent to viewers by the server
- **Drop an `.excalidraw` file** to insert its shapes, texts and arrows as editable elements; **HTML pages** are embedded live in a sandbox without access to the board, the session or storage
- **Flowcharts**: 17 shapes (start/end, process, decision, data, document, subprocess, database, manual input, preparation, delay, connector, off-page, merge …) – click to place or drag onto the board, then just type
- **Sticky notes that look like sticky notes**: dotted paper, soft shadows, handwriting font, 8 colours, drag them from the toolbar
- **Just start typing**: select a sticky note, shape, arrow or frame and type – the text is replaced instead of triggering tool shortcuts (like Miro)
- **Text formatting**: font (6 fonts), size, bold, italic, underline, alignment, colour and highlight – applied to the whole text of an element
- **Pens**: felt pen, pencil and highlighter in three sizes with their own colours
- **Tables like in Miro**: double-click or just start typing in a cell, Tab to the next one (a new row appears at the end), arrow keys between cells, insert rows/columns anywhere with the + handles next to a selected table, paste a range from Excel to get a table
- **Miro-style connectors**: one toolbar on the left, connection dots on sticky notes and shapes – drag to connect; snap points (side midpoints and corners) appear on the target and on any arrow you draw. Arrows stay docked at their point and keep a bend you give them when you move things; drop in empty space and pick what to create there (same shape, sticky note, process, decision, person, …). Arrows enter shapes at a right angle (curves too), and a new connection copies the look of the element's existing one (a line stays a line, an arrow stays an arrow). Line options: straight, curved or elbow, solid/dashed/dotted, three widths, arrowheads at both ends, reverse
- **Laser pointer** (K), also for read-only users; **search** (Ctrl+F) with a hit list over texts, sticky notes, tables, frame names, files and links
- **Print / PDF in vector quality** (Ctrl+P): whole board, selection, visible area, a frame or a dragged area on A4–A0, B2 or B1 – fitted to one page or as a poster across several pages with glue margins. “Save as PDF” in the browser’s print dialog gives a vector PDF (real text, sharp at any zoom)
- **Date and initials on sticky notes** – only if switched on when the note is created; nothing about the author is stored otherwise, and it cannot be added later
- **More menu (⋯)** in the context toolbar: bring to front/back, forward/backward, duplicate, attach link, delete
- **Style** in the context toolbar: opacity 0–100 % for one or many objects (text and sticky-note stamps follow, frames excluded) and rounded/sharp corners for rectangles, diamonds and sticky notes – one undo step per change
- **Align and distribute** several selected objects from the context toolbar (groups stay whole, frames take their content, docked arrows follow)
- **Personal library**: save a selection as a reusable item and drag it into any board – stored per person on the server (images are not included; links to excalidraw.com are hidden so content stays in-house)
- **Fit to content**: "Alles" button next to the zoom shows the whole board
- **Lean templates** (orange "Lean" button, menu with previews): problem-solving story laid out like the A3/B1 paper form (header with topic, goal, team, facilitator, date, number; quadrants clockwise 1 problem → 2 cause with a large 5-Why grid or an Ishikawa 6M fishbone → 3 action table → 4 effectiveness check), SIPOC (supplier, input, process, output, customer – add or remove columns), a timeline (Gantt) for any date range in days (weekends shaded), ISO calendar weeks, months or quarters – one row per task, bars and milestones snap to the time grid after dragging, a rectangle drawn into a row becomes a bar, a red line marks today, and the time scale can be switched later without losing dates, Kata storyboard with the five coaching questions and a PDCA log, DMAIC in rounds (hypothesis, measure, analyse, improve, control, "next round" loop and round log), Makigami (swimlanes per role with times, problems, ideas, KPIs), process mapping (departments × steps with execution and lead time per step, totals, legend and KPIs); IT architecture: OSI reference model (7 layers with icon, meaning, data unit and examples, columns for your systems, TCP/IP mapping), a worked OSI example (web app with database built from flowchart shapes incl. person and database) and a data lakehouse reference (sources → ingestion → bronze → silver → gold → serving → consumption, domains as columns); insert or remove columns and lanes with + / − on the selected frame – everything behind moves along and the frame grows – fields are locked so sticky notes can go on top; move, resize (fields, boxes and tables grow with the frame; sticky notes and other content inside move along) and delete the whole template via its frame; anything placed fully inside a template frame belongs to it, and template tables always fill their field; download a filled-in template as an A3 PDF from the frame toolbar
- **Value stream mapping**: all common VSM symbols (process, data box, inventory, push/pull, supermarket, FIFO, kanbans, heijunka, kaizen burst, timeline …) with previews in the menu, drag them onto the board, and current-state skeletons in three sizes (2, 4 or 6 processes) with matching data boxes and timeline
- **See who is working on what**: live cursors with names, coloured outlines and name tags on what others have selected (with a pencil while they type), text appears as they type
- **Reactions** 👍 ❤️ 😂 😮 🎉 👀 ✅ ❓ 👎 🔥 on sticky notes and cards – also for read-only users, e.g. as a read receipt
- **Files with real previews**: PDF (first page), Word (text), Excel (table), PowerPoint (first slide); open PDFs, images and videos on the board
- **Links, videos, Power BI**: YouTube/Vimeo play on the board, Power BI reports are embedded live (everyone signs in with their own account), SharePoint/Office and web links become cards
- **Mind maps** from a template picker with previews (blank, brainstorming, project plan, 6M causes, meeting, SWOT) and a pre-fill outline editor, or from a pasted outline, with smooth curved branches (older mind maps are converted when opened); extend with the + dots or Alt + → / Alt + ↓
- **Share each board** with people as viewer or editor; "My boards" and "Shared with me"; optional team rooms with owner/editor/viewer roles. Enforced on the server for every request and every live change, changes apply instantly
- **Single sign-on** with Keycloak (OpenID Connect, PKCE), sessions in PostgreSQL
- **One `docker compose up`**: app + PostgreSQL, automatic migrations, backup/restore scripts

| Tables | Reactions | Who is typing |
|---|---|---|
| ![Table](docs/screenshots/table.png) | ![Reactions](docs/screenshots/reactions.png) | ![Presence](docs/screenshots/presence.png) |

| Sticky notes | Files |
|---|---|
| ![Sticky notes](docs/screenshots/sticky-notes.png) | ![Files](docs/screenshots/files.png) |

| Lean templates (problem-solving story with 5-Why tree) | Print / PDF up to A0 |
|---|---|
| ![Lean template](docs/screenshots/lean.png) | ![Print dialog](docs/screenshots/print.png) |

Screenshots and video are generated from a real browser session: `npm run demo:screenshots`, `npm run demo:video` (see `docs/DEMOVIDEO.md`).

Security notes: permissions are checked on the server for every request and live change; an e-mail address only counts (for shares and `ADMIN_USERS`) when the identity provider does not report it as unverified (`email_verified=false`). Uploaded HTML is served with a `sandbox` CSP without `allow-same-origin` and `connect-src 'none'`. Hidden frames are filtered out on the server for viewers (join, live updates, images, reactions, thumbnail).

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

End-to-end tests: 163 checks in real Chrome with several users and a mock OIDC provider – see `tests/e2e.cjs` and README.de.md. GitHub Actions (`.github/workflows/ci.yml`) runs type checks, unit tests (`npm test`, Vitest), `npm audit`, build and the end-to-end test on every push. Test plan: `docs/TESTS.md` (German).

Product video: `npm run demo:video` plays a scripted tour in real Chrome and cuts a 1080p MP4 with voice-over (own recording or local Piper TTS), generated background music and captions – see `docs/DEMOVIDEO.md` (German).

Abuse protection: login attempts per IP, API requests per user and upload volume per user and hour are limited (`LOGIN_RATE_LIMIT_PER_MIN`, `API_RATE_LIMIT_PER_MIN`, `UPLOAD_MB_PER_HOUR`).
The repository ships an agent skill in `.claude/skills/` (Emil Kowalski's `apple-design`, MIT) that Claude Code and GitHub Copilot pick up automatically.

Stack: Node.js 22, Express 5, Socket.IO, openid-client, PostgreSQL, React 19, Vite, Excalidraw 0.18, pdf.js.

## Where it is heading

The idea is a whiteboard for **lean teams** on the shop floor, not just another Miro copy:

1. **Lean toolkit** (value stream mapping, problem-solving story, 5-Why tree, Ishikawa, Kata storyboard, DMAIC, Makigami, process mapping, SIPOC, timeline/Gantt, OSI reference model and data lakehouse are in) and **facilitation** (timer, bring everyone to me, lock and hide frames are in) – next: guest links with limited rights
2. **AI assistant (optional)** – board tools on the server (read a board or selection as structured text, insert diagrams with the board's own shapes), exposed as an MCP server for Open WebUI and as a chat panel in the board (any OpenAI-compatible endpoint: Open WebUI, Ollama, Azure): "summarise this board", "turn this problem-solving story into an info mail", "draw the process"
3. **Problem database** – problem-solving stories stored as structured data with embeddings (pgvector): "have we had this before?"
4. **Actions to tasks** – export, then one connector (Planner or Jira)

Issues and pull requests are welcome – see [CONTRIBUTING.md](CONTRIBUTING.md).

## Status

A working version covered by automated end-to-end tests, written with heavy help from an AI assistant (Claude).
Shared as-is, without guaranteed maintenance.

## License

MIT – see [LICENSE](LICENSE). Uses Excalidraw (MIT), pdf.js (Apache 2.0) and the Archivo font (SIL OFL), among others.
The bold/italic/underlined text styles are derived from Nunito and Arimo (SIL OFL 1.1, see `client/src/fonts/OFL.txt`; generated with `scripts/make-font-variants.py`).

Miro is a trademark of its respective owner. MakaBoard is an independent project and is not affiliated with or endorsed by Miro.
