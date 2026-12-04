import { useState } from 'react';
import {
  captureActivePlatformTab,
  detectActivePlatform,
  insertIntoActivePlatformComposer,
  SupportedActivePlatform,
} from '../capture/platformBridge';
import { buildContextPackage, ContextDestination } from '../domain/contextPackage';
import { PLATFORM_LABELS, PlatformId } from '../domain/conversation';
import { Project } from '../domain/project';
import { ConversationRepository } from '../storage/conversationRepository';
import { MarkRepository } from '../storage/markRepository';
import { CaptureTabFn } from './CapturePanel';
import { InsertComposerFn } from './ContextPackagePanel';
import { copyTextToClipboard } from './clipboard';

interface QuickSyncBarProps {
  project: Project;
  conversationRepository: ConversationRepository;
  markRepository: MarkRepository;
  onCaptureTab?: CaptureTabFn;
  onDetectActivePlatform?: () => Promise<SupportedActivePlatform | null>;
  onInsertComposer?: InsertComposerFn;
  onQuickSaved: () => Promise<void>;
}

interface PendingQuickCapture {
  platform: PlatformId;
  title: string;
  sourceUrl?: string;
  externalId?: string;
  status: 'complete' | 'partial';
  partialReason?: string;
  messages: Array<{ role: 'user' | 'assistant' | 'system' | 'unknown'; text: string }>;
}

