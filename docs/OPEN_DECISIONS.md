# OPEN_DECISIONS.md — DevBridge

Each item lists the question, why it matters, options, recommendation (`[REC]`, not binding), and any required technical validation. The product owner decides; recommendations never override owner decisions or implemented baselines silently.

---
## OD-01 Product name
- **Why:** Historical PDF uses "AI Context Bridge" (and `REQUIREMENTS.md` header uses "AI Context Bridge"); the repository, `package.json` (`devbridge`), `public/manifest.json` (`DevBridge`), and user prompts use **DevBridge**. R3 noted `tochi-mba/ai-context-bridge` already uses the PDF name.
- **Options:** (a) Confirm `DevBridge`; (b) `AI Context Bridge` (name clash risk); (c) another name.
- **Rec [REC]:** Confirm `DevBridge` and check npm / Chrome Web Store availability before any publishing.
- **Status:** `OPEN` (currently `DevBridge` in repo).

## OD-02 Candidate platforms beyond ChatGPT capture (M3 vs M5)
- **Why:** `REQUIREMENTS.md` §4 specifies **ChatGPT** as the initial capture target (M3), lists Gemini/Claude composer insertion as unproven candidates for M5, and marks Claude capture as optional/separate spike. Claude's R3 docs assumed Gemini capture + insert and Claude insert in v0.1.
- **Options:** (a) Follow `REQUIREMENTS.md`: M3 ChatGPT capture only, M5 one tested composer-only insertion adapter (Gemini or Claude based on `VT-03`/`VT-04`); (b) expand M3/M5 scope.
- **Rec [REC]:** Follow (a); validate one insertion target via spike before committing.
- **Status:** `OPEN` for M5 target selection (`VT-03`/`VT-04`).

## OD-03 Pre-code M0 gates (historical Claude R2/R3 conflict)
- **Why:** Claude R2 (no-code value test) and R3 (half-day external repo audit) conflicted on M0 order. M1 and M2 have already been implemented independently from scratch.
- **Status:** **Superseded for M1–M2**; optional qualitative value testing (`VT-16`) or external reference review (`VT-10`) remains at owner discretion prior to M3/M5.

## OD-04 Build tooling (`Vite` vs `WXT`)
- **Why:** Historical docs left Vite vs WXT open.
- **Current repo state:** M1–M2 are implemented and verified on **Vite 8 + React 19 + TypeScript 6 + Vitest 5** (`package.json`, `vite.config.ts`).
- **Question:** Keep plain Vite for M3+ (including content script entry points) or evaluate WXT/CRXJS if multi-entry MV3 bundling becomes complex?
- **Rec [REC]:** Keep Vite unless M3 content-script bundling introduces concrete friction.
- **Status:** `OPEN` (Vite currently implemented).

## OD-05 Semantics of "mark" and approval (M4)
- **Why:** `REQUIREMENTS.md` §2 specifies states `proposed | approved | rejected | superseded` and that approval requires an explicit user action + timestamp, and AI proposals remain `proposed`.
- **Status:** **Resolved by owner for M4 (Option a).** All `decision_candidate` marks start in `proposed` status (`src/domain/mark.ts`) and require an explicit user **Approve** action in the Decision Ledger UI recording `approvedAt`.

