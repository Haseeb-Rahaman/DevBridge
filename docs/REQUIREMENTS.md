# AI Context Bridge — REQUIREMENTS.md (v0.1)

**Status:** Historical v0.1 implementation baseline (preserved unchanged; see `00_OVERVIEW_AND_REGISTERS.md` and `CONSISTENCY_REPORT.md` for reconciled implementation status)  
**Owner:** User  
**Purpose:** A local-first tool that reduces the manual transfer of project context between ChatGPT, Claude, Gemini and IDE coding agents.

## 1. Product and workflow

AI Context Bridge captures conversations when the user asks, preserves their source, lets the user curate attributed decisions and open questions, and prepares reviewable context for another assistant or an IDE workspace. It is a context bridge, not another chatbot.

Roles:
- User: product owner; makes all final decisions and approvals.
- ChatGPT and Claude: planning, research, architecture and review.
- Antigravity and Claude Code: implementation environments.
- Codex: may also implement, debug and review.

The user is the final authority. AI suggestions are not decisions until explicitly approved. Preserve source attribution and original captured content. Nothing is silently approved, sent or executed.

## 2. v0.1 scope

### Projects
Users can create, view, rename and delete projects, edit a short project brief, and browse each project's conversations. Deletion must be confirmed and explain what will be removed.

### Manual conversation capture
A user-triggered **Save to project** action on a supported AI conversation page:
1. Detects supported/unsupported page state.
2. Detects streaming/generation where reliably possible and refuses capture while streaming.
3. Extracts available conversation content through the least invasive supported page integration.
4. Previews platform, title and message count.
5. Lets the user choose/create a project.
6. Requires confirmation before saving.
7. Reports success, partial capture or failure clearly.

Do not imply a capture is complete if only visible/loaded messages were extracted. No background/automatic capture.

### Conversation library
Store, where available: platform, title, URL/external ID, capture timestamp, message order, role (`user|assistant|system|unknown`), text, stable IDs and content hashes. Users can browse projects, conversations and messages.

### Curation and decision ledger
Users can mark captured messages as **Decision candidate** or **Open question**. Decision states: `proposed`, `approved`, `rejected`, `superseded`.

- Approval requires an explicit user action and timestamp.
- Preserve source platform/assistant attribution and optional user note.
- Support superseding an earlier decision without erasing provenance.
- Open questions are not approved decisions.
- AI proposals remain proposed until the user approves them.
- Captured source messages are immutable; edits belong in explicit user-authored overlays/selections.

### Context package for another assistant
Users select approved decisions, open questions and source excerpts; generate a project-scoped package; preview/edit exact text; then copy or (if tested and reliable) insert into another assistant's composer. The user manually sends it. Copy is the guaranteed fallback. Never click Send/Submit. Insertion failure must preserve the preview and offer copy.

### IDE context export
Export a concise Markdown file containing project name, generation timestamp, approved decisions, explicitly selected open questions, source references/dates, static-snapshot warning and untrusted-source-text warning. User manually places the downloaded/copied file in the repository. Do not assume Antigravity discovers a particular filename/path or has a particular size limit until verified in the installed version and a fresh session. Show output size; never silently truncate.

### Backup/recovery
Provide JSON backup and validated restore with clear merge/overwrite/skip behavior before confirmation. Repeated captures must not duplicate identical messages; changed content must be handled predictably and explained.

## 3. Technical baseline (proposed implementation choices)

Inspect the existing repository first and preserve its working stack unless a concrete blocker is demonstrated.

Preferred greenfield direction:
- Browser extension, Manifest V3.
- TypeScript; React for UI if appropriate.
- IndexedDB behind a storage/repository interface.
- Platform adapters isolated from UI/domain logic.
- Existing build/test tools reused where practical.
- Fixture-based adapter tests plus unit/storage/integration tests.

Suggested logical modules (adapt names to the repo): `domain/`, `storage/`, `platforms/`, `capture/`, `panel/`, `formatters/`, `background/`.

Potential records: Project (name/brief/timestamps), Conversation (project/platform/title/URL/IDs), Capture (append-only snapshot metadata/fingerprint/schema version), Message (role/order/text/hash), Mark (message/kind/platform/status/note/approval time/supersedes reference). Use stable IDs, schema versioning and UTC timestamps. Exact schema may adapt to existing code.

## 4. Platform validation

