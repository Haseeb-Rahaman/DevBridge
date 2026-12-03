import { describe, expect, it, vi } from 'vitest';
import completeHtml from './fixtures/complete-conversation.html?raw';
import partialHtml from './fixtures/partial-conversation.html?raw';
import streamingHtml from './fixtures/streaming-conversation.html?raw';
import { insertIntoGeminiComposer } from './geminiComposer';
import { extractGeminiFromDocument } from './geminiExtractor';

function parseFixture(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('Gemini DOM extractor and composer adapter', () => {
  it('extracts chronological messages, attachments, and strips UI button chrome', () => {
    const doc = parseFixture(completeHtml);
    const result = extractGeminiFromDocument(doc, 'https://gemini.google.com/app/abc123');

    expect(result.kind).toBe('extracted');
    if (result.kind !== 'extracted') return;

    expect(result.platform).toBe('gemini');
    expect(result.title).toBe('Storage Layer Discussion');
    expect(result.externalId).toBe('abc123');
    expect(result.status).toBe('complete');
    expect(result.messages).toHaveLength(2);
    expect(result.messages[0]).toEqual({
      order: 0,
      role: 'user',
      text: '[Attachment: architecture-notes.md]\nHow should we preserve ChatGPT and Gemini history?',
    });
    expect(result.messages[1]?.role).toBe('assistant');
    expect(result.messages[1]?.text).toBe(
      'Keep every turn immutable in IndexedDB with originating platform metadata.',
    );
  });

  it('refuses capture while Gemini is streaming and marks collapsed threads partial', () => {
    const streamingDoc = parseFixture(streamingHtml);
    const streaming = extractGeminiFromDocument(streamingDoc, 'https://gemini.google.com/app/s1');
    expect(streaming.kind).toBe('streaming');

    const partialDoc = parseFixture(partialHtml);
    const partial = extractGeminiFromDocument(partialDoc, 'https://gemini.google.com/app/p1');
    expect(partial.kind).toBe('extracted');
    if (partial.kind === 'extracted') {
      expect(partial.status).toBe('partial');
      expect(partial.partialReason).toMatch(/collapsed or unloaded/i);
    }
  });

  it('inserts text into Gemini composer without ever clicking the Send button', () => {
    const doc = parseFixture(completeHtml);
    const sendButton = doc.querySelector('button[aria-label="Send message"]')!;
    const sendClickSpy = vi.fn();
    sendButton.addEventListener('click', sendClickSpy);

    const inserted = insertIntoGeminiComposer(
      'Context package from ChatGPT',
      doc,
      'https://gemini.google.com/app/abc123',
    );
    expect(inserted.ok).toBe(true);
    expect(doc.querySelector('.ql-editor')?.textContent).toBe('Context package from ChatGPT');
    expect(sendClickSpy).not.toHaveBeenCalled();

    const wrongHost = insertIntoGeminiComposer('Hello', doc, 'https://chatgpt.com/c/123');
    expect(wrongHost.ok).toBe(false);
    if (!wrongHost.ok) {
      expect(wrongHost.code).toBe('unsupported');
    }
  });
});
