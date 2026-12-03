import { ChangeEvent, useState } from 'react';
import {
  BackupConflictStrategy,
  BackupImportPreview,
  DevBridgeBackup,
  RestoreSummary,
} from '../domain/backup';
import { BackupRepository } from '../storage/backupRepository';

interface BackupRestorePanelProps {
  repository: BackupRepository;
  onRestored: () => Promise<void>;
  onClose: () => void;
}

const STRATEGY_LABELS: Record<
  BackupConflictStrategy,
  { title: string; description: string }
> = {
  skip: {
    title: 'Skip conflicts',
    description:
      'Keep all existing projects and conversations untouched; import only brand-new projects.',
  },
  merge: {
    title: 'Merge into existing',
    description:
      'Keep existing project names/briefs and add non-conflicting conversations from matching projects.',
  },
  overwrite: {
    title: 'Overwrite conflicting',
    description:
      'Replace conflicting existing projects and conversations with the backup versions while keeping unrelated projects.',
  },
};

export function BackupRestorePanel({
  repository,
  onRestored,
  onClose,
}: BackupRestorePanelProps) {
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [restoreStatus, setRestoreStatus] = useState<RestoreSummary | null>(null);

  const [pendingBackup, setPendingBackup] = useState<DevBridgeBackup | null>(null);
  const [preview, setPreview] = useState<BackupImportPreview | null>(null);
  const [strategy, setStrategy] = useState<BackupConflictStrategy>('skip');

  async function handleExport() {
    setIsBusy(true);
    setError(null);
    setExportStatus(null);
    try {
      const backup = await repository.exportBackup();
      const json = JSON.stringify(backup, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const dateStamp = backup.exportedAt.slice(0, 10);

      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `devbridge-backup-${dateStamp}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);

      setExportStatus(
        `Exported ${backup.data.projects.length} project(s), ${backup.data.conversations.length} conversation(s), and ${backup.data.messages.length} message(s).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export backup.');
    } finally {
      setIsBusy(false);
    }
  }

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setIsBusy(true);
    setError(null);
    setRestoreStatus(null);
    setPendingBackup(null);
    setPreview(null);

    try {
      const rawText = await file.text();
      const result = await repository.previewRestore(rawText);
      setPendingBackup(result.backup);
      setPreview(result.preview);
      setStrategy('skip');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid backup file.');
    } finally {
      setIsBusy(false);
    }
  }

  async function handleConfirmRestore() {
    if (!pendingBackup) return;
    setIsBusy(true);
    setError(null);
    try {
      const summary = await repository.applyRestore(pendingBackup, strategy);
      setPendingBackup(null);
      setPreview(null);
      setRestoreStatus(summary);
      await onRestored();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore backup.');
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <section className="card backup-card" aria-label="Backup and restore">
      <div className="form-header">
        <h2>JSON backup &amp; restore</h2>
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={isBusy}>
          Back to projects
        </button>
      </div>

      <p className="field-hint">
        Backups are stored as unencrypted JSON files on your device. Validate and review conflicts
        before confirming restore.
      </p>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="backup-block">
        <h3>Export local data</h3>
        <p className="field-hint">
          Downloads all projects, conversations, capture snapshots, and messages as JSON.
        </p>
        <button
          type="button"
          className="btn btn-primary"
          disabled={isBusy}
          onClick={() => void handleExport()}
        >
          Export JSON backup
        </button>
        {exportStatus && (
          <p className="field-hint" role="status">
            {exportStatus}
          </p>
        )}
      </div>

      <div className="backup-block">
        <h3>Restore from JSON backup</h3>
        <label htmlFor="backup-file-input" className="file-label">
          Select backup JSON file
        </label>
        <input
          id="backup-file-input"
          type="file"
          accept=".json,application/json"
          disabled={isBusy}
          onChange={(event) => void handleFileSelect(event)}
        />

        {preview && pendingBackup && (
          <div className="restore-preview" role="region" aria-label="Import preview">
            <h4>Import preview</h4>
            <ul className="preview-stats">
              <li>Backup exported: {new Date(preview.exportedAt).toLocaleString()}</li>
              <li>
                Incoming: {preview.incomingCounts.projects} project(s),{' '}
                {preview.incomingCounts.conversations} conversation(s),{' '}
                {preview.incomingCounts.captures} capture(s), {preview.incomingCounts.messages}{' '}
                message(s)
              </li>
              <li>
                New projects: {preview.newProjectsCount} &bull; Conflicting projects:{' '}
                {preview.conflictingProjects.length}
              </li>
              <li>
                New conversations: {preview.newConversationsCount} &bull; Conflicting
                conversations: {preview.conflictingConversationsCount}
              </li>
            </ul>

            {preview.conflictingProjects.length > 0 && (
              <div className="conflict-list">
                <strong>Conflicting projects:</strong>{' '}
                {preview.conflictingProjects
                  .map((c) => `${c.incoming.name} (${c.reason} match)`)
                  .join(', ')}
              </div>
            )}

            <fieldset className="strategy-group">
              <legend>Conflict handling</legend>
              {(['skip', 'merge', 'overwrite'] as const).map((option) => (
                <label key={option} className="strategy-option">
                  <input
                    type="radio"
                    name="restore-strategy"
                    value={option}
                    checked={strategy === option}
                    onChange={() => setStrategy(option)}
                    disabled={isBusy}
                  />
                  <span>
                    <strong>{STRATEGY_LABELS[option].title}:</strong>{' '}
                    {STRATEGY_LABELS[option].description}
                  </span>
                </label>
              ))}
            </fieldset>

            <div className="form-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={isBusy}
                onClick={() => void handleConfirmRestore()}
              >
                {isBusy ? 'Restoring...' : 'Confirm restore'}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={isBusy}
                onClick={() => {
                  setPendingBackup(null);
                  setPreview(null);
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {restoreStatus && (
          <div className="alert alert-info" role="status">
            <span>
              Restore complete ({restoreStatus.strategy}): added {restoreStatus.addedProjects}{' '}
              project(s), overwritten {restoreStatus.overwrittenProjects}, skipped{' '}
              {restoreStatus.skippedProjects}; added {restoreStatus.addedConversations}{' '}
              conversation(s).
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
