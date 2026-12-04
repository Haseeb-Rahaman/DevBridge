import { sha256Hex } from './hash';
import { generateStableId, getUtcTimestamp } from './project';

export const CONVERSATION_SCHEMA_VERSION = 1;
export const CAPTURE_SCHEMA_VERSION = 1;
export const MESSAGE_SCHEMA_VERSION = 1;
export const CONVERSATION_TITLE_MAX_LENGTH = 200;

export const SUPPORTED_PLATFORMS = ['chatgpt', 'claude', 'gemini', 'other'] as const;
export type PlatformId = (typeof SUPPORTED_PLATFORMS)[number];

export const PLATFORM_LABELS: Record<PlatformId, string> = {
  chatgpt: 'ChatGPT',
  claude: 'Claude',
  gemini: 'Gemini',
  other: 'Other',
};

export const MESSAGE_ROLES = ['user', 'assistant', 'system', 'unknown'] as const;
export type MessageRole = (typeof MESSAGE_ROLES)[number];

export type CaptureStatus = 'complete' | 'partial';
export type CaptureChangeSummary = 'initial' | 'unchanged' | 'appended' | 'modified';

export interface SourceAttribution {
  platform: PlatformId;
  sourceUrl?: string;
  externalId?: string;
  capturedAt: string;
}

export interface Conversation {
  id: string;
  projectId: string;
  platform: PlatformId;
  title: string;
  sourceUrl?: string;
  externalId?: string;
  createdAt: string;
  updatedAt: string;
  latestCaptureId: string;
  messageCount: number;
  contentFingerprint: string;
  excludedFromContext?: boolean;
  schemaVersion: number;
}

export interface CaptureSnapshot {
  id: string;
  projectId: string;
  conversationId: string;
  platform: PlatformId;
  title: string;
  sourceUrl?: string;
  externalId?: string;
  capturedAt: string;
  fingerprint: string;
  messageIds: string[];
  addedMessageCount: number;
  reusedMessageCount: number;
  status: CaptureStatus;
  changeSummary: CaptureChangeSummary;
  schemaVersion: number;
}

export interface Message {
  id: string;
  projectId: string;
  conversationId: string;
  firstCaptureId: string;
  platform: PlatformId;
  order: number;
  role: MessageRole;
  text: string;
  contentHash: string;
  capturedAt: string;
  schemaVersion: number;
}

export interface DraftMessageInput {
  role: MessageRole;
  text: string;
  order?: number;
}

export interface SaveCaptureInput {
  projectId: string;
  conversationId?: string;
  platform: PlatformId;
  title: string;
  sourceUrl?: string;
  externalId?: string;
  status?: CaptureStatus;
  capturedAt?: string;
  messages: readonly DraftMessageInput[];
}

export interface CaptureDiffResult {
  conversation: Conversation;
  capture: CaptureSnapshot;
  newMessages: Message[];
  orderedMessages: Message[];
  outcome: CaptureChangeSummary;
  explanation: string;
}

export class ConversationValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConversationValidationError';
  }
}

export class ConversationNotFoundError extends Error {
  readonly conversationId: string;

  constructor(conversationId: string) {
    super(`Conversation not found (id: ${conversationId}).`);
    this.name = 'ConversationNotFoundError';
    this.conversationId = conversationId;
  }
}

export function isValidPlatform(value: unknown): value is PlatformId {
  return typeof value === 'string' && (SUPPORTED_PLATFORMS as readonly string[]).includes(value);
}

export function isValidMessageRole(value: unknown): value is MessageRole {
  return typeof value === 'string' && (MESSAGE_ROLES as readonly string[]).includes(value);
}

export function normalizeConversationTitle(rawTitle: string): string {
  return rawTitle.trim().replace(/\s+/g, ' ');
}

export function normalizeSourceUrl(rawUrl?: string): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ConversationValidationError('Source URL must be a valid HTTP or HTTPS URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ConversationValidationError('Source URL must use http or https.');
  }
  return parsed.toString();
}

export function normalizeMessageText(rawText: string): string {
  return rawText.replace(/\r\n/g, '\n');
}

