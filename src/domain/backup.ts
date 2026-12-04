import {
  CaptureSnapshot,
  Conversation,
  Message,
  isValidMessageRole,
  isValidPlatform,
  normalizeSourceUrl,
} from './conversation';
import {
  Mark,
  isValidMarkKind,
  isValidMarkOrigin,
  isValidMarkStatus,
  normalizeMarkNote,
  normalizeMarkStatement,
  validateMarkNote,
  validateMarkStatement,
  wouldCreateSupersessionCycle,
} from './mark';
import {
  PROJECT_PROGRESS_MAX_LENGTH,
  Project,
  ProjectValidationError,
  normalizeProjectBrief,
  normalizeProjectName,
  normalizeProjectStringList,
  validateProjectBrief,
  validateProjectName,
  validateProjectStringList,
} from './project';
import {
  ProjectFile,
  SAFE_BINARY_DATA_URL_REGEX,
  isValidProjectFileSource,
  normalizeProjectFileContent,
  normalizeProjectFileName,
} from './projectFile';

export const BACKUP_APP_ID = 'devbridge';
export const BACKUP_SCHEMA_VERSION = 1;

export type BackupConflictStrategy = 'skip' | 'merge' | 'overwrite';

export interface BackupDataSnapshot {
  projects: Project[];
  conversations: Conversation[];
  captures: CaptureSnapshot[];
  messages: Message[];
  marks?: Mark[];
  files?: ProjectFile[];
}

export interface DevBridgeBackup {
  app: typeof BACKUP_APP_ID;
  backupSchemaVersion: typeof BACKUP_SCHEMA_VERSION;
  exportedAt: string;
  dbVersion: number;
  data: BackupDataSnapshot;
}

export interface ProjectConflict {
  incoming: Project;
  existing: Project;
  reason: 'id' | 'name';
}

export interface BackupImportPreview {
  exportedAt: string;
  incomingCounts: {
    projects: number;
    conversations: number;
    captures: number;
    messages: number;
    marks: number;
    files?: number;
  };
  conflictingProjects: ProjectConflict[];
  conflictingConversationsCount: number;
  newProjectsCount: number;
  newConversationsCount: number;
  hasConflicts: boolean;
}

export interface RestoreSummary {
  strategy: BackupConflictStrategy;
  addedProjects: number;
  overwrittenProjects: number;
  skippedProjects: number;
  addedConversations: number;
  overwrittenConversations: number;
  skippedConversations: number;
  addedCaptures: number;
  addedMessages: number;
  addedMarks: number;
  addedFiles?: number;
}

export class BackupValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupValidationError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed);
}

function validateProjectRecord(raw: unknown, index: number): Project {
  if (!isRecord(raw)) {
    throw new BackupValidationError(`Project at index ${index} must be an object.`);
  }
  if (!isNonEmptyString(raw.id)) {
    throw new BackupValidationError(`Project at index ${index} is missing a valid id.`);
  }
  if (typeof raw.name !== 'string') {
    throw new BackupValidationError(`Project "${raw.id}" has an invalid name.`);
  }
  const nameError = validateProjectName(raw.name);
  if (nameError) {
    throw new BackupValidationError(`Project "${raw.id}": ${nameError}`);
  }
  if (typeof raw.brief !== 'string') {
    throw new BackupValidationError(`Project "${raw.id}" has an invalid brief.`);
  }
  const briefError = validateProjectBrief(raw.brief);
  if (briefError) {
    throw new BackupValidationError(`Project "${raw.id}": ${briefError}`);
  }
  if (!isValidIsoTimestamp(raw.createdAt) || !isValidIsoTimestamp(raw.updatedAt)) {
    throw new BackupValidationError(`Project "${raw.id}" has invalid timestamps.`);
  }
  if (typeof raw.schemaVersion !== 'number' || !Number.isInteger(raw.schemaVersion) || raw.schemaVersion < 1) {
    throw new BackupValidationError(`Project "${raw.id}" has an invalid schemaVersion.`);
  }

  let goals: string[] | undefined;
  let constraints: string[] | undefined;
  let relevantFiles: string[] | undefined;
  let progressSummary: string | undefined;

  try {
    if (raw.goals !== undefined) {
      if (!Array.isArray(raw.goals) || raw.goals.some((item) => typeof item !== 'string')) {
        throw new BackupValidationError(`Project "${raw.id}" has invalid goals.`);
      }
      validateProjectStringList(raw.goals, 'goals');
      const normalized = normalizeProjectStringList(raw.goals);
      goals = normalized.length > 0 ? normalized : undefined;
    }
    if (raw.constraints !== undefined) {
      if (!Array.isArray(raw.constraints) || raw.constraints.some((item) => typeof item !== 'string')) {
        throw new BackupValidationError(`Project "${raw.id}" has invalid constraints.`);
      }
      validateProjectStringList(raw.constraints, 'constraints');
      const normalized = normalizeProjectStringList(raw.constraints);
      constraints = normalized.length > 0 ? normalized : undefined;
    }
    if (raw.relevantFiles !== undefined) {
      if (!Array.isArray(raw.relevantFiles) || raw.relevantFiles.some((item) => typeof item !== 'string')) {
        throw new BackupValidationError(`Project "${raw.id}" has invalid relevantFiles.`);
      }
      validateProjectStringList(raw.relevantFiles, 'relevantFiles');
      const normalized = normalizeProjectStringList(raw.relevantFiles);
      relevantFiles = normalized.length > 0 ? normalized : undefined;
    }
  } catch (err) {
    if (err instanceof BackupValidationError) throw err;
    if (err instanceof ProjectValidationError) {
      throw new BackupValidationError(`Project "${raw.id}": ${err.message}`);
    }
    throw err;
  }

  if (raw.progressSummary !== undefined) {
    if (typeof raw.progressSummary !== 'string') {
      throw new BackupValidationError(`Project "${raw.id}" has an invalid progressSummary.`);
    }
    const normalizedProgress = normalizeProjectBrief(raw.progressSummary);
    if (normalizedProgress.length > PROJECT_PROGRESS_MAX_LENGTH) {
      throw new BackupValidationError(
        `Project "${raw.id}": Progress summary must be ${PROJECT_PROGRESS_MAX_LENGTH} characters or fewer.`,
      );
    }
    progressSummary = normalizedProgress.length > 0 ? normalizedProgress : undefined;
  }

  return {
    id: raw.id,
    name: normalizeProjectName(raw.name),
    brief: raw.brief.replace(/\r\n/g, '\n').trim(),
    goals,
    constraints,
    relevantFiles,
    progressSummary,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    schemaVersion: raw.schemaVersion,
  };
}

