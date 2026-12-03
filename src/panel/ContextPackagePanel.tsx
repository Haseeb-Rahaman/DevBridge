import { useEffect, useMemo, useState } from 'react';
import {
  SupportedActivePlatform,
  UnifiedInsertResult,
  insertIntoActivePlatformComposer,
} from '../capture/platformBridge';
import {
  ContextDestination,
  ContextOutputMode,
  DESTINATION_LABELS,
  buildContextPackage,
  chunkContextPackage,
} from '../domain/contextPackage';
import {
  Conversation,
  Message,
  PLATFORM_LABELS,
  PlatformId,
  SUPPORTED_PLATFORMS,
} from '../domain/conversation';
import { Mark } from '../domain/mark';
import { Project } from '../domain/project';
import {
  IdeTargetClient,
  buildIdeMarkdownExport,
} from '../formatters/contextMarkdown';
import { ConversationRepository } from '../storage/conversationRepository';
import { MarkRepository } from '../storage/markRepository';

export type InsertComposerFn = (
  textToInsert: string,
  expectedPlatform?: SupportedActivePlatform,
) => Promise<UnifiedInsertResult>;

interface ContextPackagePanelProps {
  project: Project;
  conversationRepository: ConversationRepository;
  markRepository: MarkRepository;
  refreshTrigger: number;
  onInsertComposer?: InsertComposerFn;
}

const OUTPUT_MODE_LABELS: Record<ContextOutputMode, string> = {
  full_history_plus_context: 'Full history + intelligent context',
  project_context_package: 'Project context package (decisions, questions, brief)',
  complete_chronological_transcript: 'Complete chronological transcript',
  selected_excerpts: 'Selected conversation excerpts',
};

const IDE_TARGET_LABELS: Record<IdeTargetClient, string> = {
  antigravity: 'Antigravity (.agents/rules/project-context.md)',
  claude_code: 'Claude Code (CLAUDE.md reference)',
  codex: 'OpenAI Codex (AGENTS.md reference)',
  generic_markdown: 'Standalone Markdown (.md fallback)',
};

