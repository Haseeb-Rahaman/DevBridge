import {
  Conversation,
  Message,
  PlatformId,
  isValidPlatform,
  normalizeSourceUrl,
} from './conversation';
import { sha256Hex } from './hash';
import { generateStableId, getUtcTimestamp } from './project';

export const MARK_SCHEMA_VERSION = 1;
export const MARK_STATEMENT_MAX_LENGTH = 1000;
export const MARK_NOTE_MAX_LENGTH = 2000;

export const MARK_KINDS = ['decision_candidate', 'open_question'] as const;
export type MarkKind = (typeof MARK_KINDS)[number];

export const MARK_STATUSES = ['proposed', 'approved', 'rejected', 'superseded'] as const;
export type MarkStatus = (typeof MARK_STATUSES)[number];

export const MARK_ORIGINS = ['capture', 'agent_proposal', 'manual'] as const;
export type MarkOrigin = (typeof MARK_ORIGINS)[number];

export const MARK_KIND_LABELS: Record<MarkKind, string> = {
  decision_candidate: 'Decision candidate',
  open_question: 'Open question',
};

export interface Mark {
  id: string;
  projectId: string;
  conversationId: string;
  captureId: string;
  messageId: string;
  kind: MarkKind;
  status: MarkStatus;
  origin: MarkOrigin;
  proposedBy?: string;
  proposedSupersedesId?: string;
  platform: PlatformId;
  sourceUrl?: string;
  capturedAt: string;
  textSnapshot: string;
  contentHash: string;
  statement: string;
  userNote: string;
  approvedAt?: string;
  rejectedAt?: string;
  supersededBy?: string;
  supersededAt?: string;
  createdAt: string;
  updatedAt: string;
  schemaVersion: number;
}

export class MarkValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MarkValidationError';
  }
}

export class MarkNotFoundError extends Error {
  readonly markId: string;

  constructor(markId: string) {
    super(`Decision mark not found (id: ${markId}).`);
    this.name = 'MarkNotFoundError';
    this.markId = markId;
  }
}

export function isValidMarkKind(value: unknown): value is MarkKind {
  return typeof value === 'string' && (MARK_KINDS as readonly string[]).includes(value);
}

export function isValidMarkStatus(value: unknown): value is MarkStatus {
  return typeof value === 'string' && (MARK_STATUSES as readonly string[]).includes(value);
}

export function isValidMarkOrigin(value: unknown): value is MarkOrigin {
  return typeof value === 'string' && (MARK_ORIGINS as readonly string[]).includes(value);
}

export function normalizeMarkStatement(raw: string): string {
  return raw.replace(/\r\n/g, '\n').trim();
}

export function normalizeMarkNote(raw: string): string {
  return raw.replace(/\r\n/g, '\n').trim();
}

export function deriveDefaultStatementFromText(rawText: string): string {
  const collapsed = rawText.replace(/\r\n/g, '\n').trim();
  if (collapsed.length <= MARK_STATEMENT_MAX_LENGTH) {
    return collapsed;
  }
  return `${collapsed.slice(0, MARK_STATEMENT_MAX_LENGTH - 3).trimEnd()}...`;
}

export function validateMarkStatement(raw: string): string | null {
  const normalized = normalizeMarkStatement(raw);
  if (normalized.length === 0) {
    return 'Mark statement cannot be empty.';
  }
  if (normalized.length > MARK_STATEMENT_MAX_LENGTH) {
    return `Mark statement must be ${MARK_STATEMENT_MAX_LENGTH} characters or fewer.`;
  }
  return null;
}

export function validateMarkNote(raw: string): string | null {
  const normalized = normalizeMarkNote(raw);
  if (normalized.length > MARK_NOTE_MAX_LENGTH) {
    return `Note must be ${MARK_NOTE_MAX_LENGTH} characters or fewer.`;
  }
  return null;
}

export interface CreateMarkFromMessageInput {
  projectId: string;
  conversation: Pick<Conversation, 'id' | 'projectId' | 'platform' | 'sourceUrl'>;
  captureId: string;
  message: Pick<
    Message,
    'id' | 'projectId' | 'conversationId' | 'platform' | 'text' | 'contentHash' | 'capturedAt'
  >;
  kind: MarkKind;
  statement?: string;
  userNote?: string;
  origin?: MarkOrigin;
  id?: string;
  now?: string;
}

/**
 * Creates a new evidence-anchored Mark from an immutable captured message.
 * Per OD-05 Option (a), every mark starts in `proposed` status and never auto-approves.
 */
