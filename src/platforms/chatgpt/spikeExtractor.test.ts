import { describe, expect, it } from 'vitest';
import { buildCapturePlan } from '../../domain/conversation';
import completeHtml from './fixtures/complete-conversation.html?raw';
import emptyHtml from './fixtures/empty-new-chat.html?raw';
import partialHtml from './fixtures/partial-conversation.html?raw';
import repeatedHtml from './fixtures/repeated-messages.html?raw';
import streamingHtml from './fixtures/streaming-conversation.html?raw';
import unsupportedHtml from './fixtures/unsupported-page.html?raw';
import { extractChatGptConversationFromDocument } from './spikeExtractor';

function parseHtml(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('ChatGPT M3 spike DOM extractor', () => {
  it('extracts a complete conversation with title, canonical URL, externalId, roles, and order', () => {
    const doc = parseHtml(completeHtml);
    const result = extractChatGptConversationFromDocument(
      doc,
      'https://chatgpt.com/c/674f1a2b-3c4d-5e6f-8a9b-0123456789ab?model=gpt-4o',
    );

    expect(result.kind).toBe('extracted');
    if (result.kind !== 'extracted') return;

    expect(result.platform).toBe('chatgpt');
    expect(result.status).toBe('complete');
    expect(result.title).toBe('IndexedDB Schema Design');
    expect(result.externalId).toBe('674f1a2b-3c4d-5e6f-8a9b-0123456789ab');
    expect(result.sourceUrl).toBe(
      'https://chatgpt.com/c/674f1a2b-3c4d-5e6f-8a9b-0123456789ab',
    );
    expect(result.messages).toEqual([
      {
        order: 0,
        role: 'user',
        text: 'How should we structure local persistence for DevBridge?',
      },
      {
        order: 1,
        role: 'assistant',
        text: 'Use IndexedDB behind repository interfaces.\n\nKeep capture snapshots append-only.',
      },
      {
        order: 2,
        role: 'user',
        text: 'What about message immutability?',
      },
      {
        order: 3,
        role: 'assistant',
        text: 'Never overwrite historical captured messages; create new Message records on edits.',
      },
    ]);
  });

  it('refuses extraction while a ChatGPT response is streaming', () => {
    const doc = parseHtml(streamingHtml);
    const result = extractChatGptConversationFromDocument(
      doc,
      'https://chatgpt.com/c/streaming-thread-1',
    );

    expect(result.kind).toBe('streaming');
  });

  it('marks truncated or lazy-loaded history explicitly as partial', () => {
    const doc = parseHtml(partialHtml);
    const result = extractChatGptConversationFromDocument(
      doc,
      'https://chat.openai.com/g/g-abc123/c/partial-thread-99',
    );

    expect(result.kind).toBe('extracted');
    if (result.kind !== 'extracted') return;

    expect(result.status).toBe('partial');
    expect(result.partialReason).toMatch(/truncated|not yet loaded/i);
    expect(result.title).toBe('Long Thread Architecture');
    expect(result.externalId).toBe('partial-thread-99');
    expect(result.messages).toHaveLength(2);
  });

  it('returns no_conversation on empty ChatGPT pages and unsupported on non-ChatGPT pages', () => {
    const emptyDoc = parseHtml(emptyHtml);
    expect(
      extractChatGptConversationFromDocument(emptyDoc, 'https://chatgpt.com/').kind,
    ).toBe('no_conversation');

    const foreignDoc = parseHtml(unsupportedHtml);
    expect(
      extractChatGptConversationFromDocument(foreignDoc, 'https://example.com/article').kind,
    ).toBe('unsupported');
  });

  it('preserves repeated identical messages as distinct turns and deduplicates cleanly with M2 buildCapturePlan', () => {
    const doc = parseHtml(repeatedHtml);
    const extracted = extractChatGptConversationFromDocument(
      doc,
      'https://chatgpt.com/c/repeat-thread-7',
    );

    expect(extracted.kind).toBe('extracted');
    if (extracted.kind !== 'extracted') return;

    expect(extracted.messages.map((m) => [m.order, m.role, m.text])).toEqual([
      [0, 'system', 'System context note'],
      [1, 'user', 'continue'],
      [2, 'assistant', 'First continuation output.'],
      [3, 'unknown', 'Tool trace output'],
      [4, 'user', 'continue'],
      [5, 'assistant', 'Second continuation output.'],
    ]);

    const firstSave = buildCapturePlan(
      {
        projectId: 'proj-spike',
        platform: extracted.platform,
        title: extracted.title,
        sourceUrl: extracted.sourceUrl,
        externalId: extracted.externalId,
        status: extracted.status,
        messages: extracted.messages,
      },
      null,
      [],
      null,
    );
    expect(firstSave.outcome).toBe('initial');
    expect(firstSave.newMessages).toHaveLength(6);

    const repeatedSave = buildCapturePlan(
      {
        projectId: 'proj-spike',
        platform: extracted.platform,
        title: extracted.title,
        sourceUrl: extracted.sourceUrl,
        externalId: extracted.externalId,
        status: extracted.status,
        messages: extracted.messages,
      },
      firstSave.conversation,
      firstSave.newMessages,
      firstSave.capture,
    );
    expect(repeatedSave.outcome).toBe('unchanged');
    expect(repeatedSave.newMessages).toHaveLength(0);
  });

  it('remains self-contained when serialized for chrome.scripting.executeScript({ func })', () => {
    const doc = parseHtml(completeHtml);
    const serialized = extractChatGptConversationFromDocument.toString();
    const rehydrated = new Function(`return (${serialized});`)() as typeof extractChatGptConversationFromDocument;

    const result = rehydrated(
      doc,
      'https://chatgpt.com/c/674f1a2b-3c4d-5e6f-8a9b-0123456789ab',
    );
    expect(result.kind).toBe('extracted');
  });
});
