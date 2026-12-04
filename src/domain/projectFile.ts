import { sha256Hex } from './hash';
import { generateStableId, getUtcTimestamp } from './project';

export const PROJECT_FILE_SCHEMA_VERSION = 1;
export const PROJECT_FILE_MAX_NAME_LENGTH = 160;
export const PROJECT_FILE_MAX_CONTENT_LENGTH = 500_000;

export const PROJECT_FILE_SOURCES = [
  'chatgpt',
  'claude',
  'gemini',
  'upload',
  'other',
] as const;
export type ProjectFileSource = (typeof PROJECT_FILE_SOURCES)[number];

export const PROJECT_FILE_SOURCE_LABELS: Record<ProjectFileSource, string> = {
  chatgpt: 'ChatGPT',
  claude: 'Claude',
  gemini: 'Gemini',
  upload: 'Uploaded',
  other: 'Manual / Other',
};

export interface ProjectFile {
  id: string;
  projectId: string;
  name: string;
  mimeType: string;
  content: string;
  contentHash: string;
  sizeBytes: number;
  source: ProjectFileSource;
  sourceLabel?: string;
  conversationId?: string;
  createdAt: string;
  updatedAt: string;
  schemaVersion: number;
}

export interface SaveProjectFileInput {
  id?: string;
  projectId: string;
  name: string;
  mimeType?: string;
  content: string;
  source: ProjectFileSource;
  sourceLabel?: string;
  conversationId?: string;
  now?: string;
}

export interface DraftExtractedFile {
  name: string;
  content: string;
  mimeType: string;
  sourceLabel: string;
}

export class ProjectFileValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectFileValidationError';
  }
}

export function isValidProjectFileSource(value: unknown): value is ProjectFileSource {
  return (
    typeof value === 'string' &&
    (PROJECT_FILE_SOURCES as readonly string[]).includes(value)
  );
}

export function normalizeProjectFileName(rawName: string): string {
  const cleaned = rawName
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    ?.replace(/\s+/g, ' ')
    .trim() ?? '';
  return cleaned.slice(0, PROJECT_FILE_MAX_NAME_LENGTH);
}

export function normalizeProjectFileContent(rawContent: string): string {
  return rawContent.replace(/\r\n/g, '\n');
}

export function inferMimeTypeFromFileName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'text/markdown';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html';
  if (lower.endsWith('.css')) return 'text/css';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'text/javascript';
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'text/typescript';
  if (lower.endsWith('.py')) return 'text/x-python';
  if (lower.endsWith('.ino') || lower.endsWith('.cpp') || lower.endsWith('.c') || lower.endsWith('.h')) {
    return 'text/x-c';
  }
  return 'text/plain';
}

export function validateProjectFileInput(input: SaveProjectFileInput): {
  name: string;
  content: string;
  mimeType: string;
} {
  if (!input.projectId || !input.projectId.trim()) {
    throw new ProjectFileValidationError('Project ID is required for saving a file.');
  }
  const name = normalizeProjectFileName(input.name);
  if (!name) {
    throw new ProjectFileValidationError('File name is required.');
  }
  const content = normalizeProjectFileContent(input.content);
  if (!content.trim()) {
    throw new ProjectFileValidationError('File content cannot be empty.');
  }
  if (content.length > PROJECT_FILE_MAX_CONTENT_LENGTH) {
    throw new ProjectFileValidationError(
      `File "${name}" exceeds the ${PROJECT_FILE_MAX_CONTENT_LENGTH.toLocaleString()} character limit.`,
    );
  }
  const mimeType = (input.mimeType ?? '').trim() || inferMimeTypeFromFileName(name);
  return { name, content, mimeType };
}

export async function computeProjectFileHash(name: string, content: string): Promise<string> {
  return sha256Hex(`${name.toLowerCase()}\u0000${normalizeProjectFileContent(content)}`);
}