export function createMarkFromMessage(input: CreateMarkFromMessageInput): Mark {
  if (!isValidMarkKind(input.kind)) {
    throw new MarkValidationError(`Unsupported mark kind: "${String(input.kind)}".`);
  }

  const origin = input.origin ?? 'capture';
  if (!isValidMarkOrigin(origin)) {
    throw new MarkValidationError(`Unsupported mark origin: "${String(origin)}".`);
  }

  if (input.conversation.projectId !== input.projectId) {
    throw new MarkValidationError(
      'Strict project isolation: conversation does not belong to the target project.',
    );
  }
  if (
    input.message.projectId !== input.projectId ||
    input.message.conversationId !== input.conversation.id
  ) {
    throw new MarkValidationError(
      'Strict project isolation: message does not belong to the target project and conversation.',
    );
  }

  if (!input.captureId.trim()) {
    throw new MarkValidationError('Capture ID is required to anchor a mark.');
  }

  if (!isValidPlatform(input.message.platform)) {
    throw new MarkValidationError(`Invalid message platform: "${String(input.message.platform)}".`);
  }

  const textSnapshot = input.message.text.replace(/\r\n/g, '\n');
  if (!textSnapshot.trim()) {
    throw new MarkValidationError('Cannot create a mark from an empty message.');
  }

  const rawStatement =
    input.statement !== undefined
      ? input.statement
      : deriveDefaultStatementFromText(textSnapshot);
  const statementError = validateMarkStatement(rawStatement);
  if (statementError) {
    throw new MarkValidationError(statementError);
  }

  const rawNote = input.userNote ?? '';
  const noteError = validateMarkNote(rawNote);
  if (noteError) {
    throw new MarkValidationError(noteError);
  }

  const sourceUrl = input.conversation.sourceUrl
    ? normalizeSourceUrl(input.conversation.sourceUrl)
    : undefined;
  const timestamp = getUtcTimestamp(input.now);

  return {
    id: input.id ?? generateStableId(),
    projectId: input.projectId,
    conversationId: input.conversation.id,
    captureId: input.captureId,
    messageId: input.message.id,
    kind: input.kind,
    status: 'proposed',
    origin,
    platform: input.message.platform,
    sourceUrl,
    capturedAt: input.message.capturedAt,
    textSnapshot,
    contentHash: input.message.contentHash,
    statement: normalizeMarkStatement(rawStatement),
    userNote: normalizeMarkNote(rawNote),
    createdAt: timestamp,
    updatedAt: timestamp,
    schemaVersion: MARK_SCHEMA_VERSION,
  };
}

export interface MarkOverlayUpdate {
  statement?: string;
  userNote?: string;
  now?: string;
}

/**
 * Updates only user-authored overlay fields (statement / note) without altering
 * immutable source evidence (`textSnapshot`, `contentHash`, or attribution).
 */
export function updateMarkOverlayRecord(mark: Mark, update: MarkOverlayUpdate): Mark {
  const nextStatement =
    update.statement !== undefined ? normalizeMarkStatement(update.statement) : mark.statement;
  const statementError = validateMarkStatement(nextStatement);
  if (statementError) {
    throw new MarkValidationError(statementError);
  }

  const nextNote =
    update.userNote !== undefined ? normalizeMarkNote(update.userNote) : mark.userNote;
  const noteError = validateMarkNote(nextNote);
  if (noteError) {
    throw new MarkValidationError(noteError);
  }

  return {
    ...mark,
    statement: nextStatement,
    userNote: nextNote,
    updatedAt: getUtcTimestamp(update.now),
  };
}

/**
 * Explicitly transitions a decision_candidate to `approved` with UTC `approvedAt`.
 * Open questions cannot become approved decisions.
 */
export function approveMarkRecord(mark: Mark, opts: MarkOverlayUpdate = {}): Mark {
  if (mark.kind !== 'decision_candidate') {
    throw new MarkValidationError(
      'Open questions cannot be marked approved. Only decision candidates can be approved.',
    );
  }
  if (mark.status === 'superseded') {
    throw new MarkValidationError(
      'Superseded decisions cannot be re-approved. Approve the replacement decision instead.',
    );
  }

  const overlaid = updateMarkOverlayRecord(mark, opts);
  const timestamp = getUtcTimestamp(opts.now);
  return {
    ...overlaid,
    status: 'approved',
    approvedAt: timestamp,
    rejectedAt: undefined,
    updatedAt: timestamp,
  };
}

/**
 * Explicitly marks a proposed or approved mark as `rejected` without deleting provenance.
 */
export function rejectMarkRecord(
  mark: Mark,
  opts: { userNote?: string; now?: string } = {},
): Mark {
  if (mark.status === 'superseded') {
    throw new MarkValidationError('Superseded decisions cannot be rejected.');
  }

  const overlaid = updateMarkOverlayRecord(mark, {
    userNote: opts.userNote,
    now: opts.now,
  });
  const timestamp = getUtcTimestamp(opts.now);
  return {
    ...overlaid,
    status: 'rejected',
    rejectedAt: timestamp,
    approvedAt: undefined,
    updatedAt: timestamp,
  };
}