function validateConversationRecord(
  raw: unknown,
  index: number,
  projectIds: Set<string>,
): Conversation {
  if (!isRecord(raw)) {
    throw new BackupValidationError(`Conversation at index ${index} must be an object.`);
  }
  if (!isNonEmptyString(raw.id)) {
    throw new BackupValidationError(`Conversation at index ${index} is missing a valid id.`);
  }
  if (!isNonEmptyString(raw.projectId) || !projectIds.has(raw.projectId)) {
    throw new BackupValidationError(
      `Conversation "${raw.id}" references missing project "${String(raw.projectId)}".`,
    );
  }
  if (!isValidPlatform(raw.platform)) {
    throw new BackupValidationError(`Conversation "${raw.id}" has an invalid platform.`);
  }
  if (!isNonEmptyString(raw.title)) {
    throw new BackupValidationError(`Conversation "${raw.id}" is missing a title.`);
  }
  if (!isValidIsoTimestamp(raw.createdAt) || !isValidIsoTimestamp(raw.updatedAt)) {
    throw new BackupValidationError(`Conversation "${raw.id}" has invalid timestamps.`);
  }
  if (!isNonEmptyString(raw.latestCaptureId)) {
    throw new BackupValidationError(`Conversation "${raw.id}" is missing latestCaptureId.`);
  }
  if (typeof raw.messageCount !== 'number' || !Number.isInteger(raw.messageCount) || raw.messageCount < 0) {
    throw new BackupValidationError(`Conversation "${raw.id}" has an invalid messageCount.`);
  }
  if (!isNonEmptyString(raw.contentFingerprint)) {
    throw new BackupValidationError(`Conversation "${raw.id}" is missing contentFingerprint.`);
  }
  if (typeof raw.schemaVersion !== 'number' || !Number.isInteger(raw.schemaVersion) || raw.schemaVersion < 1) {
    throw new BackupValidationError(`Conversation "${raw.id}" has an invalid schemaVersion.`);
  }

  let sourceUrl: string | undefined;
  if (raw.sourceUrl !== undefined) {
    if (typeof raw.sourceUrl !== 'string') {
      throw new BackupValidationError(`Conversation "${raw.id}" has an invalid sourceUrl.`);
    }
    try {
      sourceUrl = normalizeSourceUrl(raw.sourceUrl);
    } catch {
      throw new BackupValidationError(`Conversation "${raw.id}" has an invalid sourceUrl.`);
    }
  }

  return {
    id: raw.id,
    projectId: raw.projectId,
    platform: raw.platform,
    title: raw.title,
    sourceUrl,
    externalId: typeof raw.externalId === 'string' && raw.externalId.trim() ? raw.externalId : undefined,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    latestCaptureId: raw.latestCaptureId,
    messageCount: raw.messageCount,
    contentFingerprint: raw.contentFingerprint,
    excludedFromContext: raw.excludedFromContext === true ? true : undefined,
    schemaVersion: raw.schemaVersion,
  };
}

function validateMessageRecord(
  raw: unknown,
  index: number,
  projectIds: Set<string>,
  conversationIds: Set<string>,
): Message {
  if (!isRecord(raw)) {
    throw new BackupValidationError(`Message at index ${index} must be an object.`);
  }
  if (!isNonEmptyString(raw.id)) {
    throw new BackupValidationError(`Message at index ${index} is missing a valid id.`);
  }
  if (!isNonEmptyString(raw.projectId) || !projectIds.has(raw.projectId)) {
    throw new BackupValidationError(`Message "${raw.id}" references missing project.`);
  }
  if (!isNonEmptyString(raw.conversationId) || !conversationIds.has(raw.conversationId)) {
    throw new BackupValidationError(`Message "${raw.id}" references missing conversation.`);
  }
  if (!isNonEmptyString(raw.firstCaptureId)) {
    throw new BackupValidationError(`Message "${raw.id}" is missing firstCaptureId.`);
  }
  if (!isValidPlatform(raw.platform)) {
    throw new BackupValidationError(`Message "${raw.id}" has an invalid platform.`);
  }
  if (typeof raw.order !== 'number' || !Number.isInteger(raw.order) || raw.order < 0) {
    throw new BackupValidationError(`Message "${raw.id}" has an invalid order.`);
  }
  if (!isValidMessageRole(raw.role)) {
    throw new BackupValidationError(`Message "${raw.id}" has an invalid role.`);
  }
  if (typeof raw.text !== 'string') {
    throw new BackupValidationError(`Message "${raw.id}" has invalid text.`);
  }
  if (!isNonEmptyString(raw.contentHash)) {
    throw new BackupValidationError(`Message "${raw.id}" is missing contentHash.`);
  }
  if (!isValidIsoTimestamp(raw.capturedAt)) {
    throw new BackupValidationError(`Message "${raw.id}" has an invalid capturedAt timestamp.`);
  }
  if (typeof raw.schemaVersion !== 'number' || !Number.isInteger(raw.schemaVersion) || raw.schemaVersion < 1) {
    throw new BackupValidationError(`Message "${raw.id}" has an invalid schemaVersion.`);
  }

  return {
    id: raw.id,
    projectId: raw.projectId,
    conversationId: raw.conversationId,
    firstCaptureId: raw.firstCaptureId,
    platform: raw.platform,
    order: raw.order,
    role: raw.role,
    text: raw.text,
    contentHash: raw.contentHash,
    capturedAt: raw.capturedAt,
    schemaVersion: raw.schemaVersion,
  };
}

