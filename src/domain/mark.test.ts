import { describe, expect, it } from 'vitest';
import { buildCapturePlan } from './conversation';
import {
  MARK_SCHEMA_VERSION,
  MARK_STATEMENT_MAX_LENGTH,
  MarkValidationError,
  approveMarkRecord,
  createMarkFromMessage,
  rejectMarkRecord,
  supersedeMarkRecord,
  updateMarkOverlayRecord,
} from './mark';

function makeCapturedFixture(projectId: string = 'proj-1', convId: string = 'conv-1') {
  const plan = buildCapturePlan(
    {
      projectId,
      conversationId: convId,
      platform: 'chatgpt',
      title: 'Architecture Review',
      sourceUrl: 'https://chatgpt.com/c/arch-123',
      capturedAt: '2026-12-03T12:00:00.000Z',
      messages: [
        { role: 'user', text: 'Should we store marks in IndexedDB v3?' },
        { role: 'assistant', text: 'Yes, add an evidence-anchored marks store in v3.' },
      ],
    },
    null,
    [],
    null,
  );
  return {
    conversation: plan.conversation,
    capture: plan.capture,
    userMessage: plan.newMessages[0],
    assistantMessage: plan.newMessages[1],
  };
}

describe('mark domain', () => {
  it('creates decision candidates and open questions in proposed status with immutable evidence', () => {
    const fixture = makeCapturedFixture();
    const mark = createMarkFromMessage({
      projectId: 'proj-1',
      conversation: fixture.conversation,
      captureId: fixture.capture.id,
      message: fixture.assistantMessage,
      kind: 'decision_candidate',
      userNote: 'Reviewed during M4 prep',
      id: 'mark-1',
      now: '2026-12-03T12:05:00.000Z',
    });

    expect(mark.status).toBe('proposed');
    expect(mark.approvedAt).toBeUndefined();
    expect(mark.origin).toBe('capture');
    expect(mark.kind).toBe('decision_candidate');
    expect(mark.platform).toBe('chatgpt');
    expect(mark.sourceUrl).toBe('https://chatgpt.com/c/arch-123');
    expect(mark.captureId).toBe(fixture.capture.id);
    expect(mark.conversationId).toBe(fixture.conversation.id);
    expect(mark.messageId).toBe(fixture.assistantMessage.id);
    expect(mark.textSnapshot).toBe(fixture.assistantMessage.text);
    expect(mark.contentHash).toBe(fixture.assistantMessage.contentHash);
    expect(mark.userNote).toBe('Reviewed during M4 prep');
    expect(mark.schemaVersion).toBe(MARK_SCHEMA_VERSION);

    const question = createMarkFromMessage({
      projectId: 'proj-1',
      conversation: fixture.conversation,
      captureId: fixture.capture.id,
      message: fixture.userMessage,
      kind: 'open_question',
      id: 'mark-q1',
      now: '2026-12-03T12:06:00.000Z',
    });
    expect(question.status).toBe('proposed');
    expect(question.kind).toBe('open_question');
  });

  it('enforces strict project and conversation isolation plus kind validation', () => {
    const fixture = makeCapturedFixture('proj-1', 'conv-1');

    expect(() =>
      createMarkFromMessage({
        projectId: 'proj-other',
        conversation: fixture.conversation,
        captureId: fixture.capture.id,
        message: fixture.assistantMessage,
        kind: 'decision_candidate',
      }),
    ).toThrow(MarkValidationError);

    expect(() =>
      createMarkFromMessage({
        projectId: 'proj-1',
        conversation: fixture.conversation,
        captureId: fixture.capture.id,
        message: { ...fixture.assistantMessage, conversationId: 'conv-other' },
        kind: 'decision_candidate',
      }),
    ).toThrow(MarkValidationError);

    expect(() =>
      createMarkFromMessage({
        projectId: 'proj-1',
        conversation: fixture.conversation,
        captureId: fixture.capture.id,
        message: fixture.assistantMessage,
        kind: 'pin' as unknown as 'decision_candidate',
      }),
    ).toThrow(MarkValidationError);
  });

  it('requires explicit approval for decision candidates and forbids approving open questions', () => {
    const fixture = makeCapturedFixture();
    const candidate = createMarkFromMessage({
      projectId: 'proj-1',
      conversation: fixture.conversation,
      captureId: fixture.capture.id,
      message: fixture.assistantMessage,
      kind: 'decision_candidate',
      id: 'mark-c1',
      now: '2026-12-03T12:00:00.000Z',
    });

    const approved = approveMarkRecord(candidate, {
      statement: 'Use DB_VERSION = 3 marks store with evidence anchoring.',
      userNote: 'Owner confirmed OD-22 Option (b)',
      now: '2026-12-03T12:10:00.000Z',
    });

    expect(approved.status).toBe('approved');
    expect(approved.approvedAt).toBe('2026-12-03T12:10:00.000Z');
    expect(approved.statement).toBe('Use DB_VERSION = 3 marks store with evidence anchoring.');
    // Immutable source snapshot stays intact.
    expect(approved.textSnapshot).toBe(fixture.assistantMessage.text);
    expect(approved.contentHash).toBe(fixture.assistantMessage.contentHash);

    const question = createMarkFromMessage({
      projectId: 'proj-1',
      conversation: fixture.conversation,
      captureId: fixture.capture.id,
      message: fixture.userMessage,
      kind: 'open_question',
      id: 'mark-q1',
    });
    expect(() => approveMarkRecord(question)).toThrow(MarkValidationError);
  });

  it('supports user-authored overlay updates and rejection without erasing evidence', () => {
    const fixture = makeCapturedFixture();
    const mark = createMarkFromMessage({
      projectId: 'proj-1',
      conversation: fixture.conversation,
      captureId: fixture.capture.id,
      message: fixture.assistantMessage,
      kind: 'decision_candidate',
      id: 'mark-edit',
      now: '2026-12-03T12:00:00.000Z',
    });

    const edited = updateMarkOverlayRecord(mark, {
      statement: 'Concise curated decision',
      userNote: 'Clarified note',
      now: '2026-12-03T12:02:00.000Z',
    });
    expect(edited.statement).toBe('Concise curated decision');
    expect(edited.textSnapshot).toBe(mark.textSnapshot);

    const rejected = rejectMarkRecord(edited, {
      userNote: 'Declined for scope',
      now: '2026-12-03T12:03:00.000Z',
    });
    expect(rejected.status).toBe('rejected');
    expect(rejected.rejectedAt).toBe('2026-12-03T12:03:00.000Z');
    expect(rejected.approvedAt).toBeUndefined();
    expect(rejected.textSnapshot).toBe(mark.textSnapshot);

    expect(() =>
      updateMarkOverlayRecord(mark, { statement: 'x'.repeat(MARK_STATEMENT_MAX_LENGTH + 1) }),
    ).toThrow(MarkValidationError);
  });

  it('supports superseding a decision while preserving provenance and rejecting cycles/cross-project links', () => {
    const fixture = makeCapturedFixture('proj-1', 'conv-1');
    const otherProj = makeCapturedFixture('proj-2', 'conv-2');

    const oldMark = approveMarkRecord(
      createMarkFromMessage({
        projectId: 'proj-1',
        conversation: fixture.conversation,
        captureId: fixture.capture.id,
        message: fixture.assistantMessage,
        kind: 'decision_candidate',
        id: 'mark-old',
        now: '2026-12-03T12:00:00.000Z',
      }),
      { now: '2026-12-03T12:01:00.000Z' },
    );

    const newMark = approveMarkRecord(
      createMarkFromMessage({
        projectId: 'proj-1',
        conversation: fixture.conversation,
        captureId: fixture.capture.id,
        message: fixture.userMessage,
        kind: 'decision_candidate',
        id: 'mark-new',
        now: '2026-12-03T12:02:00.000Z',
      }),
      { now: '2026-12-03T12:03:00.000Z' },
    );

    const superseded = supersedeMarkRecord(oldMark, newMark, [oldMark, newMark], {
      userNote: 'Replaced by newer architecture decision',
      now: '2026-12-03T12:05:00.000Z',
    });

    expect(superseded.status).toBe('superseded');
    expect(superseded.supersededBy).toBe('mark-new');
    expect(superseded.supersededAt).toBe('2026-12-03T12:05:00.000Z');
    // Historical approval timestamp and source evidence remain preserved.
    expect(superseded.approvedAt).toBe('2026-12-03T12:01:00.000Z');
    expect(superseded.textSnapshot).toBe(oldMark.textSnapshot);

    // Self-supersession rejected.
    expect(() => supersedeMarkRecord(newMark, newMark, [superseded, newMark])).toThrow(
      MarkValidationError,
    );

    // Cross-project supersession rejected.
    const foreignMark = createMarkFromMessage({
      projectId: 'proj-2',
      conversation: otherProj.conversation,
      captureId: otherProj.capture.id,
      message: otherProj.assistantMessage,
      kind: 'decision_candidate',
      id: 'mark-foreign',
    });
    expect(() => supersedeMarkRecord(newMark, foreignMark, [superseded, newMark])).toThrow(
      MarkValidationError,
    );

    // Cycle check: if mark-new pointed to mark-third, and mark-third pointed back to mark-new.
    const markThird: typeof newMark = { ...newMark, id: 'mark-third', supersededBy: 'mark-new' };
    expect(() =>
      supersedeMarkRecord(newMark, markThird, [superseded, newMark, markThird]),
    ).toThrow(MarkValidationError);
  });
});
