# SYSTEM_ARCHITECTURE.md — DevBridge

Legend and provenance are defined in `00_OVERVIEW_AND_REGISTERS.md`. This document distinguishes **what is currently implemented in M1/M2**, **what is planned for M3–M6**, and **historical alternatives from Claude's PDF**.

## 1. Architecture history and current reality

| Aspect | Historical R1 (Claude PDF) | Historical R2/R3 (Claude PDF) | Actual Implemented Baseline (M1–M2) |
|---|---|---|---|
| Shape | Extension + local Node/TS daemon + stdio MCP | Extension only + service worker + side panel | MV3 extension (`action.default_popup: "index.html"`), no service worker or content scripts yet |
| Storage | SQLite (WAL, FTS5), Drizzle | IndexedDB behind single `Store` | IndexedDB `devbridge_db` (`v2`) behind domain repository interfaces (`ProjectRepository`, `ConversationRepository`, `BackupRepository`) |
| HTTP layer | Optional Hono | None | None |
| Repo & tooling | pnpm monorepo | Single package, Vite or WXT (OPEN) | Single npm package: TypeScript strict, React 19, Vite 8, Vitest 5, ESLint 10 |
| Permissions | Three chat sites + 127.0.0.1 | Three chat sites + `sidePanel`/`storage` | `permissions: []` (zero permissions and zero host permissions in M1–M2) |
| Message storage | `messages` + `message_versions` | Append-only `captures` (`rawJson`) + mutable derived `messages` | Immutable `Message` records + append-only `CaptureSnapshot` (`messageIds[]`) |
| IDE route | MCP | Rules file export | Planned in M5: downloadable Markdown export (`VT-05` required) |

**Binding v0.1 boundary (`REQUIREMENTS.md` §6):** Extension-only, local-only. Daemon, Hono, SQLite, MCP, cloud, embeddings, auto-capture, network interception, and remote APIs are excluded from v0.1.

## 2. Current implemented architecture (M1–M2)

```
+-------------------------------------------------------------------+
| Extension UI (index.html popup — React 19 + TypeScript)           |
| src/panel/App.tsx                                                 |
|  - CreateProjectForm, ProjectDetail                               |
|  - ConversationLibrary (project-scoped list + snapshot viewer)    |
|  - BackupRestorePanel (JSON export, validation, preview, restore) |
+---------------------------------+---------------------------------+
                                  |
          +-----------------------+-----------------------+
          v                       v                       v
  ProjectRepository     ConversationRepository     BackupRepository
  (src/storage/)           (src/storage/)          (src/storage/)
          \                       |                       /
           +----------------------+----------------------+
                                  |
                                  v
              IndexedDB: devbridge_db (DB_VERSION = 2)
        stores: projects · conversations · captures · messages
                                  ^
                                  |
          Pure Domain Logic (src/domain/ — zero browser/UI deps)
            project.ts · hash.ts · conversation.ts · backup.ts
```

### Planned v0.1 additions (M3–M5 — require milestone approval)
- **M3:** `platforms/chatgpt/` (isolated ChatGPT DOM selectors + streaming/partial/unsupported detector + HTML fixture tests), `capture/` (capture preview & confirmation workflow), and minimal extension messaging/permissions (`chatgpt.com` host access + active-tab/scripting or content-script wiring — requires owner approval per `OD-21`).
- **M4:** Decision ledger domain & repository support (`marks` store via `DB_VERSION = 3` migration, `Decision candidate` / `Open question`, explicit approval lifecycle).
- **M5:** `formatters/` (deterministic context package builder + Markdown IDE exporter) and one tested composer-only insertion adapter (pending `VT-03`/`VT-04`).

## 3. Component responsibilities

| Component | Current / Planned Responsibilities | Must not |
|---|---|---|
| **`src/domain/`** (IMPLEMENTED M1/M2) | Pure TypeScript business rules: project normalization/validation, synchronous SHA-256 hashing (`hash.ts`), capture diffing/deduplication (`conversation.ts`), backup schema validation and `skip`/`merge`/`overwrite` restore planning (`backup.ts`). | Import React, DOM APIs, or IndexedDB APIs |
| **`src/storage/`** (IMPLEMENTED M1/M2) | `db.ts` schema migration (`v1 -> v2`) + typed repositories (`ProjectRepository`, `ConversationRepository`, `BackupRepository`). Atomic IndexedDB transactions including cascade delete and full restore. | Leak raw IndexedDB transactions into UI; silently delete v1/v2 data on migration errors |
| **`src/panel/`** (IMPLEMENTED M1/M2) | React UI for projects, brief editing, conversation/snapshot viewing, sample fixture preview, and JSON backup/restore. Renders captured text safely as plain text (`<pre>`). | Use `innerHTML` with captured content; execute or fetch URLs in captured text |
| **Platform adapters** (`platforms/`, PLANNED M3/M5) | One isolated selector module per supported site with saved HTML fixtures and typed states (`unsupported`, `streaming`, `no_conversation`, `partial`, `complete`, `composer_missing`). | Call LLMs; store data; click Send/Submit; intercept network calls |
| **Formatters** (`formatters/`, PLANNED M5) | Deterministic context package builder (preview/edit/copy) and Markdown IDE file exporter with provenance, snapshot/untrusted warnings, and output size reporting. | Silently truncate exports; include `proposed`/`rejected`/`superseded` items as approved decisions |

