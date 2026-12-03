import { describe, expect, it } from 'vitest';
import {
  PlatformScriptingBridge,
  captureActivePlatformTab,
  detectPlatformFromUrl,
  insertIntoActivePlatformComposer,
} from './platformBridge';

describe('unified multi-platform activeTab bridge', () => {
  it('detects supported hosts strictly over HTTPS', () => {
    expect(detectPlatformFromUrl('https://chatgpt.com/c/123')).toBe('chatgpt');
    expect(detectPlatformFromUrl('https://chat.openai.com/c/123')).toBe('chatgpt');
    expect(detectPlatformFromUrl('https://gemini.google.com/app/xyz')).toBe('gemini');
    expect(detectPlatformFromUrl('https://claude.ai/chat/abc')).toBe('claude');
    expect(detectPlatformFromUrl('http://chatgpt.com/c/123')).toBeNull();
    expect(detectPlatformFromUrl('https://example.com')).toBeNull();
  });

  it('dispatches capture across ChatGPT, Gemini, and Claude and rejects unknown tabs', async () => {
    const mockBridge: PlatformScriptingBridge = {
      queryActiveTab: async () => ({ id: 9, url: 'https://gemini.google.com/app/g1' }),
      executeScript: async () =>
        ({
          kind: 'extracted',
          platform: 'gemini',
          extractorVersion: 'm5-gemini-1',
          strategy: 'turn_components',
          title: 'Gemini Thread',
          sourceUrl: 'https://gemini.google.com/app/g1',
          status: 'complete',
          extractedAt: '2026-12-03T12:00:00.000Z',
          messages: [{ order: 0, role: 'user', text: 'Hi Gemini' }],
        }) as never,
    };

    const captured = await captureActivePlatformTab(mockBridge);
    expect(captured.kind).toBe('extracted');
    if (captured.kind === 'extracted') {
      expect(captured.platform).toBe('gemini');
    }

    const unsupported = await captureActivePlatformTab({
      queryActiveTab: async () => ({ id: 2, url: 'https://news.ycombinator.com' }),
      executeScript: async () => undefined,
    });
    expect(unsupported.kind).toBe('unsupported');
  });

  it('dispatches safe composer-only insertion and detects target mismatch cleanly', async () => {
    const bridge: PlatformScriptingBridge = {
      queryActiveTab: async () => ({ id: 5, url: 'https://claude.ai/chat/c1' }),
      executeScript: async () =>
        ({
          ok: true,
          platform: 'claude',
          insertedChars: 14,
          selectorUsed: 'div.ProseMirror[contenteditable="true"]',
        }) as never,
    };

    const mismatch = await insertIntoActivePlatformComposer('Hello Claude!', 'gemini', bridge);
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) {
      expect(mismatch.code).toBe('unsupported');
      expect(mismatch.reason).toMatch(/not gemini/i);
    }

    const success = await insertIntoActivePlatformComposer('Hello Claude!', 'claude', bridge);
    expect(success.ok).toBe(true);
  });
});