function validateCaptureRecord(
  raw: unknown,
  index: number,
  projectIds: Set<string>,
  conversationIds: Set<string>,
  messageIds: Set<string>,
): CaptureSnapshot {
  if (!isRecord(raw)) {
    throw new BackupValidationError(`Capture at index ${index} must be an object.`);
  }
  if (!isNonEmptyString(raw.id)) {
    throw new BackupValidationError(`Capture at index ${index} is missing a valid id.`);
  }
  if (!isNonEmptyString(raw.projectId) || !projectIds.has(raw.projectId)) {
    throw new BackupValidationError(`Capture "${raw.id}" references missing project.`);
  }
  if (!isNonEmptyString(raw.conversationId) || !conversationIds.has(raw.conversationId)) {
    throw new BackupValidationError(`Capture "${raw.id}" references missing conversation.`);
  }
  if (!isValidPlatform(raw.platform)) {
    throw new BackupValidationError(`Capture "${raw.id}" has an invalid platform.`);
  }
  if (!isNonEmptyString(raw.title)) {
    throw new BackupValidationError(`Capture "${raw.id}" is missing a title.`);
  }
  if (!isValidIsoTimestamp(raw.capturedAt)) {
    throw new BackupValidationError(`Capture "${raw.id}" has an invalid capturedAt timestamp.`);
  }
  if (!isNonEmptyString(raw.fingerprint)) {
    throw new BackupValidationError(`Capture "${raw.id}" is missing fingerprint.`);
  }
  if (!Array.isArray(raw.messageIds) || !raw.messageIds.every((id) => typeof id === 'string' && messageIds.has(id))) {
    throw new BackupValidationError(`Capture "${raw.id}" references missing or invalid messageIds.`);
  }
  if (raw.status !== 'complete' && raw.status !== 'partial') {
    throw new BackupValidationError(`Capture "${raw.id}" has an invalid status.`);
  }
  if (
    raw.changeSummary !== 'initial' &&
    raw.changeSummary !== 'unchanged' &&
    raw.changeSummary !== 'appended' &&
    raw.changeSummary !== 'modified'
  ) {
    throw new BackupValidationError(`Capture "${raw.id}" has an invalid changeSummary.`);
  }
  if (
    typeof raw.addedMessageCount !== 'number' ||
    !Number.isInteger(raw.addedMessageCount) ||
    raw.addedMessageCount < 0 ||
    typeof raw.reusedMessageCount !== 'number' ||
    !Number.isInteger(raw.reusedMessageCount) ||
    raw.reusedMessageCount < 0
  ) {
    throw new BackupValidationError(`Capture "${raw.id}" has invalid message counts.`);
  }
  if (typeof raw.schemaVersion !== 'number' || !Number.isInteger(raw.schemaVersion) || raw.schemaVersion < 1) {
    throw new BackupValidationError(`Capture "${raw.id}" has an invalid schemaVersion.`);
  }

  let sourceUrl: string | undefined;
  if (raw.sourceUrl !== undefined) {
    if (typeof raw.sourceUrl !== 'string') {
      throw new BackupValidationError(`Capture "${raw.id}" has an invalid sourceUrl.`);
    }
    try {
      sourceUrl = normalizeSourceUrl(raw.sourceUrl);
    } catch {
      throw new BackupValidationError(`Capture "${raw.id}" has an invalid sourceUrl.`);
    }
  }

  return {
    id: raw.id,
    projectId: raw.projectId,
    conversationId: raw.conversationId,
    platform: raw.platform,
    title: raw.title,
    sourceUrl,
    externalId: typeof raw.externalId === 'string' && raw.externalId.trim() ? raw.externalId : undefined,
    capturedAt: raw.capturedAt,
    fingerprint: raw.fingerprint,
    messageIds: [...raw.messageIds],
    addedMessageCount: raw.addedMessageCount,
    reusedMessageCount: raw.reusedMessageCount,
    status: raw.status,
    changeSummary: raw.changeSummary,
    schemaVersion: raw.schemaVersion,
  };
}

