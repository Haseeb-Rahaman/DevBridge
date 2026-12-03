import { describe, expect, it } from 'vitest';
import {
  PROJECT_BRIEF_MAX_LENGTH,
  PROJECT_NAME_MAX_LENGTH,
  PROJECT_SCHEMA_VERSION,
  ProjectValidationError,
  createProjectRecord,
  renameProjectRecord,
  updateProjectBriefRecord,
  validateProjectBrief,
  validateProjectName,
} from './project';

describe('project domain', () => {
  it('creates a normalized project record with schema version and UTC timestamps', () => {
    const project = createProjectRecord({
      id: 'proj-1',
      name: '  Auth   Migration  ',
      brief: '  Move session cookies to PKCE.\r\nKeep backward compat.  ',
      now: '2026-12-03T12:00:00.000Z',
    });

    expect(project).toEqual({
      id: 'proj-1',
      name: 'Auth Migration',
      brief: 'Move session cookies to PKCE.\nKeep backward compat.',
      createdAt: '2026-12-03T12:00:00.000Z',
      updatedAt: '2026-12-03T12:00:00.000Z',
      schemaVersion: PROJECT_SCHEMA_VERSION,
    });
  });

  it('rejects empty or whitespace-only project names', () => {
    expect(validateProjectName('')).toBe('Project name is required.');
    expect(validateProjectName('   \t\n  ')).toBe('Project name is required.');
    expect(() => createProjectRecord({ name: '   ' })).toThrow(ProjectValidationError);
  });

  it('rejects project names exceeding max length', () => {
    const tooLong = 'a'.repeat(PROJECT_NAME_MAX_LENGTH + 1);
    expect(validateProjectName(tooLong)).toBe(
      `Project name must be ${PROJECT_NAME_MAX_LENGTH} characters or fewer.`,
    );
  });

  it('rejects duplicate project names case-insensitively', () => {
    const existing = [{ id: 'p1', name: 'DevBridge Core' }];
    expect(validateProjectName('devbridge core', existing)).toBe(
      'A project with this name already exists.',
    );
    expect(validateProjectName('DevBridge Core', existing, 'p1')).toBeNull();
  });

  it('rejects briefs exceeding max length', () => {
    const tooLong = 'b'.repeat(PROJECT_BRIEF_MAX_LENGTH + 1);
    expect(validateProjectBrief(tooLong)).toBe(
      `Project brief must be ${PROJECT_BRIEF_MAX_LENGTH} characters or fewer.`,
    );
  });

  it('renames and updates brief while preserving createdAt and updating updatedAt', () => {
    const original = createProjectRecord({
      id: 'p1',
      name: 'Initial',
      brief: 'Old brief',
      now: '2026-12-03T10:00:00.000Z',
    });

    const renamed = renameProjectRecord(
      original,
      'Renamed Project',
      [original],
      '2026-12-03T11:00:00.000Z',
    );
    expect(renamed.name).toBe('Renamed Project');
    expect(renamed.createdAt).toBe('2026-12-03T10:00:00.000Z');
    expect(renamed.updatedAt).toBe('2026-12-03T11:00:00.000Z');

    const withBrief = updateProjectBriefRecord(
      renamed,
      'Updated brief',
      '2026-12-03T12:00:00.000Z',
    );
    expect(withBrief.brief).toBe('Updated brief');
    expect(withBrief.createdAt).toBe('2026-12-03T10:00:00.000Z');
    expect(withBrief.updatedAt).toBe('2026-12-03T12:00:00.000Z');
  });
});