## OD-06 Antigravity Markdown export path and name (M5)
- **Why:** `REQUIREMENTS.md` §2 warns not to assume Antigravity discovers a particular filename/path or size limit until verified in a fresh session (`VT-05`). Candidate paths from R3: `.agents/rules/*.md`, `GEMINI.md`, `AGENTS.md`.
- **Options:** Recommend `.agents/rules/project-context.md` (avoids colliding with DevBridge repo's root `AGENTS.md`), or let user choose filename at download time.
- **Rec [REC]:** Default download filename `devbridge-project-context.md` with manual repo-placement guidance pending `VT-05`.
- **Status:** `OPEN` (`VALIDATION REQUIRED: VT-05`).

## OD-07 Browser storage durability (`persistent-storage` / `unlimitedStorage` / reminders)
- **Why:** Browser site-data clearing deletes IndexedDB. M2 added JSON backup/restore (`BackupRestorePanel.tsx`).
- **Options:** (a) JSON backup/restore only; (b) also call `navigator.storage.persist()`; (c) also add `unlimitedStorage` permission or backup reminders.
- **Rec [REC]:** Evaluate `navigator.storage.persist()` and backup reminder in M6 (`VT-08`); avoid adding `unlimitedStorage` unless needed.
- **Status:** `OPEN`.

## OD-08 Post-v0.1 Local Companion Bridge, SQLite mirror & MCP interface (`M7`)
- **Why:** Daemon, SQLite, and MCP are excluded from v0.1 (`REQUIREMENTS.md` §6), while direct IDE/agent integration (Google Antigravity, Claude Code / Desktop, OpenAI Codex, other MCP clients) is a first-class post-v0.1 roadmap capability (`M7`, `docs/IDE_AND_AGENT_INTEGRATION.md`).
- **Options (post-v0.1 M7):**
  - **Bridge transport:** (a) Browser Native Messaging host (no open TCP port, OS-enforced `allowed_origins` bound to extension ID, requires 1 MB message chunking + per-browser host registration); vs (b) Hardened `127.0.0.1` local HTTP server (loopback-only, startup bearer token, strict `Origin` allowlist returning `403` to stop DNS rebinding, `Host` header check).
  - **Project isolation:** Strict per-project isolation enforced (`--project <project-id>` binding + explicit per-project opt-in; no cross-project access).
  - **MCP interface (`devbridge-mcp`):** Optional local `stdio` MCP server (with `M5` Markdown export retained as a full fallback) separating read-only retrieval from `proposed`-only write tools (human approval required for all decision changes; never auto-approve, overwrite, or delete).
- **Rec [REC]:** Keep v0.1 browser-extension-only (`M1–M6`, using M5 static Markdown packages as Stage 1); adopt local `stdio` MCP (`devbridge-mcp`) + SQLite WAL mirror in post-v0.1 `M7` after v0.1 validation, deciding Native Messaging vs hardened `127.0.0.1` HTTP with owner sign-off.
- **Status:** `OPEN` (**Deferred post-v0.1 `M7`**; revisit only with owner approval after v0.1 validation).

## OD-09 Audit trail (`markEvents`) and delivery log (`context_deliveries`)
- **Why:** Historical R1 included append-only event & delivery logs; R2 dropped them.
- **Options:** (a) Keep M4/M5 minimal (timestamps + status on marks, no delivery log); (b) add lightweight status history or delivery log.
- **Rec [REC]:** Keep minimal in v0.1; revisit post-v0.1 if needed.
- **Status:** `OPEN` (for M4/M5).

## OD-10 JSON backup restore conflict behaviour
- **Why:** Claude docs proposed replace-all with confirmation in v0.1 (`OD-10`).
- **Current repo state:** M2 already implemented and tested schema-validated preview + three conflict strategies (`skip`, `merge`, `overwrite`) in `src/domain/backup.ts` and `src/panel/BackupRestorePanel.tsx`.
- **Question:** Confirm keeping M2's 3-strategy restore (`skip` / `merge` / `overwrite`)?
- **Rec [REC]:** Keep M2's implementation; it is safer than global replace-all.
- **Status:** `OPEN` (implemented in M2; confirm retention).

## OD-11 Application-level encryption
- **Why:** Excluded from v0.1 (`REQUIREMENTS.md` §5–§6) and disclosed as unencrypted in UI & README.
- **Status:** **Excluded for v0.1**; revisit only post-v0.1 if required.

## OD-12 Automatic capture and AI extraction
- **Why:** Excluded from v0.1 (`REQUIREMENTS.md` §6).
- **Status:** **Excluded for v0.1**.

## OD-13 Licence choice (`MIT` vs `Apache-2.0`)
- **Why:** Owner approval is required for licence choice (`AGENTS.md` §7).
- **Conflict found:** `package.json` (created during M1 scaffolding) currently sets `"license": "MIT"`, while no `LICENSE` file exists in the repository and `OD-13` remained open between MIT and Apache-2.0.
- **Options:** (a) Confirm `MIT` and add `LICENSE` file; (b) switch `package.json` to `Apache-2.0` and add `LICENSE`.
- **Status:** `OPEN` (requires owner confirmation).

## OD-14 Personal use vs public release
- **Why:** Determines Chrome Web Store requirements (`VT-13`), vendor terms weight (`VT-01`), and privacy policy needs.
- **Rec [REC]:** Personal local use for v0.1; evaluate before any public release.
- **Status:** `OPEN`.

## OD-15 Manual selection / paste-a-transcript fallbacks
- **Status:** **Resolved for M3.** Deterministic Paste Transcript fallback (`src/domain/transcriptImport.ts`) implemented alongside ChatGPT DOM capture; partial-thread manual message selection remains deferred.

## OD-16 Fork vs build independently
- **Why:** Historical R3 check before coding. M1 and M2 have already been built independently from scratch.
- **Status:** **Resolved in practice for M1–M2** (independent build); applies only if third-party adapter helpers are ever considered.

## OD-17 Message pinning (`pin`) vs `Decision candidate` / `Open question`
- **Why:** Claude R2/R3 included message pinning (`pinned` flag / `pin` kind). `REQUIREMENTS.md` §2 specifies `Decision candidate` and `Open question` marks plus selecting source excerpts for context packages.
- **Status:** **Resolved by owner for M4 (Option a).** M4 supports only `decision_candidate` and `open_question` marks; source excerpt selection is deferred to M5.

## OD-18 Platform terms verification (`VT-01`)
- **Why:** OpenAI, Google, and Anthropic terms for user-triggered DOM extraction/insertion have not been read.
- **Status:** `OPEN` (`VALIDATION REQUIRED: VT-01`).

## OD-19 Historical missing `AI_CONTEXT_BRIDGE_SPEC.md` / `CLAUDE_REVIEW.md`
- **Why:** Preserved historical note: Claude's PDF lacked Codex's spec and never produced `CLAUDE_REVIEW.md`. Superseded for v0.1 by `REQUIREMENTS.md` and this reconciled documentation set.
- **Status:** Historical gap noted.

## OD-20 IDE export safety model (M5)
- **Why:** Workspace Markdown files read by IDE coding agents can carry prompt-injection risk if raw unvetted AI text is exported as instructions.
- **Options:** (a) Export approved decisions (preferably user-reviewed wording) and explicitly selected open questions, wrapped with static-snapshot and untrusted-source warnings (`REQUIREMENTS.md` §2); (b) also allow optional fenced source excerpts.
- **Rec [REC]:** (a) by default; fence any quoted text clearly as untrusted reference data.
- **Status:** `OPEN` (for M5).

---
### New Open Decisions Identified During M1–M2 Reconciliation

## OD-21 M3 extension surface, permissions, and `CaptureSnapshot` schema
- **Status:** **Resolved by owner for M3 & updated by owner approval (`sidePanel`):** Upgraded from popup-only (`activeTab`, `scripting`) to docked Chrome Side Panel (`"permissions": ["activeTab", "scripting", "sidePanel"]`, `side_panel.default_path: "index.html"`, and minimal `public/service-worker.js` setting `openPanelOnActionClick: true`). Zero permanent `host_permissions` and zero network/auto-send behavior retained.

## OD-25 Project Shared Files (`DB_VERSION = 4`), Claude Artifact extraction, and Simple Mode UX
- **Why:** Users switching across ChatGPT, Gemini, and Claude need generated docs/code files (including Claude Artifacts) shared across platforms and easily verifiable in one place without popup clutter.
- **Status:** **Approved by owner.** Added `files` IndexedDB object store (`DB_VERSION = 4` in `src/storage/db.ts`, `IndexedDBFileRepository` in `src/storage/fileRepository.ts`), atomic cascade delete & JSON backup compatibility, Claude Artifact + named code-file extraction, automatic inclusion in context packages, and Simple Mode (`Timeline` / `Files` tabs + `Advanced` drawer for power tools).

## OD-22 M4 `Mark` schema and evidence anchoring (`DB_VERSION = 3`)
- **Why:** Anchoring `Mark` records with copied evidence (`textSnapshot`, `contentHash`, `captureId`, `conversationId`, `messageId`) preserves provenance across re-captures, exports, and migrations.
- **Status:** **Resolved by owner for M4 (Option b).** Implemented `DB_VERSION = 3` (`marks` object store in `src/storage/db.ts`, `IndexedDBMarkRepository` in `src/storage/markRepository.ts`, atomic cascade delete on project/conversation removal, and v2-compatible JSON backup export/restore).

## OD-23 Scope of Claude-proposed extras (`SRCH-01` keyword search, `PRJ-01` archive)
- **Why:** Claude's docs included global keyword search (`SRCH-01..03`) and project archiving (`archivedAt`) in v0.1, whereas `REQUIREMENTS.md` and M1–M2 use project/conversation browsing and hard cascade delete without keyword search.
- **Status:** **Partially resolved by owner.** Added offline global cross-project keyword search (`GlobalSearchPanel.tsx` in **Advanced → Search all**) across conversations and shared files; project archiving (`archivedAt`) remains excluded in favor of explicit cascade delete.

## OD-24 Canonical documentation directory & historical baseline
- **Status:** **Resolved in Stage 1.** `AGENTS.md` remains at repository root; the 11 reference documents and historical baseline documents (`docs/REQUIREMENTS.md`, `docs/ANTIGRAVITY_START_PROMPT.md`) are organized under `docs/`. Reconciled docs under `docs/` plus root `AGENTS.md` are the single source of truth.