function validateMarkRecord(
  raw: unknown,
  index: number,
  projectIds: Set<string>,
  conversationById: Map<string, Conversation>,
  captureById: Map<string, CaptureSnapshot>,
  messageIds: Set<string>,
): Mark {
  if (!isRecord(raw)) {
    throw new BackupValidationError(`Mark at index ${index} must be an object.`);
  }
  if (!isNonEmptyString(raw.id)) {
    throw new BackupValidationError(`Mark at index ${index} is missing a valid id.`);
  }
  if (!isNonEmptyString(raw.projectId) || !projectIds.has(raw.projectId)) {
    throw new BackupValidationError(`Mark "${raw.id}" references missing projectId.`);
  }
  const origin = raw.origin ?? 'capture';
  if (!isValidMarkOrigin(origin)) {
    throw new BackupValidationError(`Mark "${raw.id}" has an invalid origin.`);
  }

  const requiresCaptureAnchor = origin === 'capture';
  const conversationId = typeof raw.conversationId === 'string' ? raw.conversationId : '';
  const captureId = typeof raw.captureId === 'string' ? raw.captureId : '';
  const messageId = typeof raw.messageId === 'string' ? raw.messageId : '';

  if (requiresCaptureAnchor || conversationId !== '' || captureId !== '' || messageId !== '') {
    const conversation = conversationById.get(conversationId);
    if (!conversation || conversation.projectId !== raw.projectId) {
      throw new BackupValidationError(
        `Mark "${raw.id}" references missing or cross-project conversationId.`,
      );
    }
    const capture = captureById.get(captureId);
    if (!capture || capture.conversationId !== conversation.id || capture.projectId !== raw.projectId) {
      throw new BackupValidationError(
        `Mark "${raw.id}" references missing or mismatched captureId.`,
      );
    }
    if (!messageIds.has(messageId) || !capture.messageIds.includes(messageId)) {
      throw new BackupValidationError(`Mark "${raw.id}" references missing messageId.`);
    }
  }
  if (!isValidMarkKind(raw.kind)) {
    throw new BackupValidationError(`Mark "${raw.id}" has an invalid kind.`);
  }
  if (!isValidMarkStatus(raw.status)) {
    throw new BackupValidationError(`Mark "${raw.id}" has an invalid status.`);
  }
  if (raw.kind === 'open_question' && raw.status === 'approved') {
    throw new BackupValidationError(`Open question mark "${raw.id}" cannot have status "approved".`);
  }
  if (!isValidPlatform(raw.platform)) {
    throw new BackupValidationError(`Mark "${raw.id}" has an invalid platform.`);
  }
  if (!isValidIsoTimestamp(raw.capturedAt) || !isValidIsoTimestamp(raw.createdAt) || !isValidIsoTimestamp(raw.updatedAt)) {
    throw new BackupValidationError(`Mark "${raw.id}" has invalid timestamps.`);
  }
  if (typeof raw.textSnapshot !== 'string' || !raw.textSnapshot.trim()) {
    throw new BackupValidationError(`Mark "${raw.id}" has an invalid textSnapshot.`);
  }
  if (!isNonEmptyString(raw.contentHash)) {
    throw new BackupValidationError(`Mark "${raw.id}" is missing contentHash.`);
  }
  if (typeof raw.statement !== 'string') {
    throw new BackupValidationError(`Mark "${raw.id}" has an invalid statement.`);
  }
  const statementError = validateMarkStatement(raw.statement);
  if (statementError) {
    throw new BackupValidationError(`Mark "${raw.id}": ${statementError}`);
  }
  const rawNote = raw.userNote === undefined ? '' : raw.userNote;
  if (typeof rawNote !== 'string') {
    throw new BackupValidationError(`Mark "${raw.id}" has an invalid userNote.`);
  }
  const noteError = validateMarkNote(rawNote);
  if (noteError) {
    throw new BackupValidationError(`Mark "${raw.id}": ${noteError}`);
  }
  if (typeof raw.schemaVersion !== 'number' || !Number.isInteger(raw.schemaVersion) || raw.schemaVersion < 1) {
    throw new BackupValidationError(`Mark "${raw.id}" has an invalid schemaVersion.`);
  }

  let sourceUrl: string | undefined;
  if (raw.sourceUrl !== undefined) {
    if (typeof raw.sourceUrl !== 'string') {
      throw new BackupValidationError(`Mark "${raw.id}" has an invalid sourceUrl.`);
    }
    try {
      sourceUrl = normalizeSourceUrl(raw.sourceUrl);
    } catch {
      throw new BackupValidationError(`Mark "${raw.id}" has an invalid sourceUrl.`);
    }
  }

  let approvedAt: string | undefined;
  if (raw.approvedAt !== undefined) {
    if (!isValidIsoTimestamp(raw.approvedAt)) {
      throw new BackupValidationError(`Mark "${raw.id}" has an invalid approvedAt timestamp.`);
    }
    approvedAt = raw.approvedAt;
  }
  if (raw.status === 'approved' && !approvedAt) {
    throw new BackupValidationError(`Approved mark "${raw.id}" must include approvedAt.`);
  }

  let rejectedAt: string | undefined;
  if (raw.rejectedAt !== undefined) {
    if (!isValidIsoTimestamp(raw.rejectedAt)) {
      throw new BackupValidationError(`Mark "${raw.id}" has an invalid rejectedAt timestamp.`);
    }
    rejectedAt = raw.rejectedAt;
  }

  let supersededAt: string | undefined;
  if (raw.supersededAt !== undefined) {
    if (!isValidIsoTimestamp(raw.supersededAt)) {
      throw new BackupValidationError(`Mark "${raw.id}" has an invalid supersededAt timestamp.`);
    }
    supersededAt = raw.supersededAt;
  }

  let supersededBy: string | undefined;
  if (raw.supersededBy !== undefined) {
    if (!isNonEmptyString(raw.supersededBy)) {
      throw new BackupValidationError(`Mark "${raw.id}" has an invalid supersededBy reference.`);
    }
    supersededBy = raw.supersededBy;
  }
  if (raw.status === 'superseded' && !supersededBy) {
    throw new BackupValidationError(`Superseded mark "${raw.id}" must include supersededBy.`);
  }

  return {
    id: raw.id,
    projectId: raw.projectId,
    conversationId,
    captureId,
    messageId,
    kind: raw.kind,
    status: raw.status,
    origin,
    proposedBy:
      typeof raw.proposedBy === 'string' && raw.proposedBy.trim()
        ? raw.proposedBy.trim()
        : undefined,
    proposedSupersedesId:
      typeof raw.proposedSupersedesId === 'string' && raw.proposedSupersedesId.trim()
        ? raw.proposedSupersedesId.trim()
        : undefined,
    platform: raw.platform,
    sourceUrl,
    capturedAt: raw.capturedAt,
    textSnapshot: raw.textSnapshot.replace(/\r\n/g, '\n'),
    contentHash: raw.contentHash,
    statement: normalizeMarkStatement(raw.statement),
    userNote: normalizeMarkNote(rawNote),
    approvedAt,
    rejectedAt,
    supersededBy,
    supersededAt,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    schemaVersion: raw.schemaVersion,
  };
}

