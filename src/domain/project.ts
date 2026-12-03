export const PROJECT_SCHEMA_VERSION = 1;
export const PROJECT_NAME_MAX_LENGTH = 80;
export const PROJECT_BRIEF_MAX_LENGTH = 2000;
export const PROJECT_LIST_ITEM_MAX_LENGTH = 300;
export const PROJECT_LIST_MAX_ITEMS = 50;
export const PROJECT_PROGRESS_MAX_LENGTH = 2000;

export interface Project {
  id: string;
  name: string;
  brief: string;
  goals?: string[];
  constraints?: string[];
  relevantFiles?: string[];
  progressSummary?: string;
  createdAt: string;
  updatedAt: string;
  schemaVersion: number;
}

export type ProjectField = 'name' | 'brief' | 'goals' | 'constraints' | 'relevantFiles' | 'progressSummary';

export class ProjectValidationError extends Error {
  readonly field: ProjectField;

  constructor(field: ProjectField, message: string) {
    super(message);
    this.name = 'ProjectValidationError';
    this.field = field;
  }
}

export class ProjectNotFoundError extends Error {
  readonly projectId: string;

  constructor(projectId: string) {
    super(`Project not found (id: ${projectId}).`);
    this.name = 'ProjectNotFoundError';
    this.projectId = projectId;
  }
}

export function normalizeProjectName(rawName: string): string {
  return rawName.trim().replace(/\s+/g, ' ');
}

export function normalizeProjectBrief(rawBrief: string): string {
  return rawBrief.replace(/\r\n/g, '\n').trim();
}

export function validateProjectName(
  rawName: string,
  existingProjects: readonly Pick<Project, 'id' | 'name'>[] = [],
  excludeProjectId?: string,
): string | null {
  const normalized = normalizeProjectName(rawName);
  if (normalized.length === 0) {
    return 'Project name is required.';
  }
  if (normalized.length > PROJECT_NAME_MAX_LENGTH) {
    return `Project name must be ${PROJECT_NAME_MAX_LENGTH} characters or fewer.`;
  }

  const lowerTarget = normalized.toLowerCase();
  const duplicate = existingProjects.find(
    (project) =>
      project.id !== excludeProjectId &&
      normalizeProjectName(project.name).toLowerCase() === lowerTarget,
  );
  if (duplicate) {
    return 'A project with this name already exists.';
  }

  return null;
}

export function validateProjectBrief(rawBrief: string): string | null {
  const normalized = normalizeProjectBrief(rawBrief);
  if (normalized.length > PROJECT_BRIEF_MAX_LENGTH) {
    return `Project brief must be ${PROJECT_BRIEF_MAX_LENGTH} characters or fewer.`;
  }
  return null;
}

export function generateStableId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const randomPart = Math.random().toString(36).slice(2, 10);
  return `proj_${Date.now().toString(36)}_${randomPart}`;
}

export function getUtcTimestamp(now?: string): string {
  return now ?? new Date().toISOString();
}

export interface CreateProjectInput {
  name: string;
  brief?: string;
  id?: string;
  now?: string;
}

export function createProjectRecord(
  input: CreateProjectInput,
  existingProjects: readonly Pick<Project, 'id' | 'name'>[] = [],
): Project {
  const nameError = validateProjectName(input.name, existingProjects);
  if (nameError) {
    throw new ProjectValidationError('name', nameError);
  }

  const rawBrief = input.brief ?? '';
  const briefError = validateProjectBrief(rawBrief);
  if (briefError) {
    throw new ProjectValidationError('brief', briefError);
  }

  const timestamp = getUtcTimestamp(input.now);
  return {
    id: input.id ?? generateStableId(),
    name: normalizeProjectName(input.name),
    brief: normalizeProjectBrief(rawBrief),
    createdAt: timestamp,
    updatedAt: timestamp,
    schemaVersion: PROJECT_SCHEMA_VERSION,
  };
}

export function renameProjectRecord(
  project: Project,
  newName: string,
  existingProjects: readonly Pick<Project, 'id' | 'name'>[] = [],
  now?: string,
): Project {
  const nameError = validateProjectName(newName, existingProjects, project.id);
  if (nameError) {
    throw new ProjectValidationError('name', nameError);
  }

  return {
    ...project,
    name: normalizeProjectName(newName),
    updatedAt: getUtcTimestamp(now),
  };
}

export function updateProjectBriefRecord(
  project: Project,
  newBrief: string,
  now?: string,
): Project {
  const briefError = validateProjectBrief(newBrief);
  if (briefError) {
    throw new ProjectValidationError('brief', briefError);
  }

  return {
    ...project,
    brief: normalizeProjectBrief(newBrief),
    updatedAt: getUtcTimestamp(now),
  };
}

export interface ProjectContinuityInput {
  goals?: readonly string[];
  constraints?: readonly string[];
  relevantFiles?: readonly string[];
  progressSummary?: string;
}

export function normalizeProjectStringList(items: readonly string[] | undefined): string[] {
  if (!items || items.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const raw of items) {
    const cleaned = raw.replace(/\r\n/g, '\n').trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(cleaned);
  }
  return normalized;
}

export function validateProjectStringList(
  items: readonly string[] | undefined,
  field: 'goals' | 'constraints' | 'relevantFiles',
): void {
  const normalized = normalizeProjectStringList(items);
  if (normalized.length > PROJECT_LIST_MAX_ITEMS) {
    throw new ProjectValidationError(
      field,
      `${field} cannot contain more than ${PROJECT_LIST_MAX_ITEMS} items.`,
    );
  }
  for (const entry of normalized) {
    if (entry.length > PROJECT_LIST_ITEM_MAX_LENGTH) {
      throw new ProjectValidationError(
        field,
        `Each entry in ${field} must be ${PROJECT_LIST_ITEM_MAX_LENGTH} characters or fewer.`,
      );
    }
  }
}

export function updateProjectContinuityRecord(
  project: Project,
  input: ProjectContinuityInput,
  now?: string,
): Project {
  if (input.goals !== undefined) {
    validateProjectStringList(input.goals, 'goals');
  }
  if (input.constraints !== undefined) {
    validateProjectStringList(input.constraints, 'constraints');
  }
  if (input.relevantFiles !== undefined) {
    validateProjectStringList(input.relevantFiles, 'relevantFiles');
  }

  const nextProgress =
    input.progressSummary !== undefined
      ? normalizeProjectBrief(input.progressSummary)
      : project.progressSummary;

  if (nextProgress !== undefined && nextProgress.length > PROJECT_PROGRESS_MAX_LENGTH) {
    throw new ProjectValidationError(
      'progressSummary',
      `Progress summary must be ${PROJECT_PROGRESS_MAX_LENGTH} characters or fewer.`,
    );
  }

  const nextGoals =
    input.goals !== undefined ? normalizeProjectStringList(input.goals) : project.goals;
  const nextConstraints =
    input.constraints !== undefined
      ? normalizeProjectStringList(input.constraints)
      : project.constraints;
  const nextFiles =
    input.relevantFiles !== undefined
      ? normalizeProjectStringList(input.relevantFiles)
      : project.relevantFiles;

  return {
    ...project,
    goals: nextGoals && nextGoals.length > 0 ? nextGoals : undefined,
    constraints: nextConstraints && nextConstraints.length > 0 ? nextConstraints : undefined,
    relevantFiles: nextFiles && nextFiles.length > 0 ? nextFiles : undefined,
    progressSummary: nextProgress && nextProgress.length > 0 ? nextProgress : undefined,
    updatedAt: getUtcTimestamp(now),
  };
}
