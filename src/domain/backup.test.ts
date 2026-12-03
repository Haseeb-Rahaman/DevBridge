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
import { approveMarkRecord, createMarkFromMessage } from './mark';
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

  it('keeps backward compatibility with v2 backups (no marks field) and round-trips/validates v3 marks', () => {
    const v2Snap = makeSnapshot('LegacyV2', 'p-legacy', 'Old Chat');
    // Simulate serialized v2 backup JSON with dbVersion=2 and no data.marks key.
    const rawV2Payload = {
      app: 'devbridge',
      backupSchemaVersion: 1,
      exportedAt: '2026-12-03T12:00:00.000Z',
      dbVersion: 2,
      data: {
        projects: v2Snap.projects,
        conversations: v2Snap.conversations,
        captures: v2Snap.captures,
        messages: v2Snap.messages,
      },
    };
    const parsedV2 = parseAndValidateBackup(JSON.stringify(rawV2Payload));
    expect(parsedV2.data.marks).toEqual([]);

    // Now test v3 backup with marks + merge/overwrite conflict behavior.
    const existingSnap = makeSnapshot('Alpha', 'p-existing', 'Existing Chat');
    const incomingAlpha = makeSnapshot('alpha', 'p-incoming', 'Incoming Chat');
    const alphaMark = approveMarkRecord(
      createMarkFromMessage({
        projectId: 'p-incoming',
        conversation: incomingAlpha.conversations[0],
        captureId: incomingAlpha.captures[0].id,
        message: incomingAlpha.messages[1],
        kind: 'decision_candidate',
        id: 'mark-alpha',
        now: '2026-12-03T12:10:00.000Z',
      }),
      { now: '2026-12-03T12:11:00.000Z' },
    );

    const v3Payload = createBackupPayload(
      {
        projects: incomingAlpha.projects,
        conversations: incomingAlpha.conversations,
        captures: incomingAlpha.captures,
        messages: incomingAlpha.messages,
        marks: [alphaMark],
      },
      3,
      '2026-12-03T12:15:00.000Z',
    );
    const parsedV3 = parseAndValidateBackup(JSON.stringify(v3Payload));
    expect(parsedV3.data.marks).toHaveLength(1);

    // Merged into matching existing project remaps mark.projectId -> p-existing.
    const merged = planBackupRestore(parsedV3, existingSnap, 'merge');
    expect(merged.nextSnapshot.marks).toHaveLength(1);
    expect(merged.nextSnapshot.marks?.[0]?.projectId).toBe('p-existing');
    expect(merged.summary.addedMarks).toBe(1);

    // Invalid mark (e.g., missing approvedAt on approved mark) is rejected strictly.
    const invalidMarkPayload = {
      ...v3Payload,
      data: {
        ...v3Payload.data,
        marks: [{ ...alphaMark, approvedAt: undefined }],
      },
    };
    expect(() => parseAndValidateBackup(JSON.stringify(invalidMarkPayload))).toThrow(
      BackupValidationError,
    );
  });
});
