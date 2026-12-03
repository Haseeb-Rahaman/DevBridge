# CONSISTENCY_REPORT.md

## A. Historical contradictions inside Claude's PDF (preserved)

| # | Topic | Position A | Position B | Resolution / Status |
|---|---|---|---|---|
| 1 | Architecture | R1: extension + Node daemon + SQLite + MCP | R2/R3: extension-only, IndexedDB | v0.1 is extension-only (`REQUIREMENTS.md`, M1–M2); R1 deferred (`OD-08`) |
| 2 | Repo structure | R1: 6-package pnpm monorepo, Hono, Drizzle | R2: single package | Single npm/Vite package implemented (M1) |
| 3 | Claude adapter | R1: phase 5; R2: after 1 month | R3: Claude insert v0.1, read second | `REQUIREMENTS.md` §4: ChatGPT capture in M3; Claude capture optional; Claude insert only a candidate (`OD-02`) |
| 4 | Meaning of "M0" | R2: manual value test | R3: code-audit sprint | Superseded by M1–M6 roadmap (`OD-03`) |
| 5 | Decision model | R1: `memory_items`/evidence/events | R2: marks on messages; R3: `marks` store + lifecycle | Planned M4 per `REQUIREMENTS.md`; schema `OPEN` (`OD-05`, `OD-22`) |
| 6 | Pins | R2 `mark, pinned` on messages | R3 separate `marks` store | Not in `REQUIREMENTS.md` M4 spec; `OPEN` (`OD-17`) |
| 7 | Auto-capture / MCP | R1: opt-in / phase 5 | R2/R3: v0.2 / excluded | Excluded in v0.1 (`REQUIREMENTS.md` §6) |
| 8 | Product name | PDF: AI Context Bridge | Brief/Repo: DevBridge | Repo uses `DevBridge`; `OD-01` open for final sign-off |

## B. Contradictions found between Claude's 12-file package, `REQUIREMENTS.md`, and actual M1–M2 code

