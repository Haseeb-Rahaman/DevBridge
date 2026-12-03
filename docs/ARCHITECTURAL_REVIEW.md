# ARCHITECTURAL_REVIEW.md — Independent assessment (Reconciled to M1–M2)

These are reviewer observations (`[REC]`) kept separate from owner decisions. Updated after inspecting the actual M1–M2 codebase and tests.

## 1. Current codebase health (M1–M2)

The implemented foundation (`src/domain/`, `src/storage/`, `src/panel/`, `public/manifest.json`) is well-factored and strictly respects v0.1 local-first boundaries:
- **Zero premature complexity:** No daemon, no SQLite, no MCP, no network calls, no telemetry, and `"permissions": []` in `public/manifest.json`.
- **Clean separation of concerns:** Pure domain logic (`project.ts`, `hash.ts`, `conversation.ts`, `backup.ts`) has zero browser/React imports and is thoroughly unit tested.
- **Already solved several weaknesses from Claude's original review:**
  - Schema versioning (`DB_VERSION = 2`) and tested, abort-safe `v1 -> v2` migration exist (`src/storage/db.ts`, `db.test.ts`).
  - Immutable `Message` records + append-only `CaptureSnapshot.messageIds[]` eliminate Claude's R2/R3 mutable-derived-table ordinal-shift bug (`conversation.ts`, `conversationRepository.test.ts`).
  - Atomic hard cascade deletion with explicit confirmation exists (`projectRepository.ts`, `ProjectDetail.tsx`).
  - JSON backup/restore validates schema & foreign-key integrity and offers preview + `skip` / `merge` / `overwrite` strategies rather than blind replace-all (`backup.ts`, `BackupRestorePanel.tsx`).
  - Untrusted message text renders safely in React `<pre>` tags; `sourceUrl` validates `http:`/`https:` and renders as inert text.

## 2. Gaps and watch items before M3–M6

1. **Extension surface & popup lifecycle (M3 blocker — `OD-21`):**
   - Currently `index.html` runs inside `action.default_popup`. Browser extension popups close whenever focus leaves them (e.g. clicking back onto the ChatGPT page or scrolling). M3 capture preview/confirmation can still work smoothly if extraction runs on popup open (or via `sidePanel` / persistent state), but the owner should decide popup vs `sidePanel` before M3 coding (`VT-07`).
2. **Untested live ChatGPT DOM & terms (`VT-01`, `VT-02`):**
   - No ChatGPT DOM spike or scrubbed HTML fixture exists yet. Streaming detection, lazy-loaded long threads (`partial` detection), and thread ID/URL extraction remain unverified until `VT-02`.
3. **Unverified live browser persistence (`VT-08`):**
   - M1/M2 IndexedDB tests ran against `fake-indexeddb` in Vitest (`jsdom`). Behavior in a real Chromium profile across unpacked `dist/` reloads and extension ID stability should be checked manually (`VT-08`).
4. **M4 mark anchoring (`OD-22`):**
   - Even with immutable `Message` records, storing `textSnapshot` + `contentHash` + `captureId` on future `Mark` records is recommended so decision provenance survives future migrations or independent exports.
5. **M5 prompt-injection & IDE export safety (`VT-05`, `OD-20`):**
   - Workspace Markdown exports remain higher-risk than chat pastes because coding agents treat workspace rule files as instructions. Enforce approved-only decision export, explicit static-snapshot + untrusted-source warnings, and verify Antigravity loading/limits in a fresh session (`VT-05`) before claiming auto-discovery.
6. **Housekeeping items requiring owner confirmation:**
   - `package.json` declares `"license": "MIT"` while `OD-13` is open, and uses `^` dependency ranges (`package-lock.json` locks resolved versions) while earlier guidance mentioned exact pinning.

## 3. Recommended next steps (M3 readiness)

1. Owner resolves `OD-21` (M3 popup vs `sidePanel`, ChatGPT host permissions, and whether `CaptureSnapshot` needs `adapterVersion` / `captureNote` in `DB_VERSION = 3`), `OD-13` (licence), and `OD-24` (docs placement).
2. Execute `VT-02` (ChatGPT DOM inspection + scrubbed HTML fixtures) before writing production adapter code.
3. Implement M3 strictly for manual ChatGPT capture (do not add Gemini/Claude adapters in M3).
