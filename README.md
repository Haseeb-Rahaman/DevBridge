<p align="center">
  <img src="public/icons/logo.png" alt="DevBridge Logo" width="110" />
</p>

# DevBridge (`v1.0.0`)

**A local-first, privacy-oriented, cross-platform AI conversation continuity and human-approved decision platform.**

DevBridge connects **ChatGPT**, **Gemini**, **Claude**, **Google Antigravity**, **OpenAI Codex**, and **Claude Code** so switching between AI assistants and coding environments feels like continuing one coherent workspace—preserving **full chronological conversation history** alongside **human-approved project decisions**.

> **Core Guarantees:** Local-first (`IndexedDB` + optional `SQLite WAL`) &bull; Zero cloud dependency or telemetry &bull; Zero automatic prompt sending &bull; AI outputs never auto-approve as decisions &bull; Optional MCP with permanent Markdown & clipboard fallbacks.

---

## Table of Contents

1. [Why DevBridge?](#why-devbridge)
2. [How It Works](#how-it-works)
3. [Key Capabilities](#key-capabilities)
4. [Quick Start: Browser Extension](#quick-start-browser-extension)
5. [Daily Workflow Walkthrough](#daily-workflow-walkthrough)
6. [IDE & Coding Agent Integration (`M5` + `M7`)](#ide--coding-agent-integration-m5--m7)
7. [Supported Platforms & Validation Matrix](#supported-platforms--validation-matrix)
8. [Repository Structure](#repository-structure)
9. [Storage, Migrations & Backup Compatibility](#storage-migrations--backup-compatibility)
10. [Security & Privacy Model](#security--privacy-model)
11. [Known Limitations](#known-limitations)
12. [Development, Testing & Documentation](#development-testing--documentation)

---

## Why DevBridge?

Developers regularly move across specialized AI assistants:
- Brainstorming and specs in **ChatGPT**
- Alternative design checks in **Gemini** or **Claude**
- Coding and refactoring in **Antigravity**, **OpenAI Codex**, or **Claude Code**

Without a shared continuity layer, switching tools forces manual copy-pasting, drops originating speaker/platform provenance, loses earlier constraints, or lets unreviewed AI suggestions silently replace finalized decisions.

**DevBridge solves both halves of the problem:**
1. **Complete Chronological Archive:** Every captured user and assistant message stays immutable, ordered, SHA-256 deduplicated, and attributed to its originating platform.
2. **Evidence-Anchored Decision Ledger:** Important turns are promoted into tracked candidates (`proposed -> approved | rejected | superseded`) where **only explicit human actions** approve or supersede decisions.

A summary-only memory store is never used as a replacement for real conversation history—you can export **full chronological history + curated project context** together.

---

## How It Works

### Architecture Overview

```mermaid
flowchart TB
  subgraph WEB["AI Web Tabs (User-Triggered Only)"]
    GPT["ChatGPT tab"]
    GEM["Gemini tab"]
    CLD["Claude tab"]
  end

  subgraph EXT["DevBridge MV3 Extension (Local Browser)"]
    BRIDGE["Active-Tab Bridge (activeTab + scripting, zero Send clicks)"]
    PASTE["Paste Transcript Fallback"]
    IDB[("IndexedDB v3 (devbridge_db: projects, conversations, captures, messages, marks)")]
    LEDGER["Decision Ledger (proposed -> human Approve / Reject / Supersede)"]
    CTX["Continuity Package Builder (full chronological history + approved decisions + chunking)"]
    BKP["JSON Backup & Restore + Loopback Sync UI"]
  end

  subgraph OUT["Transfer & IDE Fallbacks"]
    CLIP["Clipboard / Safe Composer Insert"]
    MD["Downloadable Markdown (.md fallback, zero daemon)"]
  end

  subgraph COMP["Optional M7 Local Companion (companion/)"]
    HTTP["Hardened 127.0.0.1 Bridge (Bearer Token + 403 Origin Check)"]
    SQLITE[("Local SQLite WAL DB")]
    MCP["devbridge-mcp (stdio JSON-RPC 2.0, strict --project isolation)"]
  end

  subgraph IDE["Coding Environments"]
    AG["Google Antigravity"]
    CDX["OpenAI Codex"]
    CC["Claude Code / MCP Clients"]
  end

  GPT & GEM & CLD -->|"1. User clicks Capture"| BRIDGE
  PASTE --> IDB
  BRIDGE -->|"2. Preview & confirm save"| IDB
  IDB --> LEDGER
  LEDGER -->|"approved marks only"| CTX
  IDB -->|"chronological messages + brief"| CTX

  CTX -->|"copy or insert without auto-send"| CLIP
  CLIP -->|"paste / insert into next AI"| GPT & GEM & CLD
  CTX -->|"permanent non-MCP fallback"| MD
  MD --> IDE

  BKP <-->|"manual sync + pull agent proposals"| HTTP
  HTTP <--> SQLITE
  SQLITE <--> MCP
  MCP <-->|"read approved + submit proposed-only"| AG & CDX & CC
```

### Cross-Platform Continuity Loop

```mermaid
sequenceDiagram
  autonumber
  actor U as You (Final Authority)
  participant C as ChatGPT / Gemini / Claude
  participant DB as DevBridge Extension (IndexedDB v3)
  participant MC as Optional Companion + MCP
  participant I as Antigravity / Codex / Claude Code

  U->>C: Discuss architecture or bugs
  U->>DB: Click Capture AI tab (or Paste Transcript)
  Note over C,DB: Read-only DOM extraction, refuses streaming, zero Send clicks
  U->>DB: Preview & Confirm Save (immutable chronological turns)

  U->>DB: Mark message -> Decision candidate (starts as proposed)
  U->>DB: Click Approve in Decision Ledger (stamps UTC approvedAt)

  U->>DB: Build Continuity Package (Full History + Approved Decisions)
  U->>C: Copy or Insert into next AI composer, review & send manually

  alt Standalone Markdown Fallback (No Companion Running)
    U->>I: Download .md file & place in workspace (.agents/rules or CLAUDE.md)
  else Live MCP Bridge (Optional M7)
    U->>MC: Sync extension -> Local Companion (127.0.0.1 + Bearer Token)
    I->>MC: Call devbridge_get_project_context / devbridge_get_conversation_history
    MC-->>I: Approved decisions + chronological history (strict single project)
    I->>MC: Call devbridge_propose_decision (status = proposed only)
    U->>DB: Pull Proposals -> Human clicks Approve / Reject in Decision Ledger
  end
```

---

## Key Capabilities

| Area | Implemented Behavior |
|---|---|
| **Project Workspaces (`M1`)** | Create, rename, and delete isolated projects with brief (`2,000` chars), **goals**, **constraints**, **relevant files**, and **implementation progress**. |
| **Conversation Archive (`M2`)** | Immutable `Message` rows, append-only `CaptureSnapshot` history (`initial`, `unchanged`, `appended`, `modified`), deterministic SHA-256 deduplication, search & platform filtering, atomic cascade deletion. |
| **Multi-Platform Capture (`M3` + `M5`)** | User-triggered read-only DOM extraction on **ChatGPT**, **Gemini**, and **Claude** via `activeTab` + `scripting`, streaming refusal, `partial` capture labeling, attachment chip detection, and manual **Paste Transcript** fallback. |
| **Decision Ledger (`M4`)** | `decision_candidate` and `open_question` marks anchored with copied `textSnapshot` + `contentHash`. Candidates always start as `proposed`; explicit human clicks record UTC `approvedAt`, reject, edit user-authored statement/note overlays, or supersede without erasing history. |
| **Continuity Engine (`M5`)** | 4 output modes (`full_history_plus_context`, `project_context_package`, `complete_chronological_transcript`, `selected_excerpts`), platform/conversation/date/decision/question/excerpt filters, offline deterministic summary (no API keys), delimiter neutralization, size warnings, Multi-Part Chunking, clipboard transfer, Markdown export, and best-effort composer-only insertion. |
| **Hardened Interface (`M6`)** | High-contrast neo-brutalist popup UI with 3-step onboarding, **Expand tab** full-page view, search filters, keyboard focus indicators, and explicit storage/permission notices. |
| **Local Companion & MCP (`M7`)** | Optional `node:sqlite` WAL companion (`companion/`) + hardened `127.0.0.1` bridge (bearer token + `403` `Origin` protection) + `stdio` MCP server (`devbridge-mcp`) with `--project` isolation, `--read-only` mode, and `proposed`-only agent writes. |

---

## Quick Start: Browser Extension

### Prerequisites
- **Node.js `v24+`** (used to build the extension and run the optional `companion/` using Node's built-in `node:sqlite` with zero C++ native build dependencies)
- **Chromium browser** (Google Chrome, Microsoft Edge, Brave, etc.)

### Install, Verify & Build

```bash
git clone https://github.com/Haseeb-Rahaman/DevBridge.git
cd DevBridge
npm install
npm run typecheck
npm run lint
npm test
npm run build
```

### Load Unpacked in Chrome / Edge

1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the generated `dist/` folder.
4. Pin **DevBridge** to your toolbar, or click **Expand tab** inside the popup for a full-screen workspace.

---

## Daily Workflow Walkthrough

1. **Create a project:** Click **+ New project**, add your project name and brief, then optionally expand **Goals, constraints, files & progress** to add architectural constraints and key repository files.
2. **Capture a chat:** Open a **ChatGPT**, **Gemini**, or **Claude** thread (or copy any transcript), click **Capture / Import**, inspect the preview, and confirm saving into your chosen project.
3. **Curate decisions:** Open the saved conversation, click **+ Decision candidate** or **+ Open question** on key turns, then visit the **Decision ledger** to explicitly **Approve**, **Reject**, **Edit note**, or **Supersede** items.
4. **Continue in another assistant:** Expand **Build continuity package**, choose an output mode (e.g. **Full history + intelligent context**), review the editable preview and byte/char/token count, then click:
   - **Copy package** (or copy numbered parts via **Chunked transfer** if oversized),
   - **Insert into active composer** (populates the active AI tab's input box without pressing Send), or
   - **Download Markdown (.md)** for repository/IDE use.
5. **Back up regularly:** Open **Backup & Restore** → **Export JSON backup** to save all projects, conversations, captures, messages, and decision marks locally as JSON. Restores preview conflicts first and support `skip`, `merge`, and `overwrite` strategies (backward-compatible with pre-M4 `v2` backups).

---

## IDE & Coding Agent Integration (`M5` + `M7`)

DevBridge supports **two integration stages**—and **MCP is never mandatory**:

### Stage 1: Standalone Markdown Packages (`M5`, Zero-Daemon Fallback)
Click **Download Markdown (.md)** inside **Build continuity package** after choosing your target:
- **Google Antigravity:** place at `.agents/rules/project-context.md` (avoids colliding with repository root `AGENTS.md`).
- **Claude Code:** save under e.g. `docs/devbridge-context.md` and reference from `CLAUDE.md`.
- **OpenAI Codex:** save under e.g. `docs/devbridge-context.md` or link from `AGENTS.md`.

### Stage 2: Optional Local Companion & `stdio` MCP Server (`M7`)

Start the hardened loopback sync bridge (listens only on `127.0.0.1`, prints a fresh bearer pairing token):

```bash
node --no-warnings companion/cli.mjs serve
```

Or sync an exported JSON backup directly from disk without running the HTTP server:

```bash
node --no-warnings companion/cli.mjs sync ./devbridge-backup-YYYY-MM-DD.json
```

Generate a single-project MCP config snippet (`--project <id>` enforces strict per-project isolation; add `--read-only` to disable proposal writes):

```bash
# Google Antigravity (~/.gemini/config/mcp_config.json or <workspace>/.agents/mcp_config.json)
node --no-warnings companion/cli.mjs print-config --client antigravity --project <project-id>

# OpenAI Codex (~/.codex/config.toml or trusted workspace .codex/config.toml)
node --no-warnings companion/cli.mjs print-config --client codex --project <project-id> --read-only

# Claude Code (.mcp.json or ~/.claude.json)
node --no-warnings companion/cli.mjs print-config --client claude-code --project <project-id>
```

#### Available MCP Tools (`devbridge-mcp`)

| Tool Name | Mode | Behavior & Guardrails |
|---|---|---|
| `devbridge_list_projects` | Read-only | Lists authorized project(s); restricted strictly to `--project` when scoped. |
| `devbridge_get_project_context` | Read-only | Returns project brief, goals, constraints, files, progress, **approved decisions only**, and open questions. |
| `devbridge_get_conversation_history` | Read-only | Returns full chronological messages with speaker, platform, conversation title, timestamp, and content hash (`limit`/`offset` paginated). |
| `devbridge_get_provenance` | Read-only | Returns fenced `<devbridge-untrusted>` immutable source excerpt and attribution for a mark ID. |
| `devbridge_list_open_questions` | Read-only | Lists unresolved open questions for the project. |
| `devbridge_propose_decision` | Proposed-write | Omitted in `--read-only` mode. Submits a **new** `status: 'proposed'` item tagged `origin: 'agent_proposal'` + `proposedBy`. |

> **Syncing Agent Proposals Back into DevBridge:** Open **Backup & Restore** in the extension, paste the pairing token from `companion/cli.mjs serve`, and click **Sync with Local Companion & Pull Proposals**. Incoming proposals appear in the target project's **Decision ledger** with **`proposed`** status for explicit human review.

---

## Supported Platforms & Validation Matrix

DevBridge distinguishes strictly between automated/fixture verification and live authenticated browser/IDE execution:

| Platform / Client | Implemented Capabilities | Verification Status |
|---|---|---|
| **ChatGPT** (`chatgpt.com`, `chat.openai.com`) | Multi-strategy DOM capture (`m3-multi-1`), composer-only insert (`#prompt-textarea`), Paste Transcript | **Live guest/Octane DOM verified**; authenticated account selectors & composer insert tested on **scrubbed HTML fixtures only** (live authenticated account test pending owner run) |
| **Gemini** (`gemini.google.com`) | Read-only DOM capture (`m5-gemini-1`), composer-only insert (`rich-textarea` / `[role="textbox"]`), Paste Transcript | **Scrubbed HTML fixture & Send-safety unit-tested only** (live authenticated Gemini check `VT-03` pending owner run) |
| **Claude Web** (`claude.ai`) | Read-only DOM capture (`m5-claude-1`), composer-only insert (`.ProseMirror`), Paste Transcript | **Scrubbed HTML fixture & Send-safety unit-tested only** (live authenticated Claude check `VT-04` pending owner run) |
| **Google Antigravity** | Stage 1 Markdown export (`.agents/rules/project-context.md`) + Stage 2 `stdio` MCP (`devbridge-mcp`) | SQLite WAL, JSON-RPC MCP, isolation & auth **automated-tested**; Antigravity rules discovery (`VT-05`) & live MCP registration (`VT-06`) **unverified on live host install** |
| **OpenAI Codex** | Stage 1 `AGENTS.md` export + Stage 2 TOML MCP config (`--project`, `--read-only`) | Automated MCP/SQLite tested; live Codex CLI smoke test pending owner run |
| **Claude Code / Desktop** | Stage 1 `CLAUDE.md` export + Stage 2 `.mcp.json` / `claude_desktop_config.json` MCP config | Automated MCP/SQLite tested; live Claude Code smoke test pending owner run |

---

## Repository Structure

```text
DEV_Bridge/
├── public/
│   └── manifest.json               # MV3 manifest ("permissions": ["activeTab", "scripting"])
├── src/
│   ├── capture/                    # Active-tab scripting bridges & payload runtime validators
│   ├── domain/                     # Pure TS domain models: project, conversation, hash, transcriptImport, mark, backup, contextPackage
│   ├── formatters/                 # Deterministic IDE Markdown export generator
│   ├── platforms/                  # Isolated read-only DOM extractors, composer adapters & HTML fixtures (chatgpt, gemini, claude)
│   ├── storage/                    # IndexedDB v3 schema migrations & domain repositories
│   ├── panel/                      # React 19 Neo-Brutalist UI components, styles & RTL integration tests
│   └── main.tsx                    # Extension popup / full-tab entrypoint
├── companion/                      # Optional M7 Node 24 SQLite WAL store, hardened HTTP bridge, stdio MCP server & CLI
├── docs/                           # Architecture specs, data model, security posture, roadmap & decision registers
├── AGENTS.md                       # Shared engineering & safety rules for coding agents
├── CHANGELOG.md                    # Release notes (v1.0.0)
├── package.json
├── tsconfig.json
├── vite.config.ts
└── vitest.config.ts
```

---

## Storage, Migrations & Backup Compatibility

- **Database:** Browser `IndexedDB` (`devbridge_db`), currently **`DB_VERSION = 3`** with 5 object stores:
  - `projects` (`v1`)
  - `conversations`, `captures`, `messages` (`v2`)
  - `marks` (`v3` — indexes: `by_projectId`, `by_conversationId`, `by_messageId`, `by_status`)
- **Upgrade & Abort Safety:** `applySchemaMigration()` runs incremental upgrades (`v1 -> v2 -> v3`) preserving all prior records and atomically aborting the transaction if an error occurs during migration.
- **Backup Compatibility:** `backup.ts` exports `{ projects, conversations, captures, messages, marks }` and remains backward-compatible when restoring `v2` backups (which omit `marks`).

---

## Security & Privacy Model

- **Minimal Extension Permissions:** `public/manifest.json` requests only `["activeTab", "scripting"]` — no `<all_urls>`, no background service worker, no cookies/token harvesting, and no `fetch`/`XHR` network interception.
- **Prompt Injection Defense:** Captured messages are rendered as plain text (`<pre>`) in the UI and wrapped with neutralized markdown fences + `<devbridge-untrusted>` tags in generated context packages and MCP provenance responses.
- **No Silent Mutations:** Agents via MCP have **zero** tools to approve, reject, supersede, edit, or delete decisions; `--project <id>` blocks cross-project reads/writes; `--read-only` disables `devbridge_propose_decision` completely.
- **Localhost Bridge Hardening:** `companion/bridgeServer.mjs` binds exclusively to `127.0.0.1`, validates `Host`, rejects untrusted web `Origin` headers with `HTTP 403` to prevent DNS rebinding, and verifies pairing bearer tokens using constant-time `crypto.timingSafeEqual`.

---

## Known Limitations

- **Unencrypted Local Storage:** Browser `IndexedDB` and local companion `SQLite` files are **not** application-level encrypted. Clearing browser site data deletes extension `IndexedDB`; export regular JSON backups.
- **DOM Selector Drift:** AI web apps update markup frequently; isolated adapters include multi-strategy fallbacks plus guaranteed **Paste Transcript** import whenever live DOM selectors lag behind vendor UI updates.
- **Node 24 `node:sqlite` Experimental Notice:** Standard `node companion/cli.mjs` prints an `ExperimentalWarning` for `node:sqlite` on `stderr`; pass `node --no-warnings companion/cli.mjs ...` (MCP JSON-RPC on `stdout` remains clean either way).
- **`LICENSE` File Confirmation (`OD-13`):** `package.json` specifies `"license": "MIT"` while adding a root `LICENSE` file remains pending formal owner confirmation per `OPEN_DECISIONS.md` (`OD-13`).

---

## Development, Testing & Documentation

```bash
npm run typecheck      # Strict TypeScript check (tsc --noEmit)
npm run lint           # ESLint across src/ and companion/
npm test               # Vitest suite (19 test files, 72 tests across M1-M7)
npm run build          # Production MV3 bundle into dist/
npm run companion:help # Print optional companion CLI usage
```

### Further Reading
- [CHANGELOG.md](CHANGELOG.md) — `v1.0.0` release summary
- [docs/IDE_AND_AGENT_INTEGRATION.md](docs/IDE_AND_AGENT_INTEGRATION.md) — Stage 1 (`M5`) & Stage 2 (`M7`) IDE/MCP architecture
- [docs/IMPLEMENTATION_ROADMAP.md](docs/IMPLEMENTATION_ROADMAP.md) — Milestone breakdown (`M1–M7`) & test gates
- [docs/DATA_MODEL.md](docs/DATA_MODEL.md) — IndexedDB `v3` schema & deduplication semantics
- [docs/SECURITY_AND_PRIVACY.md](docs/SECURITY_AND_PRIVACY.md) — Threat model & trust boundaries
- [docs/OPEN_DECISIONS.md](docs/OPEN_DECISIONS.md) — Tracked decisions (`OD-01..OD-24`)
- [AGENTS.md](AGENTS.md) — Shared rules for coding agents working in this repo
