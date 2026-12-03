# AGENTS.md — Shared instructions for coding agents (Antigravity, Claude Code, Codex)

Applies to every agent working in the DevBridge repository. ChatGPT and Claude plan and review; **Antigravity, Claude Code and Codex implement** (`CONFIRMED` owner decision). Agents must not contradict each other: this file and the reconciled documentation set under `docs/` are the single source of truth. Status labels (`IMPLEMENTED`, `CONFIRMED`, `CONFIRMED†`, `PROPOSED`, `REJECTED-FOR-v0.1`, `OPEN`, `VALIDATION REQUIRED`) are defined in `docs/00_OVERVIEW_AND_REGISTERS.md`.

> Note for the owner [REC]: if you also export a project-context file for Antigravity, do not name it `AGENTS.md` in this repository; use `.agents/rules/project-context.md` (pending `VT-05`) so it cannot overwrite these instructions.

## 1. Before editing anything

1. Read `docs/` in this order: `docs/00_OVERVIEW_AND_REGISTERS.md` → `docs/PRODUCT_SPEC.md` → `docs/SYSTEM_ARCHITECTURE.md` → `docs/FUNCTIONAL_REQUIREMENTS.md` → `docs/DATA_MODEL.md` → `docs/SECURITY_AND_PRIVACY.md` → `docs/IMPLEMENTATION_ROADMAP.md` → `docs/OPEN_DECISIONS.md` (with `docs/REQUIREMENTS.md` and `docs/ANTIGRAVITY_START_PROMPT.md` preserved as historical reference documents).
2. Inspect the repository: tree, `git status`/`git log`, existing tests, lint, typecheck, and build scripts. Report what exists before proposing changes. Never assume files exist.
3. Identify the current milestone in `docs/IMPLEMENTATION_ROADMAP.md` (M1 and M2 are complete; M3 is next). Work only on the owner-approved active milestone.
4. Check `docs/OPEN_DECISIONS.md`: if your task depends on an `OPEN` item (for example `OD-05`, `OD-13`, `OD-21`, `OD-22`), stop and ask the owner. Do not choose silently.

## 2. Architecture preservation (grounded in implemented code + confirmed v0.1 scope)

- **v0.1 is extension-only and local-only (`CONFIRMED`):** Manifest V3 browser extension (`public/manifest.json`), React + TypeScript UI (`src/panel/`), pure domain logic (`src/domain/`), and IndexedDB persistence (`src/storage/`). No daemon, no HTTP server, no SQLite, no MCP, no LLM calls, no embeddings, no network calls, no telemetry, no cloud (`PRODUCT_SPEC.md` exclusions are binding).
- **Do not treat unapproved UI/extension transport proposals as fixed architecture:**
  - M1–M2 currently use `action.default_popup` (`index.html`) with `"permissions": []`, no `sidePanel`, and no background service worker. Adopting `sidePanel`, a background service worker, or active-tab scripting for M3+ requires owner approval (`OD-21`).
  - M1–M2 persistence is behind domain repository interfaces in `src/storage/` (`ProjectRepository`, `ConversationRepository`, `BackupRepository`), not a single monolithic `Store` interface. Follow the existing repository pattern; do not import IndexedDB APIs outside `src/storage/`.
- **Immutability & append-only captures (`IMPLEMENTED M2`):** Captured `Message` records are immutable and `CaptureSnapshot` records are append-only; never silently overwrite historical captured messages or delete user data except via explicit user-confirmed deletion or restore.
- **Core logic isolation (`IMPLEMENTED M1/M2`):** Keep `src/domain/` (validation, normalization, SHA-256 hashing, deduplication, backup planning, and future package/export formatters) independent of React and browser/DOM APIs so it remains unit-testable.
- **Future platform adapters (`M3+`):** Adapters only inspect/extract DOM (or insert composer text in M5). They never call LLMs, never click Send/Submit or trigger regeneration, never intercept `fetch`/`XHR`, and never store data directly. Selectors must live in one isolated module per site with scrubbed HTML fixtures and tests.
- **Dependencies & licensing:** Do not add dependencies without recording the reason, licence, maintenance status, and version in the change report (`package.json` currently uses `^` ranges with `package-lock.json` locking versions; confirm exact-pinning preference with the owner before adding dependencies). Do not copy code from AGPL repositories; reuse MIT/Apache code only after reading and attributing the licence text.

