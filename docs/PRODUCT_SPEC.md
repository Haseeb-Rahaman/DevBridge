# PRODUCT_SPEC.md — DevBridge

Status legend and provenance are defined in `00_OVERVIEW_AND_REGISTERS.md`. Working name: **DevBridge** (historical Claude PDF used "AI Context Bridge"; see `OD-01`).

## 1. Executive summary

DevBridge is a local-first, open-source, privacy-focused browser extension (Manifest V3) that reduces the manual transfer of project context between ChatGPT, Claude, Gemini, and IDE coding agents. It captures conversations only when the user asks, preserves source attribution and immutable captured text, lets the user curate attributed decisions and open questions, and prepares reviewable context for another assistant or an IDE workspace. It is a context bridge, not another chatbot. Nothing is silently approved, sent, or executed. `[CONFIRMED baseline: REQUIREMENTS.md]`

**Current state:** Milestones M1 (project management + brief editing) and M2 (conversation library, IndexedDB `v2`, SHA-256 deduplication, and JSON backup/restore) are **implemented and tested**. M3 (manual ChatGPT capture) is next.

## 2. Problem statement

- **Siloed memory.** Each AI assistant's memory is siloed, forcing developers to manually copy-paste context across tools.
- **Hallucinations and suggestions mistaken for decisions.** AI suggestions can look like settled facts unless separated from explicit human approvals with source attribution.
- **IDE agents lack discussion context.** Design conclusions made in web chats do not automatically carry provenance into coding agent workflows.

## 3. Product vision

- **v0.1 (CONFIRMED scope per `REQUIREMENTS.md`):** Extension-only (Manifest V3), local IndexedDB storage, project/brief management (M1, done), conversation library + deduplication + JSON backup/restore (M2, done), manual ChatGPT capture + Paste Transcript fallback with preview/confirmation (M3, implemented pending live authenticated DOM verification), user-curated decision & open-question ledger (M4), reviewable context package + copy + one tested composer-only insert adapter + downloadable Markdown IDE packages (M5), and hardening/docs (M6).
- **Phase 2 / Post-v0.1 M7 (First-class roadmap capability, `docs/IDE_AND_AGENT_INTEGRATION.md`):** Direct live integration with AI coding environments (**Google Antigravity**, **Claude Code**, **OpenAI Codex**, and MCP-compatible clients) via a local Companion Bridge (SQLite WAL) and `stdio` MCP server (`devbridge-mcp`) allowing agents to read approved context and submit `proposed`-only decisions/updates for human review. Additional opt-in features (auto-capture, optional local extraction/encryption, additional read adapters) remain evidence-gated post-v0.1.
- **Never:** Autonomous cross-agent orchestration or silent sending without explicit user confirmation.

## 4. Target users and personas

| Persona | Description | Status |
|---|---|---|
| **P1 Solo AI-assisted developer (primary)** | Uses ChatGPT, Gemini, and Claude for planning/review and Antigravity, Claude Code, and Codex for implementation. | CONFIRMED (`REQUIREMENTS.md` §1) |
| **P2 Public users of a published extension** | Same workflow for other developers, if published later. | OPEN (`OD-14`) |
| **P3 Non-coding multi-assistant user** | General research/writing. | [REC] Out of v0.1 scope |

## 5. Core product principles

| # | Principle | Status |
|---|---|---|
| 1 | Local-first; all data stays on the user's machine (`IndexedDB`, no remote backend) | CONFIRMED / IMPLEMENTED (M1/M2) |
| 2 | Open-source, privacy-focused, practical for a solo developer | CONFIRMED |
| 3 | User is final authority; human approves what crosses between assistants; never auto-send | CONFIRMED (`REQUIREMENTS.md` §1, §2) |
| 4 | Captured source messages are immutable; historical content is never silently overwritten | CONFIRMED / IMPLEMENTED (M2) |
| 5 | AI suggestions remain `proposed` until an explicit user approval action with timestamp | CONFIRMED (`REQUIREMENTS.md` §2) |
| 6 | Preserve source platform/assistant attribution and dates on items and exports | CONFIRMED |
| 7 | Treat captured text as untrusted data, never executable instructions | CONFIRMED / IMPLEMENTED (plain-text `<pre>` in M2) |
| 8 | Do not imply a partial/visible-only capture is complete | CONFIRMED (`REQUIREMENTS.md` §2) |
| 9 | Copy is the guaranteed fallback; composer insertion never clicks Send/Submit | CONFIRMED |
| 10 | Core domain logic remains independent of browser APIs for unit testing and future reuse | CONFIRMED / IMPLEMENTED (`src/domain/`) |

## 6. Product capabilities

