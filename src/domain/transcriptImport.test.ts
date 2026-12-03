import { describe, expect, it } from 'vitest';
import { TranscriptImportError, parseManualTranscript } from './transcriptImport';

describe('parseManualTranscript', () => {
  it('parses speaker-labelled turns including multi-line code fences without splitting inside fences', () => {
    const parsed = parseManualTranscript({
      platform: 'chatgpt',
      title: '  Auth   Token Review ',
      sourceUrl: 'https://chatgpt.com/c/abc-123',
      rawTranscript: [
        'You: How should we handle refresh tokens?',
        'ChatGPT: Store refresh state securely.',
        '```ts',
        'You: inside code block should not split',
        'const ok = true;',
        '```',
        'You said:',
        'Let us also add rotation.',
      ].join('\n'),
    });

    expect(parsed.platform).toBe('chatgpt');
    expect(parsed.title).toBe('Auth Token Review');
    expect(parsed.sourceUrl).toBe('https://chatgpt.com/c/abc-123');
    expect(parsed.messages).toEqual([
      {
        order: 0,
        role: 'user',
        text: 'How should we handle refresh tokens?',
      },
      {
        order: 1,
        role: 'assistant',
        text: 'Store refresh state securely.\n```ts\nYou: inside code block should not split\nconst ok = true;\n```',
      },
      {
        order: 2,
        role: 'user',
        text: 'Let us also add rotation.',
      },
    ]);
  });

  it('supports Markdown heading speaker prefixes and derives fallback title from first user message', () => {
    const parsed = parseManualTranscript({
      platform: 'claude',
      rawTranscript: [
        '### Human:',
        'Compare Vite and WXT for MV3.',
        '### Claude:',
        'Vite keeps dependencies minimal.',
      ].join('\n'),
    });

    expect(parsed.title).toBe('Compare Vite and WXT for MV3.');
    expect(parsed.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
  });

  it('rejects empty transcripts, unlabeled prose, and invalid source URLs', () => {
    expect(() =>
      parseManualTranscript({ platform: 'chatgpt', rawTranscript: '   ' }),
    ).toThrow(TranscriptImportError);

    expect(() =>
      parseManualTranscript({
        platform: 'chatgpt',
        rawTranscript: 'Just some unlabeled paragraph with no speakers.',
      }),
    ).toThrow(TranscriptImportError);

    expect(() =>
      parseManualTranscript({
        platform: 'chatgpt',
        sourceUrl: 'javascript:alert(1)',
        rawTranscript: 'You: Hi\nChatGPT: Hello',
      }),
    ).toThrow(TranscriptImportError);
  });
});
