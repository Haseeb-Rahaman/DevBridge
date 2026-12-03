import { FormEvent, useState } from 'react';
import {
  UnifiedCaptureTabResult,
  captureActivePlatformTab,
} from '../capture/platformBridge';
import {
  CaptureDiffResult,
  DraftMessageInput,
  PLATFORM_LABELS,
  PlatformId,
  SUPPORTED_PLATFORMS,
} from '../domain/conversation';
import {
  PROJECT_NAME_MAX_LENGTH,
  Project,
  validateProjectName,
} from '../domain/project';
import { parseManualTranscript } from '../domain/transcriptImport';
import { ConversationRepository } from '../storage/conversationRepository';
import { ProjectRepository } from '../storage/projectRepository';

export type CaptureTabFn = () => Promise<UnifiedCaptureTabResult>;

interface CapturePreviewDraft {
  sourceKind: 'active_tab' | 'manual_transcript';
  platform: PlatformId;
  title: string;
  sourceUrl?: string;
  externalId?: string;
  status: 'complete' | 'partial';
  partialReason?: string;
  messages: DraftMessageInput[];
}

interface CapturePanelProps {
  projects: readonly Project[];
  defaultProjectId: string | null;
  projectRepository: ProjectRepository;
  conversationRepository: ConversationRepository;
  onCaptureTab?: CaptureTabFn;
  onSaved: (targetProjectId: string) => Promise<void>;
  onClose: () => void;
}