### Implemented (M1–M2)
- **Projects & briefs (M1):** Create, view, rename, edit project brief (up to 2,000 chars), and delete projects with explicit confirmation explaining cascade removal.
- **Conversation library & storage (M2):** `Conversation`, `CaptureSnapshot`, and immutable `Message` domain models; IndexedDB `v2` migration; deterministic SHA-256 content hashing and repeated-capture deduplication (`initial`, `unchanged`, `appended`, `modified`); project-scoped conversation & snapshot viewer; clearly labelled local sample-fixture preview button for UI development.
- **JSON backup & restore (M2):** Full JSON export, strict schema/reference validation, malformed-JSON rejection, import preview with conflict detection, and explicit user-confirmed `skip` / `merge` / `overwrite` restore.

### Planned in v0.1 (M3–M6 per `REQUIREMENTS.md`)
- **M3 — Manual ChatGPT capture:** User-triggered **Save to project** on ChatGPT pages; detects supported/unsupported/streaming states (refusing while streaming); extracts visible/available messages; previews platform, title, and count; lets user choose/create project; requires confirmation; reports success, partial capture, or failure clearly.
- **M4 — Decision ledger:** Mark captured messages as `Decision candidate` or `Open question`; lifecycle `proposed`, `approved`, `rejected`, `superseded`; explicit approval action + timestamp; optional user note; superseding without erasing provenance; edits only in explicit user-authored overlays/notes.
- **M5 — Context package & IDE export:** Select approved decisions, open questions, and excerpts; generate project-scoped package; preview/edit exact text; copy (guaranteed) or insert into one tested composer-only target (never sends; preserves preview + offers copy on failure). Export concise Markdown file (project name, timestamp, approved decisions, selected open questions, source references/dates, static-snapshot warning, untrusted-source warning), show output size, never silently truncate.
- **M6 — Hardening:** Deletion/restore/dedup verification, permission and network inspection, documentation of supported pages and limitations.

### Historical Claude proposals NOT in the `REQUIREMENTS.md` v0.1 baseline (`OPEN`)
The following items appeared in Claude's PDF (`R2`/`R3`) as v0.1 proposals but are **not** in `REQUIREMENTS.md` v0.1 scope and require explicit owner approval before adding (`OD-02`, `OD-15`, `OD-17`, `OD-23`):
- Gemini reply capture in v0.1 (`CAP-12`) and Claude composer insertion in v0.1 (`OD-02`).
- Keyword search UI (`SRCH-01..03`).
- Paste-a-transcript importer (`CAP-09`) and manual message-selection fallback (`CAP-10`).
- Separate `pin` toggle (`MRK-01`, `OD-17`) and project archiving (`PRJ-01`).

### Explicitly excluded from v0.1 (`REQUIREMENTS.md` §6 — binding)
Local daemon, Hono service, SQLite backend, MCP, desktop app, cloud/accounts, remote APIs, embeddings/vector DB/semantic search, automatic capture, network interception (fetch/XHR), automatic summarization/extraction/approval/contradiction resolution, auto-send, broad provider coverage, Notion/Obsidian/PDF integrations, persona memory, application-level encryption, and automatic writing into arbitrary repository folders.

## 7. Acceptance criteria (`REQUIREMENTS.md` §8)

1. Projects and briefs can be created, viewed, edited, and deleted (`IMPLEMENTED M1/M2`).
2. Local data survives reload/restart (`IMPLEMENTED M1/M2` via IndexedDB; live Chromium reload check pending in `VT-08`).
3. Supported conversation capture is manual, previewed, and confirmed (`M3`).
4. Unsupported, streaming, failed, and partial states are clear (`M3`).
5. Messages retain source platform, role, and order (`IMPLEMENTED M2` model; `M3` live capture).
6. Repeated capture does not duplicate identical messages; changes are explained (`IMPLEMENTED M2` domain/storage; `M3` live capture).
7. Users can mark decisions and open questions (`M4`).
8. Approval requires explicit user action (`M4`).
9. Proposed/rejected/superseded items are never silently exported as approved decisions (`M4/M5`).
10. Context package can be previewed, edited, and copied (`M5`).
11. Any insertion changes composer text only and never sends (`M5`).
12. IDE export contains approved decisions and explicitly selected questions with provenance and snapshot warning (`M5`).
13. Export never silently truncates (`M5`).
14. JSON backup/validated restore works (`IMPLEMENTED M2`).
15. Tests cover domain rules, storage, dedup, approval, and export inclusion (`M1/M2` covered with 29 tests; `M3–M5` tests added per milestone).
16. No backend, telemetry, remote API, network interception, or automatic sending (`IMPLEMENTED M1/M2`; verified continuously).
17. Docs explain supported platforms, limitations, local data, deletion, and backup (`README.md` started; completed in `M6`).
