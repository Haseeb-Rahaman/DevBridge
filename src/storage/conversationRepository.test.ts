import { afterEach, describe, expect, it } from 'vitest';
import { IndexedDBConversationRepository } from './conversationRepository';
import { IndexedDBProjectRepository } from './projectRepository';

function uniqueDbName(label: string): string {
  return `devbridge_conv_${label}_${Math.random().toString(36).slice(2, 10)}`;
}

describe('IndexedDBConversationRepository', () => {
  const closables: Array<{ close(): void }> = [];

  function makeRepos(dbName: string) {
    const projectRepo = new IndexedDBProjectRepository(dbName);
    const convRepo = new IndexedDBConversationRepository(dbName);
    closables.push(projectRepo, convRepo);
    return { projectRepo, convRepo };
  }

  afterEach(() => {
    for (const item of closables) {
      item.close();
    }
    closables.length = 0;
  });

  it('saves, deduplicates repeated captures, and preserves historical snapshots on edits', async () => {
    const dbName = uniqueDbName('dedup');
    const { projectRepo, convRepo } = makeRepos(dbName);
    const project = await projectRepo.createProject({ name: 'Bridge' });

    const first = await convRepo.saveCapture({
      projectId: project.id,
      platform: 'chatgpt',
      title: 'Session Architecture',
      externalId: 'cgpt-123',
      sourceUrl: 'https://chatgpt.com/c/cgpt-123',
      capturedAt: '2026-12-03T10:00:00.000Z',
      messages: [
        { role: 'user', text: 'How should we store state?' },
        { role: 'assistant', text: 'Use IndexedDB v1.' },
      ],
    });
    expect(first.outcome).toBe('initial');

    // Exact repeat should produce zero duplicates.
    const repeat = await convRepo.saveCapture({
      projectId: project.id,
      platform: 'chatgpt',
      title: 'Session Architecture',
      externalId: 'cgpt-123',
      sourceUrl: 'https://chatgpt.com/c/cgpt-123',
      capturedAt: '2026-12-03T10:05:00.000Z',
      messages: [
        { role: 'user', text: 'How should we store state?' },
        { role: 'assistant', text: 'Use IndexedDB v1.' },
      ],
    });
    expect(repeat.outcome).toBe('unchanged');

    // Modified reply should keep first capture's immutable message intact.
    const modified = await convRepo.saveCapture({
      projectId: project.id,
      platform: 'chatgpt',
      title: 'Session Architecture',
      externalId: 'cgpt-123',
      capturedAt: '2026-12-03T10:10:00.000Z',
      messages: [
        { role: 'user', text: 'How should we store state?' },
        { role: 'assistant', text: 'Use IndexedDB v2 with migrations.' },
      ],
    });
    expect(modified.outcome).toBe('modified');

    const captures = await convRepo.listCapturesByConversation(first.conversation.id);
    expect(captures).toHaveLength(2);

    const latestMsgs = await convRepo.getConversationMessages(first.conversation.id);
    expect(latestMsgs.map((m) => m.text)).toEqual([
      'How should we store state?',
      'Use IndexedDB v2 with migrations.',
    ]);

    const historicalMsgs = await convRepo.getConversationMessages(
      first.conversation.id,
      first.capture.id,
    );
    expect(historicalMsgs.map((m) => m.text)).toEqual([
      'How should we store state?',
      'Use IndexedDB v1.',
    ]);
  });

  it('cascade-deletes conversations, captures, and messages when a project is deleted', async () => {
    const dbName = uniqueDbName('cascade');
    const { projectRepo, convRepo } = makeRepos(dbName);
    const project = await projectRepo.createProject({ name: 'Disposable' });

    const saved = await convRepo.saveCapture({
      projectId: project.id,
      platform: 'gemini',
      title: 'Temp Thread',
      messages: [{ role: 'user', text: 'Hello' }],
    });

    await projectRepo.deleteProject(project.id);

    expect(await convRepo.getConversation(saved.conversation.id)).toBeNull();
    expect(await convRepo.listConversationsByProject(project.id)).toEqual([]);
    expect(await convRepo.listCapturesByConversation(saved.conversation.id)).toEqual([]);
  });
});
