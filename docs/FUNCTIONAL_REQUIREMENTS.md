# FUNCTIONAL_REQUIREMENTS.md — DevBridge v0.1

Priority: **M** must (v0.1 baseline in `REQUIREMENTS.md`), **S** should (if approved), **L** later / post-v0.1. Status tags follow `00_OVERVIEW_AND_REGISTERS.md`.

## 1. Projects and brief (PRJ)

| ID | Requirement | Pri | Status / Source |
|---|---|---|---|
| PRJ-01 | Create, view, rename, and delete projects with unique normalized names (max 80 chars); deletion requires confirmation explaining everything removed | M | IMPLEMENTED (M1/M2) — hard cascade delete implemented; Claude's `archive` variant not implemented (`OD-23`) |
| PRJ-02 | User-editable project brief (up to 2,000 chars) with unsaved-changes state and validation | M | IMPLEMENTED (M1) |
| PRJ-03 | Assign a captured conversation to an existing or newly created project at Save time | M | CONFIRMED (M3) |
| PRJ-04 | Automatic project classification | L | REJECTED-FOR-v0.1 |

## 2. Storage, conversations, and deduplication (STO)

| ID | Requirement | Pri | Status / Source |
|---|---|---|---|
| STO-01 | Persist projects, conversations, capture snapshots, and messages locally in IndexedDB behind repository interfaces (`ProjectRepository`, `ConversationRepository`, `BackupRepository`) | M | IMPLEMENTED (M1/M2) |
| STO-02 | Schema versioning (`DB_VERSION = 2` + per-record `schemaVersion`) with tested, non-destructive `v1 -> v2` migration | M | IMPLEMENTED (M2) |
| STO-03 | Immutable captured `Message` records and append-only `CaptureSnapshot` metadata (`messageIds[]`); repeated identical captures create 0 duplicate messages (`unchanged`), and changed content records a new snapshot without overwriting historical messages | M | IMPLEMENTED (M2) |
| STO-04 | Browse project-scoped conversations (title, platform, capture timestamp, message count), inspect ordered messages, switch historical snapshots, and delete individual conversations with confirmation | M | IMPLEMENTED (M2) |
| STO-05 | Hard delete of a project atomically deletes its conversations, captures, and messages (and future marks in M4) | M | IMPLEMENTED (M2) across all 4 stores |
| STO-06 | Request `navigator.storage.persist()` / evaluate `unlimitedStorage` | S | OPEN (`OD-07`, `VT-08`) |
| STO-07 | Persist queued capture operations in IndexedDB if an MV3 background worker is introduced | M | Conditional on M3 architecture (`OD-21`, `VT-07`) |

## 3. Backup and restore (BKP)

| ID | Requirement | Pri | Status / Source |
|---|---|---|---|
| BKP-01 | Export whole local database (`projects`, `conversations`, `captures`, `messages`) as versioned JSON | M | IMPLEMENTED (M2) |
| BKP-02 | Reject malformed JSON, wrong app identifier, unsupported backup schema version, duplicate IDs/names, and broken foreign-key references before touching storage | M | IMPLEMENTED (M2) |
| BKP-03 | Show import preview (counts + ID/name conflicts) and require explicit user confirmation with `skip`, `merge`, or `overwrite` strategy | M | IMPLEMENTED (M2) |
| BKP-04 | Periodic backup reminder | S | PROPOSED (Claude R2; not implemented) |
| BKP-05 | Native-format imports (ChatGPT/Claude/Gemini official export archives) | L | Post-v0.1 |

## 4. Manual conversation capture (CAP — Next: M3)

| ID | Requirement | Pri | Status / Source |
|---|---|---|---|
| CAP-01 | User-triggered **Save to project** action on a supported ChatGPT conversation page | M | CONFIRMED (M3), VALIDATION REQUIRED (`VT-02`) |
| CAP-02 | Detect supported/unsupported page state and show clear diagnostics | M | CONFIRMED (M3) |
| CAP-03 | Detect streaming/generation where reliably possible and refuse capture while streaming with a visible message; no partial save during streaming | M | CONFIRMED (M3) |
| CAP-04 | Extract available conversation content (platform, title, URL/external ID, message order, role `user\|assistant\|system\|unknown`, text) via least-invasive supported page integration | M | CONFIRMED (M3) |
| CAP-05 | Preview platform, title, and message count; let user choose/create a project; require explicit confirmation before saving | M | CONFIRMED (M3) |
| CAP-06 | Report success, partial capture (if only visible/loaded messages were extracted — never imply complete; never delete existing messages), or failure clearly | M | CONFIRMED (M3) |
| CAP-07 | Capture never triggers sends, regenerations, or unwanted navigation; no automatic/background capture or network interception | M | CONFIRMED (M3) |
| CAP-08 | Saved HTML/DOM fixtures and isolated selector file for ChatGPT | M | CONFIRMED (M3) |
| CAP-09 | Paste-a-transcript importer / manual message selection fallback | — | PROPOSED by Claude R2; NOT in `REQUIREMENTS.md` M3 baseline (`OD-15`) |
| CAP-10 | Gemini reply capture (`CAP-12` in Claude R3) | — | PROPOSED by Claude R3; NOT in `REQUIREMENTS.md` v0.1 (`REQUIREMENTS.md` §4 lists Gemini as insertion candidate, not capture) |
| CAP-11 | Claude capture adapter | L | Optional / separate feasibility spike (`REQUIREMENTS.md` §4, `OD-02`) |
| CAP-12 | Auto-capture opt-in toggle | L | REJECTED-FOR-v0.1 (`REQUIREMENTS.md` §6) |

