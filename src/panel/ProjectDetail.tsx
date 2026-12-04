import { FormEvent, useEffect, useState } from 'react';
import {
  PROJECT_BRIEF_MAX_LENGTH,
  PROJECT_NAME_MAX_LENGTH,
  PROJECT_PROGRESS_MAX_LENGTH,
  Project,
  ProjectContinuityInput,
  normalizeProjectBrief,
  validateProjectBrief,
  validateProjectName,
} from '../domain/project';
import { ConversationRepository } from '../storage/conversationRepository';
import { FileRepository } from '../storage/fileRepository';
import { MarkRepository } from '../storage/markRepository';
import { ContextPackagePanel, InsertComposerFn } from './ContextPackagePanel';
import { ConversationLibrary } from './ConversationLibrary';
import { DecisionLedgerPanel } from './DecisionLedgerPanel';
import { ProjectFilesPanel } from './ProjectFilesPanel';

interface ProjectDetailProps {
  project: Project;
  allProjects: readonly Project[];
  isBusy: boolean;
  conversationRepository: ConversationRepository;
  markRepository: MarkRepository;
  fileRepository?: FileRepository;
  advancedMode?: boolean;
  externalRefreshTrigger?: number;
  onInsertComposer?: InsertComposerFn;
  onLibraryChanged?: () => void;
  onRename: (projectId: string, newName: string) => Promise<boolean>;
  onSaveBrief: (projectId: string, newBrief: string) => Promise<boolean>;
  onSaveContinuity?: (projectId: string, input: ProjectContinuityInput) => Promise<boolean>;
  onDelete: (projectId: string) => Promise<boolean>;
}

