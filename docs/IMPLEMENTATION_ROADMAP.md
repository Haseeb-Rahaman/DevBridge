# IMPLEMENTATION_ROADMAP.md — DevBridge

Authoritative milestone sequence per `REQUIREMENTS.md` §7 (`M1–M6`). Historical Claude PDF plans (`R1`, `R2`, `R3`, `G0–G2`) are preserved in §4 for traceability only.

## 1. Current milestone status (`M1–M6`)

| Milestone | Scope | Status | Verification / Notes |
|---|---|---|---|
| **M1 — Working foundation** | Project create/view/rename/delete, brief editing, validation, empty/error states, IndexedDB `v1` persistence | **COMPLETED** (`ada45de`) | Verified with domain, repository (`fake-indexeddb`), and UI tests; `tsc`, `eslint`, `vite build` pass |
| **M2 — Library & storage** | Conversation/capture/message models, IndexedDB `v1 -> v2` migration, SHA-256 deduplication, Conversation Library UI, cascade delete, JSON backup/restore (`skip`/`merge`/`overwrite`) | **COMPLETED** (`f3c8838`, `2898a65`) | Verified with 8 test files (29/29 tests passing), `tsc`, `eslint`, `vite build`; pushed to `origin/main` |
| **M3 — One capture adapter** | Multi-strategy manual ChatGPT DOM capture (`activeTab` + `scripting`, popup-only, `DB_VERSION = 2`), streaming refusal, `partial` handling, Paste Transcript fallback, preview/confirmation UI, fixture tests | **IMPLEMENTED (awaiting live authenticated DOM check)** | Verified with 11 test files (44 tests), `tsc`, `eslint`, `vite build`; live Guest DOM verified, authenticated ChatGPT DOM requires owner run |
| **M4 — Decision ledger** | `decision_candidate` / `open_question` marks (`OD-17a`), `proposed \| approved \| rejected \| superseded` lifecycle starting `proposed` (`OD-05a`), evidence-anchored `marks` store in `DB_VERSION = 3` (`OD-22b`), atomic cascade delete, v2-compatible JSON backup/restore, Decision Ledger UI | **IMPLEMENTED (awaiting live Chromium review)** | Verified with unit, migration (`v1/v2 -> v3`), repository, backup, and React Testing Library UI tests; `tsc`, `eslint`, `vite build` pass |
| **M5 — Delivery & Continuity** | Cross-platform context continuity engine (full chronological history + offline intelligence summary + decisions/questions/excerpts + chunking), Gemini/Claude read extractors & composer-only insert adapters, downloadable IDE Markdown packages (`antigravity`/`claude_code`/`codex`) | **IMPLEMENTED (fixture/unit-tested; live platform smoke tests pending)** | Verified with continuity, Markdown export, Gemini/Claude fixture + Send-safety, and UI integration tests; live authenticated Gemini/Claude (`VT-03`/`VT-04`) and Antigravity (`VT-05`) checks pending owner session |
| **M6 — Hardening & Release Polish** | Neo-brutalist UI system, onboarding guide, expand-tab mode, conversation & ledger search/filtering, deletion/restore/backup hardening, privacy/permission alignment | **IMPLEMENTED (awaiting live Chromium review)** | Verified across `npm test`, `tsc`, `eslint`, `vite build`; live unpacked Chromium reload check (`VT-08`) pending owner execution |
| **M7 — Live IDE & Agent Integration** | Optional Local Companion (`companion/`: SQLite WAL via `node:sqlite` + hardened `127.0.0.1` bridge with bearer auth & `403` Origin guard + `stdio` MCP `devbridge-mcp` with `--project` isolation, `--read-only`, and `proposed`-only agent writes) + UI sync/proposal review | **IMPLEMENTED (automated tests pass; live IDE tests pending)** | Verified with `companion/companion.test.mjs` and UI proposal review tests; live IDE MCP registration (`VT-06`) pending owner session; Markdown export stays full fallback |

