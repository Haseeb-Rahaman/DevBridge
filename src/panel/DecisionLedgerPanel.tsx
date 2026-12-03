import { FormEvent, useCallback, useEffect, useState } from 'react';
import { PLATFORM_LABELS } from '../domain/conversation';
import {
  MARK_KIND_LABELS,
  MARK_NOTE_MAX_LENGTH,
  MARK_STATEMENT_MAX_LENGTH,
  Mark,
  MarkStatus,
  wouldCreateSupersessionCycle,
} from '../domain/mark';
import { MarkRepository } from '../storage/markRepository';

interface DecisionLedgerPanelProps {
  projectId: string;
  repository: MarkRepository;
  refreshTrigger: number;
  onLedgerChanged?: () => void;
}

type StatusFilter = 'all' | MarkStatus;

const STATUS_FILTERS: Array<{ id: StatusFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'proposed', label: 'Proposed' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'superseded', label: 'Superseded' },
];

export function DecisionLedgerPanel({
  projectId,
  repository,
  refreshTrigger,
  onLedgerChanged,
}: DecisionLedgerPanelProps) {
  const [marks, setMarks] = useState<Mark[]>([]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const [editingMarkId, setEditingMarkId] = useState<string | null>(null);
  const [editStatement, setEditStatement] = useState('');
  const [editNote, setEditNote] = useState('');

  const [supersedingMarkId, setSupersedingMarkId] = useState<string | null>(null);
  const [replacementId, setReplacementId] = useState('');
  const [supersedeNote, setSupersedeNote] = useState('');

  const loadMarks = useCallback(async () => {
    const list = await repository.listMarksByProject(projectId);
    setMarks(list);
  }, [projectId, repository]);

  useEffect(() => {
    let cancelled = false;
    void repository
      .listMarksByProject(projectId)
      .then((list) => {
        if (cancelled) return;
        setMarks(list);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadError(
          error instanceof Error ? error.message : 'Failed to load decision ledger.',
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

  async function handleRetry() {
    setIsLoading(true);
    setLoadError(null);
    try {
      await loadMarks();
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : 'Failed to load decision ledger.',
      );
    } finally {
      setIsLoading(false);
    }
  }

  async function runMarkAction(fn: () => Promise<void>, notice: string) {
    setIsBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      await fn();
      await loadMarks();
      setActionNotice(notice);
      onLedgerChanged?.();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Failed to update decision mark.',
      );
    } finally {
      setIsBusy(false);
    }
  }

  function startEditing(mark: Mark) {
    setSupersedingMarkId(null);
    setEditingMarkId(mark.id);
    setEditStatement(mark.statement);
    setEditNote(mark.userNote);
    setActionError(null);
  }

  async function handleSaveEdit(event: FormEvent<HTMLFormElement>, markId: string) {
    event.preventDefault();
    await runMarkAction(async () => {
      await repository.updateMarkOverlay(markId, {
        statement: editStatement,
        userNote: editNote,
      });
      setEditingMarkId(null);
    }, 'Updated statement and note without changing captured source text.');
  }

  function getEligibleReplacements(targetMark: Mark): Mark[] {
    return marks.filter(
      (candidate) =>
        candidate.id !== targetMark.id &&
        candidate.projectId === targetMark.projectId &&
        candidate.kind === 'decision_candidate' &&
        candidate.status !== 'superseded' &&
        candidate.status !== 'rejected' &&
        !wouldCreateSupersessionCycle(targetMark.id, candidate.id, marks),
    );
  }

  function startSupersede(mark: Mark) {
    setEditingMarkId(null);
    const eligible = getEligibleReplacements(mark);
    setSupersedingMarkId(mark.id);
    setReplacementId(eligible[0]?.id ?? '');
    setSupersedeNote(mark.userNote);
    setActionError(null);
  }

  async function handleConfirmSupersede(event: FormEvent<HTMLFormElement>, markId: string) {
    event.preventDefault();
    if (!replacementId) return;
    await runMarkAction(async () => {
      await repository.supersedeMark(markId, replacementId, {
        userNote: supersedeNote,
      });
      setSupersedingMarkId(null);
      setReplacementId('');
    }, 'Marked decision as superseded while preserving historical provenance.');
  }

  const counts: Record<StatusFilter, number> = {
    all: marks.length,
    proposed: marks.filter((m) => m.status === 'proposed').length,
    approved: marks.filter((m) => m.status === 'approved').length,
    rejected: marks.filter((m) => m.status === 'rejected').length,
    superseded: marks.filter((m) => m.status === 'superseded').length,
  };

  const statusFilteredMarks =
    statusFilter === 'all' ? marks : marks.filter((m) => m.status === statusFilter);
  const queryLower = searchQuery.trim().toLowerCase();
  const visibleMarks = queryLower
    ? statusFilteredMarks.filter(
        (m) =>
          m.statement.toLowerCase().includes(queryLower) ||
          m.userNote.toLowerCase().includes(queryLower) ||
          m.textSnapshot.toLowerCase().includes(queryLower) ||
          (m.proposedBy?.toLowerCase().includes(queryLower) ?? false),
      )
    : statusFilteredMarks;
  const marksById = new Map(marks.map((m) => [m.id, m]));

  return (
    <section className="ledger-section" aria-label="Decision ledger">
      <div className="library-header">
        <div>
          <h3>Decision ledger</h3>
          <p className="library-subtitle">
            {counts.approved} approved &bull; {counts.proposed} proposed &bull; {marks.length}{' '}
            total
          </p>
        </div>
        <div className="filter-search-wrap">
          <label htmlFor="ledger-search-input" className="sr-only">
            Filter decision ledger
          </label>
          <input
            id="ledger-search-input"
            type="search"
            className="search-input-compact"
            placeholder="Filter decisions & evidence..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
          />
        </div>
      </div>

      <div className="ledger-tabs" role="tablist" aria-label="Decision ledger status filter">
        {STATUS_FILTERS.map((filter) => (
          <button
            key={filter.id}
            type="button"
            role="tab"
            aria-selected={statusFilter === filter.id}
            className={`btn btn-sm ${
              statusFilter === filter.id ? 'btn-primary' : 'btn-secondary'
            }`}
            onClick={() => setStatusFilter(filter.id)}
          >
            {filter.label} ({counts[filter.id]})
          </button>
        ))}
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
          <p>Loading decision ledger...</p>
        </div>
      ) : visibleMarks.length === 0 ? (
        <div className="library-empty">
          <p>
            {marks.length === 0
              ? 'No decision candidates or open questions marked yet. Open a saved conversation below and mark any captured message.'
              : `No ${statusFilter} items in this project.`}
          </p>
        </div>
      ) : (
        <ul className="ledger-list">
          {visibleMarks.map((mark) => {
            const replacement = mark.supersededBy ? marksById.get(mark.supersededBy) : undefined;
            const eligibleReplacements = getEligibleReplacements(mark);

            return (
              <li key={mark.id} className={`ledger-card ledger-status-${mark.status}`}>
                <div className="ledger-card-top">
                  <div className="ledger-badges">
                    <span className="kind-badge">{MARK_KIND_LABELS[mark.kind]}</span>
                    <span className={`status-badge mark-status-${mark.status}`}>
                      {mark.status}
                    </span>
                    <span className="platform-badge">{PLATFORM_LABELS[mark.platform]}</span>
                    {mark.origin === 'agent_proposal' && (
                      <span className="agent-origin-badge">
                        Agent proposal{mark.proposedBy ? ` (${mark.proposedBy})` : ''}
                      </span>
                    )}
                  </div>
                  <span className="message-meta">#{mark.contentHash.slice(0, 8)}</span>
                </div>

                {editingMarkId === mark.id ? (
                  <form
                    className="mark-inline-form"
                    onSubmit={(event) => void handleSaveEdit(event, mark.id)}
                  >
                    <label htmlFor={`edit-statement-${mark.id}`}>Decision / question statement</label>
                    <textarea
                      id={`edit-statement-${mark.id}`}
                      rows={3}
                      maxLength={MARK_STATEMENT_MAX_LENGTH}
                      value={editStatement}
                      onChange={(event) => setEditStatement(event.target.value)}
                      disabled={isBusy}
                    />
                    <label htmlFor={`edit-note-${mark.id}`}>User note (optional)</label>
                    <input
                      id={`edit-note-${mark.id}`}
                      type="text"
                      maxLength={MARK_NOTE_MAX_LENGTH}
                      value={editNote}
                      onChange={(event) => setEditNote(event.target.value)}
                      disabled={isBusy}
                    />
                    <div className="form-actions">
                      <button type="submit" className="btn btn-primary btn-sm" disabled={isBusy}>
                        Save overlay
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={isBusy}
                        onClick={() => setEditingMarkId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <p className="ledger-statement">{mark.statement}</p>
                    {mark.userNote && <p className="ledger-note">Note: {mark.userNote}</p>}
                  </>
                )}

                <div className="ledger-meta">
                  <span>Captured: {new Date(mark.capturedAt).toLocaleString()}</span>
                  {mark.approvedAt && (
                    <span>Approved: {new Date(mark.approvedAt).toLocaleString()}</span>
                  )}
                  {mark.rejectedAt && (
                    <span>Rejected: {new Date(mark.rejectedAt).toLocaleString()}</span>
                  )}
                  {mark.supersededAt && (
                    <span>Superseded: {new Date(mark.supersededAt).toLocaleString()}</span>
                  )}
                </div>

                {mark.sourceUrl && (
                  <div className="source-ref">Source: {mark.sourceUrl}</div>
                )}

                {replacement && (
                  <div className="superseded-link">
                    Superseded by: <strong>{replacement.statement}</strong>
                  </div>
                )}

                <details className="evidence-details">
                  <summary>Immutable source evidence</summary>
                  <pre className="message-text">{mark.textSnapshot}</pre>
                </details>

                {supersedingMarkId === mark.id && (
                  <form
                    className="mark-inline-form"
                    onSubmit={(event) => void handleConfirmSupersede(event, mark.id)}
                  >
                    {eligibleReplacements.length === 0 ? (
                      <>
                        <p className="field-hint">
                          Mark another active decision candidate in this project first before
                          superseding this item.
                        </p>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setSupersedingMarkId(null)}
                        >
                          Close
                        </button>
                      </>
                    ) : (
                      <>
                        <label htmlFor={`supersede-select-${mark.id}`}>
                          Replacement decision candidate
                        </label>
                        <select
                          id={`supersede-select-${mark.id}`}
                          value={replacementId}
                          onChange={(event) => setReplacementId(event.target.value)}
                          disabled={isBusy}
                        >
                          {eligibleReplacements.map((candidate) => (
                            <option key={candidate.id} value={candidate.id}>
                              [{candidate.status}] {candidate.statement.slice(0, 80)}
                            </option>
                          ))}
                        </select>
                        <label htmlFor={`supersede-note-${mark.id}`}>
                          Supersession note (optional)
                        </label>
                        <input
                          id={`supersede-note-${mark.id}`}
                          type="text"
                          maxLength={MARK_NOTE_MAX_LENGTH}
                          value={supersedeNote}
                          onChange={(event) => setSupersedeNote(event.target.value)}
                          disabled={isBusy}
                        />
                        <div className="form-actions">
                          <button
                            type="submit"
                            className="btn btn-primary btn-sm"
                            disabled={isBusy || !replacementId}
                          >
                            Confirm supersede
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={isBusy}
                            onClick={() => setSupersedingMarkId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </>
                    )}
                  </form>
                )}

                <div className="ledger-actions">
                  {mark.kind === 'decision_candidate' &&
                    (mark.status === 'proposed' || mark.status === 'rejected') && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={isBusy}
                        onClick={() =>
                          void runMarkAction(
                            async () => {
                              await repository.approveMark(mark.id);
                            },
                            'Approved decision with UTC timestamp.',
                          )
                        }
                      >
                        Approve
                      </button>
                    )}

                  {(mark.status === 'proposed' || mark.status === 'approved') && (
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      disabled={isBusy}
                      onClick={() =>
                        void runMarkAction(
                          async () => {
                            await repository.rejectMark(mark.id);
                          },
                          'Marked item as rejected while keeping provenance.',
                        )
                      }
                    >
                      Reject
                    </button>
                  )}

                  {mark.kind === 'decision_candidate' &&
                    (mark.status === 'proposed' || mark.status === 'approved') && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={isBusy}
                        onClick={() => startSupersede(mark)}
                      >
                        Supersede
                      </button>
                    )}

                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={isBusy}
                    onClick={() => startEditing(mark)}
                  >
                    Edit note
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
