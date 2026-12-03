# SECURITY_AND_PRIVACY.md — DevBridge

This document describes current implemented privacy/security controls (M1–M2), planned M3–M6 requirements (`REQUIREMENTS.md` §5–§6), and unverified risks/recommendations (`[REC]`).

## 1. Data ownership and local-first posture (`CONFIRMED` / `IMPLEMENTED M1–M2`)

- All data stays locally on the user's device in IndexedDB (`devbridge_db`).
- No remote backend, cloud sync, telemetry, analytics, remote AI APIs, API keys, or account credentials exist in the codebase.
- Zero network calls and zero `fetch`/`XHR` interception exist in M1–M2.

## 2. Storage, encryption disclosure, and deletion (`IMPLEMENTED M1–M2`)

- **Unencrypted local storage:** Browser IndexedDB and exported JSON backup files are **not** application-level encrypted. This limitation is explicitly disclosed in `src/panel/App.tsx`, `src/panel/BackupRestorePanel.tsx`, and `README.md`. Encryption is out of scope for v0.1 (`REQUIREMENTS.md` §6).
- **Deletion:** Confirmed project deletion atomically purges the project and all child conversations, captures, and messages (`src/storage/projectRepository.ts`). Confirmed conversation deletion purges its captures and messages. Clearing browser site data also erases IndexedDB; users must rely on JSON backups.
- **No secrets in repo:** No tokens, credentials, or personal conversation dumps in source, fixtures, or logs.

## 3. Browser permissions (`IMPLEMENTED M1–M2` vs `PLANNED M3`)

- **Current (`public/manifest.json`):** `"permissions": []` and zero `host_permissions`.
- **M3+ rule (`AGENTS.md` §7):** Adding *any* extension permission (`activeTab`, `scripting`, `sidePanel`, `storage`, `unlimitedStorage`, `clipboardWrite`) or host permission (initially ChatGPT only, e.g. `https://chatgpt.com/*` / `https://chat.openai.com/*`) requires explicit owner approval. Never request `<all_urls>`.

## 4. Untrusted captured content and XSS/injection safeguards (`IMPLEMENTED M2` + `PLANNED M3–M5`)

- **Current M2 protections:**
  - Captured message text is rendered inside React JSX `<pre className="message-text">{msg.text}</pre>` (`src/panel/ConversationLibrary.tsx`), never via `innerHTML` or `dangerouslySetInnerHTML`.
  - `sourceUrl` is validated strictly to `http:` or `https:` (`normalizeSourceUrl` in `src/domain/conversation.ts`) and rendered as inert text (never auto-fetched or executed).
  - Imported JSON backups undergo strict structural, type, and referential-integrity validation (`parseAndValidateBackup`) before preview or storage modification.
- **Planned M5 prompt-injection protections (`REQUIREMENTS.md` §2, §5 + `[REC]`):**
  - **Cross-assistant packages:** Quote/fence untrusted captured text, label originating platform and date, clearly distinguish user-approved decisions from `proposed`/excerpt text, and escape/neutralize closing delimiters (`PKG-04` / `[REC]`) so captured text cannot escape the reference block. Never auto-send.
  - **IDE Markdown export (`OD-20`, `[REC]`):** This route carries higher injection risk because IDE coding agents read workspace Markdown files with tool/filesystem access. Export **only** user-approved decisions and explicitly selected open questions, include both the **static-snapshot warning** and **untrusted-source-text warning**, and prefer user-reviewed/authored statements over unvetted raw AI paragraphs.

## 5. Extension boundaries (`PLANNED M3–M5`)

- **Content scripts (when added in M3):** Content scripts share a renderer process with untrusted host pages. Any message from a content script to extension UI/worker must validate sender origin/URL and parse payloads with strict TypeScript runtime schema guards (`AGENTS.md` §4).
- **Never automate host submissions:** Adapters must never click Send/Submit, trigger regeneration, read cookies/session tokens, or intercept network requests (`REQUIREMENTS.md` §4–§6).

## 6. Platform terms and account risk (`VALIDATION REQUIRED`)

- Vendor terms for OpenAI, Google, and Anthropic regarding user-triggered DOM capture and composer-only insertion have **not** been verified (`VT-01`).
- v0.1 minimizes risk by keeping all actions strictly human-triggered, avoiding network/API interception, and keeping permissions minimal. Review vendor terms before any public distribution (`OD-14`).

## 7. Threat summary

| # | Threat | Current / Planned Mitigation |
|---|---|---|
| 1 | Prompt injection via captured chat text in packages/IDE exports | Plain-text `<pre>` in UI (M2); quoting/fencing, delimiter escaping, approved-only export, static-snapshot & untrusted-source warnings (M5) |
| 2 | Malformed or malicious JSON backup import | Strict validation + preview + explicit confirmation before atomic replace/merge (M2) |
| 3 | Unencrypted local IndexedDB / JSON backup exposure | Disclosed explicitly in UI & README; out of scope v0.1 (`OD-11`) |
| 4 | Browser site-data wipe losing local context | Versioned JSON export/restore (M2); persistent storage evaluation (`VT-08`, `OD-07`) |
| 5 | Compromised host page spoofing capture payload (M3+) | Minimal host permissions, sender/schema validation, user preview + confirmation before save |
| 6 | Accidental auto-sending or host-page mutation | Prohibited by architecture; no Send-button selectors/clicks |
| 7 | Licence / unsafe dependency contamination | Audit before adding dependencies; MIT/Apache only; no AGPL copying |