## 3. Documentation-first decision tracking

- If you discover that a decision is needed, add an entry to `docs/OPEN_DECISIONS.md` (question, options, impact) and stop on that point. Do not silently pick.
- Any change to scope, data model/DB version, security posture, or milestone order requires updating the relevant doc **in the same change**, flagged for owner approval.
- Never edit `CONFIRMED` or `CONFIRMED†` items silently. Never mark something `CONFIRMED` yourself.
- Do not invent features, competitor facts, or verification results. Record exact commands run and exact outputs observed.

## 4. Coding standards

- TypeScript strict mode (`tsconfig.json`: `strict`, `noUnusedLocals`, `noUnusedParameters`). Small modules, pure functions for domain logic.
- No `any` at module boundaries; validate every imported payload and any future cross-context message with runtime schema checks.
- Treat all DOM text and captured content as untrusted: no `innerHTML` or `dangerouslySetInnerHTML` with captured text, no `eval`, no dynamic code execution, no fetching URLs found in captured content.
- **Permissions (`IMPLEMENTED M1/M2`):** `public/manifest.json` currently has `"permissions": []` and zero host permissions. Ask for explicit owner approval before adding *any* extension permission or host permission (e.g. `chatgpt.com` for M3). Never use `<all_urls>`.
- Never write code that sends a message, presses a Send/Submit button, or triggers regeneration on a host site.
- No secrets, tokens, cookies, or personal data in code, fixtures, or logs. Scrub HTML fixtures before committing.

## 5. Testing and verification

- Write tests with every change: unit tests for pure domain logic, repository/migration tests for `src/storage/`, fixture tests for future adapters, and React Testing Library tests for UI workflows.
- **Implemented & required M1/M2 invariants:** project CRUD + brief persistence across reload; atomic cascade deletion; IndexedDB `v1 -> v2` migration preserving v1 projects and aborting safely on failure; same capture payload twice yields 0 duplicates; edited message keeps old text in historical capture; identical messages across turns/platforms stay distinct; malformed JSON backup rejected; validated backup restore (`skip`/`merge`/`overwrite`) round-trips cleanly.
- **Additional invariants when M3–M5 are reached:** streaming refusal, partial capture never removes existing messages, package/export never includes `proposed`/`rejected`/`superseded` items as approved decisions, delimiter neutralization, and no Send-button interaction.
- Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` before reporting completion; report actual output.
- Manual verification steps requiring live AI accounts or live Chromium sessions are listed for the owner. Never claim they passed without owner execution.
- A failing or skipped test must always be reported, never hidden.

## 6. Change management

- One milestone item per change; small, timely commits with clear messages.
- Do not refactor unrelated code. Do not rename files or move folder structure without owner approval.
- Leave the working tree buildable at every commit.
- If another agent's work conflicts with yours, stop and report; do not overwrite. Re-read the docs, then ask the owner.

## 7. Product-owner approval requirements

Owner approval is required for: new dependencies, new browser/host permissions, any network capability, IndexedDB schema/version migrations, new platforms, adding or removing a feature, changing status semantics of decisions, licence choice, the project name, or publishing anything.

## 8. Reporting format

Every implementation task ends with this report:

```
Task: <milestone item>
Docs read: <list>
Repo state found: <summary>
Changes: <files and purpose>
Tests: <commands run, results, anything skipped>
Docs updated: <list or none>
Decisions needed: <OPEN_DECISIONS ids, new or existing>
Assumptions made: <list>
Risks / follow-ups: <list>
Not verified: <items needing owner/manual check>
```

## 9. Rules preventing agents contradicting each other

1. The reconciled docs and this file are authoritative; chat history and unverified summaries are not.
2. Record every non-trivial decision in `docs/OPEN_DECISIONS.md`, not in code comments or private notes.
3. Do not reverse another agent's accepted change without owner approval.
4. Do not mark your own work as reviewed. Review follows the owner's process.
5. When docs conflict with each other or with code, stop and report using `docs/CONSISTENCY_REPORT.md`; do not choose silently.
6. Respect M1–M6 milestone boundaries; do not start later-milestone items "while you are there".
7. Exclusions in `docs/PRODUCT_SPEC.md` (`docs/REQUIREMENTS.md` §6) are binding for v0.1.
