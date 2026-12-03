import { afterEach, describe, expect, it } from 'vitest';
import { MarkNotFoundError, MarkValidationError } from '../domain/mark';
import { IndexedDBConversationRepository } from './conversationRepository';
import { IndexedDBMarkRepository } from './markRepository';
import { IndexedDBProjectRepository } from './projectRepository';

function uniqueDbName(label: string): string {
  return `devbridge_mark_${label}_${Math.random().toString(36).slice(2, 10)}`;
}

describe('IndexedDBMarkRepository', () => {
  const openRepos: Array<{ close(): void }> = [];

  function makeRepos(label: string) {
    const dbName = uniqueDbName(label);
    const projectRepo = new IndexedDBProjectRepository(dbName);
    const convRepo = new IndexedDBConversationRepository(dbName);
    const markRepo = new IndexedDBMarkRepository(dbName);
    openRepos.push(projectRepo, convRepo, markRepo);
    return { projectRepo, convRepo, markRepo };
  }

  afterEach(() => {
    for (const repo of openRepos) {
      repo.close();
    }
    openRepos.length = 0;
  });

  it('creates marks starting as proposed, approves/rejects/edits overlays, and preserves source messages', async () => {
    const { projectRepo, convRepo, markRepo } = makeRepos('lifecycle');
    const project = await projectRepo.createProject({ name: 'Ledger Core' });
    const capturePlan = await convRepo.saveCapture({
      projectId: project.id,
      platform: 'chatgpt',
      title: 'Auth Design',
      sourceUrl: 'https://chatgpt.com/c/auth-1',
      capturedAt: '2026-12-03T12:00:00.000Z',
      messages: [
        { role: 'user', text: 'Should we store cookies?' },
        { role: 'assistant', text: 'Never store browser cookies or vendor tokens.' },
      ],
    });

    const assistantMsg = capturePlan.newMessages[1];
    const userMsg = capturePlan.newMessages[0];

    const candidate = await markRepo.createMark({
      projectId: project.id,
      conversationId: capturePlan.conversation.id,
      captureId: capturePlan.capture.id,
      messageId: assistantMsg.id,
      kind: 'decision_candidate',
      userNote: 'Security boundary',
    });

    expect(candidate.status).toBe('proposed');
    expect(candidate.approvedAt).toBeUndefined();
    expect(candidate.textSnapshot).toBe('Never store browser cookies or vendor tokens.');
    expect(candidate.contentHash).toBe(assistantMsg.contentHash);

    const approved = await markRepo.approveMark(candidate.id, {
      statement: 'Never store vendor cookies or auth tokens in DevBridge.',
      userNote: 'Approved for M4',
    });
    expect(approved.status).toBe('approved');
    expect(approved.approvedAt).toBeTruthy();
    expect(approved.textSnapshot).toBe(assistantMsg.text);

    const question = await markRepo.createMark({
      projectId: project.id,
      conversationId: capturePlan.conversation.id,
      captureId: capturePlan.capture.id,
      messageId: userMsg.id,
      kind: 'open_question',
    });
    await expect(markRepo.approveMark(question.id)).rejects.toThrow(MarkValidationError);

    const rejected = await markRepo.rejectMark(question.id, { userNote: 'Answered already' });
    expect(rejected.status).toBe('rejected');

    const storedMessages = await convRepo.getConversationMessages(capturePlan.conversation.id);
    expect(storedMessages[1]?.text).toBe('Never store browser cookies or vendor tokens.');
  });

  it('enforces strict per-project isolation and supersession cycle protection', async () => {
    const { projectRepo, convRepo, markRepo } = makeRepos('isolation');
    const projA = await projectRepo.createProject({ name: 'Project A' });
    const projB = await projectRepo.createProject({ name: 'Project B' });

    const capA = await convRepo.saveCapture({
      projectId: projA.id,
      platform: 'claude',
      title: 'Conv A',
      capturedAt: '2026-12-03T12:00:00.000Z',
      messages: [
        { role: 'assistant', text: 'Decision A1' },
        { role: 'assistant', text: 'Decision A2' },
      ],
    });
    const capB = await convRepo.saveCapture({
      projectId: projB.id,
      platform: 'gemini',
      title: 'Conv B',
      capturedAt: '2026-12-03T12:01:00.000Z',
      messages: [{ role: 'assistant', text: 'Decision B1' }],
    });

    // Cannot anchor Proj A's conversation into Proj B.
    await expect(
      markRepo.createMark({
        projectId: projB.id,
        conversationId: capA.conversation.id,
        captureId: capA.capture.id,
        messageId: capA.newMessages[0].id,
        kind: 'decision_candidate',
      }),
    ).rejects.toThrow(MarkValidationError);

    const mA1 = await markRepo.createMark({
      projectId: projA.id,
      conversationId: capA.conversation.id,
      captureId: capA.capture.id,
      messageId: capA.newMessages[0].id,
      kind: 'decision_candidate',
    });
    const mA2 = await markRepo.approveMark(
      (
        await markRepo.createMark({
          projectId: projA.id,
          conversationId: capA.conversation.id,
          captureId: capA.capture.id,
          messageId: capA.newMessages[1].id,
          kind: 'decision_candidate',
        })
      ).id,
    );
    const mB1 = await markRepo.createMark({
      projectId: projB.id,
      conversationId: capB.conversation.id,
      captureId: capB.capture.id,
      messageId: capB.newMessages[0].id,
      kind: 'decision_candidate',
    });

    await expect(markRepo.supersedeMark(mA1.id, mB1.id)).rejects.toThrow(MarkValidationError);
    await expect(markRepo.supersedeMark('missing-id', mA2.id)).rejects.toThrow(MarkNotFoundError);

    const superseded = await markRepo.supersedeMark(mA1.id, mA2.id, {
      userNote: 'Replaced by A2',
    });
    expect(superseded.status).toBe('superseded');
    expect(superseded.supersededBy).toBe(mA2.id);

    const projAMarks = await markRepo.listMarksByProject(projA.id);
    const projBMarks = await markRepo.listMarksByProject(projB.id);
    expect(projAMarks).toHaveLength(2);
    expect(projBMarks).toHaveLength(1);
    expect(projBMarks[0]?.id).toBe(mB1.id);
  });

  it('atomically cascade-deletes marks when deleting a conversation or project', async () => {
    const { projectRepo, convRepo, markRepo } = makeRepos('cascade');
    const project = await projectRepo.createProject({ name: 'Cascade Test' });
    const conv1 = await convRepo.saveCapture({
      projectId: project.id,
      platform: 'chatgpt',
      title: 'Conv 1',
      capturedAt: '2026-12-03T12:00:00.000Z',
      messages: [{ role: 'assistant', text: 'Mark from Conv 1' }],
    });
    const conv2 = await convRepo.saveCapture({
      projectId: project.id,
      platform: 'chatgpt',
      title: 'Conv 2',
      capturedAt: '2026-12-03T12:05:00.000Z',
      messages: [{ role: 'assistant', text: 'Mark from Conv 2' }],
    });

    const m1 = await markRepo.createMark({
      projectId: project.id,
      conversationId: conv1.conversation.id,
      captureId: conv1.capture.id,
      messageId: conv1.newMessages[0].id,
      kind: 'decision_candidate',
    });
    const m2 = await markRepo.createMark({
      projectId: project.id,
      conversationId: conv2.conversation.id,
      captureId: conv2.capture.id,
      messageId: conv2.newMessages[0].id,
      kind: 'open_question',
    });

    await convRepo.deleteConversation(conv1.conversation.id);
    expect(await markRepo.getMark(m1.id)).toBeNull();
    expect(await markRepo.getMark(m2.id)).not.toBeNull();

    await projectRepo.deleteProject(project.id);
    expect(await markRepo.getMark(m2.id)).toBeNull();
    expect(await markRepo.listMarksByProject(project.id)).toHaveLength(0);
  });
});
