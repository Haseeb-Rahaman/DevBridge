import { ActiveTabInfo } from './chatgptCapture';
import {
  ComposerInsertResult,
  insertIntoChatGptComposer,
} from '../platforms/chatgpt/chatgptComposer';
import {
  ChatGptExtractionResult,
  extractChatGptFromDocument,
} from '../platforms/chatgpt/chatgptExtractor';
import { insertIntoClaudeComposer } from '../platforms/claude/claudeComposer';
import {
  ClaudeExtractionResult,
  extractClaudeFromDocument,
} from '../platforms/claude/claudeExtractor';
import { insertIntoGeminiComposer } from '../platforms/gemini/geminiComposer';
import {
  GeminiExtractionResult,
  extractGeminiFromDocument,
} from '../platforms/gemini/geminiExtractor';

export type SupportedActivePlatform = 'chatgpt' | 'gemini' | 'claude';

export type UnifiedExtractionResult =
  | ChatGptExtractionResult
  | GeminiExtractionResult
  | ClaudeExtractionResult;

export type UnifiedCaptureTabResult =
  | UnifiedExtractionResult
  | { kind: 'error'; reason: string };

export type UnifiedInsertResult =
  | ComposerInsertResult
  | {
      ok: false;
      platform: SupportedActivePlatform | 'unknown';
      code: 'unsupported' | 'composer_missing' | 'composer_disabled' | 'error';
      reason: string;
    };

export interface PlatformScriptingBridge {
  queryActiveTab(): Promise<ActiveTabInfo | null>;
  executeScript<TArgs extends unknown[], TResult>(
    tabId: number,
    func: (...args: TArgs) => TResult,
    args?: TArgs,
  ): Promise<TResult | undefined>;
}

interface ChromeScriptingApi {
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

export function detectPlatformFromUrl(url: string | undefined): SupportedActivePlatform | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  if (host === 'chatgpt.com' || host === 'chat.openai.com') return 'chatgpt';
  if (host === 'gemini.google.com') return 'gemini';
  if (host === 'claude.ai') return 'claude';
  return null;
}

