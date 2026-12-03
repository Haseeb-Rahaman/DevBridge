# IDE_AND_AGENT_INTEGRATION.md — DevBridge Direct IDE & Agent Integration Architecture

**Status:** **CONFIRMED** future product direction (Stage 1 static Markdown packages in `M5`; Stage 2 Local Companion Bridge + `stdio` MCP in post-`v0.1` `M7`; companion sync transport `OD-08` remains `OPEN`; `VT-05`/`VT-06` remain unverified / `VALIDATION REQUIRED`).  
**Constraint:** Do **not** implement `M7` daemon/SQLite/MCP code yet; continue approved `v0.1` milestones (`M3–M6`) with `M5` Markdown export as a permanent, fully functional fallback.

---

## 1. Strategic Role in DevBridge

DevBridge is **not** a browser-only transcript exporter. Its full workflow connects two halves:
1. **Browser side (v0.1 M1–M5):** Capture web-chat discussions (ChatGPT, manual transcripts), preserve immutable provenance, and let the human user curate **approved decisions**, **constraints**, and **open questions**.
2. **IDE & coding-agent side (M5 static export + M7 live MCP bridge):** Let local coding environments (**Google Antigravity**, **Claude Code**, **OpenAI Codex**, and other **MCP-compatible clients**) retrieve approved project context directly and submit *proposed* decisions/updates back for human approval—without ever allowing an AI agent to silently approve, overwrite, or delete decisions.

---

## 2. Why Two Integration Layers Are Needed

Browser extension `IndexedDB` (`devbridge_db`) is sandboxed inside the browser profile and cannot be read directly by external CLI or IDE processes. Therefore, integration evolves cleanly in two compatible stages—and **MCP must never become a mandatory dependency** (**Markdown export in `M5` remains a first-class, fully functional fallback**):

| Stage | Milestone | Mechanism | Capabilities | Zero-Daemon? |
|---|---|---|---|---|
| **Stage 1: Filesystem Context Packages** | **v0.1 (`M5`)** | User-exported Markdown files placed in workspace (permanent, non-MCP fallback) | Read approved brief, decisions, constraints, open questions with provenance & snapshot/injection warnings | **Yes** |
| **Stage 2: Live Local Bridge + MCP** | **Post-v0.1 (`M7`)** | Optional Local Bridge (`devbridge-bridge` + SQLite WAL) + `stdio` MCP server (`devbridge-mcp`) | Live read-only retrieval of approved project context + separate submission of `proposed`-only decisions/questions for human review | No (optional local subprocess + companion sync) |

---

## 3. Target Platform Compatibility & Configuration

### 3.1 Google Antigravity
- **Filesystem context (`M5`):** Reads root `AGENTS.md` and scoped `.agents/rules/*.md`. In repositories that already use `AGENTS.md` for coding-agent instructions (like DevBridge itself), export context to `.agents/rules/project-context.md` (exact auto-discovery & size limits require fresh-session verification in `VT-05`).
- **MCP integration (`M7`):** Supports `stdio` and Streamable HTTP MCP servers configured in global `~/.gemini/config/mcp_config.json` or workspace `<workspace>/.agents/mcp_config.json` (verify active path on target install in `VT-06`).
- **Limitations:** Static rules files become stale until re-exported; IDE agents treat rule files as instruction-bearing context, making approved-only filtering and untrusted-text warnings mandatory.

### 3.2 Claude / Claude Code (& Claude Desktop)
- **Filesystem context (`M5`):** Claude Code reads `CLAUDE.md` at repository root (and `AGENTS.md` when referenced).
- **MCP integration (`M7`):**
  - **Claude Code:** Supports `stdio` and `http` MCP servers via project-scoped `.mcp.json` (`"type": "stdio"`) or global `~/.claude.json` (`claude mcp add --scope project ...`).
  - **Claude Desktop:** Supports local `stdio` servers via `claude_desktop_config.json`.