## 2. Testing & Definition of Done per milestone

- **M1–M2 (Done):**
  - `npm run typecheck` (`tsc --noEmit`), `npm run lint` (`eslint .`), `npm test` (`vitest run` — 29 tests across 8 files), `npm run build` (`vite build` -> `dist/`).
  - Covers project CRUD, persistence across close/reopen, `v1 -> v2` migration, failed-migration safety, SHA-256 hashing, duplicate-capture detection, immutable history on edits, cascade delete, and JSON backup validation + `skip`/`merge`/`overwrite`.
- **M3 (Next — ChatGPT Capture):**
  - Spike `VT-02`: inspect live ChatGPT DOM, streaming controls, lazy-loading/partial conditions, thread ID/URL extraction; produce scrubbed HTML fixtures.
  - Fixture tests covering: normal thread, streaming active (refused), zero messages / outdated selector, partial extraction labelled `partial`, repeated capture deduplication, edited assistant reply preserving original message, and typed failure states.
  - Manual live-account checklist executed by owner (never claimed passed by agents without owner run).
- **M4 (Decision Ledger):**
  - Domain & repository tests proving AI suggestions stay `proposed`, approval requires explicit user action + timestamp, superseding preserves provenance, and project/conversation delete cleans up marks.
- **M5 (Context Package & IDE Export):**
  - Unit tests verifying deterministic output, unapproved items never exported as approved decisions, delimiter neutralization/quoting, output size reporting without silent truncation, insertion failure preserving preview + offering copy, and zero Send-button interactions.
  - Fresh Antigravity session test (`VT-05`) before claiming IDE file auto-discovery or size limits.
- **M6 (Hardening):**
  - Permission audit (`manifest.json`), static/runtime network inspection confirming zero external calls/telemetry, live Chromium extension reload persistence test (`VT-08`), and completed user docs.

## 3. Recommended next-step plan for M3 (for owner approval)

1. Owner reviews this audit and resolves M3 blocking decisions: `OD-21` (popup active-tab injection vs `sidePanel` + background worker; `chatgpt.com` / `chat.openai.com` host permissions; whether `CaptureSnapshot` adds `adapterVersion` / `captureNote` in `DB_VERSION = 3`).
2. Run ChatGPT DOM technical spike (`VT-02`) and capture scrubbed HTML fixtures (`complete`, `streaming`, `partial`, `empty/unsupported`).
3. Implement isolated `src/platforms/chatgpt/` selector + extractor + fixture tests (pure DOM parsing, zero network/LLM/send actions).
4. Implement M3 capture preview + project picker + confirmation UI and wire into `ConversationRepository.saveCapture`.
5. Run full `typecheck`, `lint`, `test`, `build`, and provide live-account manual verification steps for the owner.

## 4. Historical milestone plans (Claude PDF — preserved, superseded by M1–M6)

- **Claude R1:** 0 Spikes → 1 Daemon/SQLite/ChatGPT → 2 Search/Projects → 3 Package/Gemini insert → 4 Memory/Evidence → 5 Claude/MCP → 6 Hardening.
- **Claude R2:** M0 value test → M1 spikes → M2 skeleton + ChatGPT capture → M3 projects/marks/brief/search → M4 package/Gemini insert → M5 Gemini reply + JSON export → 2-week dogfood.
- **Claude R3:** M0 code audit → M1 value test → M2 spikes → M3 capture/store/projects → M4 marks/package/insert → M5 context-file export/acceptance.
- **Reconciled PDF note:** Claude's `G1` (external repo code audit) and `G2` (no-code value test) were historical recommendations prior to M1; M1 and M2 are already built independently in this repository.

## 5. Active risks

DOM selector drift (`High`), unverified ChatGPT streaming/partial edge cases (`VT-02`), composer insertion reliability (`VT-03`/`VT-04`), unverified Antigravity rules limits (`VT-05`), unverified vendor automation terms (`VT-01`), browser site-data clearing (mitigated by M2 JSON backup), and scope creep.
