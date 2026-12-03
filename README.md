# DevBridge (v0.1 — M3 Manual Capture & Transcript Import)

DevBridge is a local-first browser extension (Manifest V3) that connects context across AI assistants and coding agents.

## Current status (Milestone 3)

Implemented:
- Manifest V3 popup UI (`public/manifest.json` with `"permissions": ["activeTab", "scripting"]`, zero permanent `host_permissions`, no background service worker).
- Local-first project management: create, view, rename, edit brief, and delete projects (cascading to project conversations, captures, and messages) with explicit confirmation.
- IndexedDB schema v2 (`devbridge_db`) with safe `v1 -> v2` migration (`projects`, `conversations`, `captures`, `messages` stores), immutable messages, and SHA-256 deduplication.
- Project-scoped Conversation Library UI and JSON backup/restore (`skip` / `merge` / `overwrite`).
- Manual ChatGPT active-tab DOM capture (multi-strategy read-only extractor, streaming refusal, `partial` detection, preview & confirmation) and manual Paste Transcript fallback (`ChatGPT`, `Claude`, `Gemini`, `Other`).
  - *Note:* Live Guest/Octane DOM extraction is verified; authenticated ChatGPT DOM selectors still require live-account verification in your browser.

Not yet implemented (upcoming milestones):
- Decision & open-question curation ledger (M4).
- Context package, preview/copy, one tested composer-only insert adapter, and Markdown IDE export (M5).
- Hardening, permission/network audit, and release documentation (M6).

## Documentation

Agent instructions live at [AGENTS.md](AGENTS.md). Reconciled architecture, specs, roadmap, open decisions, and historical baseline documents (`REQUIREMENTS.md`, `ANTIGRAVITY_START_PROMPT.md`) are under `docs/`.

## Local data & limitations

- All project data is stored locally in your browser profile's IndexedDB (`devbridge_db`).
- No remote backend, cloud sync, telemetry, or network interception is used.
- Browser storage is **not** application-level encrypted.
- Deleting a project permanently removes it from local IndexedDB.

## Commands

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run build
```

## Loading in Chromium (unpacked extension)

1. Run `npm run build` to generate `dist/`.
2. Open `chrome://extensions` (or `edge://extensions`) and enable **Developer mode**.
3. Click **Load unpacked** and select the `dist/` folder.