export function computeMessageContentHash(role: MessageRole, text: string): string {
  const normalizedText = normalizeMessageText(text);
  return sha256Hex(`${role}\u0000${normalizedText}`);
}

export function computeConversationFingerprint(
  entries: readonly { role: MessageRole; contentHash: string }[],
): string {
  const payload = entries
    .map((entry, index) => `${index}:${entry.role}:${entry.contentHash}`)
    .join('\n');
  return sha256Hex(payload);
}

export function validateCaptureInput(input: SaveCaptureInput): {
  title: string;
  sourceUrl?: string;
  externalId?: string;
  status: CaptureStatus;
  capturedAt: string;
  messages: Array<{ order: number; role: MessageRole; text: string; contentHash: string }>;
} {
  if (!input.projectId || !input.projectId.trim()) {
    throw new ConversationValidationError('Project ID is required.');
  }
  if (!isValidPlatform(input.platform)) {
    throw new ConversationValidationError('Unsupported conversation platform.');
  }

  const title = normalizeConversationTitle(input.title);
  if (title.length === 0) {
    throw new ConversationValidationError('Conversation title is required.');
  }
  if (title.length > CONVERSATION_TITLE_MAX_LENGTH) {
    throw new ConversationValidationError(
      `Conversation title must be ${CONVERSATION_TITLE_MAX_LENGTH} characters or fewer.`,
    );
  }

  const sourceUrl = normalizeSourceUrl(input.sourceUrl);
  const externalId = input.externalId?.trim() || undefined;
  const status: CaptureStatus = input.status ?? 'complete';
  if (status !== 'complete' && status !== 'partial') {
    throw new ConversationValidationError('Invalid capture status.');
  }

  if (!Array.isArray(input.messages) || input.messages.length === 0) {
    throw new ConversationValidationError(
      'Capture must contain at least one message.',
    );
  }

  const normalizedMessages = input.messages.map((msg, index) => {
    if (!isValidMessageRole(msg.role)) {
      throw new ConversationValidationError(`Invalid message role at index ${index}.`);
    }
    const text = normalizeMessageText(msg.text);
    if (text.trim().length === 0) {
      throw new ConversationValidationError(`Message at index ${index} cannot be empty.`);
    }
    const order = msg.order ?? index;
    if (!Number.isInteger(order) || order < 0) {
      throw new ConversationValidationError(`Invalid message order at index ${index}.`);
    }
    return {
      order,
      role: msg.role,
      text,
      contentHash: computeMessageContentHash(msg.role, text),
    };
  });

  normalizedMessages.sort((a, b) => a.order - b.order);

  return {
    title,
    sourceUrl,
    externalId,
    status,
    capturedAt: getUtcTimestamp(input.capturedAt),
    messages: normalizedMessages.map((msg, index) => ({
      ...msg,
      order: index,
    })),
  };
}

/**
 * Applies a new capture against an optional existing conversation and its stored messages.
 * Preserves historical messages immutably, avoids duplicating identical messages,
 * and produces a clear explanation of whether the capture was initial, unchanged, appended, or modified.
 */
