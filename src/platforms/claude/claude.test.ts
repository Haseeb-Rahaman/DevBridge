import { describe, expect, it, vi } from 'vitest';
import { insertIntoClaudeComposer } from './claudeComposer';
import { extractClaudeFromDocument } from './claudeExtractor';
import completeHtml from './fixtures/complete-conversation.html?raw';
import partialHtml from './fixtures/partial-conversation.html?raw';
import streamingHtml from './fixtures/streaming-conversation.html?raw';

function parseFixture(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('Claude DOM extractor and composer adapter', () => {
  it('extracts chronological messages, attachments, and strips button chrome', () => {
    const doc = parseFixture(completeHtml);
    const result = extractClaudeFromDocument(doc, 'https://claude.ai/chat/c-987');

    expect(result.kind).toBe('extracted');
    if (result.kind !== 'extracted') return;

    expect(result.platform).toBe('claude');
    expect(result.title).toBe('Continuity Protocol');
    expect(result.externalId).toBe('c-987');
    expect(result.status).toBe('complete');
    expect(result.messages).toHaveLength(2);
    expect(result.messages[0]).toEqual({
      order: 0,
      role: 'user',
      text: '[Attachment: decisions.json]\nReview approved decisions from ChatGPT and Gemini.',
    });
    expect(result.messages[1]?.role).toBe('assistant');
    expect(result.messages[1]?.text).toBe(
      'I see both ChatGPT and Gemini history preserved chronologically.',
    );
  });

  it('refuses capture while Claude is streaming and labels collapsed history as partial', () => {
    const streamingDoc = parseFixture(streamingHtml);
    expect(extractClaudeFromDocument(streamingDoc, 'https://claude.ai/chat/s1').kind).toBe(
      'streaming',
    );

    const partialDoc = parseFixture(partialHtml);
    const partial = extractClaudeFromDocument(partialDoc, 'https://claude.ai/chat/p1');
    expect(partial.kind).toBe('extracted');
    if (partial.kind === 'extracted') {
      expect(partial.status).toBe('partial');
      expect(partial.partialReason).toMatch(/collapsed or virtualized/i);
    }
  });

  it('inserts text into Claude ProseMirror composer without ever clicking Send', () => {
    const doc = parseFixture(completeHtml);
    const sendBtn = doc.querySelector('button[aria-label="Send message"]')!;
    const sendSpy = vi.fn();
    sendBtn.addEventListener('click', sendSpy);

    const inserted = insertIntoClaudeComposer(
      'Combined ChatGPT + Gemini history',
      doc,
      'https://claude.ai/chat/c-987',
    );
    expect(inserted.ok).toBe(true);
    expect(doc.querySelector('.ProseMirror')?.textContent).toBe('Combined ChatGPT + Gemini history');
    expect(sendSpy).not.toHaveBeenCalled();

    const emptyDoc = new DOMParser().parseFromString('<main></main>', 'text/html');
    const missing = insertIntoClaudeComposer('Hello', emptyDoc, 'https://claude.ai/chat/c-987');
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.code).toBe('composer_missing');
    }
  });
});
