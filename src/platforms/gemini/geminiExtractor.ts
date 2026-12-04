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

  const isJsdom =
    typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent ?? '');

  const isVisibleNotHidden = (el: Element): boolean => {
    if (el.closest('nav, aside, [role="navigation"], [role="dialog"]')) {
      return false;
    }
    for (let cur: Element | null = el; cur; cur = cur.parentElement) {
      if (
        cur.hasAttribute('hidden') ||
        cur.hasAttribute('inert') ||
        cur.getAttribute('aria-hidden') === 'true'
      ) {
        return false;
      }
      const inlineStyle = (cur as HTMLElement).style;
      if (
        inlineStyle &&
        (inlineStyle.display === 'none' ||
          inlineStyle.visibility === 'hidden' ||
          inlineStyle.opacity === '0')
      ) {
        return false;
      }
      const computed = doc.defaultView?.getComputedStyle?.(cur);
      if (
        computed &&
        (computed.display === 'none' ||
          computed.visibility === 'hidden' ||
          computed.opacity === '0')
      ) {
        return false;
      }
    }
    if (!isJsdom && typeof el.getClientRects === 'function' && el.getClientRects().length === 0) {
      return false;
    }
    return true;
  };

  const isActiveStopControl = (el: Element): boolean => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
      return false;
    }
    return isVisibleNotHidden(el);
  };

  const stopSelectors = [
    'button[aria-label*="Stop response" i]',
    'button[aria-label*="Stop generating" i]',
    'button[aria-label*="Cancel response" i]',
    '[data-test-id="stop-button"]',
    'button.send-button.stop',
    'button.stop-button',
  ];
  for (const sel of stopSelectors) {
    const matches = Array.from(doc.querySelectorAll(sel)).filter(isActiveStopControl);
    if (matches.length > 0) {
      return {
        kind: 'streaming',
        reason:
          'Gemini is still generating a response. Wait until generation completes before capturing.',
      };
    }
  }

  const busyMatches = Array.from(
    doc.querySelectorAll('[data-is-streaming="true"], model-response[aria-busy="true"]'),
  ).filter(isVisibleNotHidden);
  if (busyMatches.length > 0) {
    // Only refuse if the busy node does not already contain a rendered copy/feedback toolbar.
    const activelyStreaming = busyMatches.some(
      (node) => !node.querySelector('button[aria-label*="Copy" i], button[aria-label*="Good response" i]'),
    );
    if (activelyStreaming) {
      return {
        kind: 'streaming',
        reason:
          'Gemini is still generating a response. Wait until generation completes before capturing.',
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
      'svg',
      'nav',
      'mat-icon',
      '[role="toolbar"]',
      '.response-footer',
      '.action-buttons',
      '.copy-button',
      'model-thoughts',
      '[data-test-id*="thought"]',
      '.thoughts-container',
      '.thoughts-wrapper',
      '.sr-only',
    ];
    for (const sel of chromeSelectors) {
      for (const el of Array.from(cloned.querySelectorAll(sel))) {
        el.remove();
      }
    }
    for (const details of Array.from(cloned.querySelectorAll('details'))) {
      const summaryText = (details.querySelector('summary')?.textContent ?? '').trim();
      if (/^(?:thought|thinking|show thinking|reasoning)\b/i.test(summaryText)) {
        details.remove();
      }
    }

    const codePlaceholders: Array<{ token: string; rendered: string }> = [];
    for (const pre of Array.from(cloned.querySelectorAll('pre'))) {
      const codeEl = pre.querySelector('code');
      const rawCode = (codeEl?.textContent ?? pre.textContent ?? '')
        .replace(/\r\n/g, '\n')
        .replace(/^\n+|\n+$/g, '');
      const lang =
        codeEl?.getAttribute('data-code-language')?.trim() ||
        codeEl?.className?.match(/language-([a-zA-Z0-9_-]+)/)?.[1] ||
        '';
      const prevSibling = pre.previousElementSibling;
      if (
        prevSibling &&
        !prevSibling.querySelector('pre, code, p, ul, ol, table') &&
        (prevSibling.textContent ?? '').trim().length <= 24 &&
        (/^(?:bash|sh|python|py|cpp|c\+\+|c|js|javascript|ts|typescript|json|html|css|markdown|md|plain text|text|yaml|sql)$/i.test(
          (prevSibling.textContent ?? '').trim(),
        ) ||
          (lang && (prevSibling.textContent ?? '').trim().toLowerCase() === lang.toLowerCase()))
      ) {
        prevSibling.remove();
      }
      const token = `__DEVBRIDGE_GEMINI_CODE_${codePlaceholders.length}__`;
      codePlaceholders.push({
        token,
        rendered: `\n\`\`\`${lang}\n${rawCode}\n\`\`\`\n`,
      });
      pre.textContent = `\n${token}\n`;
    }

    for (const br of Array.from(cloned.querySelectorAll('br'))) {
      br.replaceWith('\n');
    }
    for (const hr of Array.from(cloned.querySelectorAll('hr'))) {
      hr.replaceWith('\n\n---\n\n');
    }
    for (const table of Array.from(cloned.querySelectorAll('table'))) {
      const rows = Array.from(table.querySelectorAll('tr'));
      const rowLines = rows
        .map((tr) => {
          const cells = Array.from(tr.children).filter((c) => {
            const t = c.tagName.toLowerCase();
            return t === 'th' || t === 'td';
          });
          return cells
            .map((cell) => (cell.textContent ?? '').replace(/\s+/g, ' ').trim())
            .join(' | ');
        })
        .filter((line) => line.length > 0);
      table.replaceWith(`\n\n${rowLines.join('\n')}\n\n`);
    }
    for (const listEl of Array.from(cloned.querySelectorAll('ul, ol'))) {
      for (const child of Array.from(listEl.childNodes)) {
        if (child.nodeType === 3 && !(child.textContent ?? '').trim()) {
          child.remove();
        }
      }
      const isOrdered = listEl.tagName.toLowerCase() === 'ol';
      const items = Array.from(listEl.children).filter((c) => c.tagName.toLowerCase() === 'li');
      items.forEach((li, index) => {
        const innerText = (li.textContent ?? '').trim();
        if (innerText && !/^(?:\d+[.)]|[-*•])\s/.test(innerText)) {
          li.prepend(isOrdered ? `${index + 1}. ` : '- ');
        }
        li.append('\n');
      });
      listEl.prepend('\n');
      listEl.append('\n');
    }
    for (const block of Array.from(cloned.querySelectorAll('p, h1, h2, h3, h4, h5, h6, blockquote'))) {
      if (block.closest('li')) {
        block.append('\n');
      } else {
        block.prepend('\n\n');
        block.append('\n\n');
      }
    }

    const attachmentChips = Array.from(
      root.querySelectorAll('[data-test-id="attachment-chip"], [data-attachment-name], .file-chip'),
    )
      .map((chip) => clean(chip.getAttribute('data-attachment-name') ?? chip.textContent ?? ''))
      .filter((label) => label.length > 0)
      .map((label) => `[Attachment: ${label}]`);

    let body = clean(cloned.textContent ?? '');
    for (const { token, rendered } of codePlaceholders) {
      body = body.replace(token, `\n${rendered.trim()}\n`);
    }
    body = clean(body);
    if (attachmentChips.length > 0 && body) {
      return `${attachmentChips.join('\n')}\n${body}`;
    }
    return body || attachmentChips.join('\n');
  };

  const messages: GeminiExtractedMessage[] = [];
  let strategy: 'turn_components' | 'message_roles' = 'turn_components';

  // Search across main/chat-window/body because modern Gemini renders <infinite-scroller> without <main>.
  const directNodes = Array.from(
    doc.querySelectorAll('user-query, model-response'),
  ).filter(isVisibleNotHidden);

  if (directNodes.length > 0) {
    for (const node of directNodes) {
      const tag = node.tagName.toLowerCase();
      const role: GeminiExtractedRole = tag === 'user-query' ? 'user' : 'assistant';
      const text = extractCleanTurnText(node, [
        '.query-text',
        '.user-query-bubble-with-background',
        '.query-content',
        '.markdown-main-panel',
        '.markdown',
        'message-content',
        '.model-response-text',
      ]);
      if (text) {
        messages.push({ order: messages.length, role, text });
      }
    }
  } else {
    strategy = 'message_roles';
    const roleNodes = Array.from(
      doc.querySelectorAll('[data-message-author-role], [data-turn-role]'),
    ).filter(isVisibleNotHidden);
    for (const node of roleNodes) {
      const rawRole = (
        node.getAttribute('data-message-author-role') ??
        node.getAttribute('data-turn-role') ??
        ''
      ).toLowerCase();
      const role: GeminiExtractedRole =
        rawRole === 'user' ? 'user' : rawRole === 'model' || rawRole === 'assistant' ? 'assistant' : 'unknown';
      const text = extractCleanTurnText(node, [
        '.markdown-main-panel',
        '.markdown',
        '.message-content',
        '.query-text',
      ]);
      if (text) {
        messages.push({ order: messages.length, role, text });
      }
    }
  }

  if (messages.length === 0) {
    return {
      kind: 'no_conversation',
      reason:
        'No Gemini conversation messages found on this page. Open a conversation or use Paste transcript.',
    };
  }

  const partialReasons: string[] = [];
  if (
    doc.querySelector(
      '[data-partial-history="true"], .load-more-history, button[aria-label*="Load earlier" i]',
    )
  ) {
    partialReasons.push('Earlier Gemini turns appear collapsed or unloaded.');
  }

  const idMatch = parsedUrl.pathname.match(/\/app\/([a-zA-Z0-9_-]+)/);
  const externalId = idMatch?.[1];

  const titleNode =
    doc.querySelector('[data-test-id="conversation-title"], .conversation-title') ??
    doc.querySelector('main h1, h1');
  const rawTitle =
    clean(titleNode?.textContent ?? '') ||
    clean(doc.title).replace(/\s*-\s*Gemini$/i, '') ||
    'Gemini Conversation';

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
