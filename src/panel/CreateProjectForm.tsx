import { FormEvent, useState } from 'react';
import {
  PROJECT_BRIEF_MAX_LENGTH,
  PROJECT_NAME_MAX_LENGTH,
  Project,
  normalizeProjectBrief,
  normalizeProjectName,
  validateProjectBrief,
  validateProjectName,
} from '../domain/project';

interface CreateProjectFormProps {
  existingProjects: readonly Project[];
  isSubmitting: boolean;
  serverError: string | null;
  onCreate: (input: { name: string; brief: string }) => Promise<void>;
  onCancel?: () => void;
}

export function CreateProjectForm({
  existingProjects,
  isSubmitting,
  serverError,
  onCreate,
  onCancel,
}: CreateProjectFormProps) {
  const [name, setName] = useState('');
  const [brief, setBrief] = useState('');
  const [touched, setTouched] = useState(false);

  const nameError = touched ? validateProjectName(name, existingProjects) : null;
  const briefError = touched ? validateProjectBrief(brief) : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(true);

    const nextNameError = validateProjectName(name, existingProjects);
    const nextBriefError = validateProjectBrief(brief);
    if (nextNameError || nextBriefError) {
      return;
    }

    await onCreate({ name, brief });
  }

  return (
    <form className="card form-card" onSubmit={handleSubmit} noValidate>
      <div className="form-header">
        <h2>New project</h2>
        {onCancel && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onCancel}
            disabled={isSubmitting}
          >
            Cancel
          </button>
        )}
      </div>

      {serverError && (
        <div className="alert alert-error" role="alert">
          {serverError}
        </div>
      )}

      <div className="field">
        <label htmlFor="new-project-name">
          Project name <span className="required">*</span>
        </label>
        <input
          id="new-project-name"
          type="text"
          value={name}
          maxLength={PROJECT_NAME_MAX_LENGTH + 20}
          placeholder="e.g. Auth Migration or Checkout Redesign"
          onChange={(event) => {
            setName(event.target.value);
            if (!touched) setTouched(true);
          }}
          aria-invalid={Boolean(nameError)}
          aria-describedby={nameError ? 'new-project-name-error' : undefined}
          disabled={isSubmitting}
          autoFocus
        />
        <div className="field-meta">
          <span
            id="new-project-name-error"
            className={nameError ? 'field-error' : 'field-hint'}
            role={nameError ? 'alert' : undefined}
          >
            {nameError ?? 'Required, unique project name.'}
          </span>
          <span className="char-count">
            {normalizeProjectName(name).length}/{PROJECT_NAME_MAX_LENGTH}
          </span>
        </div>
      </div>

      <div className="field">
        <label htmlFor="new-project-brief">Project brief (optional)</label>
        <textarea
          id="new-project-brief"
          rows={4}
          value={brief}
          placeholder="Short summary of goals, constraints, and tech stack..."
          onChange={(event) => {
            setBrief(event.target.value);
            if (!touched) setTouched(true);
          }}
          aria-invalid={Boolean(briefError)}
          aria-describedby={briefError ? 'new-project-brief-error' : undefined}
          disabled={isSubmitting}
        />
        <div className="field-meta">
          <span
            id="new-project-brief-error"
            className={briefError ? 'field-error' : 'field-hint'}
            role={briefError ? 'alert' : undefined}
          >
            {briefError ?? 'Included as context when working across assistants.'}
          </span>
          <span className="char-count">
            {normalizeProjectBrief(brief).length}/{PROJECT_BRIEF_MAX_LENGTH}
          </span>
        </div>
      </div>

      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
          {isSubmitting ? 'Creating...' : 'Create project'}
        </button>
      </div>
    </form>
  );
}