- **Critical `claude.ai` web limitation:** Web Claude custom connectors require public HTTPS + OAuth and cannot connect to a local `stdio` process; therefore `claude.ai` web continues using browser-extension context packages (`M5`), while **Claude Code** and **Claude Desktop** connect directly over local `stdio` MCP (`M7`).

### 3.3 OpenAI Codex
- **Filesystem context (`M5`):** Natively reads `AGENTS.md` at repository root.
- **MCP integration (`M7`):** Configured using **TOML** (`[mcp_servers.<name>]`) in global `~/.codex/config.toml` or workspace `.codex/config.toml` (`codex mcp add ...`), supporting local `stdio` subprocesses and Streamable HTTP (`bearer_token_env_var`).
- **Limitations:** Workspace `.codex/config.toml` is only loaded when the repository directory is marked trusted by the user; requires TOML rather than JSON configuration.

### 3.4 Other MCP-Compatible AI Clients (Cursor, Windsurf, Cline, Continue, Zed)
- Standard **MCP over `stdio`** (JSON-RPC 2.0 over newline-delimited `stdin`/`stdout`, diagnostic logs strictly on `stderr`) is supported across modern MCP clients. Building **one** standards-compliant `stdio` MCP server serves Antigravity, Claude Code, Codex, Claude Desktop, and other MCP tools simultaneously.

---

## 4. Stage 1 Architecture: Local Filesystem Context Packages (v0.1 — M5)

- **Format:** Deterministic Markdown generated from `src/formatters/` containing:
  1. Project name, brief, and UTC generation timestamp.
  2. **Approved decisions only** (`status === 'approved'`), with originating platform, approval timestamp, and optional user note.
  3. Explicitly selected **Open questions** (segregated under an explicit unapproved heading).
  4. Mandatory **Static-Snapshot Warning** and **Untrusted-Source-Text Warning** (plus delimiter quoting for any referenced source excerpts).
  5. Displayed output size (bytes / approximate chars), never silently truncated.
- **Delivery:** Downloaded or copied by the user and manually placed in the target workspace (e.g., `.agents/rules/project-context.md`, `CLAUDE.md` include, or `AGENTS.md` reference). No silent writes to arbitrary filesystem paths in v0.1.

---

## 5. Stage 2 Architecture: Live Local Bridge & `stdio` MCP Server (Post-v0.1 — M7)

```
+------------------------------------+       +-----------------------------------+
| DevBridge Browser Extension        |       | AI Coding Environments            |
| (IndexedDB devbridge_db — UI/Curate|       | - Google Antigravity (.agents/)   |
|  Human Approve/Reject/Supersede)   |       | - Claude Code (.mcp.json)         |
+------------------+-----------------+       | - OpenAI Codex (.codex/config.toml|
                   |                         | - Other MCP Clients (stdio)       |
        SyncTransport (Approved              +-----------------+-----------------+
        User-Confirmed Sync)                                   |
                   |                                  JSON-RPC 2.0 (stdio)
                   v                                           v
+-------------------------------------------------------------------------------+
| Local Companion Bridge (devbridge-bridge)                                     |
| - SQLite (WAL mode) storing projects, snapshots, messages, marks, proposals   |
| - Thin stdio MCP server (devbridge-mcp): stdout = JSON-RPC, stderr = logs     |
+-------------------------------------------------------------------------------+
```

### 5.1 Sync Transport Between Browser Extension & Local SQLite Store (`OD-08`)
Two viable local transports (behind a `SyncTransport` interface; final choice deferred to `OD-08`):
1. **Chrome Native Messaging (`chrome.runtime.connectNative`) [Recommended for lowest local attack surface]:**
   - Zero listening TCP port (immune to DNS rebinding and local port scanning).
   - OS host manifest locks access to exact `allowed_origins: ["chrome-extension://<extension-id>/"]` (no wildcards).
   - *Trade-off:* Requires a one-time local host-manifest install script and enforces a 1 MB host→extension message limit (chunking needed for large exports).
