export type ComposerInsertResult =
  | {
      ok: true;
      platform: 'chatgpt' | 'gemini' | 'claude';
      insertedChars: number;
      selectorUsed: string;
    }
  | {
      ok: false;
      platform: 'chatgpt' | 'gemini' | 'claude';
      code: 'unsupported' | 'composer_missing' | 'composer_disabled';
      reason: string;
    };

/**
 * Self-contained composer-only insertion adapter for ChatGPT.
 * Inserts text cleanly into `#prompt-textarea` or the active composer box without
 * ever querying or clicking any Send / Submit / Regenerate button.
 */
export function insertIntoChatGptComposer(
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
      platform: 'chatgpt',
      code: 'unsupported',
      reason: 'Current tab URL is invalid.',
    };
  }

  if (host !== 'chatgpt.com' && host !== 'chat.openai.com') {
    return {
      ok: false,
      platform: 'chatgpt',
      code: 'unsupported',
      reason: `Active tab (${host}) is not ChatGPT.`,
    };
  }

  const selectors = [
    '#prompt-textarea',
    'form textarea[data-id]',
    'form [contenteditable="true"][role="textbox"]',
    'form [contenteditable="true"]',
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
      platform: 'chatgpt',
      code: 'composer_missing',
      reason: 'ChatGPT prompt composer was not found on this page. Copy the package instead.',
    };
  }

  if (
    target.hasAttribute('disabled') ||
    target.getAttribute('aria-disabled') === 'true' ||
    (target.tagName.toLowerCase() !== 'textarea' && target.getAttribute('contenteditable') === 'false')
  ) {
    return {
      ok: false,
      platform: 'chatgpt',
      code: 'composer_disabled',
      reason: 'ChatGPT composer is currently disabled.',
    };
  }

  target.focus?.();
  if (target.tagName.toLowerCase() === 'textarea') {
    const textarea = target as HTMLTextAreaElement;
    const prefix = textarea.value.trim() ? `${textarea.value.trimEnd()}\n\n` : '';
    textarea.value = `${prefix}${textToInsert}`;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.dispatchEvent(new Event('change', { bubbles: true }));
    return {
      ok: true,
      platform: 'chatgpt',
      insertedChars: textToInsert.length,
      selectorUsed,
    };
  }

  const existing = (target.textContent ?? '').trim();
  const nextText = existing ? `${existing}\n\n${textToInsert}` : textToInsert;
  target.textContent = nextText;
  target.dispatchEvent(new Event('input', { bubbles: true }));

  return {
    ok: true,
    platform: 'chatgpt',
    insertedChars: textToInsert.length,
    selectorUsed,
  };
}
