import { useEffect, useState } from 'react';
import {
  captureActivePlatformTab,
  detectActivePlatform,
  insertIntoActivePlatformComposer,
  SupportedActivePlatform,
  UnifiedCaptureTabResult,
} from '../capture/platformBridge';
import {
  buildContextPackage,
  ContextDestination,
  ContextScopeMode,
} from '../domain/contextPackage';
import { PLATFORM_LABELS, PlatformId } from '../domain/conversation';
import { Project } from '../domain/project';
import { extractNamedFilesFromMessages } from '../domain/projectFile';
import { ConversationRepository } from '../storage/conversationRepository';
import { FileRepository } from '../storage/fileRepository';
import { MarkRepository } from '../storage/markRepository';
import { CaptureTabFn } from './CapturePanel';
import { InsertComposerFn } from './ContextPackagePanel';
import { copyTextToClipboard } from './clipboard';

interface QuickSyncBarProps {
  project: Project;
  conversationRepository: ConversationRepository;
  markRepository: MarkRepository;
  fileRepository?: FileRepository;
  onCaptureTab?: CaptureTabFn;
  onDetectActivePlatform?: () => Promise<SupportedActivePlatform | null>;
  onInsertComposer?: InsertComposerFn;
  onQuickSaved: () => Promise<void>;
}

type ExtractedTabPayload = Extract<UnifiedCaptureTabResult, { kind: 'extracted' }>;