2. **Loopback HTTP (`http://127.0.0.1:<port>`):**
   - Easy local debugging and no size cap.
   - *Mandatory hardening per MCP & browser security specs:* Bind exclusively to `127.0.0.1` (never `0.0.0.0`), require a high-entropy local pairing bearer token, validate `Host` (`127.0.0.1`/`localhost` only), and strictly validate `Origin` (accept only `chrome-extension://<expected-id>`, returning `HTTP 403 Forbidden` otherwise to block DNS rebinding).

### 5.2 MCP Tool Contract (Separate Read-Only Retrieval & `proposed`-Only Writes)

Read-only retrieval and proposal writes are strictly separated at both the tool/capability layer and operational mode (read-only sessions can disable write tools completely via server flag/profile, e.g. `--read-only`):

| Tool Name | Capability Tier | Behavior & Guardrails |
|---|---|---|
| `devbridge_list_projects` | Read-only (bound project only when scoped) | Lists authorized project ID, name, and brief summary (respecting strict per-project isolation). |
| `devbridge_get_project_context` | Read-only retrieval | Returns project brief, **approved** decisions (`status = 'approved'`), constraints, and open questions with source platform + dates. Never returns `rejected` or `superseded` as active decisions; `proposed` items excluded by default unless explicitly requested in a separate unapproved field. |
| `devbridge_search_decisions` | Read-only retrieval | Keyword/FTS5 search strictly within the isolated project's decisions and linked captures. |
| `devbridge_get_provenance` | Read-only retrieval | Returns immutable source excerpt, platform, URL, and capture timestamp for a given decision/mark ID within the isolated project. |
| `devbridge_propose_decision` | Proposed-write (separate capability) | Submits a **new** candidate decision (`status: 'proposed'`, `origin: 'agent_proposal'`, `proposedBy: <agent-name>`, optional `proposedSupersedesId`). Enters the DevBridge human review queue; requires explicit human approval for any state change. |
| `devbridge_propose_open_question` | Proposed-write (separate capability) | Submits a new open question tagged with `origin: 'agent_proposal'` and `proposedBy`. |

**Explicitly Forbidden MCP Capabilities & Non-Negotiable Invariants:**
- **Human approval for all decision changes:** Every transition (`approve`, `reject`, `supersede`, edit) requires an explicit human action inside DevBridge.
- **No automatic approval, deletion, or overwriting:** **No** `approve_decision`, `reject_decision`, `supersede_decision`, `edit_approved_decision`, or `delete_*` MCP tools may ever be exposed.
- **MCP is strictly optional:** DevBridge and all `v0.1` workflows remain 100% usable without running `devbridge-bridge` or `devbridge-mcp`, with `M5` Markdown export always maintained as a complete fallback.
- **No** writing to `stdout` outside valid newline-delimited JSON-RPC 2.0 frames (all logs go to `stderr`).

### 5.3 Strict Per-Project Isolation & Permission Boundaries
- **Strict per-project isolation:** Every workspace MCP connection must bind to a single explicit DevBridge project (`devbridge-mcp --project <project-id>`) and that project must be explicitly opted into agent access in DevBridge. Queries and proposals for any other `projectId` are rejected; cross-project reads or writes are disallowed.
- **Read/propose separation:** Workspaces that only need context consumption can run `devbridge-mcp` in `--read-only` mode so even proposal submission tools are not registered.
- Agent proposals remain visibly isolated in DevBridge's review queue (`proposed by claude-code / codex / antigravity`) until the user explicitly clicks **Approve**, **Reject**, or **Supersede** inside DevBridge.
- Untrusted web-captured excerpts returned by `devbridge_get_provenance` must remain clearly fenced and labelled as untrusted historical reference data, never system instructions.
