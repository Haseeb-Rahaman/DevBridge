# DATA_MODEL.md — DevBridge

This document records the **actual implemented IndexedDB v2 schema and TypeScript domain types** (verified in `src/storage/db.ts` and `src/domain/*.ts`), followed by **proposed future additions** (M3–M4, requiring owner approval) and **historical R1 alternatives**.

## 1. Data principles

1. **Raw/source messages are immutable (`IMPLEMENTED M2`).** Captured `Message` records are never overwritten or deleted when a conversation is re-captured or edited.
2. **Append-only capture snapshots (`IMPLEMENTED M2`).** Each changed capture writes a new `CaptureSnapshot` referencing ordered `messageIds[]`.
3. **All persistence goes through repository interfaces (`IMPLEMENTED M1/M2`).** IndexedDB APIs stay confined to `src/storage/`.
4. **AI output is never ground truth (`CONFIRMED`).** Decision approval in M4 will require explicit user action and timestamp.

## 2. Actual implemented IndexedDB schema (`DB_VERSION = 4`)

Database name: `devbridge_db` (`DEFAULT_DB_NAME`), `DB_VERSION = 4` (`src/storage/db.ts`).
Migrations `v1 -> v2 -> v3 -> v4` (`applySchemaMigration`) preserve all existing records without modification and abort the upgrade transaction safely on any error.

### Store 1: `projects` (`keyPath: 'id'`, index: `by_updatedAt`)
Defined in `src/domain/project.ts` (`PROJECT_SCHEMA_VERSION = 1`):
- `id: string` (UUID or fallback ID)
- `name: string` (trimmed/collapsed, 1–80 chars, case-insensitively unique)
- `brief: string` (CRLF-normalized, trimmed, 0–2000 chars)
- `createdAt: string` (UTC ISO-8601)
- `updatedAt: string` (UTC ISO-8601)
- `schemaVersion: number` (`1`)

### Store 2: `conversations` (`keyPath: 'id'`, indexes: `by_projectId`, `by_updatedAt`)
Defined in `src/domain/conversation.ts` (`CONVERSATION_SCHEMA_VERSION = 1`):
- `id: string`
- `projectId: string`
- `platform: 'chatgpt' | 'claude' | 'gemini' | 'other'`
- `title: string` (normalized, 1–200 chars)
- `sourceUrl?: string` (validated `http:` or `https:` URL if present)
- `externalId?: string` (optional thread ID; matched before `sourceUrl` on re-capture)
- `createdAt: string` (UTC ISO-8601)
- `updatedAt: string` (UTC ISO-8601)
- `latestCaptureId: string`
- `messageCount: number`
- `contentFingerprint: string` (SHA-256 hex of ordered `index:role:contentHash` entries)
- `excludedFromContext?: boolean` (user-controlled toggle to omit an off-topic thread from `Load context`)
- `schemaVersion: number` (`1`)

### Store 3: `captures` (`keyPath: 'id'`, indexes: `by_projectId`, `by_conversationId`, `by_capturedAt`)
Defined in `src/domain/conversation.ts` (`CAPTURE_SCHEMA_VERSION = 1`):
- `id: string`
- `projectId: string`
- `conversationId: string`
- `platform: 'chatgpt' | 'claude' | 'gemini' | 'other'`
- `title: string`
- `sourceUrl?: string`
- `externalId?: string`
- `capturedAt: string` (UTC ISO-8601)
- `fingerprint: string` (SHA-256 hex of ordered snapshot)
- `messageIds: string[]` (ordered IDs of immutable `Message` records in this snapshot)
- `addedMessageCount: number`
- `reusedMessageCount: number`
- `status: 'complete' | 'partial'`
- `changeSummary: 'initial' | 'unchanged' | 'appended' | 'modified'`
- `schemaVersion: number` (`1`)

### Store 4: `messages` (`keyPath: 'id'`, indexes: `by_projectId`, `by_conversationId`)
Defined in `src/domain/conversation.ts` (`MESSAGE_SCHEMA_VERSION = 1`):
- `id: string`
- `projectId: string`
- `conversationId: string`
- `firstCaptureId: string`
- `platform: 'chatgpt' | 'claude' | 'gemini' | 'other'`
- `order: number` (0-based position at first capture)
- `role: 'user' | 'assistant' | 'system' | 'unknown'`
- `text: string` (CRLF-normalized, exact captured content preserved)
- `contentHash: string` (SHA-256 hex of `${role}\u0000${normalizedText}`)
- `capturedAt: string` (UTC ISO-8601)
- `schemaVersion: number` (`1`)

### Store 5: `marks` (`keyPath: 'id'`, indexes: `by_projectId`, `by_conversationId`, `by_messageId`, `by_status`) — Added in `DB_VERSION = 3` (`IMPLEMENTED M4`)
Defined in `src/domain/mark.ts` (`MARK_SCHEMA_VERSION = 1`):
- `id`, `projectId`, `conversationId`, `captureId`, `messageId`
- `kind: 'decision_candidate' | 'open_question'` (`OD-17a`)
- `status: 'proposed' | 'approved' | 'rejected' | 'superseded'` (`OD-05a`)
- `origin: 'capture' | 'agent_proposal' | 'manual'` (`'capture'` in M4)
- `platform: PlatformId`, `sourceUrl?`, `capturedAt`
- `textSnapshot: string` (immutable copy of captured message text), `contentHash: string`
- `statement: string`, `userNote: string` (user-authored overlays)
- `approvedAt?`, `rejectedAt?`, `supersededBy?`, `supersededAt?`, `createdAt`, `updatedAt`, `schemaVersion: 1`