export function QuickSyncBar({
  project,
  conversationRepository,
  markRepository,
  onCaptureTab = () => captureActivePlatformTab(),
  onDetectActivePlatform = () => detectActivePlatform(),
  onInsertComposer = (text, target) => insertIntoActivePlatformComposer(text, target),
  onQuickSaved,
}: QuickSyncBarProps) {
  const [isBusy, setIsBusy] = useState(false);
  const [pendingCapture, setPendingCapture] = useState<PendingQuickCapture | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fallbackCopyText, setFallbackCopyText] = useState<string | null>(null);

  async function handleInspectCurrentChat() {
    setIsBusy(true);
    setStatusMessage(null);
    setErrorMessage(null);
    setFallbackCopyText(null);
    setPendingCapture(null);
    try {
      const outcome = await onCaptureTab();
      if (outcome.kind !== 'extracted') {
        setErrorMessage(outcome.reason);
        return;
      }
      setPendingCapture({
        platform: outcome.platform,
        title: outcome.title,
        sourceUrl: outcome.sourceUrl,
        externalId: outcome.externalId,
        status: outcome.status,
        partialReason: outcome.partialReason,
        messages: outcome.messages,
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to read active AI tab.');
    } finally {
      setIsBusy(false);
    }
  }

  async function handleConfirmQuickSave() {
    if (!pendingCapture) return;
    setIsBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await conversationRepository.saveCapture({
        projectId: project.id,
        platform: pendingCapture.platform,
        title: pendingCapture.title,
        sourceUrl: pendingCapture.sourceUrl,
        externalId: pendingCapture.externalId,
        status: pendingCapture.status,
        messages: pendingCapture.messages,
      });
      setPendingCapture(null);
      setStatusMessage(result.explanation);
      await onQuickSaved();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save captured chat.');
    } finally {
      setIsBusy(false);
    }
  }

  async function handleSendContextToActiveAi() {
    setIsBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    setFallbackCopyText(null);
    setPendingCapture(null);
    try {
      const [conversations, marks, activePlatform] = await Promise.all([
        conversationRepository.listConversationsByProject(project.id),
        markRepository.listMarksByProject(project.id),
        onDetectActivePlatform(),
      ]);

      const destination: ContextDestination =
        activePlatform === 'gemini'
          ? 'gemini_composer'
          : activePlatform === 'claude'
            ? 'claude_composer'
            : activePlatform === 'chatgpt'
              ? 'chatgpt_composer'
              : 'clipboard';

      const msgEntries = await Promise.all(
        conversations.map(async (conv) => {
          const msgs = await conversationRepository.getConversationMessages(conv.id);
          return [conv.id, msgs] as const;
        }),
      );

      const pkg = buildContextPackage(
        {
          project,
          conversations,
          messagesByConversation: new Map(msgEntries),
          marks,
        },
        {
          outputMode: 'full_history_plus_context',
          destination,
        },
      );

      if (pkg.includedMessageCount === 0 && pkg.includedApprovedDecisionCount === 0 && !project.brief) {
        setErrorMessage('Nothing saved in this project yet. Save a chat first before loading context.');
        return;
      }

      const targetLabel = activePlatform ? PLATFORM_LABELS[activePlatform] : 'this assistant';
      const promptReadyText = [
        `Continue helping me with "${project.name}" using the cross-platform context below.`,
        `Do not summarize the context unless I ask — read it for background and answer my request at the bottom (${targetLabel}).`,
        '',
        pkg.text.trimEnd(),
        '',
        '--- MY NEXT QUESTION / TASK ---',
        '',
      ].join('\n');

      const inserted = await onInsertComposer(promptReadyText);
      if (!inserted.ok) {
        setFallbackCopyText(promptReadyText);
        setErrorMessage(
          `${inserted.reason} Use Copy instead and paste directly into your AI prompt.`,
        );
        return;
      }

      const sizeNote = pkg.exceedsDestinationGuidance
        ? ` Warning: large package (${pkg.charCount.toLocaleString()} chars).`
        : '';
      setStatusMessage(
        `Loaded ${pkg.includedMessageCount} message(s) & ${pkg.includedApprovedDecisionCount} approved decision(s) into ${PLATFORM_LABELS[inserted.platform]}. Type your question below and press Send.${sizeNote}`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to prepare context for the active AI tab.',
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleCopyFallback() {
    if (!fallbackCopyText) return;
    const ok = await copyTextToClipboard(fallbackCopyText);
    if (ok) {
      setStatusMessage(
        `Copied full project context (${fallbackCopyText.length.toLocaleString()} chars). Paste it into any AI chat!`,
      );
      setFallbackCopyText(null);
      setErrorMessage(null);
    }
  }

  return (
    <section className="quick-sync-bar" aria-label="Quick Sync">
      <div className="quick-sync-top">
        <div className="quick-sync-title">
          <span className="quick-sync-pill">Quick Sync</span>
          <span className="quick-sync-project">
            Active: <strong>{project.name}</strong>
          </span>
        </div>
        <div className="quick-sync-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={isBusy}
            onClick={() => void handleInspectCurrentChat()}
          >
            {isBusy ? 'Working...' : '1. Save open AI chat'}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={isBusy}
            onClick={() => void handleSendContextToActiveAi()}
          >
            2. Load context into open AI
          </button>
        </div>
      </div>

      {pendingCapture && (
        <div className="quick-sync-confirm" role="region" aria-label="Confirm quick save">
          <div className="quick-sync-confirm-info">
            <span className="platform-badge">{PLATFORM_LABELS[pendingCapture.platform]}</span>
            <strong>{pendingCapture.title}</strong>
            <span>
              ({pendingCapture.messages.length} msg{pendingCapture.messages.length === 1 ? '' : 's'},{' '}
              {pendingCapture.status})
            </span>
            {pendingCapture.status === 'partial' && pendingCapture.partialReason && (
              <span className="status-badge status-partial">{pendingCapture.partialReason}</span>
            )}
          </div>
          <div className="quick-sync-confirm-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={isBusy}
              onClick={() => void handleConfirmQuickSave()}
            >
              Confirm save to {project.name}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={isBusy}
              onClick={() => setPendingCapture(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {statusMessage && (
        <div className="alert alert-info quick-sync-alert" role="status">
          <span>{statusMessage}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setStatusMessage(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="alert alert-error quick-sync-alert" role="alert">
          <span>{errorMessage}</span>
          {fallbackCopyText && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void handleCopyFallback()}
            >
              Copy context instead
            </button>
          )}
        </div>
      )}
    </section>
  );
}