## 4. Platform integrations (`REQUIREMENTS.md` §4)

| Platform | Capture | Insert | Fallback | Current Status |
|---|---|---|---|---|
| ChatGPT web | Manual DOM adapter (M3) | Out of M3 scope | — | **Next in M3** (pending spike `VT-02` and host permission approval) |
| Gemini web | Not in M3 baseline | Candidate M5 composer-only insert | Copy to clipboard | Candidate only (`VALIDATION REQUIRED`, `VT-03`) |
| Claude web | Optional / separate feasibility spike | Candidate M5 composer-only insert | Copy to clipboard | Candidate only (`VALIDATION REQUIRED`, `VT-04`, `OD-02`) |
| Antigravity / IDE | n/a | Downloadable Markdown file placed manually by user (M5) | Copy Markdown | Planned M5 (`VALIDATION REQUIRED`, `VT-05`) |
| Desktop apps | Out of scope v0.1 | Out of scope v0.1 | — | Excluded |

## 5. Browser extension architecture (current vs future)

- **Current (`public/manifest.json`):** Manifest V3, `"action": { "default_popup": "index.html" }`, `"permissions": []`. Relative asset base (`base: './'` in `vite.config.ts`) so `dist/` loads directly as an unpacked extension.
- **Unresolved M3 surface choice (`OD-21`):** Whether to add a `sidePanel` and/or `background` service worker, or trigger active-tab extraction on demand from the popup with minimal permissions (`activeTab` / `scripting` + ChatGPT host permission). If a background service worker is introduced, MV3 suspension requires persisting any multi-step state in IndexedDB rather than in-memory globals (`VT-07`).

## 6. Storage architecture

- **Current (`DB_VERSION = 2`):** `devbridge_db` with object stores `projects`, `conversations`, `captures`, and `messages` (see `DATA_MODEL.md` for exact keys and indexes).
- **Durability considerations:** Browser-profile IndexedDB is local and unencrypted; clearing browser site data removes it. JSON backup/restore mitigates data loss today; `navigator.storage.persist()` and `unlimitedStorage` evaluation remain `OPEN` (`OD-07`, `VT-08`).
- **Search:** No search index exists in M1/M2; keyword search is not part of the `REQUIREMENTS.md` v0.1 baseline (`OD-23`).

## 7. Security boundaries (summary; detail in `SECURITY_AND_PRIVACY.md`)

- **Untrusted inputs:** Future page DOM text, captured messages, captured URLs, and imported backup JSON before validation.
- **Trusted boundary:** Extension UI actions and validated domain/repository records.
- **Current protections:** Zero host permissions (`permissions: []` in M1–M2; `activeTab` + `scripting` in M3), zero network calls, strict JSON backup validation before preview/confirm, plain-text `<pre>` rendering of messages, explicit user confirmation for destructive delete and restore.
- **Future M3–M5 protections required:** `sender` + schema validation on any cross-context message (M3), prompt-injection quoting/fencing and delimiter neutralization in context packages (M5), and approved-only + explicit warnings in IDE Markdown export (M5).

## 8. Future IDE & Agent Integration Architecture (M5 + Post-v0.1 M7)

Direct integration with coding environments (**Google Antigravity**, **Claude Code**, **OpenAI Codex**, and generic **MCP-compatible clients**) is an accepted (`CONFIRMED`) future capability split across two stages (full specification in `docs/IDE_AND_AGENT_INTEGRATION.md`), while **MCP remains strictly optional** and Markdown export remains a fully functional fallback:
- **Stage 1 (`v0.1` `M5` — Zero-daemon, permanent fallback):** Downloadable/copyable Markdown context packages (`project-context.md`) with approved decisions, selected open questions, provenance, and injection/snapshot warnings.
- **Stage 2 (Post-`v0.1` `M7` — Optional Live Bridge + `stdio` MCP):** Local Companion Bridge (SQLite WAL) synced via authenticated Native Messaging or hardened `127.0.0.1` loopback HTTP, exposing a standards-compliant `stdio` MCP server (`devbridge-mcp`) with **strict per-project isolation**, **separate read-only retrieval and `proposed`-only write capabilities**, and **human approval required for every decision change** (no automatic approval, deletion, or overwriting).