### Store 6: `files` (`keyPath: 'id'`, indexes: `by_projectId`, `by_conversationId`, `by_contentHash`) — Added in `DB_VERSION = 4`
Defined in `src/domain/projectFile.ts` (`PROJECT_FILE_SCHEMA_VERSION = 1`):
- `id`, `projectId`, `name`, `mimeType`, `encoding?` (`'utf8' | 'data_url'`), `dataUrl?` (validated safe image/PDF Data URL up to ~5 MB), `content` (CRLF-normalized text or binary label), `contentHash` (SHA-256 hex of `${lowercaseName}\u0000${payload}`), `sizeBytes`
- `source: 'chatgpt' | 'claude' | 'gemini' | 'upload' | 'other'`, `sourceLabel?`, `conversationId?`
- `createdAt`, `updatedAt`, `schemaVersion: 1`

## 3. Deduplication, immutability, and deletion semantics (`IMPLEMENTED M2–M4`)

- **Identical repeated capture:** Matching `existingConversation.contentFingerprint === fingerprint` returns `outcome: 'unchanged'` and writes **zero** new `Message` or `CaptureSnapshot` records.
- **Repeated identical messages inside one thread** (e.g. `"continue"` at two turns): Matched by `(role, contentHash, occurrenceIndex)` so distinct turns stay distinct in the same capture and are reused without duplication on subsequent captures.
- **Appended or modified conversations:** Existing unchanged messages are reused by ID; edited/new turns create new immutable `Message` rows and a new `CaptureSnapshot` (`'appended'` or `'modified'`). Prior snapshots remain queryable via `getConversationMessages(conversationId, captureId)` without overwriting old text.
- **Cascade deletion (`IMPLEMENTED M2–M4`):** Deleting a project (`IndexedDBProjectRepository.deleteProject`) or conversation (`IndexedDBConversationRepository.deleteConversation`) atomically deletes all dependent records across `projects`, `conversations`, `captures`, `messages`, `marks`, and `files`.

## 4. Backup format (`DevBridgeBackup`, `IMPLEMENTED M2–M4`)

Defined in `src/domain/backup.ts` (`BACKUP_APP_ID = 'devbridge'`, `BACKUP_SCHEMA_VERSION = 1`):
- Root fields: `app`, `backupSchemaVersion`, `exportedAt`, `dbVersion`, `data`.
- `data` contains `{ projects, conversations, captures, messages, marks, files }` (`marks` and `files` optional on import for backward compatibility with `v2`/`v3` backups).
- Strict validation rejects invalid JSON, wrong `app` or `backupSchemaVersion`, duplicate project IDs/names, invalid URLs/roles/platforms/timestamps, and dangling foreign-key references before touching IndexedDB.
- Restore supports explicit user-confirmed strategies: `'skip'`, `'merge'`, and `'overwrite'` (atomic clear-and-write inside a single `readwrite` transaction).

## 5. Gaps vs Claude's proposed model & proposed future additions (`OPEN` / `OWNER APPROVAL REQUIRED`)

Do **not** change existing M1/M2 schemas without owner approval (`AGENTS.md` §7):

1. **M3 Capture metadata fields (`OD-21`, candidate `DB_VERSION = 3` or optional fields):**
   - Claude's `DATA_MODEL` proposed `adapterVersion`, `captureMethod`, `branchLabel`, and `rawJson` on `captures`.
   - Current `CaptureSnapshot` does not store `rawPayload`/`adapterVersion`/`partialReason`. Decision needed before M3 on whether to add optional metadata fields (`adapterVersion`, `captureNote`/`partialReason`, optional scrubbed `rawPayload`) and whether a schema bump is needed.
2. **M4 `marks` store & evidence anchoring (`OD-05`, `OD-17`, `OD-22`, requires `DB_VERSION = 3` migration):**
   - Required by `REQUIREMENTS.md` §2: `kind` (`decision_candidate` | `open_question`), `status` (`proposed` | `approved` | `rejected` | `superseded`), `platform` attribution, `approvedAt`, optional `userNote`, and `supersededBy` reference.
   - **[REC] Evidence anchoring (`OD-22`):** Because our M2 `Message` records are immutable, `messageId` stays valid across re-captures, *and* storing `textSnapshot`, `contentHash`, `captureId`, and `conversationId` on each mark provides defense-in-depth if a message is edited in a later capture ("source changed" detection) or exported independently.
3. **Claude proposals NOT adopted in M1/M2 (`OPEN` / `REJECTED-FOR-v0.1`):**
   - `meta` object store (`DB_VERSION` + per-record `schemaVersion` + `backup.dbVersion` currently serve this role).
   - `archivedAt` on `projects` (M1/M2 uses hard cascade delete; `OD-23`).
   - `role = 'tool'` (M2 implements `'user' | 'assistant' | 'system' | 'unknown'` matching `REQUIREMENTS.md`).
   - `platform = 'import'` (M2 implements `'chatgpt' | 'claude' | 'gemini' | 'other'`).
4. **Historical R1 SQLite model:** `memory_items`, `memory_evidence`, `memory_events`, `context_deliveries`, `consent_rules`, `message_fts`, `schema_meta` remain **deferred post-v0.1**.