function validateProjectFileRecord(
  raw: unknown,
  index: number,
  projectIds: Set<string>,
): ProjectFile {
  if (!isRecord(raw)) {
    throw new BackupValidationError(`File at index ${index} must be an object.`);
  }
  if (!isNonEmptyString(raw.id)) {
    throw new BackupValidationError(`File at index ${index} is missing a valid id.`);
  }
  if (!isNonEmptyString(raw.projectId) || !projectIds.has(raw.projectId)) {
    throw new BackupValidationError(`File "${raw.id}" references missing projectId.`);
  }
  if (!isNonEmptyString(raw.name) || typeof raw.content !== 'string') {
    throw new BackupValidationError(`File "${raw.id}" has invalid name or content.`);
  }
  if (!isValidProjectFileSource(raw.source)) {
    throw new BackupValidationError(`File "${raw.id}" has invalid source.`);
  }
  if (!isNonEmptyString(raw.contentHash)) {
    throw new BackupValidationError(`File "${raw.id}" is missing a valid contentHash.`);
  }
  if (!isValidIsoTimestamp(raw.createdAt) || !isValidIsoTimestamp(raw.updatedAt)) {
    throw new BackupValidationError(`File "${raw.id}" has invalid timestamps.`);
  }
  if (typeof raw.schemaVersion !== 'number' || !Number.isInteger(raw.schemaVersion) || raw.schemaVersion < 1) {
    throw new BackupValidationError(`File "${raw.id}" has an invalid schemaVersion.`);
  }
  const normalizedContent = normalizeProjectFileContent(raw.content);
  const encoding = raw.encoding === 'data_url' ? 'data_url' : 'utf8';
  let dataUrl: string | undefined;
  if (encoding === 'data_url') {
    if (typeof raw.dataUrl !== 'string' || !SAFE_BINARY_DATA_URL_REGEX.test(raw.dataUrl)) {
      throw new BackupValidationError(`File "${raw.id}" has an invalid or unsafe binary dataUrl.`);
    }
    dataUrl = raw.dataUrl;
  }
  const sizeBytes =
    typeof raw.sizeBytes === 'number' && Number.isFinite(raw.sizeBytes) && raw.sizeBytes >= 0
      ? raw.sizeBytes
      : new TextEncoder().encode(normalizedContent).length;
  return {
    id: raw.id,
    projectId: raw.projectId,
    name: normalizeProjectFileName(raw.name),
    mimeType:
      typeof raw.mimeType === 'string' && raw.mimeType.trim()
        ? raw.mimeType.trim()
        : 'text/plain',
    encoding,
    dataUrl,
    content: normalizedContent,
    contentHash: raw.contentHash,
    sizeBytes,
    source: raw.source,
    sourceLabel:
      typeof raw.sourceLabel === 'string' && raw.sourceLabel.trim()
        ? raw.sourceLabel.trim()
        : undefined,
    conversationId:
      typeof raw.conversationId === 'string' && raw.conversationId.trim()
        ? raw.conversationId.trim()
        : undefined,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    schemaVersion: raw.schemaVersion,
  };
}

export function createBackupPayload(
  snapshot: BackupDataSnapshot,
  dbVersion: number,
  exportedAt: string = new Date().toISOString(),
): DevBridgeBackup {
  return {
    app: BACKUP_APP_ID,
    backupSchemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt,
    dbVersion,
    data: {
      projects: [...snapshot.projects],
      conversations: [...snapshot.conversations],
      captures: [...snapshot.captures],
      messages: [...snapshot.messages],
      marks: [...(snapshot.marks ?? [])],
      files: [...(snapshot.files ?? [])],
    },
  };
}

