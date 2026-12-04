import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import {
  PROJECT_FILE_SOURCE_LABELS,
  ProjectFile,
  inferMimeTypeFromFileName,
} from '../domain/projectFile';
import { FileRepository } from '../storage/fileRepository';
import { copyTextToClipboard } from './clipboard';

interface ProjectFilesPanelProps {
  projectId: string;
  repository: FileRepository;
  refreshTrigger?: number;
  onFilesChanged?: () => void;
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function ProjectFilesPanel({
  projectId,
  repository,
  refreshTrigger = 0,
  onFilesChanged,
}: ProjectFilesPanelProps) {
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [expandedFileId, setExpandedFileId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showPasteForm, setShowPasteForm] = useState(false);
  const [pasteName, setPasteName] = useState('');
  const [pasteContent, setPasteContent] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void repository
      .listFilesByProject(projectId)
      .then((list) => {
        if (cancelled) return;
        setFiles(list);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load saved project files.');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [projectId, refreshTrigger, repository]);

  async function refreshFilesList() {
    const updated = await repository.listFilesByProject(projectId);
    setFiles(updated);
    onFilesChanged?.();
  }

  async function handleFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const fileList = event.target.files;
    if (!fileList || fileList.length === 0) return;

    setIsBusy(true);
    setNotice(null);
    setError(null);
    let createdCount = 0;
    let updatedCount = 0;
    try {
      for (const picked of Array.from(fileList)) {
        const text = await picked.text();
        const res = await repository.saveFile({
          projectId,
          name: picked.name,
          mimeType: picked.type || inferMimeTypeFromFileName(picked.name),
          content: text,
          source: 'upload',
          sourceLabel: 'Added from device',
        });
        if (res.outcome === 'created') createdCount += 1;
        else if (res.outcome === 'updated') updatedCount += 1;
      }
      await refreshFilesList();
      if (createdCount > 0 || updatedCount > 0) {
        setNotice(
          `Saved ${createdCount + updatedCount} file(s) locally — included automatically when loading context.`,
        );
      } else {
        setNotice('Selected file(s) already up to date in this project.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read or save selected file.');
    } finally {
      event.target.value = '';
      setIsBusy(false);
    }
  }

  async function handleSavePastedDoc(event: FormEvent) {
    event.preventDefault();
    setIsBusy(true);
    setNotice(null);
    setError(null);
    try {
      const targetName = pasteName.trim() || 'shared-doc.md';
      const res = await repository.saveFile({
        projectId,
        name: targetName,
        content: pasteContent,
        source: 'other',
        sourceLabel: 'Pasted doc / artifact',
      });
      await refreshFilesList();
      setExpandedFileId(res.file.id);
      setPasteName('');
      setPasteContent('');
      setShowPasteForm(false);
      setNotice(
        res.outcome === 'unchanged'
          ? `"${res.file.name}" is already saved and up to date.`
          : `Saved "${res.file.name}" to project files.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save pasted doc.');
    } finally {
      setIsBusy(false);
    }
  }

  async function handleCopyFile(file: ProjectFile) {
    setNotice(null);
    setError(null);
    const ok = await copyTextToClipboard(file.content);
    if (ok) {
      setNotice(`Copied "${file.name}" (${file.content.length.toLocaleString()} chars).`);
    } else {
      setError('Clipboard copy failed. Open View to copy manually.');
    }
  }

  function handleDownloadFile(file: ProjectFile) {
    const blob = new Blob([file.content], { type: `${file.mimeType};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handleDeleteFile(fileId: string, fileName: string) {
    setIsBusy(true);
    setNotice(null);
    setError(null);
    try {
      await repository.deleteFile(fileId);
      setConfirmDeleteId(null);
      if (expandedFileId === fileId) setExpandedFileId(null);
      await refreshFilesList();
      setNotice(`Removed "${fileName}" from project files.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove file.');
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <section className="files-panel" aria-label="Project shared files">
      <div className="files-toolbar">
        <div>
          <h3>Shared Project Files ({files.length})</h3>
          <p className="field-hint">
            All saved docs &amp; code here are shared automatically when you click{' '}
            <strong>Load context</strong>.
          </p>
        </div>
        <div className="files-toolbar-actions">
          <label className="btn btn-primary btn-sm file-upload-btn">
            + Add file
            <input
              type="file"
              multiple
              accept=".txt,.md,.markdown,.json,.csv,.ino,.cpp,.c,.h,.hpp,.py,.js,.jsx,.ts,.tsx,.html,.css,.yaml,.yml,.xml,.sql,.sh"
              disabled={isBusy}
              onChange={(e) => void handleFileUpload(e)}
            />
          </label>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={isBusy}
            onClick={() => setShowPasteForm((prev) => !prev)}
          >
            {showPasteForm ? 'Cancel' : '+ Paste doc'}
          </button>
        </div>
      </div>

      {notice && (
        <div className="alert alert-info" role="status">
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
        </div>
      )}

      {showPasteForm && (
        <form className="paste-doc-form" onSubmit={(e) => void handleSavePastedDoc(e)}>
          <label htmlFor="paste-file-name">Filename</label>
          <input
            id="paste-file-name"
            type="text"
            placeholder="e.g. architecture.md or NetPulse.ino"
            value={pasteName}
            onChange={(e) => setPasteName(e.target.value)}
            disabled={isBusy}
          />
          <label htmlFor="paste-file-content">Doc / file content</label>
          <textarea
            id="paste-file-content"
            rows={5}
            placeholder="Paste a Claude Artifact, spec, JSON, or code file..."
            value={pasteContent}
            onChange={(e) => setPasteContent(e.target.value)}
            disabled={isBusy}
          />
          <div className="form-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={isBusy}>
              Save file to project
            </button>
          </div>
        </form>
      )}

      {isLoading ? (
        <p className="field-hint">Loading project files...</p>
      ) : loadError ? (
        <p className="field-error" role="alert">
          {loadError}
        </p>
      ) : files.length === 0 ? (
        <div className="empty-inline">
          No saved files yet. Click <strong>Save chat</strong> when an AI outputs a doc or code
          file, or click <strong>+ Add file</strong> above.
        </div>
      ) : (
        <ul className="files-list">
          {files.map((file) => {
            const isExpanded = expandedFileId === file.id;
            return (
              <li key={file.id} className="file-card">
                <div className="file-card-header">
                  <div className="file-card-title-row">
                    <strong className="file-name">{file.name}</strong>
                    <span className="status-badge status-complete">Saved ✓</span>
                    <span className="platform-badge">
                      {file.sourceLabel || PROJECT_FILE_SOURCE_LABELS[file.source]}
                    </span>
                  </div>
                  <div className="file-card-meta">
                    <span>{formatByteSize(file.sizeBytes)}</span>
                    <span>•</span>
                    <span>{new Date(file.updatedAt).toLocaleString()}</span>
                  </div>
                </div>

                <div className="file-card-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setExpandedFileId(isExpanded ? null : file.id)}
                  >
                    {isExpanded ? 'Hide' : 'View'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void handleCopyFile(file)}
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleDownloadFile(file)}
                  >
                    Download
                  </button>
                  {confirmDeleteId === file.id ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={isBusy}
                        onClick={() => void handleDeleteFile(file.id, file.name)}
                      >
                        Confirm delete
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setConfirmDeleteId(file.id)}
                    >
                      Delete
                    </button>
                  )}
                </div>

                {isExpanded && (
                  <pre className="file-preview-box" aria-label={`Preview of ${file.name}`}>
                    {file.content}
                  </pre>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
