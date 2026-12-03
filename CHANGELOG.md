# Changelog

## [1.0.0] — Complete DevBridge v1 Release

### Added & Completed
- **M1 — Project Workspaces (`DB_VERSION = 1`)**: Local-first project creation, renaming, brief editing, continuity metadata (`goals`, `constraints`, `relevantFiles`, `progressSummary`), and cascade delete.
- **M2 — Conversation Library & Backup/Restore (`DB_VERSION = 2`)**: Immutable `Message` storage, append-only `CaptureSnapshot` history, deterministic SHA-256 deduplication, project-scoped conversation browser, and schema-validated JSON backup/restore (`skip`, `merge`, `overwrite`).
- **M3 — ChatGPT Capture & Manual Transcript Import**: User-triggered active-tab inspection (`activeTab` + `scripting`), multi-strategy ChatGPT DOM extractor (`m3-multi-1`), streaming refusal, `partial` state reporting, and Paste Transcript fallback (`ChatGPT`, `Claude`, `Gemini`, `Other`).
- **M4 — Evidence-Anchored Decision Ledger (`DB_VERSION = 3`)**: `marks` object store (`OD-05a`, `OD-17a`, `OD-22b`), `proposed | approved | rejected | superseded` curation lifecycle, UTC approval timestamps, user-authored overlays without mutating source text, supersession cycle protection, cascade deletion, and `v2 -> v3` backup backward compatibility.
- **M5 — Cross-Platform Context Continuity Engine & Multi-Platform Adapters**:
  - Pure continuity engine (`src/domain/contextPackage.ts`) combining full chronological conversation history across platforms with offline deterministic project intelligence summaries, approved decisions, open questions, source excerpts, goals, constraints, files, and progress.
  - Delimiter neutralization (`neutralizeUntrustedText`), size/byte/approx-token display, zero silent truncation, and numbered Multi-Part Chunking (`chunkContextPackage`).
  - IDE Markdown export formatter (`src/formatters/contextMarkdown.ts`) as a standalone fallback (`antigravity`, `claude_code`, `codex`, `generic_markdown`).
  - Read-only DOM extractors & safe composer-only insertion adapters (zero Send clicks) for **Gemini** (`gemini.google.com`), **Claude** (`claude.ai`), and **ChatGPT** (`chatgpt.com` / `chat.openai.com`), unified in `src/capture/platformBridge.ts` + `CapturePanel` + `ContextPackagePanel`.
- **M6 — Neo-Brutalist Hardened Interface**: Cohesive neo-brutalist theme (`src/panel/App.css`), onboarding steps, full-tab expansion (`Expand tab`), conversation search & platform filter, Decision Ledger search & agent-origin badges, and privacy/permission disclosures.
- **M7 — Optional Local Companion Bridge & `stdio` MCP Server (`companion/`)**:
  - Local SQLite WAL persistence (`companion/store.mjs` via built-in `node:sqlite`), hardened `127.0.0.1` loopback HTTP bridge (`companion/bridgeServer.mjs` with constant-time bearer auth & `403` Origin DNS-rebinding defense), `stdio` JSON-RPC 2.0 MCP server (`companion/mcpServer.mjs` supporting `--project` isolation and `--read-only` mode), and CLI helper (`companion/cli.mjs`).
  - Bidirectional agent-proposal flow (`devbridge_propose_decision` -> `agent_proposal` -> DevBridge human review queue as `proposed`).

### Unverified Live Platform Checks (Pending Owner Session)
- Authenticated ChatGPT active-tab capture & composer insertion in live Chromium.
- Live authenticated Gemini and Claude active-tab capture & composer insertion (`VT-03`, `VT-04`).
- Live Antigravity `.agents/rules/project-context.md` size/auto-discovery (`VT-05`) and live Antigravity / Codex / Claude Code MCP registration (`VT-06`).
