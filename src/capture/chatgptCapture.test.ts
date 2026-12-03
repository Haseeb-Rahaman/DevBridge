import { describe, expect, it } from 'vitest';
import {
  BrowserTabBridge,
  captureActiveChatGptTab,
  validateExtractionPayload,
} from './chatgptCapture';

describe('captureActiveChatGptTab', () => {
  it('returns unsupported when active tab is not ChatGPT without calling executeExtractor', async () => {
    let executed = false;
    const bridge: BrowserTabBridge = {
      async queryActiveTab() {
        return { id: 1, url: 'https://example.com/docs' };
      },
      async executeExtractor() {
        executed = true;
        return null;
      },
    };

    const result = await captureActiveChatGptTab(bridge);
    expect(result.kind).toBe('unsupported');
    expect(executed).toBe(false);
  });

  it('rejects malformed or untrusted payloads returned from executeExtractor', () => {
    expect(() => validateExtractionPayload(null)).toThrow();
    expect(() =>
      validateExtractionPayload({
        kind: 'extracted',
        platform: 'chatgpt',
        extractorVersion: 'm3-multi-1',
        strategy: 'guest_transcript',
        title: 'Test',
        sourceUrl: 'https://chatgpt.com/c/1',
        status: 'complete',
        extractedAt: '2026-12-03T00:00:00.000Z',
        messages: [],
      }),
    ).toThrow();
  });

  it('returns error cleanly when active tab query or script execution fails', async () => {
    const missingBridge: BrowserTabBridge = {
      async queryActiveTab() {
        return null;
      },
      async executeExtractor() {
        return null;
      },
    };
    expect((await captureActiveChatGptTab(missingBridge)).kind).toBe('error');

    const throwingBridge: BrowserTabBridge = {
      async queryActiveTab() {
        return { id: 42, url: 'https://chatgpt.com/c/123' };
      },
      async executeExtractor() {
        throw new Error('Cannot access contents of url');
      },
    };
    const errResult = await captureActiveChatGptTab(throwingBridge);
    expect(errResult.kind).toBe('error');
    if (errResult.kind === 'error') {
      expect(errResult.reason).toContain('Cannot access contents');
    }
  });

  it('passes valid extracted payloads through after schema validation', async () => {
    const bridge: BrowserTabBridge = {
      async queryActiveTab() {
        return { id: 7, url: 'https://chatgpt.com/c/valid-1' };
      },
      async executeExtractor() {
        return {
          kind: 'extracted',
          platform: 'chatgpt',
          extractorVersion: 'm3-multi-1',
          strategy: 'guest_transcript',
          title: 'Valid Chat',
          sourceUrl: 'https://chatgpt.com/c/valid-1',
          externalId: 'valid-1',
          status: 'complete',
          extractedAt: '2026-12-03T12:00:00.000Z',
          messages: [
            { order: 0, role: 'user', text: 'Hello' },
            { order: 1, role: 'assistant', text: 'Hi!' },
          ],
        };
      },
    };

    const result = await captureActiveChatGptTab(bridge);
    expect(result.kind).toBe('extracted');
    if (result.kind === 'extracted') {
      expect(result.messages).toHaveLength(2);
      expect(result.title).toBe('Valid Chat');
    }
  });
});