export function buildCapturePlan(
  input: SaveCaptureInput,
  existingConversation: Conversation | null,
  existingMessages: readonly Message[],
  existingLatestCapture: CaptureSnapshot | null,
): CaptureDiffResult {
  const validated = validateCaptureInput(input);
  const fingerprint = computeConversationFingerprint(validated.messages);

  if (existingConversation && existingLatestCapture) {
    if (existingConversation.contentFingerprint === fingerprint) {
      const latestMap = new Map(existingMessages.map((msg) => [msg.id, msg]));
      const orderedExisting = existingLatestCapture.messageIds
        .map((id) => latestMap.get(id))
        .filter((msg): msg is Message => Boolean(msg));

      return {
        conversation: existingConversation,
        capture: existingLatestCapture,
        newMessages: [],
        orderedMessages: orderedExisting,
        outcome: 'unchanged',
        explanation: `Repeated capture matches existing snapshot (${orderedExisting.length} messages). No duplicates were created.`,
      };
    }
  }

  const conversationId = existingConversation?.id ?? input.conversationId ?? generateStableId();
  const captureId = generateStableId();

  // Match existing messages in this conversation by (role, contentHash, occurrenceIndex)
  // so identical repeated short messages (e.g. "continue") at distinct turns stay distinct,
  // while repeated captures reuse existing immutable Message records without duplication.
  const buckets = new Map<string, Message[]>();
  const sortedExisting = [...existingMessages].sort((a, b) => a.order - b.order);
  for (const msg of sortedExisting) {
    const key = `${msg.role}\u0000${msg.contentHash}`;
    const list = buckets.get(key) ?? [];
    list.push(msg);
    buckets.set(key, list);
  }

  const seenOccurrences = new Map<string, number>();
  const orderedMessages: Message[] = [];
  const newMessages: Message[] = [];

  for (const draft of validated.messages) {
    const key = `${draft.role}\u0000${draft.contentHash}`;
    const occurrence = seenOccurrences.get(key) ?? 0;
    seenOccurrences.set(key, occurrence + 1);

    const existingList = buckets.get(key);
    const matched = existingList?.[occurrence];
    if (matched) {
      orderedMessages.push(matched);
    } else {
      const createdMessage: Message = {
        id: generateStableId(),
        projectId: input.projectId,
        conversationId,
        firstCaptureId: captureId,
        platform: input.platform,
        order: draft.order,
        role: draft.role,
        text: draft.text,
        contentHash: draft.contentHash,
        capturedAt: validated.capturedAt,
        schemaVersion: MESSAGE_SCHEMA_VERSION,
      };
      orderedMessages.push(createdMessage);
      newMessages.push(createdMessage);
    }
  }

  const reusedCount = orderedMessages.length - newMessages.length;
  let changeSummary: CaptureChangeSummary;
  let explanation: string;

  if (!existingConversation || !existingLatestCapture) {
    changeSummary = 'initial';
    explanation = `Saved initial capture with ${newMessages.length} message${newMessages.length === 1 ? '' : 's'}.`;
  } else {
    const prevIds = existingLatestCapture.messageIds;
    const isStrictAppend =
      orderedMessages.length > prevIds.length &&
      prevIds.every((id, index) => orderedMessages[index]?.id === id);

    if (isStrictAppend) {
      changeSummary = 'appended';
      explanation = `Appended ${newMessages.length} new message${newMessages.length === 1 ? '' : 's'} and reused ${reusedCount} existing message${reusedCount === 1 ? '' : 's'}.`;
    } else {
      changeSummary = 'modified';
      explanation = `Conversation content changed: recorded new snapshot (${newMessages.length} new, ${reusedCount} reused). Historical messages were preserved.`;
    }
  }

  const capture: CaptureSnapshot = {
    id: captureId,
    projectId: input.projectId,
    conversationId,
    platform: input.platform,
    title: validated.title,
    sourceUrl: validated.sourceUrl,
    externalId: validated.externalId,
    capturedAt: validated.capturedAt,
    fingerprint,
    messageIds: orderedMessages.map((msg) => msg.id),
    addedMessageCount: newMessages.length,
    reusedMessageCount: reusedCount,
    status: validated.status,
    changeSummary,
    schemaVersion: CAPTURE_SCHEMA_VERSION,
  };

  const conversation: Conversation = {
    id: conversationId,
    projectId: input.projectId,
    platform: input.platform,
    title: validated.title,
    sourceUrl: validated.sourceUrl ?? existingConversation?.sourceUrl,
    externalId: validated.externalId ?? existingConversation?.externalId,
    createdAt: existingConversation?.createdAt ?? validated.capturedAt,
    updatedAt: validated.capturedAt,
    latestCaptureId: capture.id,
    messageCount: orderedMessages.length,
    contentFingerprint: fingerprint,
    excludedFromContext: existingConversation?.excludedFromContext,
    schemaVersion: CONVERSATION_SCHEMA_VERSION,
  };

  return {
    conversation,
    capture,
    newMessages,
    orderedMessages,
    outcome: changeSummary,
    explanation,
  };
}