## 5. Curation and decision ledger (MRK — Planned: M4)

| ID | Requirement | Pri | Status / Source |
|---|---|---|---|
| MRK-01 | Mark captured messages as `Decision candidate` or `Open question` | M | CONFIRMED (M4) |
| MRK-02 | Decision states: `proposed`, `approved`, `rejected`, `superseded`; AI proposals remain `proposed` until explicit user approval | M | CONFIRMED (M4) |
| MRK-03 | Approval requires an explicit user action and records UTC approval timestamp (`approvedAt`) | M | CONFIRMED (M4); interaction UX `OPEN` (`OD-05`) |
| MRK-04 | Preserve source platform/assistant attribution and optional user note (`userNote`) | M | CONFIRMED (M4) |
| MRK-05 | Support superseding an earlier decision (`supersededBy` / provenance preserved; nothing erased) | M | CONFIRMED (M4) |
| MRK-06 | Open questions are never treated or exported as approved decisions | M | CONFIRMED (M4/M5) |
| MRK-07 | Captured source messages stay immutable; user edits belong in explicit user-authored overlays/notes | M | CONFIRMED (M2/M4) |
| MRK-08 | Evidence anchoring on marks (snapshot of quoted text/hash/captureId) so marks survive future schema or capture changes | M | [REC] / OPEN (`OD-22`) |
| MRK-09 | Pin message flag (`MRK-01` in Claude) / cross-assistant conflict view | — | PROPOSED by Claude; not in `REQUIREMENTS.md` baseline (`OD-17`) |

## 6. Context package and composer delivery (PKG / INS — Planned: M5)

| ID | Requirement | Pri | Status / Source |
|---|---|---|---|
| PKG-01 | Select approved decisions, open questions, and source excerpts; generate a deterministic project-scoped package | M | CONFIRMED (M5) |
| PKG-02 | Preview and edit exact package text before copying or inserting | M | CONFIRMED (M5) |
| PKG-03 | Quote/fence untrusted captured text and label provenance/dates; never include unapproved items as approved decisions | M | CONFIRMED (M5) |
| PKG-04 | Escape/neutralize package delimiters so captured text cannot break out of quoted blocks | M | [REC] (M5) |
| INS-01 | Copy package to clipboard (guaranteed fallback) | M | CONFIRMED (M5) |
| INS-02 | One tested composer-only insertion adapter (Gemini or Claude candidate, proven via spike first); never clicks Send/Submit | M | CONFIRMED (M5), VALIDATION REQUIRED (`VT-03`, `VT-04`, `OD-02`) |
| INS-03 | Insertion failure preserves the edited preview and offers copy fallback | M | CONFIRMED (M5) |

## 7. IDE Markdown export (EXP — Planned: M5)

| ID | Requirement | Pri | Status / Source |
|---|---|---|---|
| EXP-01 | Export a concise Markdown file containing project name, generation timestamp, approved decisions, explicitly selected open questions, source references/dates, static-snapshot warning, and untrusted-source-text warning | M | CONFIRMED (M5) |
| EXP-02 | Show output size; never silently truncate | M | CONFIRMED (M5) |
| EXP-03 | User manually downloads/copies and places the file in the repository (no direct filesystem writes; do not assume Antigravity path/auto-discovery/size limit until verified in `VT-05`) | M | CONFIRMED (M5), VALIDATION REQUIRED (`OD-06`, `OD-20`) |

## 8. Search (SRCH — Proposed by Claude; Not in M1–M6 baseline)

| ID | Requirement | Pri | Status / Source |
|---|---|---|---|
| SRCH-01 | Keyword search with filters (project, platform, date) | — | PROPOSED by Claude R1/R2; not in `REQUIREMENTS.md` v0.1 (`OD-23`) |
| SRCH-02 | Embeddings / vector search | L | REJECTED-FOR-v0.1 (`REQUIREMENTS.md` §6) |