export function createDefaultPlatformBridge(): PlatformScriptingBridge {
  return {
    async queryActiveTab(): Promise<ActiveTabInfo | null> {
      const chromeApi = (globalThis as { chrome?: ChromeScriptingApi }).chrome;
      if (!chromeApi?.tabs?.query) {
        throw new Error(
          'Browser tab API is unavailable outside the extension popup. Use Paste Transcript or Markdown/Clipboard export.',
        );
      }
      const tabs = await chromeApi.tabs.query({ active: true, currentWindow: true });
      return tabs[0] ?? null;
    },
    async executeScript<TArgs extends unknown[], TResult>(
      tabId: number,
      func: (...args: TArgs) => TResult,
      args?: TArgs,
    ): Promise<TResult | undefined> {
      const chromeApi = (globalThis as { chrome?: ChromeScriptingApi }).chrome;
      if (!chromeApi?.scripting?.executeScript) {
        throw new Error('Chrome scripting API is unavailable.');
      }
      const results = await chromeApi.scripting.executeScript({
        target: { tabId },
        func,
        args,
      });
      return results[0]?.result;
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateUnifiedExtractionPayload(
  payload: unknown,
  expectedPlatform: SupportedActivePlatform,
): UnifiedExtractionResult {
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
  if (
    payload.kind !== 'extracted' ||
    payload.platform !== expectedPlatform ||
    typeof payload.title !== 'string' ||
    !payload.title.trim() ||
    typeof payload.sourceUrl !== 'string' ||
    (payload.status !== 'complete' && payload.status !== 'partial') ||
    typeof payload.extractedAt !== 'string' ||
    !Array.isArray(payload.messages) ||
    payload.messages.length === 0
  ) {
    throw new Error(`Malformed extracted conversation payload for ${expectedPlatform}.`);
  }

  const messages = payload.messages.map((msg, index) => {
    if (
      !isRecord(msg) ||
      (msg.role !== 'user' && msg.role !== 'assistant' && msg.role !== 'system' && msg.role !== 'unknown') ||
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
    ...(payload as unknown as UnifiedExtractionResult),
    messages,
  } as UnifiedExtractionResult;
}

export async function captureActivePlatformTab(
  bridge: PlatformScriptingBridge = createDefaultPlatformBridge(),
): Promise<UnifiedCaptureTabResult> {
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
    return { kind: 'error', reason: 'No active browser tab found.' };
  }

  const platform = detectPlatformFromUrl(tab.url);
  if (!platform) {
    return {
      kind: 'unsupported',
      reason:
        'Active tab is not a supported AI chat page (ChatGPT, Gemini, or Claude). Switch tabs or use Paste Transcript.',
    };
  }

  try {
    const raw =
      platform === 'chatgpt'
        ? await bridge.executeScript(tab.id, extractChatGptFromDocument)
        : platform === 'gemini'
          ? await bridge.executeScript(tab.id, extractGeminiFromDocument)
          : await bridge.executeScript(tab.id, extractClaudeFromDocument);
    return validateUnifiedExtractionPayload(raw, platform);
  } catch (error) {
    return {
      kind: 'error',
      reason:
        error instanceof Error
          ? error.message
          : 'Failed to inspect active tab. Reload the conversation or use Paste Transcript.',
    };
  }
}

export async function insertIntoActivePlatformComposer(
  textToInsert: string,
  expectedPlatform?: SupportedActivePlatform,
  bridge: PlatformScriptingBridge = createDefaultPlatformBridge(),
): Promise<UnifiedInsertResult> {
  if (!textToInsert.trim()) {
    return {
      ok: false,
      platform: expectedPlatform ?? 'unknown',
      code: 'error',
      reason: 'Context package text is empty.',
    };
  }

  let tab: ActiveTabInfo | null;
  try {
    tab = await bridge.queryActiveTab();
  } catch (error) {
    return {
      ok: false,
      platform: expectedPlatform ?? 'unknown',
      code: 'error',
      reason: error instanceof Error ? error.message : 'Browser tab API is unavailable.',
    };
  }

  if (!tab || typeof tab.id !== 'number') {
    return {
      ok: false,
      platform: expectedPlatform ?? 'unknown',
      code: 'error',
      reason: 'No active browser tab found.',
    };
  }

  const detected = detectPlatformFromUrl(tab.url);
  if (!detected) {
    return {
      ok: false,
      platform: expectedPlatform ?? 'unknown',
      code: 'unsupported',
      reason: 'Active tab is not ChatGPT, Gemini, or Claude. Use Copy package instead.',
    };
  }

  if (expectedPlatform && detected !== expectedPlatform) {
    return {
      ok: false,
      platform: detected,
      code: 'unsupported',
      reason: `Active tab is ${detected}, not ${expectedPlatform}. Switch tabs or copy the package manually.`,
    };
  }

  try {
    const rawResult =
      detected === 'chatgpt'
        ? await bridge.executeScript(tab.id, insertIntoChatGptComposer, [textToInsert])
        : detected === 'gemini'
          ? await bridge.executeScript(tab.id, insertIntoGeminiComposer, [textToInsert])
          : await bridge.executeScript(tab.id, insertIntoClaudeComposer, [textToInsert]);

    if (!isRecord(rawResult) || typeof rawResult.ok !== 'boolean') {
      return {
        ok: false,
        platform: detected,
        code: 'error',
        reason: 'Unexpected response from active composer script. Copy package instead.',
      };
    }

    return rawResult as unknown as ComposerInsertResult;
  } catch (error) {
    return {
      ok: false,
      platform: detected,
      code: 'error',
      reason:
        error instanceof Error
          ? error.message
          : 'Failed to insert into active tab composer. Copy package instead.',
    };
  }
}
