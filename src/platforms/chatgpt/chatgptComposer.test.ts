import { describe, expect, it, vi } from 'vitest';
import { insertIntoChatGptComposer } from './chatgptComposer';

describe('ChatGPT composer insertion adapter', () => {
  it('inserts text into #prompt-textarea without clicking Send and reports missing composer clearly', () => {
    const doc = new DOMParser().parseFromString(
      `<form><textarea id="prompt-textarea"></textarea><button data-testid="send-button" type="submit">Send</button></form>`,
      'text/html',
    );
    const sendSpy = vi.fn();
    doc.querySelector('[data-testid="send-button"]')!.addEventListener('click', sendSpy);

    const ok = insertIntoChatGptComposer('Bridged context', doc, 'https://chatgpt.com/c/123');
    expect(ok.ok).toBe(true);
    expect((doc.querySelector('#prompt-textarea') as HTMLTextAreaElement).value).toBe(
      'Bridged context',
    );
    expect(sendSpy).not.toHaveBeenCalled();

    const noComposerDoc = new DOMParser().parseFromString('<main></main>', 'text/html');
    const missing = insertIntoChatGptComposer('Bridged', noComposerDoc, 'https://chatgpt.com/c/123');
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.code).toBe('composer_missing');
    }
  });
});
