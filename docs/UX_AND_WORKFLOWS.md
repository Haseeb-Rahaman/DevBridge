# UX_AND_WORKFLOWS.md — DevBridge v0.1

This document separates **implemented M1–M2 UI**, **planned M3–M5 workflows**, and **unapproved historical Claude UI proposals**.

## 1. Current navigation and UI surface (`IMPLEMENTED M1–M2`)

- **Surface:** Manifest V3 extension popup (`public/manifest.json` -> `action.default_popup: "index.html"`), implemented in React (`src/panel/App.tsx`). No `sidePanel` or separate extension library tab is wired yet (`OD-21`).
- **Implemented screens & components:**
  1. **Projects workspace (`App.tsx`, `CreateProjectForm.tsx`, `ProjectDetail.tsx`):**
     - Sidebar project list with count badge, brief snippet preview, and selection state.
     - Empty state on first run (`"No projects yet"` -> `"Create your first project"`).
     - Storage load failure state with `"Retry"` and inline action error banner.
     - Project creation form with live character counters (`80` name / `2000` brief) and duplicate/required validation.
     - Inline project rename with validation.
     - Brief editor with `"Unsaved changes"` / `"Saved locally"` / `"Up to date"` status and `"Discard changes"`.
     - Explicit delete confirmation dialog (`role="alertdialog"`) explaining permanent cascade removal of project, brief, conversations, captures, and messages.
  2. **Project-scoped Conversation Library (`ConversationLibrary.tsx`):**
     - Lists conversations for the selected project with **title**, **platform badge**, **capture timestamp**, and **message count**.
     - Clearly labelled `"Load sample fixture"` button for local UI preview (no live capture in M2).
     - Conversation viewer with back button, source URL rendered as inert text, snapshot dropdown selector (when multiple snapshots exist), ordered immutable messages in plain-text `<pre>` cards with role badge + hash prefix, and confirmed conversation delete.
     - Empty state and retryable error state.
  3. **JSON Backup & Restore (`BackupRestorePanel.tsx`):**
     - One-click `"Export JSON backup"` downloading `devbridge-backup-YYYY-MM-DD.json`.
     - File upload (`accept=".json,application/json"`) validating schema before touching storage, displaying malformed-file errors immediately.
     - Import preview showing exported date, incoming counts, and ID/name project conflicts + conversation conflicts.
     - Explicit conflict strategy radio selection (`Skip conflicts`, `Merge into existing`, `Overwrite conflicting`) and explicit `"Confirm restore"` / `"Cancel"`.

## 2. Planned workflows (M3–M5 per `REQUIREMENTS.md`)

### M3 — Manual ChatGPT capture (`PLANNED`)
1. User opens a ChatGPT conversation page and triggers **Save to project**.
2. Extension detects page state:
   - Unsupported page -> clear unsupported message.
   - Streaming/generating -> refuse capture with visible message; no save.
   - Zero messages / changed DOM -> clear diagnostic failure; save nothing silently.
   - Partial/visible-only extraction -> label explicitly as `partial` (never imply complete).
3. Preview shows platform (`ChatGPT`), conversation title, message count, and extraction status (`complete` or `partial`).
4. User selects an existing project or creates a new project and clicks confirm.
5. Capture saves through `ConversationRepository.saveCapture`, reporting `initial`, `unchanged` (0 duplicates), `appended`, or `modified` clearly.

### M4 — Decision ledger (`PLANNED`)
1. In the conversation viewer, user marks messages as **Decision candidate** or **Open question** with an optional user note.
2. AI-proposed or newly marked candidate items carry explicit status (`proposed`, `approved`, `rejected`, `superseded`) and source platform attribution.
3. Approval requires an explicit user action and records UTC timestamp (`OD-05` open on whether one-click or two-step).
4. Superseding marks the older decision `superseded` while linking provenance without erasing it.

### M5 — Context package & IDE Markdown export (`PLANNED`)
1. **Assistant transfer:** User selects approved decisions, selected open questions, and source excerpts; generates a deterministic project-scoped package; previews and edits exact text; copies to clipboard (guaranteed fallback) or uses one tested composer-only insert adapter (never sends; failure preserves preview and offers copy).
2. **IDE Markdown export:** User exports a concise Markdown file containing project name, generation timestamp, approved decisions, selected open questions, source references/dates, static-snapshot warning, and untrusted-source warning; output size is displayed and never silently truncated; user manually places the file in the repository (`VT-05` required before claiming auto-discovery).

## 3. Historical Claude UI proposals NOT in current baseline (`OPEN`)

- Separate Chrome `sidePanel` + full-page library view (`OD-21`).
- Global keyword search screen (`OD-23`).
- Paste-a-transcript importer screen (`OD-15`).
- Separate message `pin` UI control (`OD-17`).

## 4. State matrix

| Surface | Empty | Loading | Success | Failure |
|---|---|---|---|---|
| Projects (`IMPLEMENTED M1`) | "No projects yet" + create | "Loading local projects..." | Sidebar + detail workspace | Load error + "Retry"; inline validation / action alerts |
| Conversation Library (`IMPLEMENTED M2`) | "No conversations saved..." + optional sample fixture | "Loading conversations..." / "Loading messages..." | List + snapshot/message viewer | Load error + "Retry"; action error alert |
| JSON Backup/Restore (`IMPLEMENTED M2`) | Idle upload/export | Disabled busy state | Export counts / Import preview -> Restore summary | Malformed JSON / schema mismatch / broken reference alert |
| ChatGPT Capture (`PLANNED M3`) | Unsupported page notice | Inspecting / capturing | Preview -> Saved diff summary | Streaming refusal / partial notice / adapter failure |
| Decision Ledger (`PLANNED M4`) | No marks yet | — | Status-filtered ledger | Validation / missing source notice |
| Package & Export (`PLANNED M5`) | No approved items selected | — | Editable preview + size display | Insert failed -> copy fallback preserved |
