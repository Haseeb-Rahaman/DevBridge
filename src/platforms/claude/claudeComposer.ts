import type { ComposerInsertResult } from '../chatgpt/chatgptComposer';

/**
 * Self-contained composer-only insertion adapter for Claude (`claude.ai`).
 * Never queries or clicks any Send / Submit button.
 */
export function insertIntoClaudeComposer(
  textToInsert: string,
  doc: Document = document,
  pageUrl: string = window.location.href,
): ComposerInsertResult {
  let host: string;
  try {
    host = new URL(pageUrl).hostname.toLowerCase();
  } catch {
    return {
      ok: false,
      platform: 'claude',
      code: 'unsupported',
      reason: 'Current tab URL is invalid.',
    };
  }

  if (host !== 'claude.ai') {
    return {
      ok: false,
      platform: 'claude',
      code: 'unsupported',
      reason: `Active tab (${host}) is not Claude (claude.ai).`,
    };
  }

  const selectors = [
    'div.ProseMirror[contenteditable="true"]',
    'fieldset [contenteditable="true"]',
    '[data-testid="chat-input"][contenteditable="true"]',
    '[contenteditable="true"][role="textbox"]',
  ];

  let target: HTMLElement | null = null;
  let selectorUsed = '';
  for (const sel of selectors) {
    const candidate = doc.querySelector<HTMLElement>(sel);
    if (candidate) {
      target = candidate;
      selectorUsed = sel;
      break;
    }
  }

  if (!target) {
    return {
      ok: false,
      platform: 'claude',
      code: 'composer_missing',
      reason: 'Claude prompt composer was not found on this page. Copy the package instead.',
    };
  }

  if (target.getAttribute('aria-disabled') === 'true' || target.getAttribute('contenteditable') === 'false') {
    return {
      ok: false,
      platform: 'claude',
      code: 'composer_disabled',
      reason: 'Claude composer is currently disabled.',
    };
  }

  target.focus?.();
  const existing = (target.textContent ?? '').trim();
  target.textContent = existing ? `${existing}\n\n${textToInsert}` : textToInsert;
  target.dispatchEvent(new Event('input', { bubbles: true }));

  return {
    ok: true,
    platform: 'claude',
    insertedChars: textToInsert.length,
    selectorUsed,
  };
}
