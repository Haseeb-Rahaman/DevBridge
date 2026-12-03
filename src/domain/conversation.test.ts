import { describe, expect, it } from 'vitest';
import {
  ConversationValidationError,
  buildCapturePlan,
  computeConversationFingerprint,
  computeMessageContentHash,
  validateCaptureInput,
} from './conversation';
import { sha256Hex } from './hash';

describe('hash and conversation domain', () => {
  it('computes standard SHA-256 hex digests', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('normalizes CRLF when computing message content hashes', () => {
    const h1 = computeMessageContentHash('assistant', 'line1\r\nline2');
    const h2 = computeMessageContentHash('assistant', 'line1\nline2');
    const h3 = computeMessageContentHash('user', 'line1\nline2');

    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });

  it('validates capture inputs and rejects invalid platforms, URLs, or empty messages', () => {
    expect(() =>
      validateCaptureInput({
        projectId: 'p1',
        platform: 'unknown_ai' as 'chatgpt',
        title: 'Test',
        messages: [{ role: 'user', text: 'hi' }],
      }),
    ).toThrow(ConversationValidationError);

    expect(() =>
      validateCaptureInput({
        projectId: 'p1',
        platform: 'chatgpt',
        title: 'Test',
        sourceUrl: 'javascript:alert(1)',
        messages: [{ role: 'user', text: 'hi' }],
      }),
    ).toThrow(ConversationValidationError);

    expect(() =>
      validateCaptureInput({
        projectId: 'p1',
        platform: 'chatgpt',
        title: 'Test',
        messages: [],
      }),
    ).toThrow(ConversationValidationError);

    expect(() =>
      validateCaptureInput({
        projectId: 'p1',
        platform: 'chatgpt',
        title: '   ',
        messages: [{ role: 'user', text: 'hi' }],
      }),
    ).toThrow(ConversationValidationError);
  });

  it('detects identical repeated captures without creating duplicate messages', () => {
    const firstPlan = buildCapturePlan(
      {
        projectId: 'p1',
        platform: 'chatgpt',
        title: 'Auth Design',
        externalId: 'thread-1',
        capturedAt: '2026-12-03T10:00:00.000Z',
        messages: [
          { role: 'user', text: 'continue' },
          { role: 'assistant', text: 'Step 1' },
          { role: 'user', text: 'continue' },
        ],
      },
      null,
      [],
      null,
    );

    expect(firstPlan.outcome).toBe('initial');
    expect(firstPlan.newMessages).toHaveLength(3);
    expect(firstPlan.orderedMessages[0]?.id).not.toBe(firstPlan.orderedMessages[2]?.id);

    const repeatPlan = buildCapturePlan(
      {
        projectId: 'p1',
        platform: 'chatgpt',
        title: 'Auth Design',
        externalId: 'thread-1',
        capturedAt: '2026-12-03T10:05:00.000Z',
        messages: [
          { role: 'user', text: 'continue' },
          { role: 'assistant', text: 'Step 1' },
          { role: 'user', text: 'continue' },
        ],
      },
      firstPlan.conversation,
      firstPlan.newMessages,
      firstPlan.capture,
    );

    expect(repeatPlan.outcome).toBe('unchanged');
    expect(repeatPlan.newMessages).toHaveLength(0);
    expect(repeatPlan.orderedMessages.map((m) => m.id)).toEqual(
      firstPlan.orderedMessages.map((m) => m.id),
    );
  });

  it('handles appended and modified captures while preserving historical messages', () => {
    const firstPlan = buildCapturePlan(
      {
        projectId: 'p1',
        platform: 'claude',
        title: 'API Plan',
        capturedAt: '2026-12-03T10:00:00.000Z',
        messages: [
          { role: 'user', text: 'Design endpoints' },
          { role: 'assistant', text: 'Draft v1' },
        ],
      },
      null,
      [],
      null,
    );

    const appendedPlan = buildCapturePlan(
      {
        projectId: 'p1',
        platform: 'claude',
        title: 'API Plan',
        capturedAt: '2026-12-03T10:10:00.000Z',
        messages: [
          { role: 'user', text: 'Design endpoints' },
          { role: 'assistant', text: 'Draft v1' },
          { role: 'user', text: 'Add rate limits' },
        ],
      },
      firstPlan.conversation,
      firstPlan.newMessages,
      firstPlan.capture,
    );

    expect(appendedPlan.outcome).toBe('appended');
    expect(appendedPlan.newMessages).toHaveLength(1);
    expect(appendedPlan.capture.reusedMessageCount).toBe(2);

    const allStoredAfterAppend = [...firstPlan.newMessages, ...appendedPlan.newMessages];

    const modifiedPlan = buildCapturePlan(
      {
        projectId: 'p1',
        platform: 'claude',
        title: 'API Plan',
        capturedAt: '2026-12-03T10:20:00.000Z',
        messages: [
          { role: 'user', text: 'Design endpoints' },
          { role: 'assistant', text: 'Draft v2 (revised)' },
        ],
      },
      appendedPlan.conversation,
      allStoredAfterAppend,
      appendedPlan.capture,
    );

    expect(modifiedPlan.outcome).toBe('modified');
    expect(modifiedPlan.newMessages).toHaveLength(1);
    expect(modifiedPlan.capture.reusedMessageCount).toBe(1);
    expect(modifiedPlan.orderedMessages[0]?.id).toBe(firstPlan.newMessages[0]?.id);
    expect(modifiedPlan.orderedMessages[1]?.text).toBe('Draft v2 (revised)');
    expect(firstPlan.newMessages[1]?.text).toBe('Draft v1');
    expect(
      computeConversationFingerprint(
        modifiedPlan.orderedMessages.map((m) => ({
          role: m.role,
          contentHash: m.contentHash,
        })),
      ),
    ).toBe(modifiedPlan.conversation.contentFingerprint);
  });
});
