# M3 Technical Spike Report — ChatGPT Capture Investigation & Validation

**Status:** Autonomous investigation complete (no M3 implementation, manifest changes, or DB migrations made).  
**Date:** 2026-12-03

---

## 1. Executive Summary

1. **MV3 Popup + `activeTab` + `scripting`:** **Sufficient** for user-triggered ChatGPT capture without a background service worker, `sidePanel`, or permanent `host_permissions`.
2. **Database Schema:** Existing IndexedDB **`DB_VERSION = 2`** (`projects`, `conversations`, `captures`, `messages`) already supports M3 captures with zero schema migration required.
3. **Live DOM Discovery (Critical):** The legacy selectors assumed in `spike-1` (`[data-message-author-role]`, `article`, `.markdown`) returned **`0` elements** in **both** the owner's live authenticated Chrome session and our live browser subagent inspection on `https://chatgpt.com`.
4. **Two Live ChatGPT DOM Variants Observed:**
   - **Authenticated Client (owner's live Chrome):** Uses `main`, `main h4` speaker headings (`You said:`, `ChatGPT said:`), `data-conversation-role="user"`, hashed unstable classes (`BQZwFn7g`, `eQ550zsq`), and `[&_[data-virtualized-turn-content]]` virtualization markers.
   - **Unauthenticated / Guest Client (`https://chatgpt.com/uc/<uuid>`, verified live by browser subagent):** Uses `section[data-web-mobile-conversation]` → `ol[data-conversation-transcript]` → `li[data-message-role="user" | "assistant"]`, `[data-user-message-bubble]`, `[data-assistant-markdown-root]` → `section[aria-label="DIL content"]`, isolated `[data-assistant-message-actions]` / `[data-message-content-controls]` button containers, and live streaming controls (`button[aria-label="Stop generating"]` + `[data-composer-stop-icon]`, `data-message-complete`, `aria-busy`).

---

## 2. Browser Access Status

- **Tool used:** Built-in `browser` subagent visited `https://chatgpt.com` (`BROWSER_HOST_FACTS`: `visited_origins: https://chatgpt.com`, `blocked_origins: none`).
- **Scope boundary:** The `browser` subagent runs in an isolated webview profile without the owner's personal Chrome cookies/session. It therefore inspected ChatGPT's **unauthenticated guest client** (`https://chatgpt.com/uc/<uuid>`) live, including submitting one harmless prompt to observe live streaming and code/list DOM output. It could **not** directly connect to the owner's authenticated external Chrome window.

---

## 3. Verified vs. Hypothesized vs. Unknown DOM Findings

### A. Verified Live Facts — Guest / Unauthenticated ChatGPT Client (`https://chatgpt.com/uc/<uuid>`)
- **Transcript & turn containers:**
  - `main` (`1`) → `section[aria-label="Conversation"][data-web-mobile-conversation][data-conversation-id="<uuid>"]` → `ol[aria-label="Conversation"][data-conversation-transcript]`.
  - Turns are direct children: `<li data-message-role="user" id="<uuid>">` and `<li data-message-role="assistant" id="<uuid>" data-message-complete="" data-assistant-content-started="">`.
  - `main h4` matched `2` non-rendered empty nodes (`textContent: ""`, `isVisible: false`), with `You said` / `ChatGPT said` text absent (`0`).
- **Content vs. UI controls:**
  - User text lives inside `div[data-user-message-bubble]` → `p[data-user-message-copy]`.
  - Assistant text lives inside `div[data-assistant-markdown][data-assistant-markdown-root]` → `div[aria-busy="false"]` → `section[aria-label="DIL content"]`.
  - Response actions (`Copy response`, `Share`) sit outside `[data-assistant-markdown-root]` inside `div[data-assistant-message-actions][data-message-actions][role="group"]`.
  - Code-block `Copy code` control (`span[data-message-content-controls] > button[aria-label="Copy code"]`) sits as a sibling *outside* `<pre><code data-code-language="...">...</code></pre>`. A separate language-label `<div><span>lang</span></div>` sits between controls and `<pre>`.
  - Lists use `ul[role="list"][data-d-component="list"] > li[data-d-component="list-item"] > ... > p[data-d-component="text"]`.
- **Live streaming & completion indicators:**
  - Active generation: `<button type="button" aria-label="Stop generating">` containing `<span data-composer-stop-icon="">` inside `[data-slot="composer-send-control"]`.
  - Completed assistant turn: `data-message-complete=""` on `li[data-message-role="assistant"]` and `aria-busy="false"` on inner wrapper.
- **Virtualization:** `[data-virtualized-turn-content]` count was `0` in the guest client.

### B. Verified Live Facts — Authenticated ChatGPT Client (Owner Chrome Evidence)
- `[data-message-author-role]`: `0`; `article`: `0`; `.markdown`: `0`; `main`: `1`.
- `main h4` contains speaker headings (`You said:`, `ChatGPT said:`).
- User heading observed with `data-conversation-role="user"`.
- Parent (`BQZwFn7g`, `""`) and grandparent (`flex flex-col eQ550zsq ...`) classes are **build-hashed tokens** and must **never** be used as selectors.
- Grandparent class includes Tailwind arbitrary selector `[&_[data-virtualized-turn-content]]`, proving virtualized turn content attributes exist in the authenticated React client.

### C. Reasonable Hypotheses & Remaining Unknowns (Authenticated Client)
Because the authenticated Chrome session was not directly inspectable via the subagent's isolated profile, the following remain **unverified** for authenticated threads:
1. **Assistant turn attribute:** Whether assistant turns carry `data-conversation-role="assistant"` (symmetric with `data-conversation-role="user"`) or rely on a different wrapper/attribute.
2. **Authenticated content vs. UI button separation:** Exact selector separating message body from `Copy`, `Edit`, `Good/Bad response`, `Read aloud`, `"Thought for..."`, and code-block `"Copy code"` controls inside authenticated turns.
3. **Speaker `h4` vs. Markdown `h4`:** How `You said:` / `ChatGPT said:` `h4` elements are distinguished from Markdown `####` headings inside assistant replies.
4. **Virtualization & `partial` detection:** How `[data-virtualized-turn-content]` behaves on long authenticated threads (whether off-screen turns become empty placeholders, unmount completely, or render stubs).
5. **Attachment/image DOM:** Exact markup for uploaded files/images in both authenticated and guest turns.
6. **Authenticated streaming indicator:** Exact stop button / streaming attribute during generation in the authenticated UI.

---

## 4. Architecture & MV3 Permission Evaluation (`activeTab` + `scripting`)

- **Sufficiency:** Verified against Chrome MV3 docs that `"permissions": ["activeTab", "scripting"]` with **`"host_permissions": []`** allows the popup to read `tab.id`/`tab.url`/`tab.title` via `chrome.tabs.query({ active: true, currentWindow: true })` and run a self-contained read-only DOM extractor via `chrome.scripting.executeScript({ target: { tabId }, func })` in the `ISOLATED` world.
- **No service worker or `sidePanel` needed for M3:** `executeScript` returns a Promise directly to the open popup.
- **Popup lifecycle constraint:** Clicking outside the popup closes it and discards unsaved React state. Therefore, M3 should trigger extraction from a button inside the popup, render the preview inside the open popup, and save to IndexedDB only upon explicit user confirmation.
- **Serialization constraint:** Any function passed to `chrome.scripting.executeScript({ func })` must have zero external runtime imports/closures (verified by `spikeExtractor.test.ts` rehydration test).
- **Schema compatibility:** Existing `DB_VERSION = 2` (`CaptureSnapshot` + `Conversation` + `Message`) already stores `platform`, `title`, `sourceUrl`, `externalId`, `capturedAt`, `status ('complete' | 'partial')`, `changeSummary`, `messageIds[]`, and `contentHash`. **Zero IndexedDB migration is needed for M3.**

---

## 5. Recommended Extraction Strategy (for M3 Implementation)

1. **Multi-variant selector strategy (semantic attributes only; zero hashed classes):**
   - **Strategy 1 (Guest / Octane DOM — verified):** `ol[data-conversation-transcript] > li[data-message-role]` reading `[data-user-message-bubble]` for `user` and `[data-assistant-markdown-root]` (falling back to `section[aria-label="DIL content"]`) for `assistant`, excluding `[data-assistant-message-actions]`, `[data-message-actions]`, `[data-message-content-controls]`, `button`, and `[role="status"]`.
   - **Strategy 2 (Authenticated DOM — pending 1-pass live verification):** Anchor on `[data-conversation-role]` / `[data-virtualized-turn-content]` / verified speaker container rather than raw `main.innerText` or hashed classes.
   - **Strategy 3 (Legacy fallback):** `[data-message-author-role]` kept only as a final fallback.
2. **Streaming refusal:** Refuse capture (`kind: 'streaming'`) whenever any active generation signal is found (`button[aria-label*="Stop" i]`, `[data-composer-stop-icon]`, `button[data-testid="stop-button"]`, `[aria-busy="true"]` inside assistant root, `[data-is-streaming="true"]`, `.result-streaming`, or an assistant turn lacking `data-message-complete` on `li[data-message-role="assistant"]`).
3. **Code-block extraction:** Extract `<pre><code>` text cleanly (stripping any sibling `[data-message-content-controls]` `"Copy code"` button and optional language badge, optionally formatting with language fence from `code[data-code-language]`).
4. **URL & externalId:** Support `/c/<id>`, `/g/<gpt>/c/<id>`, `/share/<id>`, and `/uc/<id>` (guest threads).
5. **Safe failure modes:** Return `unsupported` on non-ChatGPT origins, `no_conversation` with clear `"Adapter may need update or no active conversation"` diagnostics when 0 turns match (saving nothing silently), and `partial` whenever virtualization placeholders or incomplete-history indicators are detected.

---

## 6. Current Test & Build Verification

- `npm run typecheck` (`tsc --noEmit`): **passed** (`0` errors).
- `npm run lint` (`eslint .`): **passed** (`0` errors, `0` warnings).
- `npm test` (`vitest run`): **9 test files passed, 35/35 tests passed** (29 M1/M2 tests + 6 `spikeExtractor.test.ts` tests against synthetic fixtures).
- `npm run build` (`vite build`): **passed** (`dist/` built cleanly).

### Missing Tests & Fixtures Needed for M3
- Fixture + tests modeled directly on the **live-verified guest/Octane DOM** (`ol[data-conversation-transcript]`, `li[data-message-role]`, `section[aria-label="DIL content"]`, `[data-message-content-controls]`, `[data-assistant-message-actions]`, `button[aria-label="Stop generating"]` + `[data-composer-stop-icon]`, `/uc/<uuid>`).
- Fixture + tests for the **authenticated `data-conversation-role` / `[data-virtualized-turn-content]` DOM** once its remaining assistant/virtualization attributes are confirmed from an authenticated session.
- Tests for: Markdown `<h4>` inside assistant reply vs speaker `<h4>`, code-block `"Copy code"` exclusion, attachment-only / attachment+text turns, and partial/virtualized history detection.

---

## 7. Bounded M3 Implementation Plan & Acceptance Criteria (Awaiting Owner Approval)

### Remaining Blockers Before M3 Coding
1. Owner approval for `"permissions": ["activeTab", "scripting"]` in `public/manifest.json` (zero permanent `host_permissions`, keeping `DB_VERSION = 2` and popup-only UI).
2. One sanitized DOM snapshot/check from an **authenticated** ChatGPT thread covering: assistant `data-conversation-role` (or equivalent), content wrapper vs UI buttons, `[data-virtualized-turn-content]` behavior on a long thread, and an attachment turn.

### Smallest Safe M3 Implementation Plan
1. **Permissions:** Add `"permissions": ["activeTab", "scripting"]` to `public/manifest.json` (`host_permissions` remains absent).
2. **Extractor (`src/platforms/chatgpt/`):** Update `chatgptExtractor.ts` with verified Strategy 1 (guest/Octane) + Strategy 2 (authenticated `data-conversation-role`) + legacy fallback, plus realistic scrubbed HTML fixtures and Vitest tests.
3. **Popup Capture Bridge (`src/capture/`):** Add a thin wrapper calling `chrome.tabs.query({ active: true, currentWindow: true })` and `chrome.scripting.executeScript` with strict runtime schema validation of the returned extraction result.
4. **Capture Preview & Confirm UI (`src/panel/`):** Add a `"Capture current ChatGPT tab"` flow inside the popup showing platform, title, status (`complete`/`partial`), message count, error/streaming/unsupported states, target project picker (or quick create), and explicit **Confirm Save** wired to `ConversationRepository.saveCapture`.
5. **Verification:** Pass `typecheck`, `lint`, `test`, `build`, plus owner live-Chromium acceptance checklist on real authenticated ChatGPT threads.

### M3 Acceptance Criteria
- Triggering capture on a non-ChatGPT page or empty ChatGPT landing page shows a clear error/unsupported state and writes nothing.
- Triggering capture while ChatGPT is streaming refuses capture with a visible notice and writes nothing.
- Complete and partial threads preview platform, title, count, and `complete`/`partial` status accurately before confirmation; saving requires explicit user click.
- Repeated capture of the same thread creates `0` duplicate messages (`unchanged`); edited/regenerated replies append a new `CaptureSnapshot` while preserving historical messages immutably.
- Zero network requests, zero `fetch`/`XHR` interception, zero LLM calls, and zero Send-button interactions.