export function parseAndValidateBackup(rawJson: string): DevBridgeBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new BackupValidationError('Invalid JSON file. Could not parse backup.');
  }

  if (!isRecord(parsed)) {
    throw new BackupValidationError('Backup root must be a JSON object.');
  }
  if (parsed.app !== BACKUP_APP_ID) {
    throw new BackupValidationError('Unsupported backup file: missing DevBridge identifier.');
  }
  if (parsed.backupSchemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new BackupValidationError(
      `Unsupported backup schema version: ${String(parsed.backupSchemaVersion)}.`,
    );
  }
  if (!isValidIsoTimestamp(parsed.exportedAt)) {
    throw new BackupValidationError('Backup is missing a valid exportedAt timestamp.');
  }
  if (typeof parsed.dbVersion !== 'number' || !Number.isInteger(parsed.dbVersion) || parsed.dbVersion < 1) {
    throw new BackupValidationError('Backup is missing a valid dbVersion.');
  }
  if (!isRecord(parsed.data)) {
    throw new BackupValidationError('Backup is missing the data object.');
  }

  const {
    projects: rawProjects,
    conversations: rawConversations,
    captures: rawCaptures,
    messages: rawMessages,
    marks: rawMarks,
    files: rawFiles,
  } = parsed.data;

  if (
    !Array.isArray(rawProjects) ||
    !Array.isArray(rawConversations) ||
    !Array.isArray(rawCaptures) ||
    !Array.isArray(rawMessages) ||
    (rawMarks !== undefined && !Array.isArray(rawMarks)) ||
    (rawFiles !== undefined && !Array.isArray(rawFiles))
  ) {
    throw new BackupValidationError(
      'Backup data must contain projects, conversations, captures, and messages arrays (and marks/files arrays if present).',
    );
  }

  const projects: Project[] = [];
  const projectIds = new Set<string>();
  const projectNames = new Set<string>();

  for (let i = 0; i < rawProjects.length; i += 1) {
    const project = validateProjectRecord(rawProjects[i], i);
    if (projectIds.has(project.id)) {
      throw new BackupValidationError(`Duplicate project id "${project.id}" in backup.`);
    }
    const lowerName = project.name.toLowerCase();
    if (projectNames.has(lowerName)) {
      throw new BackupValidationError(`Duplicate project name "${project.name}" in backup.`);
    }
    projectIds.add(project.id);
    projectNames.add(lowerName);
    projects.push(project);
  }

  const conversations: Conversation[] = [];
  const conversationIds = new Set<string>();
  for (let i = 0; i < rawConversations.length; i += 1) {
    const conversation = validateConversationRecord(rawConversations[i], i, projectIds);
    if (conversationIds.has(conversation.id)) {
      throw new BackupValidationError(`Duplicate conversation id "${conversation.id}" in backup.`);
    }
    conversationIds.add(conversation.id);
    conversations.push(conversation);
  }

  const messages: Message[] = [];
  const messageIds = new Set<string>();
  for (let i = 0; i < rawMessages.length; i += 1) {
    const message = validateMessageRecord(rawMessages[i], i, projectIds, conversationIds);
    if (messageIds.has(message.id)) {
      throw new BackupValidationError(`Duplicate message id "${message.id}" in backup.`);
    }
    messageIds.add(message.id);
    messages.push(message);
  }

  const captures: CaptureSnapshot[] = [];
  const captureIds = new Set<string>();
  for (let i = 0; i < rawCaptures.length; i += 1) {
    const capture = validateCaptureRecord(rawCaptures[i], i, projectIds, conversationIds, messageIds);
    if (captureIds.has(capture.id)) {
      throw new BackupValidationError(`Duplicate capture id "${capture.id}" in backup.`);
    }
    captureIds.add(capture.id);
    captures.push(capture);
  }

  for (const conversation of conversations) {
    if (!captureIds.has(conversation.latestCaptureId)) {
      throw new BackupValidationError(
        `Conversation "${conversation.id}" references missing latestCaptureId "${conversation.latestCaptureId}".`,
      );
    }
  }

  const conversationById = new Map(conversations.map((conv) => [conv.id, conv]));
  const captureById = new Map(captures.map((cap) => [cap.id, cap]));

  const marks: Mark[] = [];
  const markIds = new Set<string>();
  const marksArray = rawMarks ?? [];
  for (let i = 0; i < marksArray.length; i += 1) {
    const mark = validateMarkRecord(
      marksArray[i],
      i,
      projectIds,
      conversationById,
      captureById,
      messageIds,
    );
    if (markIds.has(mark.id)) {
      throw new BackupValidationError(`Duplicate mark id "${mark.id}" in backup.`);
    }
    markIds.add(mark.id);
    marks.push(mark);
  }

  const markById = new Map(marks.map((m) => [m.id, m]));
  for (const mark of marks) {
    if (mark.supersededBy) {
      const replacement = markById.get(mark.supersededBy);
      if (!replacement || replacement.projectId !== mark.projectId) {
        throw new BackupValidationError(
          `Mark "${mark.id}" references missing or cross-project supersededBy "${mark.supersededBy}".`,
        );
      }
      const sameProjectMarks = marks.filter((m) => m.projectId === mark.projectId);
      if (wouldCreateSupersessionCycle(mark.id, replacement.id, sameProjectMarks.filter((m) => m.id !== mark.id))) {
        throw new BackupValidationError(`Mark "${mark.id}" has a circular supersession reference.`);
      }
    }
  }

  const files: ProjectFile[] = [];
  const fileIds = new Set<string>();
  const filesArray = rawFiles ?? [];
  for (let i = 0; i < filesArray.length; i += 1) {
    const file = validateProjectFileRecord(filesArray[i], i, projectIds);
    if (fileIds.has(file.id)) {
      throw new BackupValidationError(`Duplicate file id "${file.id}" in backup.`);
    }
    fileIds.add(file.id);
    files.push(file);
  }

  return {
    app: BACKUP_APP_ID,
    backupSchemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: parsed.exportedAt,
    dbVersion: parsed.dbVersion,
    data: {
      projects,
      conversations,
      captures,
      messages,
      marks,
      files,
    },
  };
}