export function CapturePanel({
  projects,
  defaultProjectId,
  projectRepository,
  conversationRepository,
  onCaptureTab = () => captureActivePlatformTab(),
  onSaved,
  onClose,
}: CapturePanelProps) {
  const [mode, setMode] = useState<'tab' | 'paste'>('tab');
  const [isInspecting, setIsInspecting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [tabFeedback, setTabFeedback] = useState<string | null>(null);

  // Manual transcript form state
  const [pastePlatform, setPastePlatform] = useState<PlatformId>('chatgpt');
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteUrl, setPasteUrl] = useState('');
  const [pasteRaw, setPasteRaw] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);

  // Shared preview & target project state
  const [preview, setPreview] = useState<CapturePreviewDraft | null>(null);
  const [editableTitle, setEditableTitle] = useState('');
  const [targetMode, setTargetMode] = useState<'existing' | 'new'>(
    projects.length > 0 ? 'existing' : 'new',
  );
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    defaultProjectId ?? projects[0]?.id ?? '',
  );
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectBrief, setNewProjectBrief] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedOutcome, setSavedOutcome] = useState<{
    projectId: string;
    projectName: string;
    result: CaptureDiffResult;
  } | null>(null);

  async function handleInspectActiveTab() {
    setIsInspecting(true);
    setTabFeedback(null);
    setSaveError(null);
    setSavedOutcome(null);
    try {
      const outcome = await onCaptureTab();
      if (outcome.kind !== 'extracted') {
        setTabFeedback(outcome.reason);
        setPreview(null);
        return;
      }

      setPreview({
        sourceKind: 'active_tab',
        platform: outcome.platform,
        title: outcome.title,
        sourceUrl: outcome.sourceUrl,
        externalId: outcome.externalId,
        status: outcome.status,
        partialReason: outcome.partialReason,
        messages: outcome.messages,
      });
      setEditableTitle(outcome.title);
      setTargetMode(projects.length > 0 ? 'existing' : 'new');
      setSelectedProjectId((prev) =>
        prev && projects.some((p) => p.id === prev)
          ? prev
          : (defaultProjectId ?? projects[0]?.id ?? ''),
      );
    } catch (error) {
      setTabFeedback(
        error instanceof Error ? error.message : 'Unable to inspect active tab.',
      );
    } finally {
      setIsInspecting(false);
    }
  }

  function handlePreviewTranscript(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasteError(null);
    setSaveError(null);
    setSavedOutcome(null);

    try {
      const parsed = parseManualTranscript({
        platform: pastePlatform,
        title: pasteTitle,
        sourceUrl: pasteUrl,
        rawTranscript: pasteRaw,
      });

      setPreview({
        sourceKind: 'manual_transcript',
        platform: parsed.platform,
        title: parsed.title,
        sourceUrl: parsed.sourceUrl,
        status: 'complete',
        messages: parsed.messages,
      });
      setEditableTitle(parsed.title);
      setTargetMode(projects.length > 0 ? 'existing' : 'new');
      setSelectedProjectId((prev) =>
        prev && projects.some((p) => p.id === prev)
          ? prev
          : (defaultProjectId ?? projects[0]?.id ?? ''),
      );
    } catch (error) {
      setPasteError(
        error instanceof Error ? error.message : 'Unable to parse transcript.',
      );
    }
  }

  async function handleConfirmSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!preview) return;

    setSaveError(null);
    const trimmedTitle = editableTitle.trim();
    if (!trimmedTitle) {
      setSaveError('Conversation title is required.');
      return;
    }

    if (targetMode === 'new') {
      const nameErr = validateProjectName(newProjectName, projects);
      if (nameErr) {
        setSaveError(nameErr);
        return;
      }
    } else if (!selectedProjectId) {
      setSaveError('Select a target project or create a new one.');
      return;
    }

    setIsSaving(true);
    try {
      let targetProject: Project;
      if (targetMode === 'new') {
        targetProject = await projectRepository.createProject({
          name: newProjectName,
          brief: newProjectBrief,
        });
      } else {
        const found = projects.find((p) => p.id === selectedProjectId);
        if (!found) {
          throw new Error('Selected project could not be found.');
        }
        targetProject = found;
      }

      const result = await conversationRepository.saveCapture({
        projectId: targetProject.id,
        platform: preview.platform,
        title: trimmedTitle,
        sourceUrl: preview.sourceUrl,
        externalId: preview.externalId,
        status: preview.status,
        messages: preview.messages,
      });

      setSavedOutcome({
        projectId: targetProject.id,
        projectName: targetProject.name,
        result,
      });
      setPreview(null);
      await onSaved(targetProject.id);
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : 'Failed to save conversation.',
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="card capture-card" aria-label="Capture or import conversation">
      <div className="form-header">
        <h2>Save conversation to project</h2>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onClose}
          disabled={isInspecting || isSaving}
        >
          Back to projects
        </button>
      </div>

      {savedOutcome ? (
        <div className="capture-saved" role="status">
          <div className="alert alert-info">
            <span>
              <strong>Saved to &ldquo;{savedOutcome.projectName}&rdquo;:</strong>{' '}
              {savedOutcome.result.explanation}
            </span>
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-primary" onClick={onClose}>
              View in project
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setSavedOutcome(null);
                setTabFeedback(null);
              }}
            >
              Capture another
            </button>
          </div>
        </div>
      ) : preview ? (
        <form className="capture-preview" onSubmit={(e) => void handleConfirmSave(e)} noValidate>
          <div className="preview-summary-bar">
            <span className="platform-badge">{PLATFORM_LABELS[preview.platform]}</span>
            <span
              className={`status-badge ${preview.status === 'partial' ? 'status-partial' : 'status-complete'}`}
            >
              {preview.status === 'partial' ? 'Partial capture' : 'Complete'}
            </span>
            <span className="preview-count">
              {preview.messages.length} message{preview.messages.length === 1 ? '' : 's'}
            </span>
          </div>

          {preview.status === 'partial' && preview.partialReason && (
            <div className="alert alert-warning" role="alert">
              <span>{preview.partialReason}</span>
            </div>
          )}

          {saveError && (
            <div className="alert alert-error" role="alert">
              <span>{saveError}</span>
            </div>
          )}

          <div className="field">
            <label htmlFor="capture-title-input">Conversation title</label>
            <input
              id="capture-title-input"
              type="text"
              value={editableTitle}
              onChange={(event) => setEditableTitle(event.target.value)}
              disabled={isSaving}
            />
          </div>

          {preview.sourceUrl && (
            <div className="source-ref">Source: {preview.sourceUrl}</div>
          )}

          <div className="preview-messages-box" aria-label="Extracted messages preview">
            <ol className="message-list">
              {preview.messages.map((msg, idx) => (
                <li key={idx} className={`message-card role-${msg.role}`}>
                  <div className="message-header">
                    <span className="role-badge">{msg.role}</span>
                    <span className="message-meta">#{idx + 1}</span>
                  </div>
                  <pre className="message-text">{msg.text}</pre>
                </li>
              ))}
            </ol>
          </div>

          <fieldset className="strategy-group">
            <legend>Target project</legend>
            {projects.length > 0 && (
              <label className="strategy-option">
                <input
                  type="radio"
                  name="target-project-mode"
                  value="existing"
                  checked={targetMode === 'existing'}
                  onChange={() => setTargetMode('existing')}
                  disabled={isSaving}
                />
                <span>Save into existing project</span>
              </label>
            )}

            {targetMode === 'existing' && projects.length > 0 && (
              <div className="target-select-wrap">
                <label htmlFor="capture-project-select" className="sr-only">
                  Select project
                </label>
                <select
                  id="capture-project-select"
                  value={selectedProjectId}
                  onChange={(event) => setSelectedProjectId(event.target.value)}
                  disabled={isSaving}
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <label className="strategy-option">
              <input
                type="radio"
                name="target-project-mode"
                value="new"
                checked={targetMode === 'new'}
                onChange={() => setTargetMode('new')}
                disabled={isSaving}
              />
              <span>Create a new project</span>
            </label>

            {targetMode === 'new' && (
              <div className="new-project-inline">
                <div className="field">
                  <label htmlFor="capture-new-project-name">New project name</label>
                  <input
                    id="capture-new-project-name"
                    type="text"
                    maxLength={PROJECT_NAME_MAX_LENGTH + 20}
                    value={newProjectName}
                    onChange={(event) => setNewProjectName(event.target.value)}
                    disabled={isSaving}
                  />
                </div>
                <div className="field">
                  <label htmlFor="capture-new-project-brief">Brief (optional)</label>
                  <textarea
                    id="capture-new-project-brief"
                    rows={2}
                    value={newProjectBrief}
                    onChange={(event) => setNewProjectBrief(event.target.value)}
                    disabled={isSaving}
                  />
                </div>
              </div>
            )}
          </fieldset>

          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={isSaving}>
              {isSaving ? 'Saving...' : 'Confirm & save to project'}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={isSaving}
              onClick={() => {
                setPreview(null);
                setSaveError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="capture-modes">
          <div className="mode-tabs" role="tablist" aria-label="Capture method">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'tab'}
              className={`btn btn-sm ${mode === 'tab' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setMode('tab');
                setPasteError(null);
              }}
            >
              Capture AI tab
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'paste'}
              className={`btn btn-sm ${mode === 'paste' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setMode('paste');
                setTabFeedback(null);
              }}
            >
              Paste transcript
            </button>
          </div>

          {mode === 'tab' ? (
            <div className="capture-tab-pane">
              <p className="field-hint">
                Reads the currently active AI chat tab (ChatGPT, Gemini, or Claude) only when you
                click below. Never captures automatically, intercepts network traffic, or clicks Send.
              </p>

              {tabFeedback && (
                <div className="alert alert-error" role="alert">
                  <span>{tabFeedback}</span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setMode('paste');
                      setTabFeedback(null);
                    }}
                  >
                    Use Paste transcript
                  </button>
                </div>
              )}

              <div className="form-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={isInspecting}
                  onClick={() => void handleInspectActiveTab()}
                >
                  {isInspecting
                    ? 'Inspecting tab...'
                    : 'Inspect active AI tab (ChatGPT / Gemini / Claude)'}
                </button>
              </div>
            </div>
          ) : (
            <form className="paste-form" onSubmit={handlePreviewTranscript} noValidate>
              <p className="field-hint">
                Manual fallback for any conversation. Prefix turns with <code>You:</code> and{' '}
                <code>ChatGPT:</code> (or <code>Claude:</code>, <code>Gemini:</code>,{' '}
                <code>Assistant:</code>, <code>System:</code>).
              </p>

              {pasteError && (
                <div className="alert alert-error" role="alert">
                  <span>{pasteError}</span>
                </div>
              )}

              <div className="paste-meta-grid">
                <div className="field">
                  <label htmlFor="paste-platform-select">Source platform</label>
                  <select
                    id="paste-platform-select"
                    value={pastePlatform}
                    onChange={(event) => setPastePlatform(event.target.value as PlatformId)}
                  >
                    {SUPPORTED_PLATFORMS.map((platform) => (
                      <option key={platform} value={platform}>
                        {PLATFORM_LABELS[platform]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="paste-title-input">Title (optional)</label>
                  <input
                    id="paste-title-input"
                    type="text"
                    placeholder="Auto-derived from first turn if blank"
                    value={pasteTitle}
                    onChange={(event) => setPasteTitle(event.target.value)}
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="paste-url-input">Source URL (optional)</label>
                <input
                  id="paste-url-input"
                  type="text"
                  placeholder="https://chatgpt.com/c/..."
                  value={pasteUrl}
                  onChange={(event) => setPasteUrl(event.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="paste-transcript-input">Transcript</label>
                <textarea
                  id="paste-transcript-input"
                  rows={8}
                  placeholder={'You: How should we handle auth?\nChatGPT: Use PKCE without implicit tokens.'}
                  value={pasteRaw}
                  onChange={(event) => setPasteRaw(event.target.value)}
                />
              </div>

              <div className="form-actions">
                <button type="submit" className="btn btn-primary">
                  Preview transcript
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
