# DevBridge (v0.1 — M2 Conversation Library & Storage Foundation)

DevBridge is a local-first browser extension (Manifest V3) that connects context across AI assistants and coding agents.

## Current status (Milestone 2)

Implemented:
- Manifest V3 extension UI (`public/manifest.json` with zero extra permissions in M1–M2).
- Local-first project management: create, view, rename, edit brief, and delete projects (cascading to project conversations, captures, and messages) with explicit confirmation.
- IndexedDB schema v2 (`devbridge_db`) with safe v1 -> v2 migration (`projects`, `conversations`, `captures`, `messages` stores).
- Conversation, capture snapshot, and immutable message domain models with SHA-256 content hashing and repeated-capture deduplication.
- Project-scoped Conversation Library UI and snapshot viewer.
- JSON backup export and schema-validated restore with preview and explicit `skip` / `merge` / `overwrite` conflict resolution.

Not yet implemented (upcoming milestones):
- Manual ChatGPT conversation capture (M3).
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