export function ProjectDetail({
  project,
  allProjects,
  isBusy,
  conversationRepository,
  markRepository,
  fileRepository,
  advancedMode = false,
  externalRefreshTrigger = 0,
  onLibraryChanged,
  onRename,
  onSaveBrief,
  onSaveContinuity,
  onDelete,
  onInsertComposer,
}: ProjectDetailProps) {
  const [activeTab, setActiveTab] = useState<'timeline' | 'files'>('timeline');
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState(project.name);
  const [renameTouched, setRenameTouched] = useState(false);

  const [briefDraft, setBriefDraft] = useState(project.brief);
  const [briefSavedNotice, setBriefSavedNotice] = useState(false);

  const [showContinuityMeta, setShowContinuityMeta] = useState(false);
  const [goalsDraft, setGoalsDraft] = useState((project.goals ?? []).join('\n'));
  const [constraintsDraft, setConstraintsDraft] = useState((project.constraints ?? []).join('\n'));
  const [filesDraft, setFilesDraft] = useState((project.relevantFiles ?? []).join('\n'));
  const [progressDraft, setProgressDraft] = useState(project.progressSummary ?? '');
  const [continuitySavedNotice, setContinuitySavedNotice] = useState(false);

  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [ledgerRefreshTrigger, setLedgerRefreshTrigger] = useState(0);
  const [fileCount, setFileCount] = useState(0);

  useEffect(() => {
    if (!fileRepository) return;
    let cancelled = false;
    void fileRepository
      .listFilesByProject(project.id)
      .then((list) => {
        if (!cancelled) setFileCount(list.length);
      })
      .catch(() => {
        // Ignore transient read errors on badge count.
      });
    return () => {
      cancelled = true;
    };
  }, [externalRefreshTrigger, fileRepository, ledgerRefreshTrigger, project.id]);

  const renameError =
    isRenaming && renameTouched
      ? validateProjectName(renameDraft, allProjects, project.id)
      : null;

  const briefError = validateProjectBrief(briefDraft);
  const briefDirty = normalizeProjectBrief(briefDraft) !== project.brief;

  async function handleRenameSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRenameTouched(true);
    const error = validateProjectName(renameDraft, allProjects, project.id);
    if (error) {
      return;
    }
    const ok = await onRename(project.id, renameDraft);
    if (ok) {
      setIsRenaming(false);
      setRenameTouched(false);
    }
  }

  async function handleBriefSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (briefError) {
      return;
    }
    const ok = await onSaveBrief(project.id, briefDraft);
    if (ok) {
      setBriefSavedNotice(true);
    }
  }

  async function handleConfirmDelete() {
    await onDelete(project.id);
  }

  return (
    <section className="card detail-card" aria-label={`Project ${project.name}`}>
      <div className="detail-header">
        {isRenaming ? (
          <form className="rename-form" onSubmit={handleRenameSubmit} noValidate>
            <label htmlFor="rename-project-input" className="sr-only">
              Project name
            </label>
            <div className="rename-row">
              <input
                id="rename-project-input"
                type="text"
                value={renameDraft}
                maxLength={PROJECT_NAME_MAX_LENGTH + 20}
                onChange={(event) => {
                  setRenameDraft(event.target.value);
                  if (!renameTouched) setRenameTouched(true);
                }}
                aria-invalid={Boolean(renameError)}
                aria-describedby={renameError ? 'rename-project-error' : undefined}
                disabled={isBusy}
                autoFocus
              />
              <button type="submit" className="btn btn-primary" disabled={isBusy}>
                Save name
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={isBusy}
                onClick={() => {
                  setIsRenaming(false);
                  setRenameDraft(project.name);
                  setRenameTouched(false);
                }}
              >
                Cancel
              </button>
            </div>
            {renameError && (
              <p id="rename-project-error" className="field-error" role="alert">
                {renameError}
              </p>
            )}
          </form>
        ) : (
          <div className="title-row">
            <div>
              <h2>{project.name}</h2>
              {!advancedMode && project.brief && (
                <p className="field-hint">{project.brief}</p>
              )}
            </div>
            {advancedMode && (
              <div className="title-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={isBusy}
                  onClick={() => {
                    setIsRenaming(true);
                    setRenameDraft(project.name);
                    setRenameTouched(false);
                  }}
                >
                  Rename
                </button>
                <button
                  type="button"
                  className="btn btn-danger-outline"
                  disabled={isBusy}
                  onClick={() => setConfirmingDelete(true)}
                >
                  Delete
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {confirmingDelete && advancedMode && (
        <div className="delete-confirm" role="alertdialog" aria-labelledby="delete-confirm-title">
          <h3 id="delete-confirm-title">Delete &ldquo;{project.name}&rdquo;?</h3>
          <p>
            This permanently removes this project, its brief, and any saved conversations,
            captures, files, and decision records stored under it in local browser storage. This
            action cannot be undone.
          </p>
          <div className="delete-confirm-actions">
            <button
              type="button"
              className="btn btn-danger"
              disabled={isBusy}
              onClick={handleConfirmDelete}
            >
              {isBusy ? 'Deleting...' : 'Confirm delete'}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={isBusy}
              onClick={() => setConfirmingDelete(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {advancedMode && (
        <>
          <form className="brief-form" onSubmit={handleBriefSubmit} noValidate>
            <div className="brief-label-row">
              <label htmlFor="project-brief-input">Project brief</label>
              <span className="brief-status">
                {briefDirty
                  ? 'Unsaved changes'
                  : briefSavedNotice
                    ? 'Saved locally'
                    : 'Up to date'}
              </span>
            </div>

            <textarea
              id="project-brief-input"
              rows={6}
              value={briefDraft}
              placeholder="Describe your repository goals, architecture constraints, or current focus..."
              onChange={(event) => {
                setBriefDraft(event.target.value);
                if (briefSavedNotice) setBriefSavedNotice(false);
              }}
              aria-invalid={Boolean(briefError)}
              aria-describedby={briefError ? 'project-brief-error' : undefined}
              disabled={isBusy}
            />

            <div className="field-meta">
              <span
                id="project-brief-error"
                className={briefError ? 'field-error' : 'field-hint'}
                role={briefError ? 'alert' : undefined}
              >
                {briefError ?? 'Stored locally in IndexedDB on this browser profile.'}
              </span>
              <span className="char-count">
                {normalizeProjectBrief(briefDraft).length}/{PROJECT_BRIEF_MAX_LENGTH}
              </span>
            </div>

            <div className="form-actions">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={isBusy || !briefDirty || Boolean(briefError)}
              >
                {isBusy ? 'Saving...' : 'Save brief'}
              </button>
              {briefDirty && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={isBusy}
                  onClick={() => setBriefDraft(project.brief)}
                >
                  Discard changes
                </button>
              )}
            </div>
          </form>

          <div className="meta-footer">
            <span>Created: {new Date(project.createdAt).toLocaleString()}</span>
            <span>Updated: {new Date(project.updatedAt).toLocaleString()}</span>
          </div>

          {onSaveContinuity && (
            <div className="continuity-meta-block">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowContinuityMeta((prev) => !prev)}
              >
                {showContinuityMeta
                  ? 'Hide goals, constraints & files'
                  : 'Goals, constraints, files & progress'}
              </button>

              {showContinuityMeta && (
                <form
                  className="mark-inline-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void onSaveContinuity(project.id, {
                      goals: goalsDraft.split('\n'),
                      constraints: constraintsDraft.split('\n'),
                      relevantFiles: filesDraft.split('\n'),
                      progressSummary: progressDraft,
                    }).then((ok) => {
                      if (ok) setContinuitySavedNotice(true);
                    });
                  }}
                >
                  <label htmlFor="continuity-goals">Project goals (one per line)</label>
                  <textarea
                    id="continuity-goals"
                    rows={2}
                    value={goalsDraft}
                    onChange={(e) => {
                      setGoalsDraft(e.target.value);
                      setContinuitySavedNotice(false);
                    }}
                  />
                  <label htmlFor="continuity-constraints">Constraints (one per line)</label>
                  <textarea
                    id="continuity-constraints"
                    rows={2}
                    value={constraintsDraft}
                    onChange={(e) => {
                      setConstraintsDraft(e.target.value);
                      setContinuitySavedNotice(false);
                    }}
                  />
                  <label htmlFor="continuity-files">Relevant files (one path per line)</label>
                  <textarea
                    id="continuity-files"
                    rows={2}
                    placeholder="src/domain/contextPackage.ts"
                    value={filesDraft}
                    onChange={(e) => {
                      setFilesDraft(e.target.value);
                      setContinuitySavedNotice(false);
                    }}
                  />
                  <label htmlFor="continuity-progress">Implementation progress</label>
                  <textarea
                    id="continuity-progress"
                    rows={2}
                    maxLength={PROJECT_PROGRESS_MAX_LENGTH}
                    value={progressDraft}
                    onChange={(e) => {
                      setProgressDraft(e.target.value);
                      setContinuitySavedNotice(false);
                    }}
                  />
                  <div className="form-actions">
                    <button type="submit" className="btn btn-primary btn-sm" disabled={isBusy}>
                      Save continuity context
                    </button>
                    {continuitySavedNotice && (
                      <span className="field-hint">Continuity metadata saved.</span>
                    )}
                  </div>
                </form>
              )}
            </div>
          )}

          <ContextPackagePanel
            key={`pkg-${project.id}`}
            project={project}
            conversationRepository={conversationRepository}
            markRepository={markRepository}
            fileRepository={fileRepository}
            refreshTrigger={ledgerRefreshTrigger + externalRefreshTrigger}
            onInsertComposer={onInsertComposer}
          />

          <DecisionLedgerPanel
            key={`ledger-${project.id}`}
            projectId={project.id}
            repository={markRepository}
            refreshTrigger={ledgerRefreshTrigger + externalRefreshTrigger}
            onLedgerChanged={() => {
              setLedgerRefreshTrigger((n) => n + 1);
              onLibraryChanged?.();
            }}
          />
        </>
      )}

      <div className="workspace-tabs" role="tablist" aria-label="Project workspace tabs">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'timeline'}
          className={`btn btn-sm ${activeTab === 'timeline' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveTab('timeline')}
        >
          Timeline
        </button>
        {fileRepository && (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'files'}
            className={`btn btn-sm ${activeTab === 'files' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveTab('files')}
          >
            Files ({fileCount})
          </button>
        )}
      </div>

      {activeTab === 'files' && fileRepository ? (
        <ProjectFilesPanel
          key={`files-${project.id}`}
          projectId={project.id}
          repository={fileRepository}
          refreshTrigger={ledgerRefreshTrigger + externalRefreshTrigger}
          onFilesChanged={() => {
            setLedgerRefreshTrigger((n) => n + 1);
            onLibraryChanged?.();
          }}
        />
      ) : (
        <ConversationLibrary
          key={project.id}
          projectId={project.id}
          repository={conversationRepository}
          markRepository={markRepository}
          refreshTrigger={ledgerRefreshTrigger + externalRefreshTrigger}
          onLibraryChanged={() => {
            setLedgerRefreshTrigger((n) => n + 1);
            onLibraryChanged?.();
          }}
          onMarksChanged={() => {
            setLedgerRefreshTrigger((n) => n + 1);
            onLibraryChanged?.();
          }}
        />
      )}
    </section>
  );
}
