import type { ComposerInsertResult } from '../chatgpt/chatgptComposer';

/**
 * Self-contained composer-only insertion adapter for Gemini (`gemini.google.com`).
 * Never queries or clicks any Send / Submit button.
 */
export function insertIntoGeminiComposer(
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
      platform: 'gemini',
      code: 'unsupported',
      reason: 'Current tab URL is invalid.',
    };
  }

  if (host !== 'gemini.google.com') {
    return {
      ok: false,
      platform: 'gemini',
      code: 'unsupported',
      reason: `Active tab (${host}) is not Gemini.`,
    };
  }

  const selectors = [
    'rich-textarea .ql-editor[contenteditable="true"]',
    'rich-textarea [contenteditable="true"]',
    'div[role="textbox"][contenteditable="true"]',
    'textarea[aria-label*="prompt" i]',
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
      platform: 'gemini',
      code: 'composer_missing',
      reason: 'Gemini prompt composer was not found on this page. Copy the package instead.',
    };
  }

  if (target.hasAttribute('disabled') || target.getAttribute('aria-disabled') === 'true') {
    return {
      ok: false,
      platform: 'gemini',
      code: 'composer_disabled',
      reason: 'Gemini composer is currently disabled.',
    };
  }

  target.focus?.();
  if (target.tagName.toLowerCase() === 'textarea') {
    const textarea = target as HTMLTextAreaElement;
    const prefix = textarea.value.trim() ? `${textarea.value.trimEnd()}\n\n` : '';
    textarea.value = `${prefix}${textToInsert}`;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    return {
      ok: true,
      platform: 'gemini',
      insertedChars: textToInsert.length,
      selectorUsed,
    };
  }

  const existing = (target.textContent ?? '').trim();
  target.textContent = existing ? `${existing}\n\n${textToInsert}` : textToInsert;
  target.dispatchEvent(new Event('input', { bubbles: true }));

  return {
    ok: true,
    platform: 'gemini',
    insertedChars: textToInsert.length,
    selectorUsed,
  };
}
