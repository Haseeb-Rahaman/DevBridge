import { describe, expect, it } from 'vitest';
import { buildCapturePlan } from '../../domain/conversation';
import authenticatedHeuristicHtml from './fixtures/authenticated-heading-virtualized.html?raw';
import completeHtml from './fixtures/complete-conversation.html?raw';
import emptyHtml from './fixtures/empty-new-chat.html?raw';
import guestOctaneHtml from './fixtures/guest-octane-conversation.html?raw';
import guestStreamingHtml from './fixtures/guest-octane-streaming.html?raw';
import partialHtml from './fixtures/partial-conversation.html?raw';
import repeatedHtml from './fixtures/repeated-messages.html?raw';
import streamingHtml from './fixtures/streaming-conversation.html?raw';
import turnShellHtml from './fixtures/turn-shell-and-attachments.html?raw';
import unsupportedHtml from './fixtures/unsupported-page.html?raw';
import { extractChatGptFromDocument } from './chatgptExtractor';

function parseHtml(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('ChatGPT M3 multi-strategy DOM extractor', () => {
  it('extracts live-verified Guest/Octane DOM with clean code fence and zero UI button leaks', () => {
    const doc = parseHtml(guestOctaneHtml);
    const result = extractChatGptFromDocument(
      doc,
      'https://chatgpt.com/uc/11111111-2222-3333-4444-555555555555',
    );

    expect(result.kind).toBe('extracted');
    if (result.kind !== 'extracted') return;

    expect(result.strategy).toBe('guest_transcript');
    expect(result.status).toBe('complete');
    expect(result.externalId).toBe('11111111-2222-3333-4444-555555555555');
    expect(result.messages).toHaveLength(2);
    expect(result.messages[0]).toEqual({
      order: 0,
      role: 'user',
      text: 'Reply with one short sentence and a 2-line JS code block',
    });
    expect(result.messages[1]?.role).toBe('assistant');
    expect(result.messages[1]?.text).toContain('Here is a concise JavaScript greeting example.');
    expect(result.messages[1]?.text).toContain('```js\nconst greeting = "Hello";\nconsole.log(greeting);\n```');
    expect(result.messages[1]?.text).not.toContain('Copy code');
    expect(result.messages[1]?.text).not.toContain('Copy response');
    expect(result.messages[1]?.text).not.toContain('Share');
  });

  it('refuses extraction during Guest/Octane and legacy streaming states', () => {
    expect(
      extractChatGptFromDocument(
        parseHtml(guestStreamingHtml),
        'https://chatgpt.com/uc/22222222-3333-4444-5555-666666666666',
      ).kind,
    ).toBe('streaming');

    expect(
      extractChatGptFromDocument(
        parseHtml(streamingHtml),
        'https://chatgpt.com/c/streaming-thread-1',
      ).kind,
    ).toBe('streaming');
  });

  it('extracts turn-shell [data-turn] DOM, strips sr-only/copy controls, and records attachment placeholders', () => {
    const doc = parseHtml(turnShellHtml);
    const result = extractChatGptFromDocument(
      doc,
      'https://chatgpt.com/c/turn-shell-42',
    );

    expect(result.kind).toBe('extracted');
    if (result.kind !== 'extracted') return;

    expect(result.strategy).toBe('turn_shell');
    expect(result.messages).toHaveLength(2);
    expect(result.messages[0]?.role).toBe('user');
    expect(result.messages[0]?.text).toContain('Please review the attached schema file.');
    expect(result.messages[0]?.text).toContain('[Attachment: schema-v2.json]');
    expect(result.messages[0]?.text).not.toContain('You said:');
    expect(result.messages[1]?.role).toBe('assistant');
    expect(result.messages[1]?.text).toContain('Schema v2 preserves projects safely.');
    expect(result.messages[1]?.text).toContain('[Image: Migration flow]');
    expect(result.messages[1]?.text).not.toContain('Copy');
  });

  it('handles authenticated speaker-heading DOM without splitting on Markdown h4 and flags empty virtualized turns as partial', () => {
    const doc = parseHtml(authenticatedHeuristicHtml);
    const result = extractChatGptFromDocument(
      doc,
      'https://chatgpt.com/c/auth-thread-99',
    );

    expect(result.kind).toBe('extracted');
    if (result.kind !== 'extracted') return;

    expect(result.strategy).toBe('speaker_heading');
    expect(result.status).toBe('partial');
    expect(result.partialReason).toMatch(/virtualized|truncated/i);
    expect(result.messages).toHaveLength(2);
    expect(result.messages[0]).toEqual({
      order: 0,
      role: 'user',
      text: 'Should we include an inline Markdown heading test?',
    });
    expect(result.messages[1]?.role).toBe('assistant');
    expect(result.messages[1]?.text).toContain('Nested Subheading Inside Reply');
    expect(result.messages[1]?.text).not.toContain('ChatGPT said:');
    expect(result.messages[1]?.text).not.toContain('Copy');
  });

  it('supports legacy [data-message-author-role], partial indicators, empty pages, and unsupported origins', () => {
    const complete = extractChatGptFromDocument(
      parseHtml(completeHtml),
      'https://chatgpt.com/c/674f1a2b-3c4d-5e6f-8a9b-0123456789ab?model=gpt-4o',
    );
    expect(complete.kind).toBe('extracted');
    if (complete.kind === 'extracted') {
      expect(complete.strategy).toBe('legacy_author_role');
      expect(complete.status).toBe('complete');
      expect(complete.title).toBe('IndexedDB Schema Design');
    }

    const partial = extractChatGptFromDocument(
      parseHtml(partialHtml),
      'https://chat.openai.com/g/g-abc/c/partial-thread-99',
    );
    expect(partial.kind).toBe('extracted');
    if (partial.kind === 'extracted') {
      expect(partial.status).toBe('partial');
      expect(partial.externalId).toBe('partial-thread-99');
    }

    expect(
      extractChatGptFromDocument(parseHtml(emptyHtml), 'https://chatgpt.com/').kind,
    ).toBe('no_conversation');

    expect(
      extractChatGptFromDocument(parseHtml(unsupportedHtml), 'https://example.com/').kind,
    ).toBe('unsupported');
  });

  it('preserves repeated turns and deduplicates cleanly through M2 buildCapturePlan', () => {
    const extracted = extractChatGptFromDocument(
      parseHtml(repeatedHtml),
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

    const first = buildCapturePlan(
      {
        projectId: 'proj-m3',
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
    expect(first.outcome).toBe('initial');

    const repeat = buildCapturePlan(
      {
        projectId: 'proj-m3',
        platform: extracted.platform,
        title: extracted.title,
        sourceUrl: extracted.sourceUrl,
        externalId: extracted.externalId,
        status: extracted.status,
        messages: extracted.messages,
      },
      first.conversation,
      first.newMessages,
      first.capture,
    );
    expect(repeat.outcome).toBe('unchanged');
    expect(repeat.newMessages).toHaveLength(0);
  });
});
