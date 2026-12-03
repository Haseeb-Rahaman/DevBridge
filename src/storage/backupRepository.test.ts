import { afterEach, describe, expect, it } from 'vitest';
import { BackupValidationError } from '../domain/backup';
import { IndexedDBBackupRepository } from './backupRepository';
import { IndexedDBConversationRepository } from './conversationRepository';
import { IndexedDBMarkRepository } from './markRepository';
import { IndexedDBProjectRepository } from './projectRepository';

function uniqueDbName(label: string): string {
  return `devbridge_bak_${label}_${Math.random().toString(36).slice(2, 10)}`;
}

describe('IndexedDBBackupRepository', () => {
  const closables: Array<{ close(): void }> = [];

  function makeRepos(dbName: string) {
    const projectRepo = new IndexedDBProjectRepository(dbName);
    const convRepo = new IndexedDBConversationRepository(dbName);
    const markRepo = new IndexedDBMarkRepository(dbName);
    const backupRepo = new IndexedDBBackupRepository(dbName);
    closables.push(projectRepo, convRepo, markRepo, backupRepo);
    return { projectRepo, convRepo, markRepo, backupRepo };
  }

  afterEach(() => {
    for (const item of closables) {
      item.close();
    }
    closables.length = 0;
  });

  it('exports and restores full project + conversation data across fresh databases', async () => {
    const sourceDb = uniqueDbName('src');
    const targetDb = uniqueDbName('dst');

    const src = makeRepos(sourceDb);
    const project = await src.projectRepo.createProject({
      name: 'Exported Project',
      brief: 'Keep this brief',
    });
    await src.convRepo.saveCapture({
      projectId: project.id,
      platform: 'claude',
      title: 'Design Review',
      messages: [
        { role: 'user', text: 'Review storage layer' },
        { role: 'assistant', text: 'Looks solid.' },
      ],
    });
    const convsSrc = await src.convRepo.listConversationsByProject(project.id);
    const msgsSrc = await src.convRepo.getConversationMessages(convsSrc[0]!.id);
    const mark = await src.markRepo.createMark({
      projectId: project.id,
      conversationId: convsSrc[0]!.id,
      captureId: convsSrc[0]!.latestCaptureId,
      messageId: msgsSrc[1]!.id,
      kind: 'decision_candidate',
    });
    await src.markRepo.approveMark(mark.id, { userNote: 'Confirmed' });

    const exported = await src.backupRepo.exportBackup();
    const json = JSON.stringify(exported);

    const dst = makeRepos(targetDb);
    const preview = await dst.backupRepo.previewRestore(json);
    expect(preview.preview.hasConflicts).toBe(false);
    expect(preview.preview.newProjectsCount).toBe(1);
    expect(preview.preview.newConversationsCount).toBe(1);
    expect(preview.preview.incomingCounts.marks).toBe(1);

    await dst.backupRepo.applyRestore(preview.backup, 'skip');

    dst.projectRepo.close();
    dst.convRepo.close();
    dst.markRepo.close();
    const reopened = makeRepos(targetDb);

    const projects = await reopened.projectRepo.listProjects();
    expect(projects).toHaveLength(1);
    expect(projects[0]?.name).toBe('Exported Project');
    const convs = await reopened.convRepo.listConversationsByProject(projects[0]!.id);
    expect(convs).toHaveLength(1);
    expect(convs[0]?.title).toBe('Design Review');
    const msgs = await reopened.convRepo.getConversationMessages(convs[0]!.id);
    expect(msgs).toHaveLength(2);
    const marks = await reopened.markRepo.listMarksByProject(projects[0]!.id);
    expect(marks).toHaveLength(1);
    expect(marks[0]?.status).toBe('approved');
    expect(marks[0]?.userNote).toBe('Confirmed');
  });

  it('rejects malformed backup JSON without modifying existing stored data', async () => {
    const dbName = uniqueDbName('reject');
    const { projectRepo, backupRepo } = makeRepos(dbName);
    await projectRepo.createProject({ name: 'ExistingSafeProject' });

    await expect(backupRepo.previewRestore('{"bad": true}')).rejects.toThrow(
      BackupValidationError,
    );

    const remaining = await projectRepo.listProjects();
    expect(remaining.map((p) => p.name)).toEqual(['ExistingSafeProject']);
  });
});