function findMatchingProject(
  incoming: Project,
  existingById: Map<string, Project>,
  existingByLowerName: Map<string, Project>,
): ProjectConflict | null {
  const byId = existingById.get(incoming.id);
  if (byId) {
    return { incoming, existing: byId, reason: 'id' };
  }
  const byName = existingByLowerName.get(normalizeProjectName(incoming.name).toLowerCase());
  if (byName) {
    return { incoming, existing: byName, reason: 'name' };
  }
  return null;
}

export function previewBackupImport(
  backup: DevBridgeBackup,
  existing: BackupDataSnapshot,
): BackupImportPreview {
  const existingProjectsById = new Map(existing.projects.map((p) => [p.id, p]));
  const existingProjectsByName = new Map(
    existing.projects.map((p) => [normalizeProjectName(p.name).toLowerCase(), p]),
  );
  const existingConversationsById = new Map(existing.conversations.map((c) => [c.id, c]));

  const conflictingProjects: ProjectConflict[] = [];
  for (const project of backup.data.projects) {
    const conflict = findMatchingProject(project, existingProjectsById, existingProjectsByName);
    if (conflict) {
      conflictingProjects.push(conflict);
    }
  }

  const conflictingConversationsCount = backup.data.conversations.filter((conv) =>
    existingConversationsById.has(conv.id),
  ).length;

  return {
    exportedAt: backup.exportedAt,
    incomingCounts: {
      projects: backup.data.projects.length,
      conversations: backup.data.conversations.length,
      captures: backup.data.captures.length,
      messages: backup.data.messages.length,
      marks: backup.data.marks?.length ?? 0,
      files: backup.data.files?.length ?? 0,
    },
    conflictingProjects,
    conflictingConversationsCount,
    newProjectsCount: backup.data.projects.length - conflictingProjects.length,
    newConversationsCount: backup.data.conversations.length - conflictingConversationsCount,
    hasConflicts: conflictingProjects.length > 0 || conflictingConversationsCount > 0,
  };
}

