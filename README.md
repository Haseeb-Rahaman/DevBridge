# DevBridge (v0.1 — M1 Foundation)

DevBridge is a local-first browser extension (Manifest V3) that connects context across AI assistants and coding agents.

## Current status (Milestone 1)

Implemented:
- Manifest V3 extension UI (`public/manifest.json` with zero extra permissions in M1).
- Local-first project management: create, view, rename, edit brief, and delete projects with explicit confirmation.
- Persistent browser storage via IndexedDB (`src/storage/projectRepository.ts`) behind a repository interface.
- Domain validation and unit/storage/UI tests.

Not yet implemented (upcoming milestones):
- Conversation library, deduplication, and JSON backup/restore (M2).
- Manual conversation capture (M3).
- Decision & open-question curation ledger (M4).
- Cross-assistant context package and Markdown IDE export (M5).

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
