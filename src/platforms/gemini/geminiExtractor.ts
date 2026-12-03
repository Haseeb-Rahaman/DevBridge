export type GeminiExtractedRole = 'user' | 'assistant' | 'system' | 'unknown';

export interface GeminiExtractedMessage {
  order: number;
  role: GeminiExtractedRole;
  text: string;
}

export type GeminiExtractionResult =
  | { kind: 'unsupported'; reason: string }
  | { kind: 'streaming'; reason: string }
  | { kind: 'no_conversation'; reason: string }
  | {
      kind: 'extracted';
      platform: 'gemini';
      extractorVersion: 'm5-gemini-1';
      strategy: 'turn_components' | 'message_roles';
      title: string;
      sourceUrl: string;
      externalId?: string;
      status: 'complete' | 'partial';
      partialReason?: string;
      extractedAt: string;
      messages: GeminiExtractedMessage[];
    };

/**
 * Self-contained, read-only Gemini web DOM extractor (`gemini.google.com`).
 * Zero outer closures or imports so MV3 `chrome.scripting.executeScript` can execute it safely.
 */
export function extractGeminiFromDocument(
  doc: Document = document,
  pageUrl: string = window.location.href,
): GeminiExtractionResult {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(pageUrl);
  } catch {
    return { kind: 'unsupported', reason: 'Current tab URL is invalid.' };
  }

  if (parsedUrl.hostname.toLowerCase() !== 'gemini.google.com') {
    return {
      kind: 'unsupported',
      reason: `Active tab (${parsedUrl.hostname}) is not Gemini (gemini.google.com).`,
    };
  }

  const clean = (raw: string): string =>
    raw
      .replace(/\r\n/g, '\n')
      .replace(/\u200b/g, '')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

  const streamingControls = [
    'button[aria-label*="Stop" i]',
    'button[aria-label*="Cancel response" i]',
    '[data-is-streaming="true"]',
    'model-response[aria-busy="true"]',
    '.response-container [aria-busy="true"]',
  ];
  for (const sel of streamingControls) {
    if (doc.querySelector(sel)) {
      return {
        kind: 'streaming',
        reason: 'Gemini is still generating a response. Wait until generation completes before capturing.',
      };
    }
  }

  const extractCleanTurnText = (root: Element, contentSelectors: string[]): string => {
    let sourceNode: Element = root;
    for (const sel of contentSelectors) {
      const matched = root.querySelector(sel);
      if (matched && clean(matched.textContent ?? '').length > 0) {
        sourceNode = matched;
        break;
      }
    }

    const cloned = sourceNode.cloneNode(true) as Element;
    const chromeSelectors = [
      'button',
      'nav',
      'mat-icon',
      '[role="toolbar"]',
      '.response-footer',
      '.action-buttons',
      '.copy-button',
      '.sr-only',
    ];
    for (const sel of chromeSelectors) {
      for (const el of Array.from(cloned.querySelectorAll(sel))) {
        el.remove();
      }
    }

    const attachmentChips = Array.from(
      root.querySelectorAll('[data-test-id="attachment-chip"], [data-attachment-name], .file-chip'),
    )
      .map((chip) => clean(chip.getAttribute('data-attachment-name') ?? chip.textContent ?? ''))
      .filter((label) => label.length > 0)
      .map((label) => `[Attachment: ${label}]`);

    const body = clean((cloned as HTMLElement).innerText ?? cloned.textContent ?? '');
    if (attachmentChips.length > 0 && body) {
      return `${attachmentChips.join('\n')}\n${body}`;
    }
    return body || attachmentChips.join('\n');
  };

  const messages: GeminiExtractedMessage[] = [];
  let strategy: 'turn_components' | 'message_roles' = 'turn_components';

  const turnContainers = Array.from(
    doc.querySelectorAll('main .conversation-container, main user-query, main model-response'),
  );

  // If custom Gemini elements (`user-query` / `model-response`) are present directly in DOM order:
  const directNodes = Array.from(doc.querySelectorAll('main user-query, main model-response'));
  if (directNodes.length > 0) {
    for (const node of directNodes) {
      const tag = node.tagName.toLowerCase();
      const role: GeminiExtractedRole = tag === 'user-query' ? 'user' : 'assistant';
      const text = extractCleanTurnText(node, [
        '.query-text',
        '.user-query-bubble-with-background',
        '.markdown',
        'message-content',
        '.model-response-text',
      ]);
      if (text) {
        messages.push({ order: messages.length, role, text });
      }
    }
  } else if (turnContainers.length > 0) {
    strategy = 'message_roles';
    const roleNodes = Array.from(
      doc.querySelectorAll('main [data-message-author-role], main [data-turn-role]'),
    );
    for (const node of roleNodes) {
      const rawRole = (
        node.getAttribute('data-message-author-role') ??
        node.getAttribute('data-turn-role') ??
        ''
      ).toLowerCase();
      const role: GeminiExtractedRole =
        rawRole === 'user' ? 'user' : rawRole === 'model' || rawRole === 'assistant' ? 'assistant' : 'unknown';
      const text = extractCleanTurnText(node, ['.markdown', '.message-content', '.query-text']);
      if (text) {
        messages.push({ order: messages.length, role, text });
      }
    }
  } else {
    strategy = 'message_roles';
    const roleNodes = Array.from(
      doc.querySelectorAll('main [data-message-author-role], main [data-turn-role]'),
    );
    for (const node of roleNodes) {
      const rawRole = (
        node.getAttribute('data-message-author-role') ??
        node.getAttribute('data-turn-role') ??
        ''
      ).toLowerCase();
      const role: GeminiExtractedRole =
        rawRole === 'user' ? 'user' : rawRole === 'model' || rawRole === 'assistant' ? 'assistant' : 'unknown';
      const text = extractCleanTurnText(node, ['.markdown', '.message-content', '.query-text']);
      if (text) {
        messages.push({ order: messages.length, role, text });
      }
    }
  }

  if (messages.length === 0) {
    return {
      kind: 'no_conversation',
      reason: 'No Gemini conversation messages found on this page. Open a conversation or use Paste Transcript.',
    };
  }

  const partialReasons: string[] = [];
  if (doc.querySelector('[data-partial-history="true"], .load-more-history, button[aria-label*="Load earlier" i]')) {
    partialReasons.push('Earlier Gemini turns appear collapsed or unloaded.');
  }

  const idMatch = parsedUrl.pathname.match(/\/app\/([a-zA-Z0-9_-]+)/);
  const externalId = idMatch?.[1];

  const titleNode =
    doc.querySelector('[data-test-id="conversation-title"], .conversation-title') ??
    doc.querySelector('main h1');
  const rawTitle = clean(titleNode?.textContent ?? '') || clean(doc.title).replace(/\s*-\s*Gemini$/i, '') || 'Gemini Conversation';

  return {
    kind: 'extracted',
    platform: 'gemini',
    extractorVersion: 'm5-gemini-1',
    strategy,
    title: rawTitle,
    sourceUrl: pageUrl,
    externalId,
    status: partialReasons.length > 0 ? 'partial' : 'complete',
    partialReason: partialReasons.length > 0 ? partialReasons.join(' ') : undefined,
    extractedAt: new Date().toISOString(),
    messages,
  };
}