| # | Topic | Claude Package Claim | Actual Repo / `REQUIREMENTS.md` Reality | Reconciliation Made |
|---|---|---|---|---|
| 1 | Project status | `00_OVERVIEW` §1: "Pre-implementation. Nothing has been built." | M1 (`ada45de`) and M2 (`f3c8838`, `2898a65`) implemented with 29 passing tests and production `dist/` build. | Updated `00_OVERVIEW`, `PRODUCT_SPEC`, `IMPLEMENTATION_ROADMAP` to M1–M2 complete, M3 next. |
| 2 | Milestone sequence | `IMPLEMENTATION_ROADMAP`: `G0->G2->S1->M1(ChatGPT)->M2(Projects/Marks/Search)->M3(Package/Gemini)->M4(Export)->M5(E2E)` | `REQUIREMENTS.md` §7 & Git history: `M1(Projects)->M2(Library/Storage/Backup)->M3(ChatGPT capture)->M4(Ledger)->M5(Package/1 Insert/IDE Export)->M6(Hardening)`. | Replaced active roadmap with M1–M6; moved `R1/R2/R3` plans to historical section. |
| 3 | Build tooling (`OD-04`) | Vite vs WXT listed as unstarted `OPEN` choice | `package.json` & `vite.config.ts` already use Vite 8 + React 19 + TS 6 + Vitest 5. | Recorded Vite as implemented in M1–M2; kept M3+ tooling feedback open. |
| 4 | Extension surface & permissions | `SYSTEM_ARCHITECTURE` & `AGENTS.md`: service worker, `sidePanel`, `Store`, "three chat sites" permissions | `public/manifest.json` uses `action.default_popup: "index.html"` with `"permissions": []` and no service worker or host permissions. | Updated `SYSTEM_ARCHITECTURE` and removed unapproved constraints from `AGENTS.md` (`OD-21`). |
| 5 | Storage interface & schema (`DATA_MODEL`) | Single `Store`; `captures.rawJson`; mutable derived `messages` (`ordinal`, `role` includes `tool`); `meta` store; `archivedAt` on `projects` | `ProjectRepository`, `ConversationRepository`, `BackupRepository` over IndexedDB `DB_VERSION=2` (`projects`, `conversations`, `captures`, `messages`); immutable `Message` (`role`: `user\|assistant\|system\|unknown`); `CaptureSnapshot.messageIds[]`; hard cascade delete. | Documented actual M1/M2 schema in `DATA_MODEL.md`; separated unapproved/future additions (`rawPayload`, `adapterVersion`, `marks`) into owner-approval section (`OD-21`, `OD-22`). |
| 6 | Backup restore (`OD-10`) | Proposed replace-all with confirmation in v0.1 | M2 already implements preview + `skip`, `merge`, and `overwrite` strategies in `src/domain/backup.ts` and `BackupRestorePanel.tsx`. | Updated `FUNCTIONAL_REQUIREMENTS`, `DATA_MODEL`, `UX_AND_WORKFLOWS`, `OPEN_DECISIONS`. |
| 7 | v0.1 scope extras | Claude docs include Gemini capture (`CAP-12`), Claude insert in v0.1, keyword search (`SRCH-01..03`), paste importer (`CAP-09`), pinning (`MRK-01`) | `REQUIREMENTS.md`: M3 ChatGPT capture only; M5 one tested insert adapter; search/paste/pin/archive not in M1–M6 baseline. | Re-tagged those items as Claude-proposed / `OPEN` (`OD-02`, `OD-15`, `OD-17`, `OD-23`). |
| 8 | Licence (`OD-13`) | Listed as undecided (`MIT` vs `Apache-2.0`) | `package.json` already sets `"license": "MIT"`, with no `LICENSE` file yet. | Flagged explicit conflict in `00_OVERVIEW` (`DR-26`) and `OPEN_DECISIONS` (`OD-13`). |
| 9 | Dependency pinning (`AGENTS.md`) | `AGENTS.md` §2 required exact pinned versions | `package.json` uses `^` semver ranges (`package-lock.json` locks versions). | Noted actual `package.json` + `package-lock.json` state in `AGENTS.md` without modifying `package.json`. |
| 10 | Doc paths & historical baseline | Initial audit found the 12 Claude `.md` files in repo root without `REQUIREMENTS.md`/`ANTIGRAVITY_START_PROMPT.md` on disk | Reconciled in Stage 1: `AGENTS.md` kept at repo root; 11 reference docs + `REQUIREMENTS.md` + `ANTIGRAVITY_START_PROMPT.md` organized under `docs/` | Resolved per owner Stage 1 instructions (`OD-24`). |

## C. Cross-document consistency check (after reconciliation)

| Check | Result |
|---|---|
| Milestone baseline `M1–M6` aligned across `00_OVERVIEW`, `PRODUCT_SPEC`, `IMPLEMENTATION_ROADMAP`, `AGENTS`, `README` | Consistent |
| IndexedDB `DB_VERSION = 2` stores, fields, roles, platforms, and immutability match `src/storage/db.ts` & `src/domain/*.ts` | Consistent |
| `AGENTS.md` separates implemented baseline from unapproved proposals (`sidePanel`, worker, host permissions, `marks` schema) | Consistent |
| `REQUIREMENTS.md` §6 v0.1 exclusions preserved as binding in `PRODUCT_SPEC`, `SYSTEM_ARCHITECTURE`, `AGENTS` | Consistent |
| All unapproved decisions preserved in `OPEN_DECISIONS.md` (`OD-01`..`OD-24`) without silent AI choices | Consistent |

## D. Remaining gaps requiring owner or technical verification

- Owner decisions needed before M3: `OD-21` (M3 popup vs `sidePanel`, ChatGPT host permissions, optional `CaptureSnapshot` schema fields), `OD-13` (confirm `MIT` vs `Apache-2.0`).
- Technical spikes not yet executed: `VT-02` (ChatGPT DOM/streaming/partial spike), `VT-03`/`VT-04` (M5 insert spikes), `VT-05` (Antigravity rules discovery/limits), `VT-08` (live Chromium IndexedDB reload durability), `VT-01` (vendor terms).
