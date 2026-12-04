import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  CaptureSnapshot,
  Conversation,
  Message,
  PLATFORM_LABELS,
} from '../domain/conversation';
import {
  MARK_KIND_LABELS,
  MARK_NOTE_MAX_LENGTH,
  MARK_STATEMENT_MAX_LENGTH,
  Mark,
  MarkKind,
  deriveDefaultStatementFromText,
} from '../domain/mark';
import {
  buildSingleConversationJsonExport,
  buildSingleConversationMarkdownExport,
} from '../formatters/contextMarkdown';
import { ConversationRepository } from '../storage/conversationRepository';
import { MarkRepository } from '../storage/markRepository';

interface ConversationLibraryProps {
  projectId: string;
  repository: ConversationRepository;
  markRepository?: MarkRepository;
  refreshTrigger?: number;
  onLibraryChanged?: () => void;
  onMarksChanged?: () => void;
}

const SAMPLE_FIXTURE_MESSAGES = [
  {
    role: 'user' as const,
    text: 'Should we store local project context in IndexedDB or localStorage?',
  },
  {
    role: 'assistant' as const,
    text: 'IndexedDB is better suited for structured conversation snapshots and larger quotas.',
  },
];

export function ConversationLibrary({
  projectId,
  repository,
  markRepository,
  refreshTrigger = 0,
  onLibraryChanged,
  onMarksChanged,
}: ConversationLibraryProps) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [platformFilter, setPlatformFilter] = useState<'all' | 'chatgpt' | 'gemini' | 'claude' | 'other'>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
  const [captures, setCaptures] = useState<CaptureSnapshot[]>([]);
  const [activeCaptureId, setActiveCaptureId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<Message[]>([]);
  const [conversationMarks, setConversationMarks] = useState<Mark[]>([]);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);

  const [draftingMessageId, setDraftingMessageId] = useState<string | null>(null);
  const [draftKind, setDraftKind] = useState<MarkKind>('decision_candidate');
  const [draftStatement, setDraftStatement] = useState('');
  const [draftNote, setDraftNote] = useState('');

  const refreshList = useCallback(async () => {
    const items = await repository.listConversationsByProject(projectId);
    setConversations(items);
  }, [projectId, repository]);

  useEffect(() => {
    let cancelled = false;
    void repository
      .listConversationsByProject(projectId)
      .then((items) => {
        if (cancelled) return;
        setConversations(items);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadError(
          error instanceof Error ? error.message : 'Failed to load conversations.',
        );
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [projectId, repository, refreshTrigger]);

  useEffect(() => {
    if (!markRepository || !selectedConversation) return;
    let cancelled = false;
    void markRepository
      .listMarksByConversation(selectedConversation.id)
      .then((marksList) => {
        if (!cancelled) {
          setConversationMarks(marksList);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [markRepository, refreshTrigger, selectedConversation]);

  async function handleRetry() {
    setIsLoading(true);
    setLoadError(null);
    try {
      await refreshList();
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : 'Failed to load conversations.',
      );
    } finally {
      setIsLoading(false);
    }
  }

  async function openConversation(conversation: Conversation, captureId?: string) {
    setSelectedConversation(conversation);
    setIsLoadingDetail(true);
    setActionError(null);
    setConfirmingDeleteId(null);
    setDraftingMessageId(null);
    try {
      const [captureList, messageList, marksList] = await Promise.all([
        repository.listCapturesByConversation(conversation.id),
        repository.getConversationMessages(conversation.id, captureId),
        markRepository
          ? markRepository.listMarksByConversation(conversation.id)
          : Promise.resolve([]),
      ]);
      setCaptures(captureList);
      setActiveCaptureId(captureId ?? conversation.latestCaptureId);
      setMessages(messageList);
      setConversationMarks(marksList);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Failed to load conversation messages.',
      );
    } finally {
      setIsLoadingDetail(false);
    }
  }

  function startMarkDraft(message: Message, kind: MarkKind) {
    setDraftingMessageId(message.id);
    setDraftKind(kind);
    setDraftStatement(deriveDefaultStatementFromText(message.text));
    setDraftNote('');
    setActionError(null);
    setActionNotice(null);
  }

  async function handleCreateMark(event: FormEvent<HTMLFormElement>, message: Message) {
    event.preventDefault();
    if (!markRepository || !selectedConversation) return;

    setIsBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      await markRepository.createMark({
        projectId,
        conversationId: selectedConversation.id,
        captureId: activeCaptureId ?? selectedConversation.latestCaptureId,
        messageId: message.id,
        kind: draftKind,
        statement: draftStatement,
        userNote: draftNote,
      });
      const updatedMarks = await markRepository.listMarksByConversation(selectedConversation.id);
      setConversationMarks(updatedMarks);
      setDraftingMessageId(null);
      setDraftNote('');
      setActionNotice(
        draftKind === 'decision_candidate'
          ? 'Saved decision candidate as proposed in Decision ledger.'
          : 'Saved open question in Decision ledger.',
      );
      onMarksChanged?.();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Failed to save mark.');
    } finally {
      setIsBusy(false);
    }
  }

  async function handleSelectCapture(captureId: string) {
    if (!selectedConversation) return;
    await openConversation(selectedConversation, captureId);
  }

  async function handleInsertSampleFixture() {
    setIsBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const result = await repository.saveCapture({
        projectId,
        platform: 'chatgpt',
        title: 'Sample Fixture: Local Storage Architecture',
        externalId: 'sample-fixture-storage-v1',
        sourceUrl: 'https://chatgpt.com/c/sample-fixture-storage-v1',
        messages: SAMPLE_FIXTURE_MESSAGES,
      });
      await refreshList();
      setActionNotice(result.explanation);
      onLibraryChanged?.();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Failed to load sample conversation.',
      );
    } finally {
      setIsBusy(false);
    }
  }

  function triggerDownloadText(filename: string, text: string, mimeType: string) {
    const blob = new Blob([text], { type: `${mimeType};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handleToggleExclude(conv: Conversation) {
    if (!repository.setExcludedFromContext) return;
    setIsBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const nextExcluded = !conv.excludedFromContext;
      await repository.setExcludedFromContext(conv.id, nextExcluded);
      await refreshList();
      onLibraryChanged?.();
      setActionNotice(
        nextExcluded
          ? `"${conv.title}" excluded from Load context.`
          : `"${conv.title}" included in Load context.`,
      );
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Failed to update conversation context setting.',
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleDeleteConversation(conversationId: string) {
    setIsBusy(true);
    setActionError(null);
    try {
      await repository.deleteConversation(conversationId);
      setSelectedConversation(null);
      setCaptures([]);
      setMessages([]);
      setConfirmingDeleteId(null);
      await refreshList();
      onLibraryChanged?.();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Failed to delete conversation.',
      );
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <section className="library-section" aria-label="Conversation library">
      <div className="library-header">
        <div>
          <h3>Conversation library</h3>
          <p className="library-subtitle">
            {conversations.length} saved conversation{conversations.length === 1 ? '' : 's'}
          </p>
        </div>
        {!selectedConversation && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={isBusy || isLoading}
            onClick={() => void handleInsertSampleFixture()}
          >
            Load sample fixture
          </button>
        )}
      </div>

      {actionNotice && (
        <div className="alert alert-info" role="status">
          <span>{actionNotice}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setActionNotice(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {actionError && (
        <div className="alert alert-error" role="alert">
          <span>{actionError}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setActionError(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {loadError ? (
        <div className="library-empty" role="alert">
          <p>{loadError}</p>
          <button type="button" className="btn btn-secondary" onClick={() => void handleRetry()}>
            Retry
          </button>
        </div>
      ) : isLoading ? (
        <div className="library-empty">
          <p>Loading conversations...</p>
        </div>
      ) : selectedConversation ? (
        <div className="conversation-viewer">
          <div className="viewer-toolbar">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setSelectedConversation(null);
                setConfirmingDeleteId(null);
              }}
            >
              &larr; Back to conversations
            </button>
            <div className="viewer-toolbar-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={isBusy || isLoadingDetail}
                onClick={() => {
                  const exported = buildSingleConversationMarkdownExport(
                    selectedConversation,
                    messages,
                  );
                  triggerDownloadText(exported.filename, exported.markdown, 'text/markdown');
                }}
              >
                Export .md
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={isBusy || isLoadingDetail}
                onClick={() => {
                  const exported = buildSingleConversationJsonExport(
                    selectedConversation,
                    messages,
                  );
                  triggerDownloadText(exported.filename, exported.json, 'application/json');
                }}
              >
                Export .json
              </button>
              <button
                type="button"
                className="btn btn-danger-outline btn-sm"
                disabled={isBusy}
                onClick={() => setConfirmingDeleteId(selectedConversation.id)}
              >
                Delete conversation
              </button>
            </div>
          </div>

          {confirmingDeleteId === selectedConversation.id && (
            <div
              className="delete-confirm"
              role="alertdialog"
              aria-labelledby="delete-conv-title"
            >
              <h4 id="delete-conv-title">
                Delete &ldquo;{selectedConversation.title}&rdquo;?
              </h4>
              <p>
                This permanently removes this conversation, its capture snapshots, its stored
                messages, and any decision marks anchored to it from local browser storage.
              </p>
              <div className="delete-confirm-actions">
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={isBusy}
                  onClick={() => void handleDeleteConversation(selectedConversation.id)}
                >
                  {isBusy ? 'Deleting...' : 'Confirm delete'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={isBusy}
                  onClick={() => setConfirmingDeleteId(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="viewer-meta">
            <div className="viewer-title-row">
              <h4>{selectedConversation.title}</h4>
              <span className="platform-badge">
                {PLATFORM_LABELS[selectedConversation.platform]}
              </span>
            </div>
            <div className="viewer-details">
              <span>Captured: {new Date(selectedConversation.updatedAt).toLocaleString()}</span>
              <span>
                {selectedConversation.messageCount} message
                {selectedConversation.messageCount === 1 ? '' : 's'}
              </span>
            </div>
            {selectedConversation.sourceUrl && (
              <div className="source-ref">Source: {selectedConversation.sourceUrl}</div>
            )}
          </div>

          {captures.length > 1 && (
            <div className="snapshot-bar">
              <label htmlFor="snapshot-select">Capture snapshot:</label>
              <select
                id="snapshot-select"
                value={activeCaptureId ?? selectedConversation.latestCaptureId}
                onChange={(event) => void handleSelectCapture(event.target.value)}
              >
                {captures.map((cap, index) => (
                  <option key={cap.id} value={cap.id}>
                    #{captures.length - index} ({cap.changeSummary}, {cap.status}) &mdash;{' '}
                    {new Date(cap.capturedAt).toLocaleString()}
                  </option>
                ))}
              </select>
            </div>
          )}

          {isLoadingDetail ? (
            <p className="library-empty">Loading messages...</p>
          ) : (
            <ol className="message-list">
              {messages.map((msg) => {
                const msgMarks = conversationMarks.filter((m) => m.messageId === msg.id);
                const isDrafting = draftingMessageId === msg.id;

                return (
                  <li key={msg.id} className={`message-card role-${msg.role}`}>
                    <div className="message-header">
                      <span className="role-badge">{msg.role}</span>
                      <span className="message-meta">
                        #{msg.order + 1} &bull; {msg.contentHash.slice(0, 8)}
                      </span>
                    </div>
                    <pre className="message-text">{msg.text}</pre>

                    {msgMarks.length > 0 && (
                      <div className="message-mark-chips">
                        {msgMarks.map((mark) => (
                          <span
                            key={mark.id}
                            className={`status-badge mark-status-${mark.status}`}
                          >
                            {MARK_KIND_LABELS[mark.kind]} ({mark.status})
                          </span>
                        ))}
                      </div>
                    )}

                    {markRepository && !isDrafting && (
                      <div className="message-mark-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={isBusy}
                          onClick={() => startMarkDraft(msg, 'decision_candidate')}
                        >
                          + Decision candidate
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={isBusy}
                          onClick={() => startMarkDraft(msg, 'open_question')}
                        >
                          + Open question
                        </button>
                      </div>
                    )}

                    {markRepository && isDrafting && (
                      <form
                        className="mark-inline-form"
                        aria-label={`Mark message #${msg.order + 1}`}
                        onSubmit={(event) => void handleCreateMark(event, msg)}
                      >
                        <p className="field-hint">
                          {draftKind === 'decision_candidate'
                            ? 'Decision candidates always start as proposed and require explicit approval in the Decision ledger.'
                            : 'Open questions stay non-decision items until resolved.'}
                        </p>
                        <label htmlFor={`draft-statement-${msg.id}`}>Statement</label>
                        <textarea
                          id={`draft-statement-${msg.id}`}
                          rows={2}
                          maxLength={MARK_STATEMENT_MAX_LENGTH}
                          value={draftStatement}
                          onChange={(event) => setDraftStatement(event.target.value)}
                          disabled={isBusy}
                        />
                        <label htmlFor={`draft-note-${msg.id}`}>User note (optional)</label>
                        <input
                          id={`draft-note-${msg.id}`}
                          type="text"
                          maxLength={MARK_NOTE_MAX_LENGTH}
                          value={draftNote}
                          onChange={(event) => setDraftNote(event.target.value)}
                          disabled={isBusy}
                        />
                        <div className="form-actions">
                          <button type="submit" className="btn btn-primary btn-sm" disabled={isBusy}>
                            {draftKind === 'decision_candidate'
                              ? 'Save as proposed'
                              : 'Save open question'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={isBusy}
                            onClick={() => setDraftingMessageId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      ) : conversations.length === 0 ? (
        <div className="library-empty">
          <p>
            No conversations saved to this project yet. Use <strong>Capture / Import</strong> to
            save from ChatGPT, Gemini, Claude, or Paste Transcript, or load a sample fixture.
          </p>
        </div>
      ) : (
        <>
          <div className="library-filter-row">
            <label htmlFor="conv-search-input" className="sr-only">
              Search conversations
            </label>
            <input
              id="conv-search-input"
              type="search"
              className="search-input-compact"
              placeholder="Search conversations..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
            <select
              aria-label="Filter conversations by platform"
              className="select-compact"
              value={platformFilter}
              onChange={(event) =>
                setPlatformFilter(
                  event.target.value as 'all' | 'chatgpt' | 'gemini' | 'claude' | 'other',
                )
              }
            >
              <option value="all">All platforms</option>
              <option value="chatgpt">Platform: ChatGPT</option>
              <option value="gemini">Platform: Gemini</option>
              <option value="claude">Platform: Claude</option>
              <option value="other">Platform: Other</option>
            </select>
          </div>

          {(() => {
            const q = searchQuery.trim().toLowerCase();
            const filtered = conversations.filter((conv) => {
              if (platformFilter !== 'all' && conv.platform !== platformFilter) {
                return false;
              }
              if (q && !conv.title.toLowerCase().includes(q)) {
                return false;
              }
              return true;
            });

            if (filtered.length === 0) {
              return (
                <div className="library-empty">
                  <p>No conversations match the current search or platform filter.</p>
                </div>
              );
            }

            return (
              <ul className="conversation-list">
                {filtered.map((conv) => (
                  <li key={conv.id} className="conv-row">
                    <button
                      type="button"
                      className="conversation-item"
                      onClick={() => void openConversation(conv)}
                    >
                      <div className="conversation-item-top">
                        <span className="conversation-item-title">{conv.title}</span>
                        <span className="platform-badge">{PLATFORM_LABELS[conv.platform]}</span>
                      </div>
                      <div className="conversation-item-meta">
                        <span>Captured: {new Date(conv.updatedAt).toLocaleString()}</span>
                        <span>
                          {conv.messageCount} message{conv.messageCount === 1 ? '' : 's'}
                        </span>
                      </div>
                    </button>
                    {repository.setExcludedFromContext && (
                      <label
                        className={`conv-include-toggle ${conv.excludedFromContext ? 'is-excluded' : ''}`}
                        title="Include this conversation when clicking Load context"
                      >
                        <input
                          type="checkbox"
                          checked={!conv.excludedFromContext}
                          disabled={isBusy}
                          aria-label={`Include ${conv.title} in context`}
                          onChange={() => void handleToggleExclude(conv)}
                        />
                        <span>Include</span>
                      </label>
                    )}
                  </li>
                ))}
              </ul>
            );
          })()}
        </>
      )}
    </section>
  );
}
