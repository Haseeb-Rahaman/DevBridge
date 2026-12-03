import { FormEvent, useState } from 'react';
import {
  PROJECT_BRIEF_MAX_LENGTH,
  PROJECT_NAME_MAX_LENGTH,
  Project,
  normalizeProjectBrief,
  validateProjectBrief,
  validateProjectName,
} from '../domain/project';
import { ConversationRepository } from '../storage/conversationRepository';
import { ConversationLibrary } from './ConversationLibrary';

interface ProjectDetailProps {
  project: Project;
  allProjects: readonly Project[];
  isBusy: boolean;
  conversationRepository: ConversationRepository;
  onLibraryChanged?: () => void;
  onRename: (projectId: string, newName: string) => Promise<boolean>;
  onSaveBrief: (projectId: string, newBrief: string) => Promise<boolean>;
  onDelete: (projectId: string) => Promise<boolean>;
}

export function ProjectDetail({
  project,
  allProjects,
  isBusy,
  conversationRepository,
  onLibraryChanged,
  onRename,
  onSaveBrief,
  onDelete,
}: ProjectDetailProps) {
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState(project.name);
  const [renameTouched, setRenameTouched] = useState(false);

  const [briefDraft, setBriefDraft] = useState(project.brief);
  const [briefSavedNotice, setBriefSavedNotice] = useState(false);

  const [confirmingDelete, setConfirmingDelete] = useState(false);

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
            <h2>{project.name}</h2>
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
          </div>
        )}
      </div>

      {confirmingDelete && (
        <div className="delete-confirm" role="alertdialog" aria-labelledby="delete-confirm-title">
          <h3 id="delete-confirm-title">Delete &ldquo;{project.name}&rdquo;?</h3>
          <p>
            This permanently removes this project, its brief, and any saved conversations,
            captures, and decision records stored under it in local browser storage. This action
            cannot be undone.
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

      <ConversationLibrary
        key={project.id}
        projectId={project.id}
        repository={conversationRepository}
        onLibraryChanged={onLibraryChanged}
      />
    </section>
  );
}