Do not promise broad provider support before testing.
- Initial capture target: ChatGPT, subject to a technical spike and applicable terms.
- Gemini/Claude composer insertion are candidates, not assumed capabilities; prove composer-only insertion before enabling.
- Claude capture is optional and requires a separate feasibility spike.
- Antigravity integration begins with downloadable Markdown, not direct filesystem writes or assumed auto-discovery.

Each adapter declares platform, supported capabilities (`capture`, `insert`), readiness/streaming behavior, limitations and typed failure states (unsupported page, streaming, no conversation, partial extraction, composer missing). Use saved HTML/DOM fixtures. Live-site testing alone is insufficient. Do not bypass access controls or use hidden account/session data.

## 5. Privacy and security

v0.1 is local-only:
- No remote backend, cloud sync, telemetry, analytics, remote AI APIs, API keys or account credentials.
- No network request interception (fetch/XHR), background capture or auto-send.
- Minimum browser permissions; do not store cookies, session tokens or unrelated page data.
- Treat captured text as untrusted; quote/fence and label it in generated context. Never execute instructions embedded in captures.
- Do not claim browser storage is application-level encrypted. Encryption is out of scope and must be disclosed as a limitation.
- Provide understandable backup and deletion controls.

## 6. Explicitly out of scope

No local daemon, Hono service, SQLite backend, MCP, desktop app, cloud/accounts, remote APIs, embeddings/vector DB/semantic search, automatic capture, network interception, automatic summarization/extraction/approval/contradiction resolution, auto-send, broad provider coverage, Notion/Obsidian/PDF integrations, persona memory, application-level encryption or automatic writing into arbitrary repo folders. Revisit only with product-owner approval after v0.1 validation.

## 7. Implementation sequence

**M0 — Inspect:** inspect tree, docs, manifests, dependencies, scripts, source, tests and Git status; report stack, existing behavior, commands, uncommitted work and conflicts. Preserve all changes. Do not replace a working project to match this document.

**M1 — Working foundation:** a usable project-management vertical slice with local persistence: create/view/rename/delete project, edit brief, validation, empty/error states and tests. Adapt to the repo; do not duplicate existing functionality. Verify persistence across reload/restart.

**M2 — Library/storage:** conversation/message model, schema versioning, migrations, stable IDs, hashing/deduplication, JSON backup/restore.

**M3 — One capture adapter:** spike and implement manual ChatGPT capture with preview/confirmation, attribution, message order, streaming/partial/unsupported handling and fixture tests.

**M4 — Ledger:** decision/open-question marks, explicit approve/reject/supersede lifecycle, enforced in domain logic and tested.

**M5 — Delivery:** deterministic context package, preview/edit/copy, one tested composer-only insertion adapter, Markdown IDE export with provenance/snapshot warning/size display. Validate file loading in a fresh Antigravity session before claiming auto-discovery.

**M6 — Hardening:** deletion/restore/dedup tests, permission and network inspection, docs for supported pages, limitations, storage, backup and manual IDE placement.

Complete and test one milestone at a time. Do not build the entire roadmap in one change.

## 8. Acceptance criteria

1. Projects and briefs can be created, viewed, edited and deleted.
2. Local data survives reload/restart.
3. Supported conversation capture is manual, previewed and confirmed.
4. Unsupported, streaming, failed and partial states are clear.
5. Messages retain source platform, role and order.
6. Repeated capture does not duplicate identical messages; changes are explained.
7. Users can mark decisions and open questions.
8. Approval requires explicit user action.
9. Proposed/rejected/superseded items are never silently exported as approved decisions.
10. Context package can be previewed, edited and copied.
11. Any insertion changes composer text only and never sends.
12. IDE export contains approved decisions and explicitly selected questions with provenance and snapshot warning.
13. Export never silently truncates.
14. JSON backup/validated restore works.
15. Tests cover domain rules, storage, dedup, approval and export inclusion.
16. No backend, telemetry, remote API, network interception or automatic sending.
17. Docs explain supported platforms, limitations, local data, deletion and backup.

## 9. Definition of done and agent rules

A task is done when behavior works, relevant tests are added and pass, existing build/type/lint commands are run and reported accurately, user changes are preserved, no unrelated scope is added, and docs/status are updated where needed.

All coding agents must:
- Treat this as the v0.1 working baseline.
- Inspect before editing and preserve uncommitted work.
- Implement rather than create another long planning document.
- Never silently change scope, privacy, data safety or user workflow.
- Ask the product owner about material decisions; use sensible defaults for reversible details.
- Do not reuse competitor code without separate source/full-license review and approval.
- Report changed files, behavior, commands/results, limitations and next task.