async function copyTextSafely(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback.
    }
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', 'true');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function ContextPackagePanel({
  project,
  conversationRepository,
  markRepository,
  refreshTrigger,
  onInsertComposer = (text, target) => insertIntoActivePlatformComposer(text, target),
}: ContextPackagePanelProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messagesByConv, setMessagesByConv] = useState<Map<string, Message[]>>(new Map());
  const [marks, setMarks] = useState<Mark[]>([]);

  const [outputMode, setOutputMode] = useState<ContextOutputMode>('full_history_plus_context');
  const [destination, setDestination] = useState<ContextDestination>('clipboard');
  const [ideTarget, setIdeTarget] = useState<IdeTargetClient>('antigravity');

  const [selectedPlatforms, setSelectedPlatforms] = useState<PlatformId[]>([...SUPPORTED_PLATFORMS]);
  const [selectedConvIds, setSelectedConvIds] = useState<string[] | null>(null);
  const [selectedDecisionIds, setSelectedDecisionIds] = useState<string[] | null>(null);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[] | null>(null);
  const [selectedExcerptIds, setSelectedExcerptIds] = useState<string[]>([]);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [includeSummary, setIncludeSummary] = useState(true);
  const [includeGoalsAndConstraints, setIncludeGoalsAndConstraints] = useState(true);
  const [includeRelevantFiles, setIncludeRelevantFiles] = useState(true);
  const [includeProgress, setIncludeProgress] = useState(true);

  const [editedText, setEditedText] = useState<string | null>(null);
  const [showChunks, setShowChunks] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isInserting, setIsInserting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void Promise.all([
      conversationRepository.listConversationsByProject(project.id),
      markRepository.listMarksByProject(project.id),
    ])
      .then(async ([convList, markList]) => {
        const msgEntries = await Promise.all(
          convList.map(async (conv) => {
            const msgs = await conversationRepository.getConversationMessages(conv.id);
            return [conv.id, msgs] as const;
          }),
        );
        if (cancelled) return;
        setConversations(convList);
        setMessagesByConv(new Map(msgEntries));
        setMarks(markList);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadError(
          error instanceof Error
            ? error.message
            : 'Failed to load project data for context export.',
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
  }, [conversationRepository, isOpen, markRepository, project.id, refreshTrigger]);

  const approvedDecisions = useMemo(
    () => marks.filter((m) => m.kind === 'decision_candidate' && m.status === 'approved'),
    [marks],
  );
  const openQuestions = useMemo(
    () => marks.filter((m) => m.kind === 'open_question' && m.status !== 'rejected'),
    [marks],
  );

  const allMessagesFlat = useMemo(() => {
    const out: Array<{ conversationTitle: string; message: Message }> = [];
    for (const conv of conversations) {
      const msgs = messagesByConv.get(conv.id) ?? [];
      for (const message of msgs) {
        out.push({ conversationTitle: conv.title, message });
      }
    }
    return out;
  }, [conversations, messagesByConv]);

  const generatedPackage = useMemo(() => {
    return buildContextPackage(
      {
        project,
        conversations,
        messagesByConversation: messagesByConv,
        marks,
      },
      {
        outputMode,
        destination,
        selectedPlatforms,
        selectedConversationIds: selectedConvIds ?? undefined,
        selectedApprovedDecisionIds: selectedDecisionIds ?? undefined,
        selectedOpenQuestionIds: selectedQuestionIds ?? undefined,
        selectedExcerptMessageIds: selectedExcerptIds,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        includeIntelligentSummary: includeSummary,
        includeGoalsAndConstraints,
        includeRelevantFiles,
        includeProgress,
        generatedAt: project.updatedAt,
      },
    );
  }, [
    conversations,
    dateFrom,
    dateTo,
    destination,
    includeGoalsAndConstraints,
    includeProgress,
    includeRelevantFiles,
    includeSummary,
    marks,
    messagesByConv,
    outputMode,
    project,
    selectedConvIds,
    selectedDecisionIds,
    selectedExcerptIds,
    selectedPlatforms,
    selectedQuestionIds,
  ]);

  const activeText = editedText ?? generatedPackage.text;
  const activeCharCount = activeText.length;
  const activeBytes = new TextEncoder().encode(activeText).length;
  const activeTokens = Math.ceil(activeCharCount / 4);
  const chunks = useMemo(
    () => chunkContextPackage(activeText, Math.min(generatedPackage.destinationGuidanceChars, 24_000)),
    [activeText, generatedPackage.destinationGuidanceChars],
  );

  function togglePlatform(platform: PlatformId) {
    setEditedText(null);
    setSelectedPlatforms((prev) =>
      prev.includes(platform) ? prev.filter((p) => p !== platform) : [...prev, platform],
    );
  }

  function toggleConversation(id: string) {
    setEditedText(null);
    const current = selectedConvIds ?? conversations.map((c) => c.id);
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    setSelectedConvIds(next);
  }

  function toggleDecision(id: string) {
    setEditedText(null);
    const current = selectedDecisionIds ?? approvedDecisions.map((d) => d.id);
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    setSelectedDecisionIds(next);
  }

  function toggleQuestion(id: string) {
    setEditedText(null);
    const current = selectedQuestionIds ?? openQuestions.map((q) => q.id);
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    setSelectedQuestionIds(next);
  }

  function toggleExcerpt(messageId: string) {
    setEditedText(null);
    setSelectedExcerptIds((prev) =>
      prev.includes(messageId) ? prev.filter((x) => x !== messageId) : [...prev, messageId],
    );
  }

  async function handleCopy(textToCopy: string = activeText, label: string = 'Context package') {
    setActionError(null);
    setActionNotice(null);
    const ok = await copyTextSafely(textToCopy);
    if (ok) {
      setActionNotice(`${label} copied to clipboard (${textToCopy.length.toLocaleString()} chars).`);
    } else {
      setActionError('Clipboard write failed in this context. Select text in the preview box to copy manually.');
    }
  }

  function handleDownloadMarkdown() {
    setActionError(null);
    setActionNotice(null);
    const exported = buildIdeMarkdownExport(
      {
        project,
        conversations,
        messagesByConversation: messagesByConv,
        marks,
      },
      ideTarget,
      {
        outputMode,
        selectedPlatforms,
        selectedConversationIds: selectedConvIds ?? undefined,
        selectedApprovedDecisionIds: selectedDecisionIds ?? undefined,
        selectedOpenQuestionIds: selectedQuestionIds ?? undefined,
        selectedExcerptMessageIds: selectedExcerptIds,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        includeIntelligentSummary: includeSummary,
        includeGoalsAndConstraints,
        includeRelevantFiles,
        includeProgress,
      },
    );

    const contentToDownload =
      editedText !== null ? `${editedText}\n` : exported.markdown;
    const blob = new Blob([contentToDownload], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = exported.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    setActionNotice(
      `Downloaded ${exported.filename} (${contentToDownload.length.toLocaleString()} chars). ${exported.placementNote}`,
    );
  }

  async function handleInsertComposer() {
    setIsInserting(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const targetPlatform: SupportedActivePlatform | undefined =
        destination === 'chatgpt_composer'
          ? 'chatgpt'
          : destination === 'gemini_composer'
            ? 'gemini'
            : destination === 'claude_composer'
              ? 'claude'
              : undefined;

      const result = await onInsertComposer(activeText, targetPlatform);
      if (!result.ok) {
        setActionError(`${result.reason} Your edited preview is preserved below — use Copy package.`);
        return;
      }
      setActionNotice(
        `Inserted ${result.insertedChars.toLocaleString()} chars into ${PLATFORM_LABELS[result.platform]} composer (${result.selectorUsed}). Review and send manually when ready.`,
      );
    } catch (error) {
      setActionError(
        error instanceof Error
          ? `${error.message} Use Copy package instead.`
          : 'Failed to insert into active composer.',
      );
    } finally {
      setIsInserting(false);
    }
  }

  return (
    <section className="continuity-section" aria-label="Context continuity builder">
      <div className="library-header">
        <div>
          <h3>Context continuity &amp; handoff</h3>
          <p className="library-subtitle">
            Combine full chronological history, approved decisions, open questions, and excerpts for
            any AI assistant or IDE.
          </p>
        </div>
        <button
          type="button"
          className={`btn btn-sm ${isOpen ? 'btn-secondary' : 'btn-primary'}`}
          onClick={() => setIsOpen((prev) => !prev)}
        >
          {isOpen ? 'Hide continuity builder' : 'Build continuity package'}
        </button>
      </div>

      {isOpen && (
        <div className="continuity-body">
          {loadError && (
            <div className="alert alert-error" role="alert">
              <span>{loadError}</span>
            </div>
          )}

          {isLoading ? (
            <p className="field-hint">Loading project history and decisions...</p>
          ) : (
            <>
              <div className="continuity-controls-grid">
                <div className="field">
                  <label htmlFor="pkg-output-mode">Output mode</label>
                  <select
                    id="pkg-output-mode"
                    value={outputMode}
                    onChange={(event) => {
                      setEditedText(null);
                      setOutputMode(event.target.value as ContextOutputMode);
                    }}
                  >
                    {(Object.keys(OUTPUT_MODE_LABELS) as ContextOutputMode[]).map((modeKey) => (
                      <option key={modeKey} value={modeKey}>
                        {OUTPUT_MODE_LABELS[modeKey]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="pkg-destination">Destination</label>
                  <select
                    id="pkg-destination"
                    value={destination}
                    onChange={(event) => {
                      setEditedText(null);
                      setDestination(event.target.value as ContextDestination);
                    }}
                  >
                    {(Object.keys(DESTINATION_LABELS) as ContextDestination[]).map((destKey) => (
                      <option key={destKey} value={destKey}>
                        {DESTINATION_LABELS[destKey]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <details className="advanced-drawer">
                <summary>
                  <strong>More options (filter by AI, date, conversation, or excerpt)</strong>
                </summary>
                <div className="continuity-filter-box">
                  <div className="filter-group">
                  <span className="filter-label">Platforms:</span>
                  <div className="chip-row">
                    {SUPPORTED_PLATFORMS.map((plat) => (
                      <label key={plat} className="check-chip">
                        <input
                          type="checkbox"
                          checked={selectedPlatforms.includes(plat)}
                          onChange={() => togglePlatform(plat)}
                        />
                        <span>{PLATFORM_LABELS[plat]}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="continuity-controls-grid">
                  <div className="field">
                    <label htmlFor="pkg-date-from">From date (UTC, optional)</label>
                    <input
                      id="pkg-date-from"
                      type="date"
                      value={dateFrom}
                      onChange={(event) => {
                        setEditedText(null);
                        setDateFrom(event.target.value);
                      }}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="pkg-date-to">To date (UTC, optional)</label>
                    <input
                      id="pkg-date-to"
                      type="date"
                      value={dateTo}
                      onChange={(event) => {
                        setEditedText(null);
                        setDateTo(event.target.value);
                      }}
                    />
                  </div>
                </div>

                <div className="filter-group">
                  <span className="filter-label">Include context sections:</span>
                  <div className="chip-row">
                    <label className="check-chip">
                      <input
                        type="checkbox"
                        checked={includeSummary}
                        onChange={(e) => {
                          setEditedText(null);
                          setIncludeSummary(e.target.checked);
                        }}
                      />
                      <span>Local intelligence summary</span>
                    </label>
                    <label className="check-chip">
                      <input
                        type="checkbox"
                        checked={includeGoalsAndConstraints}
                        onChange={(e) => {
                          setEditedText(null);
                          setIncludeGoalsAndConstraints(e.target.checked);
                        }}
                      />
                      <span>Goals &amp; constraints</span>
                    </label>
                    <label className="check-chip">
                      <input
                        type="checkbox"
                        checked={includeRelevantFiles}
                        onChange={(e) => {
                          setEditedText(null);
                          setIncludeRelevantFiles(e.target.checked);
                        }}
                      />
                      <span>Relevant files</span>
                    </label>
                    <label className="check-chip">
                      <input
                        type="checkbox"
                        checked={includeProgress}
                        onChange={(e) => {
                          setEditedText(null);
                          setIncludeProgress(e.target.checked);
                        }}
                      />
                      <span>Progress notes</span>
                    </label>
                  </div>
                </div>

                {conversations.length > 0 && (
                  <details className="selector-details">
                    <summary>
                      Conversations ({(selectedConvIds ?? conversations.map((c) => c.id)).length}/
                      {conversations.length})
                    </summary>
                    <div className="selector-list">
                      {conversations.map((conv) => {
                        const checked =
                          selectedConvIds === null || selectedConvIds.includes(conv.id);
                        return (
                          <label key={conv.id} className="selector-row">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleConversation(conv.id)}
                            />
                            <span>
                              [{PLATFORM_LABELS[conv.platform]}] {conv.title} ({conv.messageCount}{' '}
                              msgs)
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </details>
                )}

                {approvedDecisions.length > 0 && (
                  <details className="selector-details">
                    <summary>
                      Approved decisions (
                      {(selectedDecisionIds ?? approvedDecisions.map((d) => d.id)).length}/
                      {approvedDecisions.length})
                    </summary>
                    <div className="selector-list">
                      {approvedDecisions.map((dec) => {
                        const checked =
                          selectedDecisionIds === null || selectedDecisionIds.includes(dec.id);
                        return (
                          <label key={dec.id} className="selector-row">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleDecision(dec.id)}
                            />
                            <span>{dec.statement}</span>
                          </label>
                        );
                      })}
                    </div>
                  </details>
                )}

                {openQuestions.length > 0 && (
                  <details className="selector-details">
                    <summary>
                      Open questions (
                      {(selectedQuestionIds ?? openQuestions.map((q) => q.id)).length}/
                      {openQuestions.length})
                    </summary>
                    <div className="selector-list">
                      {openQuestions.map((q) => {
                        const checked =
                          selectedQuestionIds === null || selectedQuestionIds.includes(q.id);
                        return (
                          <label key={q.id} className="selector-row">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleQuestion(q.id)}
                            />
                            <span>{q.statement}</span>
                          </label>
                        );
                      })}
                    </div>
                  </details>
                )}

                {allMessagesFlat.length > 0 && (
                  <details className="selector-details">
                    <summary>Source excerpts ({selectedExcerptIds.length} selected)</summary>
                    <div className="selector-list">
                      {allMessagesFlat.slice(0, 60).map(({ conversationTitle, message }) => (
                        <label key={message.id} className="selector-row">
                          <input
                            type="checkbox"
                            checked={selectedExcerptIds.includes(message.id)}
                            onChange={() => toggleExcerpt(message.id)}
                          />
                          <span>
                            [{PLATFORM_LABELS[message.platform]} {message.role} #
                            {message.order + 1} in {conversationTitle}]{' '}
                            {message.text.slice(0, 70)}
                          </span>
                        </label>
                      ))}
                    </div>
                  </details>
                )}
              </div>
              </details>

              <div className="package-stats-bar" role="status">
                <span>{generatedPackage.includedMessageCount} chronological msg(s)</span>
                <span>{generatedPackage.includedApprovedDecisionCount} approved decision(s)</span>
                <span>
                  {activeCharCount.toLocaleString()} chars &bull; {activeBytes.toLocaleString()}{' '}
                  bytes &bull; ~{activeTokens.toLocaleString()} approx tokens
                </span>
              </div>

              {activeCharCount > generatedPackage.destinationGuidanceChars && (
                <div className="alert alert-warning" role="alert">
                  <span>
                    {generatedPackage.sizeWarning ??
                      `Edited package (${activeCharCount.toLocaleString()} chars) exceeds recommended single-paste size (${generatedPackage.destinationGuidanceChars.toLocaleString()} chars). Use Multi-part chunks or Markdown download instead of truncating.`}
                  </span>
                </div>
              )}

              {actionNotice && (
                <div className="alert alert-info" role="status">
                  <span>{actionNotice}</span>
                </div>
              )}

              {actionError && (
                <div className="alert alert-error" role="alert">
                  <span>{actionError}</span>
                </div>
              )}

              <div className="field">
                <div className="brief-label-row">
                  <label htmlFor="pkg-preview-textarea">Package preview (editable before send/copy)</label>
                  {editedText !== null && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setEditedText(null)}
                    >
                      Reset to generated
                    </button>
                  )}
                </div>
                <textarea
                  id="pkg-preview-textarea"
                  rows={10}
                  value={activeText}
                  onChange={(event) => setEditedText(event.target.value)}
                />
              </div>

              <div className="continuity-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleCopy()}
                >
                  Copy package
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={isInserting}
                  onClick={() => void handleInsertComposer()}
                >
                  {isInserting ? 'Inserting...' : 'Insert into active composer'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowChunks((prev) => !prev)}
                >
                  {showChunks ? 'Hide chunks' : `Chunked transfer (${chunks.length} part${chunks.length === 1 ? '' : 's'})`}
                </button>
              </div>

              <div className="ide-export-row">
                <label htmlFor="ide-target-select">IDE Markdown target:</label>
                <select
                  id="ide-target-select"
                  value={ideTarget}
                  onChange={(event) => setIdeTarget(event.target.value as IdeTargetClient)}
                >
                  {(Object.keys(IDE_TARGET_LABELS) as IdeTargetClient[]).map((t) => (
                    <option key={t} value={t}>
                      {IDE_TARGET_LABELS[t]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleDownloadMarkdown}
                >
                  Download Markdown (.md)
                </button>
              </div>

              {showChunks && (
                <div className="chunks-list" role="region" aria-label="Chunked transfer parts">
                  <p className="field-hint">
                    Multi-part transfer splits long histories without dropping any messages. Paste
                    parts sequentially into the target assistant.
                  </p>
                  {chunks.map((chunk) => (
                    <div key={chunk.partNumber} className="chunk-item">
                      <span>
                        Part {chunk.partNumber} of {chunk.totalParts} ({chunk.charCount.toLocaleString()}{' '}
                        chars)
                      </span>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          void handleCopy(chunk.text, `Part ${chunk.partNumber} of ${chunk.totalParts}`)
                        }
                      >
                        Copy Part {chunk.partNumber}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