export function QuickSyncBar({
  project,
  conversationRepository,
  markRepository,
  fileRepository,
  onCaptureTab = () => captureActivePlatformTab(),
  onDetectActivePlatform = () => detectActivePlatform(),
  onInsertComposer = (text, target) => insertIntoActivePlatformComposer(text, target),
  onQuickSaved,
}: QuickSyncBarProps) {
  const [isBusy, setIsBusy] = useState(false);
  const [activeTabPlatform, setActiveTabPlatform] = useState<SupportedActivePlatform | null>(null);
  const [scopeMode, setScopeMode] = useState<ContextScopeMode>('full');
  const [topicQuery, setTopicQuery] = useState('');
  const [hasPlatformHistory, setHasPlatformHistory] = useState(false);
  const [pendingPartial, setPendingPartial] = useState<ExtractedTabPayload | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fallbackCopyText, setFallbackCopyText] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const probe = () => {
      void Promise.all([
        onDetectActivePlatform().catch(() => null),
        conversationRepository.listConversationsByProject(project.id).catch(() => []),
      ]).then(([detected, convs]) => {
        if (cancelled) return;
        setActiveTabPlatform(detected);
        setHasPlatformHistory(
          Boolean(detected && convs.some((c) => c.platform === detected && !c.excludedFromContext)),
        );
      });
    };

    probe();
    window.addEventListener('focus', probe);

    const runtimeApi = (
      globalThis as {
        chrome?: {
          runtime?: {
            onMessage?: {
              addListener(fn: (msg: unknown) => void): void;
              removeListener(fn: (msg: unknown) => void): void;
            };
          };
        };
      }
    ).chrome?.runtime?.onMessage;

    const handleRuntimeMessage = (msg: unknown) => {
      if (
        typeof msg === 'object' &&
        msg !== null &&
        (msg as { type?: string }).type === 'devbridge:tab-changed'
      ) {
        probe();
      }
    };
    runtimeApi?.addListener(handleRuntimeMessage);

    return () => {
      cancelled = true;
      window.removeEventListener('focus', probe);
      runtimeApi?.removeListener(handleRuntimeMessage);
    };
  }, [conversationRepository, onDetectActivePlatform, project.id]);

  async function persistExtractedCapture(outcome: ExtractedTabPayload) {
    const saveResult = await conversationRepository.saveCapture({
      projectId: project.id,
      platform: outcome.platform,
      title: outcome.title,
      sourceUrl: outcome.sourceUrl,
      externalId: outcome.externalId,
      status: outcome.status,
      messages: outcome.messages,
    });

    let savedFilesCount = 0;
    if (fileRepository) {
      const filesToSave: Array<{ name: string; content: string; sourceLabel: string }> = [];

      if (outcome.platform === 'claude' && outcome.artifacts) {
        for (const artifact of outcome.artifacts) {
          filesToSave.push({
            name: artifact.name,
            content: artifact.content,
            sourceLabel: 'Claude Artifact',
          });
        }
      }

      const namedCodeFiles = extractNamedFilesFromMessages(
        outcome.messages,
        `${PLATFORM_LABELS[outcome.platform]} code file`,
      );
      for (const file of namedCodeFiles) {
        if (!filesToSave.some((item) => item.name.toLowerCase() === file.name.toLowerCase())) {
          filesToSave.push({
            name: file.name,
            content: file.content,
            sourceLabel: file.sourceLabel,
          });
        }
      }

      for (const item of filesToSave) {
        const res = await fileRepository.saveFile({
          projectId: project.id,
          name: item.name,
          content: item.content,
          source: outcome.platform as PlatformId,
          sourceLabel: item.sourceLabel,
          conversationId: saveResult.conversation.id,
        });
        if (res.outcome !== 'unchanged') {
          savedFilesCount += 1;
        }
      }
    }

    const fileSummary =
      savedFilesCount > 0 ? ` + ${savedFilesCount} file(s) saved to Files tab` : '';
    setHasPlatformHistory(true);
    setPendingPartial(null);
    setStatusMessage(`${saveResult.explanation}${fileSummary}`);
    await onQuickSaved();
  }

  async function handleQuickSaveClick() {
    setIsBusy(true);
    setStatusMessage(null);
    setErrorMessage(null);
    setFallbackCopyText(null);
    setPendingPartial(null);
    try {
      const outcome = await onCaptureTab();
      if (outcome.kind !== 'extracted') {
        setErrorMessage(outcome.reason);
        return;
      }
      setActiveTabPlatform(outcome.platform);

      // Complete captures save in 1 click; partial/truncated DOM warns for confirmation first.
      if (outcome.status === 'partial') {
        setPendingPartial(outcome);
        return;
      }

      await persistExtractedCapture(outcome);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save active AI chat.');
    } finally {
      setIsBusy(false);
    }
  }

  async function handleConfirmPartialSave() {
    if (!pendingPartial) return;
    setIsBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await persistExtractedCapture(pendingPartial);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save partial chat.');
    } finally {
      setIsBusy(false);
    }
  }

  async function handleSendContextToActiveAi() {
    setIsBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    setFallbackCopyText(null);
    setPendingPartial(null);
    try {
      const [conversations, marks, files, activePlatform] = await Promise.all([
        conversationRepository.listConversationsByProject(project.id),
        markRepository.listMarksByProject(project.id),
        fileRepository ? fileRepository.listFilesByProject(project.id) : Promise.resolve([]),
        onDetectActivePlatform(),
      ]);

      if (activePlatform) setActiveTabPlatform(activePlatform);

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
          files,
        },
        {
          outputMode: 'full_history_plus_context',
          destination,
          scopeMode,
          recentMessageLimit: 8,
          relevanceQuery: scopeMode === 'relevant' ? topicQuery : undefined,
        },
      );

      if (
        pkg.includedMessageCount === 0 &&
        pkg.includedApprovedDecisionCount === 0 &&
        pkg.includedFileCount === 0 &&
        !project.brief
      ) {
        setErrorMessage('Nothing included in context yet. Save a chat, add a file, or check Include.');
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

      const filesNote =
        pkg.includedFileCount > 0 ? `, ${pkg.includedFileCount} file(s)` : '';
      const sizeNote = pkg.exceedsDestinationGuidance
        ? ` Warning: large package (${pkg.charCount.toLocaleString()} chars).`
        : '';
      setStatusMessage(
        `Loaded ${pkg.includedMessageCount} message(s)${filesNote} & ${pkg.includedApprovedDecisionCount} approved decision(s) into ${PLATFORM_LABELS[inserted.platform]}. Type your question below and press Send.${sizeNote}`,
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
            Project: <strong>{project.name}</strong>
          </span>
          {activeTabPlatform && (
            <span className="platform-badge">
              Tab: {PLATFORM_LABELS[activeTabPlatform]}
              {hasPlatformHistory ? ' • Saved' : ''}
            </span>
          )}
        </div>
        <div className="quick-sync-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={isBusy}
            onClick={() => void handleQuickSaveClick()}
          >
            {isBusy ? 'Working...' : 'Save chat'}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={isBusy}
            onClick={() => void handleSendContextToActiveAi()}
          >
            Load context
          </button>
        </div>
      </div>

      <div className="quick-sync-scope-row">
        <span className="scope-label">Context scope:</span>
        <div className="scope-pills" role="group" aria-label="Context scope">
          <button
            type="button"
            className={`btn btn-sm ${scopeMode === 'full' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setScopeMode('full')}
          >
            Full
          </button>
          <button
            type="button"
            className={`btn btn-sm ${scopeMode === 'smart_recent' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setScopeMode('smart_recent')}
          >
            Latest (8)
          </button>
          <button
            type="button"
            className={`btn btn-sm ${scopeMode === 'relevant' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setScopeMode('relevant')}
          >
            Match topic
          </button>
        </div>
        {scopeMode === 'relevant' && (
          <input
            type="text"
            aria-label="Topic match query"
            className="search-input-compact"
            placeholder="Topic keywords (e.g. ESP32 wiring)"
            value={topicQuery}
            onChange={(e) => setTopicQuery(e.target.value)}
          />
        )}
      </div>

      {pendingPartial && (
        <div className="quick-sync-confirm" role="region" aria-label="Confirm partial save">
          <div className="quick-sync-confirm-info">
            <span className="platform-badge">{PLATFORM_LABELS[pendingPartial.platform]}</span>
            <strong>{pendingPartial.title}</strong>
            <span>({pendingPartial.messages.length} msgs)</span>
            {pendingPartial.partialReason && (
              <span className="status-badge status-partial">{pendingPartial.partialReason}</span>
            )}
          </div>
          <div className="quick-sync-confirm-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={isBusy}
              onClick={() => void handleConfirmPartialSave()}
            >
              Confirm save (partial)
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={isBusy}
              onClick={() => setPendingPartial(null)}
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
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setErrorMessage(null);
              setFallbackCopyText(null);
            }}
          >
            Dismiss
          </button>
        </div>
      )}
    </section>
  );
}