export function planBackupRestore(
  backup: DevBridgeBackup,
  existing: BackupDataSnapshot,
  strategy: BackupConflictStrategy,
): { nextSnapshot: BackupDataSnapshot; summary: RestoreSummary } {
  const projectMap = new Map(existing.projects.map((p) => [p.id, p]));
  const existingByName = new Map(
    existing.projects.map((p) => [normalizeProjectName(p.name).toLowerCase(), p]),
  );
  const conversationMap = new Map(existing.conversations.map((c) => [c.id, c]));
  const captureMap = new Map(existing.captures.map((c) => [c.id, c]));
  const messageMap = new Map(existing.messages.map((m) => [m.id, m]));
  const markMap = new Map((existing.marks ?? []).map((m) => [m.id, m]));
  const fileMap = new Map((existing.files ?? []).map((f) => [f.id, f]));

  const summary: RestoreSummary = {
    strategy,
    addedProjects: 0,
    overwrittenProjects: 0,
    skippedProjects: 0,
    addedConversations: 0,
    overwrittenConversations: 0,
    skippedConversations: 0,
    addedCaptures: 0,
    addedMessages: 0,
    addedMarks: 0,
    addedFiles: 0,
  };

  // Map incoming projectId -> target projectId (differs on name-conflict merge).
  const targetProjectIdByIncoming = new Map<string, string>();
  const acceptedIncomingProjectIds = new Set<string>();

  for (const incomingProject of backup.data.projects) {
    const conflict = findMatchingProject(incomingProject, projectMap, existingByName);

    if (!conflict) {
      projectMap.set(incomingProject.id, incomingProject);
      existingByName.set(incomingProject.name.toLowerCase(), incomingProject);
      targetProjectIdByIncoming.set(incomingProject.id, incomingProject.id);
      acceptedIncomingProjectIds.add(incomingProject.id);
      summary.addedProjects += 1;
      continue;
    }

    if (strategy === 'skip') {
      summary.skippedProjects += 1;
      continue;
    }

    if (strategy === 'merge') {
      // Keep existing project metadata; map incoming conversations into the existing project.
      targetProjectIdByIncoming.set(incomingProject.id, conflict.existing.id);
      acceptedIncomingProjectIds.add(incomingProject.id);
      summary.skippedProjects += 1;
      continue;
    }

    // Overwrite strategy: remove any existing project matching by id OR normalized name
    // so the unique-name invariant always holds after restore.
    const conflictingProjectIds = new Set<string>([conflict.existing.id]);
    const nameMatch = existingByName.get(normalizeProjectName(incomingProject.name).toLowerCase());
    if (nameMatch) {
      conflictingProjectIds.add(nameMatch.id);
    }

    for (const oldProjectId of conflictingProjectIds) {
      const oldProj = projectMap.get(oldProjectId);
      if (oldProj) {
        projectMap.delete(oldProjectId);
        existingByName.delete(normalizeProjectName(oldProj.name).toLowerCase());
      }
      for (const [cid, conv] of conversationMap.entries()) {
        if (conv.projectId === oldProjectId) {
          conversationMap.delete(cid);
        }
      }
      for (const [capId, cap] of captureMap.entries()) {
        if (cap.projectId === oldProjectId) {
          captureMap.delete(capId);
        }
      }
      for (const [mid, msg] of messageMap.entries()) {
        if (msg.projectId === oldProjectId) {
          messageMap.delete(mid);
        }
      }
      for (const [markId, mark] of markMap.entries()) {
        if (mark.projectId === oldProjectId) {
          markMap.delete(markId);
        }
      }
      for (const [fileId, file] of fileMap.entries()) {
        if (file.projectId === oldProjectId) {
          fileMap.delete(fileId);
        }
      }
    }

    projectMap.set(incomingProject.id, incomingProject);
    existingByName.set(incomingProject.name.toLowerCase(), incomingProject);
    targetProjectIdByIncoming.set(incomingProject.id, incomingProject.id);
    acceptedIncomingProjectIds.add(incomingProject.id);
    summary.overwrittenProjects += 1;
  }

  const acceptedIncomingConversationIds = new Set<string>();

  for (const incomingConv of backup.data.conversations) {
    if (!acceptedIncomingProjectIds.has(incomingConv.projectId)) {
      summary.skippedConversations += 1;
      continue;
    }

    const mappedProjectId = targetProjectIdByIncoming.get(incomingConv.projectId) ?? incomingConv.projectId;
    const existingConv = conversationMap.get(incomingConv.id);

    if (!existingConv) {
      conversationMap.set(incomingConv.id, {
        ...incomingConv,
        projectId: mappedProjectId,
      });
      acceptedIncomingConversationIds.add(incomingConv.id);
      summary.addedConversations += 1;
      continue;
    }

    if (strategy === 'skip' || strategy === 'merge') {
      summary.skippedConversations += 1;
      continue;
    }

    // Overwrite existing conversation and its captures/messages.
    for (const [capId, cap] of captureMap.entries()) {
      if (cap.conversationId === existingConv.id) {
        captureMap.delete(capId);
      }
    }
    for (const [mid, msg] of messageMap.entries()) {
      if (msg.conversationId === existingConv.id) {
        messageMap.delete(mid);
      }
    }
    for (const [markId, mark] of markMap.entries()) {
      if (mark.conversationId === existingConv.id) {
        markMap.delete(markId);
      }
    }

    conversationMap.set(incomingConv.id, {
      ...incomingConv,
      projectId: mappedProjectId,
    });
    acceptedIncomingConversationIds.add(incomingConv.id);
    summary.overwrittenConversations += 1;
  }

  for (const incomingCapture of backup.data.captures) {
    if (!acceptedIncomingConversationIds.has(incomingCapture.conversationId)) {
      continue;
    }
    if (!captureMap.has(incomingCapture.id)) {
      const mappedProjectId =
        targetProjectIdByIncoming.get(incomingCapture.projectId) ?? incomingCapture.projectId;
      captureMap.set(incomingCapture.id, {
        ...incomingCapture,
        projectId: mappedProjectId,
      });
      summary.addedCaptures += 1;
    }
  }

  for (const incomingMsg of backup.data.messages) {
    if (!acceptedIncomingConversationIds.has(incomingMsg.conversationId)) {
      continue;
    }
    if (!messageMap.has(incomingMsg.id)) {
      const mappedProjectId =
        targetProjectIdByIncoming.get(incomingMsg.projectId) ?? incomingMsg.projectId;
      messageMap.set(incomingMsg.id, {
        ...incomingMsg,
        projectId: mappedProjectId,
      });
      summary.addedMessages += 1;
    }
  }

  for (const incomingMark of backup.data.marks ?? []) {
    const allowed =
      incomingMark.conversationId !== ''
        ? acceptedIncomingConversationIds.has(incomingMark.conversationId)
        : acceptedIncomingProjectIds.has(incomingMark.projectId);
    if (!allowed) {
      continue;
    }
    if (!markMap.has(incomingMark.id)) {
      const mappedProjectId =
        targetProjectIdByIncoming.get(incomingMark.projectId) ?? incomingMark.projectId;
      markMap.set(incomingMark.id, {
        ...incomingMark,
        projectId: mappedProjectId,
      });
      summary.addedMarks += 1;
    }
  }

  // Ensure no surviving superseded mark points to a replacement removed by an overwrite.
  for (const [markId, mark] of markMap.entries()) {
    if (mark.supersededBy && !markMap.has(mark.supersededBy)) {
      markMap.set(markId, {
        ...mark,
        status: mark.approvedAt ? 'approved' : 'proposed',
        supersededBy: undefined,
        supersededAt: undefined,
      });
    }
  }

  for (const incomingFile of backup.data.files ?? []) {
    if (!acceptedIncomingProjectIds.has(incomingFile.projectId)) {
      continue;
    }
    if (!fileMap.has(incomingFile.id)) {
      const mappedProjectId =
        targetProjectIdByIncoming.get(incomingFile.projectId) ?? incomingFile.projectId;
      fileMap.set(incomingFile.id, {
        ...incomingFile,
        projectId: mappedProjectId,
      });
      summary.addedFiles = (summary.addedFiles ?? 0) + 1;
    }
  }

  return {
    nextSnapshot: {
      projects: Array.from(projectMap.values()),
      conversations: Array.from(conversationMap.values()),
      captures: Array.from(captureMap.values()),
      messages: Array.from(messageMap.values()),
      marks: Array.from(markMap.values()),
      files: Array.from(fileMap.values()),
    },
    summary,
  };
}
