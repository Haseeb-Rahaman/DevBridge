import {
  ChatGptExtractionResult,
  ExtractedMessageRole,
  extractChatGptFromDocument,
} from '../platforms/chatgpt/chatgptExtractor';

export interface ActiveTabInfo {
  id?: number;
  url?: string;
}

export interface BrowserTabBridge {
  queryActiveTab(): Promise<ActiveTabInfo | null>;
  executeExtractor(tabId: number): Promise<unknown>;
}

export type CaptureTabResult =
  | ChatGptExtractionResult
  | {
      kind: 'error';
      reason: string;
    };

interface ChromeLikeApi {
  tabs?: {
    query(queryInfo: { active: boolean; currentWindow: boolean }): Promise<ActiveTabInfo[]>;
  };
  scripting?: {
    executeScript<TArgs extends unknown[], TResult>(injection: {
      target: { tabId: number };
      func: (...args: TArgs) => TResult;
      args?: TArgs;
    }): Promise<Array<{ result?: TResult }>>;
  };
}

function getChromeApi(): ChromeLikeApi | undefined {
  return (globalThis as { chrome?: ChromeLikeApi }).chrome;
}

export function createDefaultBrowserTabBridge(): BrowserTabBridge {
  return {
    async queryActiveTab(): Promise<ActiveTabInfo | null> {
      const chromeApi = getChromeApi();
      if (!chromeApi?.tabs?.query) {
        throw new Error(
          'Browser tab capture API is unavailable outside the extension popup. Use Paste Transcript instead.',
        );
      }
      const tabs = await chromeApi.tabs.query({ active: true, currentWindow: true });
      return tabs[0] ?? null;
    },

    async executeExtractor(tabId: number): Promise<unknown> {
      const chromeApi = getChromeApi();
      if (!chromeApi?.scripting?.executeScript) {
        throw new Error('Chrome scripting API is unavailable.');
      }

      // Execute the self-contained extractor directly in the active tab's ISOLATED world (MV3 CSP-safe).
      const results = await chromeApi.scripting.executeScript({
        target: { tabId },
        func: extractChatGptFromDocument,
      });

      return results[0]?.result;
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidRole(value: unknown): value is ExtractedMessageRole {
  return value === 'user' || value === 'assistant' || value === 'system' || value === 'unknown';
}

export function validateExtractionPayload(payload: unknown): ChatGptExtractionResult {
  if (!isRecord(payload) || typeof payload.kind !== 'string') {
    throw new Error('Invalid extraction response from active tab.');
  }

  if (
    payload.kind === 'unsupported' ||
    payload.kind === 'streaming' ||
    payload.kind === 'no_conversation'
  ) {
    if (typeof payload.reason !== 'string' || !payload.reason.trim()) {
      throw new Error('Extractor failure response is missing a reason.');
    }
    return { kind: payload.kind, reason: payload.reason };
  }

  if (payload.kind !== 'extracted') {
    throw new Error(`Unexpected extraction kind "${payload.kind}".`);
  }

  if (
    payload.platform !== 'chatgpt' ||
    payload.extractorVersion !== 'm3-multi-1' ||
    typeof payload.strategy !== 'string' ||
    typeof payload.title !== 'string' ||
    !payload.title.trim() ||
    typeof payload.sourceUrl !== 'string' ||
    (payload.status !== 'complete' && payload.status !== 'partial') ||
    typeof payload.extractedAt !== 'string' ||
    !Array.isArray(payload.messages) ||
    payload.messages.length === 0
  ) {
    throw new Error('Malformed extracted conversation payload.');
  }

  const messages = payload.messages.map((msg, index) => {
    if (
      !isRecord(msg) ||
      !isValidRole(msg.role) ||
      typeof msg.text !== 'string' ||
      msg.text.trim().length === 0
    ) {
      throw new Error(`Invalid extracted message at index ${index}.`);
    }
    return {
      order: typeof msg.order === 'number' && Number.isInteger(msg.order) ? msg.order : index,
      role: msg.role,
      text: msg.text,
    };
  });

  return {
    kind: 'extracted',
    platform: 'chatgpt',
    extractorVersion: 'm3-multi-1',
    strategy: payload.strategy as Extract<ChatGptExtractionResult, { kind: 'extracted' }>['strategy'],
    title: payload.title,
    sourceUrl: payload.sourceUrl,
    externalId: typeof payload.externalId === 'string' ? payload.externalId : undefined,
    status: payload.status,
    partialReason: typeof payload.partialReason === 'string' ? payload.partialReason : undefined,
    extractedAt: payload.extractedAt,
    messages,
  };
}

export async function captureActiveChatGptTab(
  bridge: BrowserTabBridge = createDefaultBrowserTabBridge(),
): Promise<CaptureTabResult> {
  let tab: ActiveTabInfo | null;
  try {
    tab = await bridge.queryActiveTab();
  } catch (error) {
    return {
      kind: 'error',
      reason: error instanceof Error ? error.message : 'Unable to access active browser tab.',
    };
  }

  if (!tab || typeof tab.id !== 'number') {
    return {
      kind: 'error',
      reason: 'No active browser tab found.',
    };
  }

  if (tab.url) {
    let parsed: URL;
    try {
      parsed = new URL(tab.url);
    } catch {
      return {
        kind: 'unsupported',
        reason: 'Active tab does not have a readable web URL.',
      };
    }

    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'https:' || (host !== 'chatgpt.com' && host !== 'chat.openai.com')) {
      return {
        kind: 'unsupported',
        reason: `Active tab (${parsed.hostname || parsed.protocol}) is not ChatGPT. Switch to a ChatGPT conversation or use Paste Transcript.`,
      };
    }
  }

  try {
    const rawResult = await bridge.executeExtractor(tab.id);
    return validateExtractionPayload(rawResult);
  } catch (error) {
    return {
      kind: 'error',
      reason:
        error instanceof Error
          ? error.message
          : 'Failed to inspect active ChatGPT tab. Reload the tab or use Paste Transcript.',
    };
  }
}
