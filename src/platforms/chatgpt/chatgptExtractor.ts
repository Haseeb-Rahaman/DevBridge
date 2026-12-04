export type ExtractedMessageRole = 'user' | 'assistant' | 'system' | 'unknown';

export type ChatGptExtractionStrategy =
  | 'guest_transcript'
  | 'turn_shell'
  | 'speaker_heading'
  | 'legacy_author_role';

export interface ExtractedChatMessage {
  order: number;
  role: ExtractedMessageRole;
  text: string;
}

export type ChatGptExtractionResult =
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
      extractorVersion: 'm3-multi-1';
      strategy: ChatGptExtractionStrategy;
      title: string;
      sourceUrl: string;
      externalId?: string;
      status: 'complete' | 'partial';
      partialReason?: string;
      extractedAt: string;
      messages: ExtractedChatMessage[];
    };

/**
 * Self-contained, read-only multi-strategy ChatGPT DOM extractor.
 * Contains zero external runtime imports or outer closures so it can be
 * serialized directly into `chrome.scripting.executeScript({ target, func, args })`.
 * Never uses hashed CSS module classes, never triggers network calls, and never clicks Send.
 */
export function extractChatGptFromDocument(
  doc: Document = document,
  pageUrl: string = window.location.href,
): ChatGptExtractionResult {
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
      reason: `Unsupported site "${parsedUrl.hostname}". Open a ChatGPT conversation or use Paste Transcript.`,
    };
  }

  const isVisibleAndConversational = (el: Element): boolean => {
    if (
      el.closest(
        'nav, aside, [role="navigation"], [role="dialog"], #prompt-textarea, [contenteditable="true"], textarea',
      )
    ) {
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
    }
    return true;
  };

  // Streaming detection: refuse capture while generation is active.
  const streamingSelector = [
    'button[data-testid="stop-button"]',
    'button[aria-label*="Stop generating" i]',
    'button[aria-label*="Stop streaming" i]',
    '[data-composer-stop-icon]',
    '[data-is-streaming="true"]',
    '.result-streaming',
    '[data-assistant-markdown-root] [aria-busy="true"]',
    'li[data-message-role="assistant"]:not([data-message-complete])',
  ].join(', ');

  const streamingNodes = Array.from(doc.querySelectorAll(streamingSelector)).filter(
    isVisibleAndConversational,
  );
  if (streamingNodes.length > 0) {
    return {
      kind: 'streaming',
      reason:
        'ChatGPT is still generating a response. Wait until it finishes before saving.',
    };
  }

  const mapRole = (raw: string | null | undefined): ExtractedMessageRole => {
    const val = (raw ?? '').trim().toLowerCase();
    if (val === 'user') return 'user';
    if (val === 'assistant') return 'assistant';
    if (val === 'system') return 'system';
    return 'unknown';
  };

  const extractAttachmentsText = (scope: Element): string[] => {
    const labels: string[] = [];
    const seen = new Set<string>();

    const attachmentNodes = Array.from(
      scope.querySelectorAll(
        'a[download], [data-testid*="attachment"], [data-testid*="file"], img:not([aria-hidden="true"])',
      ),
    );
    for (const item of attachmentNodes) {
      if (item.closest('button, [data-message-actions], [data-assistant-message-actions]')) {
        continue;
      }
      if (item.tagName.toLowerCase() === 'img') {
        // Ignore web-search citation thumbnails, link preview cards, favicons, and avatars.
        if (
          item.closest(
            'a[href], [data-testid*="citation"], [data-testid*="source"], [data-testid*="search"], [data-testid*="favicon"]',
          )
        ) {
          continue;
        }
        const alt = (item.getAttribute('alt') ?? '').trim();
        const cls = String(item.getAttribute('class') ?? '').toLowerCase();
        const w = Number(item.getAttribute('width') ?? '0');
        const h = Number(item.getAttribute('height') ?? '0');
        if (
          cls.includes('avatar') ||
          cls.includes('favicon') ||
          alt.toLowerCase().includes('avatar') ||
          alt.toLowerCase().includes('favicon') ||
          (w > 0 && w <= 32 && h > 0 && h <= 32)
        ) {
          continue;
        }
        const label = alt ? `[Image: ${alt}]` : '[Image attachment]';
        if (!seen.has(label)) {
          seen.add(label);
          labels.push(label);
        }
        continue;
      }
      const rawName = (
        item.getAttribute('aria-label') ||
        item.getAttribute('title') ||
        item.textContent ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim();
      const label = rawName ? `[Attachment: ${rawName}]` : '[Attachment]';
      if (!seen.has(label)) {
        seen.add(label);
        labels.push(label);
      }
    }
    return labels;
  };

  const formatContentElement = (contentNode: Element, scopeForAttachments?: Element): string => {
    const clone = contentNode.cloneNode(true) as Element;

    // Strip UI controls, action toolbars, copy buttons, icons, thinking blocks, and accessibility labels.
    clone
      .querySelectorAll(
        [
          'button',
          'svg',
          '[role="button"]',
          '[role="status"]',
          '[data-message-actions]',
          '[data-assistant-message-actions]',
          '[data-message-content-controls]',
          '[data-testid*="copy"]',
          '[data-testid*="action"]',
          '[data-testid*="thought"]',
          '[data-testid*="reasoning"]',
          'h4.sr-only',
          '.sr-only',
        ].join(', '),
      )
      .forEach((node) => node.remove());

    for (const details of Array.from(clone.querySelectorAll('details'))) {
      const summaryText = (details.querySelector('summary')?.textContent ?? '').trim();
      if (/^(?:thought|thinking|reasoned)\b/i.test(summaryText)) {
        details.remove();
      }
    }

    const knownCodeHeaders = new Set([
      'bash',
      'sh',
      'zsh',
      'shell',
      'powershell',
      'pwsh',
      'cmd',
      'plain text',
      'plaintext',
      'text',
      'markdown',
      'md',
      'json',
      'yaml',
      'yml',
      'toml',
      'xml',
      'html',
      'css',
      'scss',
      'js',
      'javascript',
      'ts',
      'typescript',
      'tsx',
      'jsx',
      'python',
      'py',
      'c',
      'c++',
      'cpp',
      'c#',
      'csharp',
      'java',
      'go',
      'rust',
      'sql',
      'diff',
      'ini',
      'dockerfile',
      'mermaid',
    ]);

    const readCodeHeaderLabel = (el: Element | null, expectedLang?: string): string => {
      if (!el || el.querySelector('pre, code, p, ul, ol, table')) return '';
      const raw = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!raw || raw.length > 24) return '';
      const lower = raw.toLowerCase();
      if (expectedLang && lower === expectedLang.toLowerCase()) return expectedLang;
      if (knownCodeHeaders.has(lower)) return raw;
      return '';
    };

    const codePlaceholders: Array<{ token: string; rendered: string }> = [];
    const registerCodeBlock = (targetNode: Element, rawCode: string, lang: string) => {
      const normalizedLang = lang.toLowerCase().replace(/\s+/g, '');
      const fenceLang =
        normalizedLang === 'plaintext' || normalizedLang === 'text' ? 'text' : normalizedLang || lang;
      const token = `__DEVBRIDGE_CODE_BLOCK_${codePlaceholders.length}__`;
      codePlaceholders.push({
        token,
        rendered: `\n\`\`\`${fenceLang}\n${rawCode}\n\`\`\`\n`,
      });
      targetNode.textContent = `\n${token}\n`;
    };

    // Normalize <pre><code> blocks cleanly and strip adjacent code language header bars.
    const preBlocks = Array.from(clone.querySelectorAll('pre'));
    for (const pre of preBlocks) {
      const codeEl = pre.querySelector('code');
      const rawCode = (codeEl?.textContent ?? pre.textContent ?? '')
        .replace(/\r\n/g, '\n')
        .replace(/^\n+|\n+$/g, '');
      const dataLang = codeEl?.getAttribute('data-code-language')?.trim() ?? '';
      const classLang = codeEl?.className?.match(/language-([a-zA-Z0-9_-]+)/)?.[1] ?? '';
      let lang = dataLang || classLang;

      for (const candidate of [pre.previousElementSibling, pre.parentElement?.previousElementSibling ?? null]) {
        const headerMatch = readCodeHeaderLabel(candidate, lang);
        if (headerMatch) {
          if (!lang) lang = headerMatch;
          candidate?.remove();
        }
      }

      registerCodeBlock(pre, rawCode, lang);
    }

    // Handle standalone block-level <code> elements (modern ChatGPT cards rendered without <pre>).
    for (const codeEl of Array.from(clone.querySelectorAll('code'))) {
      if (codeEl.closest('pre')) continue;
      const dataLang = codeEl.getAttribute('data-code-language')?.trim() ?? '';
      const classLang = codeEl.className?.match(/language-([a-zA-Z0-9_-]+)/)?.[1] ?? '';
      const rawCode = (codeEl.textContent ?? '').replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '');
      const parentEl = codeEl.parentElement;
      const parentOnlyCode =
        parentEl &&
        ['div', 'section'].includes(parentEl.tagName.toLowerCase()) &&
        (parentEl.textContent ?? '').trim() === (codeEl.textContent ?? '').trim();

      let headerLang = '';
      if (parentEl && parentOnlyCode) {
        for (const candidate of [
          parentEl.previousElementSibling,
          parentEl.parentElement?.previousElementSibling ?? null,
        ]) {
          const found = readCodeHeaderLabel(candidate, dataLang || classLang);
          if (found) {
            headerLang = found;
            candidate?.remove();
          }
        }
      }

      if (dataLang || classLang || headerLang || (parentOnlyCode && rawCode.includes('\n'))) {
        registerCodeBlock(codeEl, rawCode, dataLang || classLang || headerLang);
      }
    }

    let bodyText: string;
    const paragraphs = Array.from(clone.querySelectorAll('p'));
    if (
      paragraphs.length > 0 &&
      clone.querySelector('pre, ul, ol, blockquote, table, h1, h2, h3, h4, h5, h6') === null &&
      codePlaceholders.length === 0
    ) {
      bodyText = paragraphs
        .map((p) => (p.textContent ?? '').replace(/\r\n/g, '\n').trim())
        .filter((part) => part.length > 0)
        .join('\n\n');
    } else {
      for (const br of Array.from(clone.querySelectorAll('br'))) {
        br.replaceWith('\n');
      }
      for (const hr of Array.from(clone.querySelectorAll('hr'))) {
        hr.replaceWith('\n\n---\n\n');
      }
      for (const table of Array.from(clone.querySelectorAll('table'))) {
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
      for (const listEl of Array.from(clone.querySelectorAll('ul, ol'))) {
        for (const child of Array.from(listEl.childNodes)) {
          if (child.nodeType === 3 && !(child.textContent ?? '').trim()) {
            child.remove();
          }
        }
        const isOrdered = listEl.tagName.toLowerCase() === 'ol';
        const items = Array.from(listEl.children).filter((c) => c.tagName.toLowerCase() === 'li');
        items.forEach((li, index) => {
          const innerText = (li.textContent ?? '').trim();
          const hasPrefix = /^(?:\d+[.)]|[-*•])\s/.test(innerText);
          if (innerText && !hasPrefix) {
            li.prepend(isOrdered ? `${index + 1}. ` : '- ');
          }
          li.append('\n');
        });
        listEl.prepend('\n');
        listEl.append('\n');
      }
      for (const li of Array.from(clone.querySelectorAll('li'))) {
        if (!li.closest('ul, ol')) {
          li.append('\n');
        }
      }
      for (const block of Array.from(clone.querySelectorAll('h1, h2, h3, h4, h5, h6, p, blockquote'))) {
        if (block.closest('li')) {
          block.append('\n');
        } else {
          block.prepend('\n\n');
          block.append('\n\n');
        }
      }
      for (const div of Array.from(clone.querySelectorAll('div'))) {
        if (
          div.querySelector('div, p, ul, ol, li, table, pre, h1, h2, h3, h4, h5, h6, blockquote') ===
            null &&
          (div.textContent ?? '').trim().length > 0
        ) {
          div.append('\n');
        }
      }

      bodyText = (clone.textContent ?? '')
        .replace(/\u200b/g, '')
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((line) => line.trim())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    }

    for (const { token, rendered } of codePlaceholders) {
      bodyText = bodyText.replace(token, `\n${rendered.trim()}\n`);
    }
    bodyText = bodyText.replace(/\n{3,}/g, '\n\n').trim();

    const attachments = extractAttachmentsText(scopeForAttachments ?? contentNode);
    if (attachments.length > 0) {
      return bodyText ? `${bodyText}\n\n${attachments.join('\n')}` : attachments.join('\n');
    }
    return bodyText;
  };

  let strategy: ChatGptExtractionStrategy = 'guest_transcript';
  const messages: ExtractedChatMessage[] = [];
  let heuristicPartialWarning: string | undefined;

  // Strategy 1: Live-verified Guest / Octane transcript (`ol[data-conversation-transcript] > li[data-message-role]`)
  const guestTurns = Array.from(
    doc.querySelectorAll('ol[data-conversation-transcript] > li[data-message-role]'),
  ).filter(isVisibleAndConversational);

  if (guestTurns.length > 0) {
    strategy = 'guest_transcript';
    for (const turn of guestTurns) {
      const role = mapRole(turn.getAttribute('data-message-role'));
      const contentEl =
        role === 'user'
          ? (turn.querySelector('[data-user-message-bubble], p[data-user-message-copy]') ?? turn)
          : (turn.querySelector(
              '[data-assistant-markdown-root], section[aria-label="DIL content"]',
            ) ?? turn);
      const text = formatContentElement(contentEl, turn);
      if (text.length > 0) {
        messages.push({ order: messages.length, role, text });
      }
    }
  }

  // Strategy 2: Turn-shell / search-unit / legacy author-role semantic containers
  if (messages.length === 0) {
    const turnShellSelector = [
      '[data-turn-id][data-turn]',
      'section[data-turn]',
      '[data-content-search-unit-key$=":user"]',
      '[data-content-search-unit-key$=":assistant"]',
      '[data-message-role]',
      '[data-message-author-role]',
    ].join(', ');

    const rawCandidates = Array.from(doc.querySelectorAll(turnShellSelector)).filter(
      isVisibleAndConversational,
    );
    const outerCandidates = rawCandidates.filter(
      (node) => !rawCandidates.some((other) => other !== node && other.contains(node)),
    );

    if (outerCandidates.length > 0) {
      const hasOnlyLegacy = outerCandidates.every(
        (el) =>
          el.hasAttribute('data-message-author-role') &&
          !el.hasAttribute('data-turn') &&
          !el.hasAttribute('data-content-search-unit-key') &&
          !el.hasAttribute('data-message-role'),
      );
      strategy = hasOnlyLegacy ? 'legacy_author_role' : 'turn_shell';

      for (const node of outerCandidates) {
        const unitKey = node.getAttribute('data-content-search-unit-key');
        const unitRole = unitKey ? unitKey.split(':').pop() : null;
        const innerRoleEl = node.querySelector(
          '[data-message-author-role], [data-message-role], [data-conversation-role]',
        );
        const rawRole =
          node.getAttribute('data-turn') ||
          node.getAttribute('data-message-role') ||
          node.getAttribute('data-message-author-role') ||
          unitRole ||
          innerRoleEl?.getAttribute('data-message-author-role') ||
          innerRoleEl?.getAttribute('data-message-role') ||
          innerRoleEl?.getAttribute('data-conversation-role');

        const role = mapRole(rawRole);
        const contentNode =
          role === 'user'
            ? (node.querySelector(
                '[data-user-message-bubble], [data-markdown-text-tone="user-message"], .whitespace-pre-wrap',
              ) ?? node)
            : (node.querySelector(
                '[data-assistant-markdown-root], [data-markdown-text-style="assistant-message"], .markdown, .prose',
              ) ?? node);

        const text = formatContentElement(contentNode, node);
        if (text.length > 0) {
          messages.push({ order: messages.length, role, text });
        }
      }
    }
  }

  // Strategy 3: Observed authenticated speaker headings (`main h4` / `[data-conversation-role]`)
  if (messages.length === 0) {
    const mainRoot = doc.querySelector('main, [role="main"]');
    if (mainRoot) {
      const speakerHeadings = Array.from(
        mainRoot.querySelectorAll('h4, h5, h6, [data-conversation-role]'),
      ).filter((el) => {
        if (!isVisibleAndConversational(el)) return false;
        if (el.hasAttribute('data-conversation-role')) return true;
        const label = (el.textContent ?? '').trim();
        return /^(you\s+said|chatgpt\s+said):?$/i.test(label);
      });

      const dedupedHeadings = speakerHeadings.filter(
        (el) => !speakerHeadings.some((other) => other !== el && other.contains(el)),
      );

      if (dedupedHeadings.length > 0) {
        strategy = 'speaker_heading';
        for (const heading of dedupedHeadings) {
          const explicitRole = heading.getAttribute('data-conversation-role');
          const labelText = (heading.textContent ?? '').trim().toLowerCase();
          const role: ExtractedMessageRole = explicitRole
            ? mapRole(explicitRole)
            : labelText.startsWith('you')
              ? 'user'
              : labelText.startsWith('chatgpt')
                ? 'assistant'
                : 'unknown';

          // Climb to the highest ancestor below <main> that isolates this single speaker turn.
          let turnContainer: Element = heading.parentElement ?? heading;
          while (
            turnContainer.parentElement &&
            turnContainer.parentElement !== mainRoot &&
            mainRoot.contains(turnContainer.parentElement)
          ) {
            const parent = turnContainer.parentElement;
            const otherHeadingsInParent = dedupedHeadings.filter(
              (other) => other !== heading && parent.contains(other),
            );
            if (otherHeadingsInParent.length > 0) {
              break;
            }
            turnContainer = parent;
          }

          const clone = turnContainer.cloneNode(true) as Element;
          // Remove all speaker headings inside the cloned turn before reading body text.
          for (const h of Array.from(clone.querySelectorAll('h4, [data-conversation-role]'))) {
            const text = (h.textContent ?? '').trim();
            if (
              h.hasAttribute('data-conversation-role') ||
              /^(you\s+said|chatgpt\s+said):?$/i.test(text)
            ) {
              h.remove();
            }
          }

          const text = formatContentElement(clone, turnContainer);
          if (text.length > 0) {
            messages.push({ order: messages.length, role, text });
          }
        }

        heuristicPartialWarning =
          'Extracted using speaker-heading heuristic on ChatGPT DOM; verify preview completeness before saving.';
      }
    }
  }

  if (messages.length === 0) {
    return {
      kind: 'no_conversation',
      reason:
        'No conversation messages found on this ChatGPT page. Open an active thread or use Paste Transcript.',
    };
  }

  // Detect partial / virtualized / truncated DOM state.
  const partialIndicators = [
    '[data-history-truncated="true"]',
    '[data-has-earlier-messages="true"]',
    '[data-testid="virtualized-top-spacer"]',
    'button[data-testid="load-earlier-messages"]',
  ].join(', ');

  const emptyVirtualizedNodes = Array.from(
    doc.querySelectorAll('[data-virtualized-turn-content]'),
  ).filter((el) => (el.textContent ?? '').trim().length === 0);

  const hasPartialDomMarker =
    doc.querySelector(partialIndicators) !== null || emptyVirtualizedNodes.length > 0;

  const isPartial = hasPartialDomMarker || Boolean(heuristicPartialWarning);
  const status: 'complete' | 'partial' = isPartial ? 'partial' : 'complete';

  let partialReason: string | undefined;
  if (hasPartialDomMarker) {
    partialReason =
      'Earlier or virtualized turns appear unloaded or truncated in the DOM. Review before saving.';
  } else if (heuristicPartialWarning) {
    partialReason = heuristicPartialWarning;
  }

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

  const pathMatch = parsedUrl.pathname.match(/\/(?:c|share|uc)\/([a-zA-Z0-9_-]+)/);
  const externalId = pathMatch?.[1];
  const sourceUrl = `${parsedUrl.origin}${parsedUrl.pathname}`;

  return {
    kind: 'extracted',
    platform: 'chatgpt',
    extractorVersion: 'm3-multi-1',
    strategy,
    title: resolvedTitle,
    sourceUrl,
    externalId,
    status,
    partialReason,
    extractedAt: new Date().toISOString(),
    messages,
  };
}
