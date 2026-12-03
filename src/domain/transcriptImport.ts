import {
  DraftMessageInput,
  MessageRole,
  PLATFORM_LABELS,
  PlatformId,
  isValidPlatform,
  normalizeConversationTitle,
  normalizeMessageText,
  normalizeSourceUrl,
} from './conversation';

export const TRANSCRIPT_MAX_LENGTH = 200_000;

export class TranscriptImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TranscriptImportError';
  }
}

export interface ParseTranscriptInput {
  platform: PlatformId;
  title?: string;
  sourceUrl?: string;
  rawTranscript: string;
}

export interface ParsedTranscriptPreview {
  platform: PlatformId;
  title: string;
  sourceUrl?: string;
  messages: DraftMessageInput[];
}

const SPEAKER_PREFIX_PATTERN =
  /^(?:#{1,6}\s*)?(?:\*\*)?\s*(you\s+said|you|user|human|chatgpt\s+said|chatgpt|claude\s+said|claude|gemini\s+said|gemini|assistant|model|system)\s*(?:\*\*)?\s*:\s*(.*)$/i;

const HEADING_ONLY_SPEAKER_PATTERN =
  /^(?:#{1,6}|\*\*)\s*(you\s+said|you|user|human|chatgpt\s+said|chatgpt|claude\s+said|claude|gemini\s+said|gemini|assistant|model|system)\s*:?\s*(?:\*\*)?$/i;

function mapSpeakerLabelToRole(label: string): MessageRole {
  const normalized = label.trim().toLowerCase().replace(/\s+said$/, '');
  if (normalized === 'you' || normalized === 'user' || normalized === 'human') {
    return 'user';
  }
  if (normalized === 'system') {
    return 'system';
  }
  if (
    normalized === 'chatgpt' ||
    normalized === 'claude' ||
    normalized === 'gemini' ||
    normalized === 'assistant' ||
    normalized === 'model'
  ) {
    return 'assistant';
  }
  return 'unknown';
}

function buildFallbackTitle(platform: PlatformId, messages: readonly DraftMessageInput[]): string {
  const firstUser = messages.find((m) => m.role === 'user') ?? messages[0];
  if (firstUser) {
    const snippet = firstUser.text.replace(/\s+/g, ' ').trim();
    if (snippet.length > 0) {
      return snippet.length > 64 ? `${snippet.slice(0, 61)}...` : snippet;
    }
  }
  return `${PLATFORM_LABELS[platform]} imported transcript`;
}

/**
 * Deterministically parses a copy-pasted conversation transcript using explicit
 * speaker prefixes (e.g. `You:`, `ChatGPT:`, `Claude:`, `Gemini:`, `Assistant:`, `System:`).
 * Never guesses roles for unlabeled prose or alters quoted message content inside turns.
 */
export function parseManualTranscript(input: ParseTranscriptInput): ParsedTranscriptPreview {
  if (!isValidPlatform(input.platform)) {
    throw new TranscriptImportError('Please select a valid source platform.');
  }

  const normalizedRaw = normalizeMessageText(input.rawTranscript);
  if (normalizedRaw.trim().length === 0) {
    throw new TranscriptImportError('Paste a conversation transcript before previewing.');
  }
  if (normalizedRaw.length > TRANSCRIPT_MAX_LENGTH) {
    throw new TranscriptImportError(
      `Transcript must be ${TRANSCRIPT_MAX_LENGTH.toLocaleString()} characters or fewer.`,
    );
  }

  let validatedUrl: string | undefined;
  try {
    validatedUrl = normalizeSourceUrl(input.sourceUrl);
  } catch (error) {
    throw new TranscriptImportError(
      error instanceof Error ? error.message : 'Invalid source URL.',
    );
  }

  const lines = normalizedRaw.split('\n');
  const turns: Array<{ role: MessageRole; lines: string[] }> = [];
  let currentTurn: { role: MessageRole; lines: string[] } | null = null;
  let insideCodeFence = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      insideCodeFence = !insideCodeFence;
      if (currentTurn) {
        currentTurn.lines.push(line);
      }
      continue;
    }

    if (!insideCodeFence) {
      const colonMatch = line.match(SPEAKER_PREFIX_PATTERN);
      if (colonMatch) {
        if (currentTurn) {
          turns.push(currentTurn);
        }
        const role = mapSpeakerLabelToRole(colonMatch[1]);
        const inlineRest = colonMatch[2] ?? '';
        currentTurn = {
          role,
          lines: inlineRest.trim().length > 0 ? [inlineRest] : [],
        };
        continue;
      }

      const headingMatch = line.match(HEADING_ONLY_SPEAKER_PATTERN);
      if (headingMatch) {
        if (currentTurn) {
          turns.push(currentTurn);
        }
        currentTurn = {
          role: mapSpeakerLabelToRole(headingMatch[1]),
          lines: [],
        };
        continue;
      }
    }

    if (currentTurn) {
      currentTurn.lines.push(line);
    }
  }

  if (currentTurn) {
    turns.push(currentTurn);
  }

  const messages: DraftMessageInput[] = turns
    .map((turn) => ({
      role: turn.role,
      text: turn.lines.join('\n').trim(),
    }))
    .filter((turn) => turn.text.length > 0)
    .map((turn, index) => ({
      order: index,
      role: turn.role,
      text: turn.text,
    }));

  if (messages.length === 0) {
    throw new TranscriptImportError(
      'No speaker turns detected. Label each turn with prefixes like "You:" and "ChatGPT:" (or "Claude:", "Gemini:", "Assistant:").',
    );
  }

  const explicitTitle = normalizeConversationTitle(input.title ?? '');
  const title = explicitTitle.length > 0 ? explicitTitle : buildFallbackTitle(input.platform, messages);

  return {
    platform: input.platform,
    title,
    sourceUrl: validatedUrl,
    messages,
  };
}