/**
 * Checks whether setting `targetId.supersededBy = replacementId` would introduce a cycle.
 */
export function wouldCreateSupersessionCycle(
  targetId: string,
  replacementId: string,
  projectMarks: readonly Pick<Mark, 'id' | 'supersededBy'>[],
): boolean {
  if (targetId === replacementId) {
    return true;
  }

  const byId = new Map(projectMarks.map((item) => [item.id, item]));
  const visited = new Set<string>([targetId]);
  let cursor: string | undefined = replacementId;

  while (cursor) {
    if (visited.has(cursor)) {
      return true;
    }
    visited.add(cursor);
    cursor = byId.get(cursor)?.supersededBy;
  }

  return false;
}

/**
 * Marks `targetMark` as superseded by `replacementMark` in the same project while
 * keeping historical provenance (`approvedAt`, `textSnapshot`, `contentHash`) intact.
 */
export function supersedeMarkRecord(
  targetMark: Mark,
  replacementMark: Mark,
  projectMarks: readonly Pick<Mark, 'id' | 'supersededBy'>[],
  opts: { userNote?: string; now?: string } = {},
): Mark {
  if (targetMark.projectId !== replacementMark.projectId) {
    throw new MarkValidationError(
      'Strict project isolation: cannot supersede a decision with a mark from another project.',
    );
  }
  if (targetMark.kind !== 'decision_candidate' || replacementMark.kind !== 'decision_candidate') {
    throw new MarkValidationError('Only decision candidates can participate in supersession.');
  }
  if (targetMark.status === 'superseded') {
    throw new MarkValidationError('This decision has already been superseded.');
  }
  if (replacementMark.status === 'superseded') {
    throw new MarkValidationError('Cannot supersede using a decision that is itself superseded.');
  }
  if (replacementMark.status === 'rejected') {
    throw new MarkValidationError('Cannot supersede using a rejected decision candidate.');
  }
  if (wouldCreateSupersessionCycle(targetMark.id, replacementMark.id, projectMarks)) {
    throw new MarkValidationError('Invalid supersession: circular or self-referential link.');
  }

  const overlaid = updateMarkOverlayRecord(targetMark, {
    userNote: opts.userNote,
    now: opts.now,
  });
  const timestamp = getUtcTimestamp(opts.now);

  return {
    ...overlaid,
    status: 'superseded',
    supersededBy: replacementMark.id,
    supersededAt: timestamp,
    updatedAt: timestamp,
  };
}

export interface CreateAgentProposalInput {
  id?: string;
  projectId: string;
  kind: MarkKind;
  statement: string;
  userNote?: string;
  proposedBy: string;
  proposedSupersedesId?: string;
  sourceLabel?: string;
  createdAt?: string;
}

/**
 * Creates a proposed-only Mark originating from an external IDE or coding agent.
 * Never enters `approved` automatically; always enters DevBridge review queue.
 */
export async function createAgentProposalMark(
  input: CreateAgentProposalInput,
): Promise<Mark> {
  if (!isValidMarkKind(input.kind)) {
    throw new MarkValidationError(`Unsupported mark kind: "${String(input.kind)}".`);
  }
  if (!input.projectId.trim()) {
    throw new MarkValidationError('Project ID is required for agent proposals.');
  }
  const proposedBy = input.proposedBy.trim();
  if (!proposedBy) {
    throw new MarkValidationError('Agent identity (proposedBy) is required.');
  }
  const statementError = validateMarkStatement(input.statement);
  if (statementError) {
    throw new MarkValidationError(statementError);
  }
  const rawNote = input.userNote ?? '';
  const noteError = validateMarkNote(rawNote);
  if (noteError) {
    throw new MarkValidationError(noteError);
  }

  const normalizedStatement = normalizeMarkStatement(input.statement);
  const textSnapshot = input.sourceLabel?.trim()
    ? `[Agent proposal from ${proposedBy} — ${input.sourceLabel.trim()}]\n${normalizedStatement}`
    : `[Agent proposal from ${proposedBy}]\n${normalizedStatement}`;
  const contentHash = await sha256Hex(`agent_proposal\u0000${proposedBy}\u0000${textSnapshot}`);
  const timestamp = getUtcTimestamp(input.createdAt);

  return {
    id: input.id ?? generateStableId(),
    projectId: input.projectId,
    conversationId: '',
    captureId: '',
    messageId: '',
    kind: input.kind,
    status: 'proposed',
    origin: 'agent_proposal',
    proposedBy,
    proposedSupersedesId: input.proposedSupersedesId?.trim() || undefined,
    platform: 'other',
    capturedAt: timestamp,
    textSnapshot,
    contentHash,
    statement: normalizedStatement,
    userNote: normalizeMarkNote(rawNote),
    createdAt: timestamp,
    updatedAt: timestamp,
    schemaVersion: MARK_SCHEMA_VERSION,
  };
}
