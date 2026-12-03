export type SpikeMessageRole = 'user' | 'assistant' | 'system' | 'unknown';

export interface SpikeExtractedMessage {
  order: number;
  role: SpikeMessageRole;
  text: string;
}

export type ChatGptSpikeExtractionResult =
  | {
      kind: 'unsupported';
      reason: string;
    }
  | {
      kind: 'streaming';
      reason: string;
    }
  | {
      kind: 'no_conversation';
      reason: string;
    }
  | {
      kind: 'extracted';
      platform: 'chatgpt';
      extractorVersion: 'spike-1';
      title: string;
      sourceUrl: string;
      externalId?: string;
      status: 'complete' | 'partial';
      partialReason?: string;
      extractedAt: string;
      messages: SpikeExtractedMessage[];
    };

/**
 * Self-contained, read-only ChatGPT DOM extractor designed for M3 spike evaluation.
 * Uses zero external imports or closures so the function body can be serialized
 * directly into `chrome.scripting.executeScript({ target, func, args })`.
 */
export function extractChatGptConversationFromDocument(
  doc: Document,
  pageUrl: string,
): ChatGptSpikeExtractionResult {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(pageUrl);
  } catch {
    return {
      kind: 'unsupported',
      reason: 'Current tab URL is invalid or inaccessible.',
    };
  }

  const host = parsedUrl.hostname.toLowerCase();
  const isChatGptHost =
    parsedUrl.protocol === 'https:' &&
    (host === 'chatgpt.com' || host === 'chat.openai.com');

  if (!isChatGptHost) {
    return {
      kind: 'unsupported',
      reason: `Unsupported site "${parsedUrl.hostname}". Open a ChatGPT conversation to capture.`,
    };
  }

  const streamingSelector = [
    'button[data-testid="stop-button"]',
    'button[aria-label*="Stop generating" i]',
    'button[aria-label*="Stop streaming" i]',
    '[data-is-streaming="true"]',
    '.result-streaming',
  ].join(', ');

  if (doc.querySelector(streamingSelector) !== null) {
    return {
      kind: 'streaming',
      reason: 'ChatGPT is still generating a response. Wait until it finishes before saving.',
    };
  }

  const authorNodes = Array.from(doc.querySelectorAll('[data-message-author-role]'));
  const messages: SpikeExtractedMessage[] = [];

  for (const node of authorNodes) {
    const rawRole = (node.getAttribute('data-message-author-role') || '').toLowerCase();
    let role: SpikeMessageRole = 'unknown';
    if (rawRole === 'user') role = 'user';
    else if (rawRole === 'assistant') role = 'assistant';
    else if (rawRole === 'system') role = 'system';

    const contentNode =
      node.querySelector('[data-message-content], .markdown, .whitespace-pre-wrap') ?? node;

    let text: string;
    const paragraphs = Array.from(contentNode.querySelectorAll('p'));
    if (paragraphs.length > 0 && contentNode.querySelector('pre, code') === null) {
      text = paragraphs
        .map((p) => (p.textContent ?? '').replace(/\r\n/g, '\n').trim())
        .filter((part) => part.length > 0)
        .join('\n\n');
    } else {
      text = (contentNode.textContent ?? '').replace(/\r\n/g, '\n').trim();
    }

    if (text.length === 0) {
      continue;
    }

    messages.push({
      order: messages.length,
      role,
      text,
    });
  }

  if (messages.length === 0) {
    return {
      kind: 'no_conversation',
      reason:
        'No conversation messages found on this ChatGPT page. Open an active thread or check if selectors changed.',
    };
  }

  const partialIndicators = [
    '[data-history-truncated="true"]',
    '[data-has-earlier-messages="true"]',
    '[data-testid="virtualized-top-spacer"]',
    'button[data-testid="load-earlier-messages"]',
  ].join(', ');

  const hasPartialIndicator = doc.querySelector(partialIndicators) !== null;
  const status: 'complete' | 'partial' = hasPartialIndicator ? 'partial' : 'complete';
  const partialReason = hasPartialIndicator
    ? 'Earlier messages in this thread appear truncated or not yet loaded in the DOM.'
    : undefined;

  const activeNavTitle =
    doc
      .querySelector('nav a[aria-current="page"], aside a[aria-current="page"]')
      ?.textContent?.replace(/\s+/g, ' ')
      .trim() || '';

  const docTitle = (doc.title || '')
    .replace(/\s*[-|]\s*ChatGPT\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  const resolvedTitle =
    activeNavTitle ||
    (docTitle && docTitle.toLowerCase() !== 'chatgpt' ? docTitle : '') ||
    'ChatGPT conversation';

  const pathMatch = parsedUrl.pathname.match(/\/(?:c|share)\/([a-zA-Z0-9_-]+)/);
  const externalId = pathMatch?.[1];
  const sourceUrl = `${parsedUrl.origin}${parsedUrl.pathname}`;

  return {
    kind: 'extracted',
    platform: 'chatgpt',
    extractorVersion: 'spike-1',
    title: resolvedTitle,
    sourceUrl,
    externalId,
    status,
    partialReason,
    extractedAt: new Date().toISOString(),
    messages,
  };
}