export async function buildProjectFileRecord(
  input: SaveProjectFileInput,
  existing?: ProjectFile | null,
): Promise<{ file: ProjectFile; outcome: 'created' | 'updated' | 'unchanged' }> {
  const { name, content, mimeType } = validateProjectFileInput(input);
  const contentHash = await computeProjectFileHash(name, content);
  const timestamp = getUtcTimestamp(input.now);
  const sizeBytes = new TextEncoder().encode(content).length;

  if (existing && existing.contentHash === contentHash) {
    return { file: existing, outcome: 'unchanged' };
  }

  if (existing) {
    return {
      file: {
        ...existing,
        name,
        mimeType,
        content,
        contentHash,
        sizeBytes,
        source: input.source,
        sourceLabel: input.sourceLabel?.trim() || existing.sourceLabel,
        conversationId: input.conversationId ?? existing.conversationId,
        updatedAt: timestamp,
      },
      outcome: 'updated',
    };
  }

  return {
    file: {
      id: input.id ?? generateStableId(),
      projectId: input.projectId,
      name,
      mimeType,
      content,
      contentHash,
      sizeBytes,
      source: input.source,
      sourceLabel: input.sourceLabel?.trim() || undefined,
      conversationId: input.conversationId,
      createdAt: timestamp,
      updatedAt: timestamp,
      schemaVersion: PROJECT_FILE_SCHEMA_VERSION,
    },
    outcome: 'created',
  };
}

const KNOWN_FILENAME_EXT_REGEX =
  /^([a-zA-Z0-9_.-]+\.(?:ino|cpp|hpp|c|h|py|ts|tsx|js|jsx|mjs|json|md|txt|csv|html|css|yaml|yml|toml|sql|sh))$/i;

/**
 * Deterministically extracts explicitly named code/text files embedded inside
 * captured AI messages (e.g., `// filename: NetPulse.ino`, `# file: app.py`, or
 * inline filename headings directly before a fenced code block).
 */
export function extractNamedFilesFromMessages(
  messages: readonly { role: string; text: string }[],
  sourceLabel: string,
): DraftExtractedFile[] {
  const byName = new Map<string, DraftExtractedFile>();
  const fenceRegex = /```(?:[a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;

  for (const msg of messages) {
    if (msg.role !== 'assistant' && msg.role !== 'user') continue;
    let match: RegExpExecArray | null;
    fenceRegex.lastIndex = 0;

    while ((match = fenceRegex.exec(msg.text)) !== null) {
      const body = (match[1] ?? '').trimEnd();
      if (body.trim().length < 24) continue;

      let detectedName = '';
      const firstLine = body.split('\n')[0]?.trim() ?? '';
      const commentNameMatch = firstLine.match(
        /^(?:\/\/|#|\/\*|<!--)\s*(?:file(?:name)?\s*[:=]\s*)?([a-zA-Z0-9_./-]+\.[a-zA-Z0-9]{1,8})/i,
      );
      if (commentNameMatch?.[1]) {
        const candidate = normalizeProjectFileName(commentNameMatch[1]);
        if (KNOWN_FILENAME_EXT_REGEX.test(candidate)) {
          detectedName = candidate;
        }
      }

      if (!detectedName) {
        const prefixSlice = msg.text.slice(Math.max(0, match.index - 160), match.index);
        const prefixLines = prefixSlice
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);
        const lastLine = prefixLines[prefixLines.length - 1] ?? '';
        const headingFileMatch = lastLine.match(
          /`?([a-zA-Z0-9_./-]+\.(?:ino|cpp|hpp|c|h|py|ts|tsx|js|jsx|mjs|json|md|txt|csv|html|css|yaml|yml|toml|sql|sh))`?/i,
        );
        if (headingFileMatch?.[1]) {
          const candidate = normalizeProjectFileName(headingFileMatch[1]);
          if (KNOWN_FILENAME_EXT_REGEX.test(candidate)) {
            detectedName = candidate;
          }
        }
      }

      if (detectedName) {
        byName.set(detectedName.toLowerCase(), {
          name: detectedName,
          content: body,
          mimeType: inferMimeTypeFromFileName(detectedName),
          sourceLabel,
        });
      }
    }
  }

  return Array.from(byName.values());
}
