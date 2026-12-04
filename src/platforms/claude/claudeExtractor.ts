export type ClaudeExtractedRole = 'user' | 'assistant' | 'system' | 'unknown';

export interface ClaudeExtractedMessage {
  order: number;
  role: ClaudeExtractedRole;
  text: string;
}

export interface ClaudeExtractedArtifact {
  name: string;
  content: string;
}

export type ClaudeExtractionResult =
  | { kind: 'unsupported'; reason: string }
  | { kind: 'streaming'; reason: string }
  | { kind: 'no_conversation'; reason: string }
  | {
      kind: 'extracted';
      platform: 'claude';
      extractorVersion: 'm5-claude-1';
      strategy: 'testid_turns' | 'heading_turns';
      title: string;
      sourceUrl: string;
      externalId?: string;
      status: 'complete' | 'partial';
      partialReason?: string;
      extractedAt: string;
      messages: ClaudeExtractedMessage[];
      artifacts?: ClaudeExtractedArtifact[];
    };

/**
 * Self-contained, read-only Claude web DOM extractor (`claude.ai`).
 * Zero outer imports or closures so MV3 `chrome.scripting.executeScript` can execute it cleanly.
 */
export function extractClaudeFromDocument(
  doc: Document = document,
  pageUrl: string = window.location.href,
): ClaudeExtractionResult {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(pageUrl);
  } catch {
    return { kind: 'unsupported', reason: 'Current tab URL is invalid.' };
  }

  if (parsedUrl.hostname.toLowerCase() !== 'claude.ai') {
    return {
      kind: 'unsupported',
      reason: `Active tab (${parsedUrl.hostname}) is not Claude (claude.ai).`,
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

  const streamingSelectors = [
    '[data-is-streaming="true"]',
    'button[aria-label*="Stop response" i]:not([disabled])',
    'button[aria-label*="Stop generating" i]:not([disabled])',
    '[data-testid="stop-button"]:not([disabled])',
  ];
  for (const sel of streamingSelectors) {
    const active = Array.from(doc.querySelectorAll(sel)).filter(isVisibleNotHidden);
    if (active.length > 0) {
      return {
        kind: 'streaming',
        reason: 'Claude is still generating a response. Wait until generation completes before capturing.',
      };
    }
  }

  const cleanTurnContent = (node: Element, contentSelectors: string[]): string => {
    let sourceNode: Element = node;
    for (const sel of contentSelectors) {
      const matched = node.querySelector(sel);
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
      '[role="toolbar"]',
      '[data-testid="message-actions"]',
      '.copy-code-button',
      '[data-testid*="thinking"]',
      '[data-is-thinking]',
      '.font-claude-thought',
      '[aria-label*="Thinking" i]',
      '.sr-only',
    ];
    for (const sel of chromeSelectors) {
      for (const el of Array.from(cloned.querySelectorAll(sel))) {
        el.remove();
      }
    }
    for (const details of Array.from(cloned.querySelectorAll('details'))) {
      const summaryText = (details.querySelector('summary')?.textContent ?? '').trim();
      if (/^(?:thought|thinking|view thinking)\b/i.test(summaryText)) {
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
      const token = `__DEVBRIDGE_CLAUDE_CODE_${codePlaceholders.length}__`;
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
      node.querySelectorAll('[data-testid="file-thumbnail"], [data-attachment-name], .attachment-pill'),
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

  const messages: ClaudeExtractedMessage[] = [];
  let strategy: 'testid_turns' | 'heading_turns' = 'testid_turns';

  const turnNodes = Array.from(
    doc.querySelectorAll(
      'main [data-testid="user-message"], main [data-testid="assistant-message"], main .font-claude-message, main [data-message-author-role]',
    ),
  );

  // Filter out nested duplicates if `.font-claude-message` sits inside `[data-testid="assistant-message"]`.
  const topLevelTurns = turnNodes.filter(
    (node) => !turnNodes.some((other) => other !== node && other.contains(node)),
  );

  if (topLevelTurns.length > 0) {
    for (const node of topLevelTurns) {
      const testId = (node.getAttribute('data-testid') ?? '').toLowerCase();
      const authorAttr = (node.getAttribute('data-message-author-role') ?? '').toLowerCase();
      let role: ClaudeExtractedRole = 'unknown';
      if (testId === 'user-message' || authorAttr === 'user') {
        role = 'user';
      } else if (
        testId === 'assistant-message' ||
        node.classList.contains('font-claude-message') ||
        authorAttr === 'assistant'
      ) {
        role = 'assistant';
      }

      const text = cleanTurnContent(node, [
        '.font-claude-message',
        '.font-user-message',
        '.whitespace-pre-wrap',
        '.prose',
      ]);
      if (text) {
        messages.push({ order: messages.length, role, text });
      }
    }
  } else {
    strategy = 'heading_turns';
    const turnBlocks = Array.from(doc.querySelectorAll('main [data-turn-role]'));
    for (const block of turnBlocks) {
      const rawRole = (block.getAttribute('data-turn-role') ?? '').toLowerCase();
      const role: ClaudeExtractedRole =
        rawRole === 'user' ? 'user' : rawRole === 'assistant' ? 'assistant' : 'unknown';
      const text = cleanTurnContent(block, ['.prose', '.whitespace-pre-wrap']);
      if (text) {
        messages.push({ order: messages.length, role, text });
      }
    }
  }

  if (messages.length === 0) {
    return {
      kind: 'no_conversation',
      reason: 'No Claude conversation messages found on this page. Open a Claude chat or use Paste Transcript.',
    };
  }

  const partialReasons: string[] = [];
  if (doc.querySelector('[data-testid="load-earlier-messages"], [data-virtualized="true"]')) {
    partialReasons.push('Earlier Claude messages may be collapsed or virtualized.');
  }

  const idMatch = parsedUrl.pathname.match(/\/chat\/([a-zA-Z0-9_-]+)/);
  const externalId = idMatch?.[1];

  const titleNode =
    doc.querySelector('[data-testid="chat-title-button"], [data-testid="conversation-title"]') ??
    doc.querySelector('header h1, main h1');
  const title =
    clean(titleNode?.textContent ?? '') ||
    clean(doc.title).replace(/\s*-\s*Claude$/i, '') ||
    'Claude Conversation';

  const artifacts: ClaudeExtractedArtifact[] = [];
  const seenArtifactKeys = new Set<string>();
  const artifactPanelSelectors = [
    '[data-testid="artifact-viewer"]',
    '[data-testid="artifact-panel"]',
    '[data-testid*="artifact-container"]',
    '[aria-label*="Artifact" i]',
  ].join(', ');
  const rawPanels = Array.from(doc.querySelectorAll(artifactPanelSelectors)).filter(isVisibleNotHidden);
  const topArtifactPanels = rawPanels.filter(
    (panel) =>
      !rawPanels.some((other) => other !== panel && other.contains(panel)) &&
      !panel.closest('[data-testid="user-message"], [data-testid="assistant-message"]'),
  );

  for (const panel of topArtifactPanels) {
    const titleEl = panel.querySelector(
      '[data-testid*="artifact-title"], [data-testid*="title"], header h1, header h2, header h3, h1, h2',
    );
    const rawTitle = clean(titleEl?.textContent ?? '');
    const contentNode =
      panel.querySelector(
        '[data-testid*="artifact-content"], .code-block__code, pre code, .prose, .font-claude-response',
      ) ?? panel;
    const contentClone = contentNode.cloneNode(true) as Element;
    for (const sel of ['button', 'nav', '[role="toolbar"]', '.copy-code-button', '.sr-only']) {
      for (const el of Array.from(contentClone.querySelectorAll(sel))) {
        el.remove();
      }
    }
    if (contentNode === panel && titleEl) {
      const clonedTitle = contentClone.querySelector(
        '[data-testid*="artifact-title"], [data-testid*="title"], header h1, header h2, header h3, h1, h2',
      );
      clonedTitle?.remove();
    }
    for (const br of Array.from(contentClone.querySelectorAll('br'))) {
      br.replaceWith('\n');
    }
    for (const block of Array.from(contentClone.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, pre, tr'))) {
      block.append('\n');
    }
    const rawContent = clean(contentClone.textContent ?? '');
    if (rawContent.length > 0) {
      const safeName = rawTitle
        ? rawTitle.includes('.')
          ? rawTitle
          : `${rawTitle}.md`
        : `claude-artifact-${artifacts.length + 1}.md`;
      const dedupeKey = `${safeName.toLowerCase()}::${rawContent}`;
      if (!seenArtifactKeys.has(dedupeKey)) {
        seenArtifactKeys.add(dedupeKey);
        artifacts.push({ name: safeName, content: rawContent });
      }
    }
  }

  return {
    kind: 'extracted',
    platform: 'claude',
    extractorVersion: 'm5-claude-1',
    strategy,
    title,
    sourceUrl: pageUrl,
    externalId,
    status: partialReasons.length > 0 ? 'partial' : 'complete',
    partialReason: partialReasons.length > 0 ? partialReasons.join(' ') : undefined,
    extractedAt: new Date().toISOString(),
    messages,
    ...(artifacts.length > 0 ? { artifacts } : {}),
  };
}
