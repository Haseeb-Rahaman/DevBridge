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

  it('ignores hidden/disabled Stop buttons and extracts Angular Gemini chats without a <main> wrapper', () => {
    const html = `
      <html>
        <head><title>Robotics Plan - Gemini</title></head>
        <body>
          <chat-window>
            <infinite-scroller>
              <user-query>
                <div class="query-text">Give me 5 robotics project ideas.</div>
              </user-query>
              <model-response aria-busy="true">
                <div class="markdown-main-panel">
                  <p>1. Underwater AUV</p>
                  <p>2. Prosthetic Arm</p>
                </div>
                <button type="button" aria-label="Good response">Like</button>
              </model-response>
            </infinite-scroller>
            <button type="button" aria-label="Stop response" disabled>Stop</button>
            <button type="button" aria-label="Stop listening" hidden>Stop</button>
            <div style="display: none">
              <button type="button" aria-label="Stop response">Hidden stop</button>
            </div>
          </chat-window>
        </body>
      </html>
    `;
    const doc = parseFixture(html);
    const result = extractGeminiFromDocument(doc, 'https://gemini.google.com/app/rob123');

    expect(result.kind).toBe('extracted');
    if (result.kind !== 'extracted') return;
    expect(result.messages).toHaveLength(2);
    expect(result.messages[0]?.text).toBe('Give me 5 robotics project ideas.');
    expect(result.messages[1]?.text).toContain('1. Underwater AUV');
    expect(result.messages[1]?.text).toContain('2. Prosthetic Arm');
  });

  it('strips collapsible thinking traces and formats tables and code blocks cleanly', () => {
    const html = `
      <html>
        <head><title>BOM - Gemini</title></head>
        <body>
          <chat-window>
            <user-query><div class="query-text">Show BOM table</div></user-query>
            <model-response>
              <model-thoughts>Internal scratchpad reasoning that should not leak.</model-thoughts>
              <div class="markdown-main-panel">
                <p>Use this wiring:</p>
                <table><tr><th>Pin</th><th>Target</th></tr><tr><td>VCC</td><td>3V3</td></tr></table>
                <div>python</div>
                <pre><code class="language-python">print("ready")</code></pre>
              </div>
            </model-response>
          </chat-window>
        </body>
      </html>
    `;
    const doc = parseFixture(html);
    const result = extractGeminiFromDocument(doc, 'https://gemini.google.com/app/bom123');
    expect(result.kind).toBe('extracted');
    if (result.kind !== 'extracted') return;

    const reply = result.messages[1]?.text ?? '';
    expect(reply).not.toContain('Internal scratchpad reasoning');
    expect(reply).toContain('Pin | Target\nVCC | 3V3');
    expect(reply).toContain('```python\nprint("ready")\n```');
  });
});
