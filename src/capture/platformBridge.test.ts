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

  it('probes window.location.href inside active tab when Chrome MV3 activeTab omits tab.url', async () => {
    let probeCallCount = 0;
    const bridgeWithOmittedUrl: PlatformScriptingBridge = {
      // Simulate Chrome tabs.query returning { id } with url: undefined
      queryActiveTab: async () => ({ id: 42 }),
      executeScript: async (_tabId, func, args) => {
        probeCallCount += 1;
        if (probeCallCount === 1 && (!args || args.length === 0) && func.length === 0) {
          return 'https://chatgpt.com/c/live-session-42' as never;
        }
        return {
          kind: 'extracted',
          platform: 'chatgpt',
          extractorVersion: 'm3-multi-1',
          strategy: 'turn_shell',
          title: 'AWS Credit Redemption',
          sourceUrl: 'https://chatgpt.com/c/live-session-42',
          status: 'complete',
          extractedAt: '2026-12-04T00:00:00.000Z',
          messages: [{ order: 0, role: 'assistant', text: 'Click Redeem credit.' }],
        } as never;
      },
    };

    const captured = await captureActivePlatformTab(bridgeWithOmittedUrl);
    expect(captured.kind).toBe('extracted');
    if (captured.kind === 'extracted') {
      expect(captured.platform).toBe('chatgpt');
      expect(captured.title).toBe('AWS Credit Redemption');
    }

    // Same for composer insertion when tab.url is omitted
    let insertProbeCount = 0;
    const insertBridge: PlatformScriptingBridge = {
      queryActiveTab: async () => ({ id: 42 }),
      executeScript: async () => {
        insertProbeCount += 1;
        if (insertProbeCount === 1) {
          return 'https://gemini.google.com/app/g42' as never;
        }
        return {
          ok: true,
          platform: 'gemini',
          insertedChars: 12,
          selectorUsed: 'rich-textarea [contenteditable="true"]',
        } as never;
      },
    };
    const inserted = await insertIntoActivePlatformComposer('Hello Gemini', 'gemini', insertBridge);
    expect(inserted.ok).toBe(true);
  });

  it('omits args property on chrome.scripting.executeScript when args are undefined (Chrome WebIDL safety)', async () => {
    const seenInjections: Array<Record<string, unknown>> = [];
    const originalChrome = (globalThis as { chrome?: unknown }).chrome;
    (globalThis as { chrome?: unknown }).chrome = {
      tabs: {
        query: async () => [{ id: 10 }],
      },
      scripting: {
        executeScript: async (injection: Record<string, unknown>) => {
          seenInjections.push(injection);
          if (seenInjections.length === 1) {
            return [{ result: 'https://chatgpt.com/c/10' }];
          }
          return [
            {
              result: {
                kind: 'no_conversation',
                reason: 'No messages',
              },
            },
          ];
        },
      },
    };

    try {
      await captureActivePlatformTab();
      expect(seenInjections).toHaveLength(2);
      expect(Object.prototype.hasOwnProperty.call(seenInjections[0], 'args')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(seenInjections[1], 'args')).toBe(false);
    } finally {
      (globalThis as { chrome?: unknown }).chrome = originalChrome;
    }
  });
});
