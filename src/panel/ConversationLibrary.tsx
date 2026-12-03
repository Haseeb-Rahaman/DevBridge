import { useCallback, useEffect, useState } from 'react';
import {
  CaptureSnapshot,
  Conversation,
  Message,
  PLATFORM_LABELS,
} from '../domain/conversation';
import { ConversationRepository } from '../storage/conversationRepository';

interface ConversationLibraryProps {
  projectId: string;
  repository: ConversationRepository;
  onLibraryChanged?: () => void;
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
  onLibraryChanged,
}: ConversationLibraryProps) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
  const [captures, setCaptures] = useState<CaptureSnapshot[]>([]);
  const [activeCaptureId, setActiveCaptureId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);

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
  }, [projectId, repository]);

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
    try {
      const [captureList, messageList] = await Promise.all([
        repository.listCapturesByConversation(conversation.id),
        repository.getConversationMessages(conversation.id, captureId),
      ]);
      setCaptures(captureList);
      setActiveCaptureId(captureId ?? conversation.latestCaptureId);
      setMessages(messageList);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Failed to load conversation messages.',
      );
    } finally {
      setIsLoadingDetail(false);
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
            <button
              type="button"
              className="btn btn-danger-outline btn-sm"
              disabled={isBusy}
              onClick={() => setConfirmingDeleteId(selectedConversation.id)}
            >
              Delete conversation
            </button>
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
                This permanently removes this conversation, its capture snapshots, and its
                stored messages from local browser storage.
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
              {messages.map((msg) => (
                <li key={msg.id} className={`message-card role-${msg.role}`}>
                  <div className="message-header">
                    <span className="role-badge">{msg.role}</span>
                    <span className="message-meta">
                      #{msg.order + 1} &bull; {msg.contentHash.slice(0, 8)}
                    </span>
                  </div>
                  <pre className="message-text">{msg.text}</pre>
                </li>
              ))}
            </ol>
          )}
        </div>
      ) : conversations.length === 0 ? (
        <div className="library-empty">
          <p>
            No conversations saved to this project yet. Live platform capture arrives in the next
            milestone, or you can load a local test fixture to preview browsing.
          </p>
        </div>
      ) : (
        <ul className="conversation-list">
          {conversations.map((conv) => (
            <li key={conv.id}>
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
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
