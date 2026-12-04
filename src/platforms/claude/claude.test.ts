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

  it('ignores hidden or disabled stop controls after Claude finishes responding', () => {
    const html = `
      <html><body><main>
        <div data-testid="user-message"><div class="font-user-message">Hello Claude</div></div>
        <div data-testid="assistant-message"><div class="font-claude-message">Done answering.</div></div>
        <button type="button" aria-label="Stop response" disabled>Stop</button>
        <div aria-hidden="true"><button type="button" data-testid="stop-button">Hidden</button></div>
      </main></body></html>
    `;
    const doc = parseFixture(html);
    const result = extractClaudeFromDocument(doc, 'https://claude.ai/chat/done-1');
    expect(result.kind).toBe('extracted');
    if (result.kind === 'extracted') {
      expect(result.messages).toHaveLength(2);
    }
  });

  it('extracts open Claude Artifact doc panel cleanly alongside chat messages', () => {
    const html = `
      <html><body>
        <main>
          <div data-testid="user-message"><div class="font-user-message">Write a wiring doc</div></div>
          <div data-testid="assistant-message"><div class="font-claude-message">Created your guide.</div></div>
        </main>
        <section data-testid="artifact-viewer">
          <header>
            <h2 data-testid="artifact-title">wiring-guide</h2>
            <button type="button">Copy</button>
          </header>
          <div data-testid="artifact-content" class="prose">
            <h1>NetPulse Wiring</h1>
            <p>Connect VCC to 3V3.</p>
          </div>
        </section>
      </body></html>
    `;
    const doc = parseFixture(html);
    const result = extractClaudeFromDocument(doc, 'https://claude.ai/chat/art-1');
    expect(result.kind).toBe('extracted');
    if (result.kind !== 'extracted') return;

    expect(result.artifacts).toHaveLength(1);
    expect(result.artifacts?.[0]?.name).toBe('wiring-guide.md');
    expect(result.artifacts?.[0]?.content).toContain('NetPulse Wiring');
    expect(result.artifacts?.[0]?.content).toContain('Connect VCC to 3V3.');
    expect(result.artifacts?.[0]?.content).not.toContain('Copy');
  });

  it('strips thinking blocks and formats tables and code blocks cleanly', () => {
    const html = `
      <html><body><main>
        <div data-testid="user-message"><div class="font-user-message">Pin map?</div></div>
        <div data-testid="assistant-message">
          <div class="font-claude-message">
            <div data-testid="thinking-block">Private internal CoT reasoning.</div>
            <p>Wire it cleanly:</p>
            <table><tr><th>TFT</th><th>MCU</th></tr><tr><td>SCL</td><td>D5</td></tr></table>
          </div>
        </div>
      </main></body></html>
    `;
    const doc = parseFixture(html);
    const result = extractClaudeFromDocument(doc, 'https://claude.ai/chat/think-1');
    expect(result.kind).toBe('extracted');
    if (result.kind !== 'extracted') return;

    const reply = result.messages[1]?.text ?? '';
    expect(reply).not.toContain('Private internal CoT reasoning');
    expect(reply).toContain('TFT | MCU\nSCL | D5');
  });
});
