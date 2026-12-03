import { describe, expect, it } from 'vitest';
import {
  BackupDataSnapshot,
  BackupValidationError,
  createBackupPayload,
  parseAndValidateBackup,
  planBackupRestore,
  previewBackupImport,
} from './backup';
import { buildCapturePlan } from './conversation';
import { createProjectRecord } from './project';

function makeSnapshot(projectName: string, projectId: string, convTitle: string): BackupDataSnapshot {
  const project = createProjectRecord({
    id: projectId,
    name: projectName,
    brief: `${projectName} brief`,
    now: '2026-12-03T10:00:00.000Z',
  });
  const plan = buildCapturePlan(
    {
      projectId: project.id,
      conversationId: `conv_${projectId}`,
      platform: 'chatgpt',
      title: convTitle,
      capturedAt: '2026-12-03T10:05:00.000Z',
      messages: [
        { role: 'user', text: `Question in ${convTitle}` },
        { role: 'assistant', text: `Answer in ${convTitle}` },
      ],
    },
    null,
    [],
    null,
  );
  return {
    projects: [project],
    conversations: [plan.conversation],
    captures: [plan.capture],
    messages: plan.newMessages,
  };
}

describe('backup domain', () => {
  it('round-trips a valid backup payload through parseAndValidateBackup', () => {
    const snap = makeSnapshot('Alpha', 'p-alpha', 'Initial Chat');
    const payload = createBackupPayload(snap, 2, '2026-12-03T12:00:00.000Z');
    const parsed = parseAndValidateBackup(JSON.stringify(payload));

    expect(parsed.app).toBe('devbridge');
    expect(parsed.data.projects).toHaveLength(1);
    expect(parsed.data.conversations).toHaveLength(1);
    expect(parsed.data.messages).toHaveLength(2);
  });

  it('rejects malformed JSON, unsupported schema versions, and broken references', () => {
    expect(() => parseAndValidateBackup('{not json')).toThrow(BackupValidationError);

    expect(() =>
      parseAndValidateBackup(
        JSON.stringify({ app: 'other', backupSchemaVersion: 1 }),
      ),
    ).toThrow(BackupValidationError);

    const valid = createBackupPayload(
      makeSnapshot('Alpha', 'p-alpha', 'Chat 1'),
      2,
      '2026-12-03T12:00:00.000Z',
    );

    expect(() =>
      parseAndValidateBackup(
        JSON.stringify({ ...valid, backupSchemaVersion: 99 }),
      ),
    ).toThrow(BackupValidationError);

    const brokenRef = {
      ...valid,
      data: {
        ...valid.data,
        conversations: [
          { ...valid.data.conversations[0], projectId: 'missing-project' },
        ],
      },
    };
    expect(() => parseAndValidateBackup(JSON.stringify(brokenRef))).toThrow(
      BackupValidationError,
    );
  });

  it('previews conflicts and applies skip, merge, and overwrite strategies accurately', () => {
    const existing = makeSnapshot('Alpha', 'p-existing', 'Existing Chat');
    const incomingAlpha = makeSnapshot('alpha', 'p-incoming', 'Incoming Chat');
    const incomingBeta = makeSnapshot('Beta', 'p-beta', 'Beta Chat');

    const backup = createBackupPayload(
      {
        projects: [...incomingAlpha.projects, ...incomingBeta.projects],
        conversations: [...incomingAlpha.conversations, ...incomingBeta.conversations],
        captures: [...incomingAlpha.captures, ...incomingBeta.captures],
        messages: [...incomingAlpha.messages, ...incomingBeta.messages],
      },
      2,
      '2026-12-03T12:00:00.000Z',
    );

    const preview = previewBackupImport(backup, existing);
    expect(preview.hasConflicts).toBe(true);
    expect(preview.conflictingProjects).toHaveLength(1);
    expect(preview.conflictingProjects[0]?.reason).toBe('name');
    expect(preview.newProjectsCount).toBe(1);

    const skipped = planBackupRestore(backup, existing, 'skip');
    expect(skipped.nextSnapshot.projects.map((p) => p.name)).toEqual(['Alpha', 'Beta']);
    expect(skipped.nextSnapshot.conversations).toHaveLength(2);
    expect(skipped.summary.skippedProjects).toBe(1);

    const merged = planBackupRestore(backup, existing, 'merge');
    expect(merged.nextSnapshot.projects).toHaveLength(2);
    const alphaConvs = merged.nextSnapshot.conversations.filter(
      (c) => c.projectId === 'p-existing',
    );
    expect(alphaConvs).toHaveLength(2);

    const overwritten = planBackupRestore(backup, existing, 'overwrite');
    expect(overwritten.nextSnapshot.projects.map((p) => p.id)).toEqual([
      'p-incoming',
      'p-beta',
    ]);
    expect(overwritten.nextSnapshot.conversations.map((c) => c.title)).toEqual([
      'Incoming Chat',
      'Beta Chat',
    ]);
  });
});
