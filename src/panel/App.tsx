import { useCallback, useEffect, useMemo, useState } from 'react';
import { SupportedActivePlatform } from '../capture/platformBridge';
import { Project, ProjectContinuityInput } from '../domain/project';
import {
  BackupRepository,
  IndexedDBBackupRepository,
} from '../storage/backupRepository';
import {
  ConversationRepository,
  IndexedDBConversationRepository,
} from '../storage/conversationRepository';
import {
  FileRepository,
  IndexedDBFileRepository,
} from '../storage/fileRepository';
import {
  IndexedDBMarkRepository,
  MarkRepository,
} from '../storage/markRepository';
import {
  IndexedDBProjectRepository,
  ProjectRepository,
} from '../storage/projectRepository';
import { BackupRestorePanel } from './BackupRestorePanel';
import { CapturePanel, CaptureTabFn } from './CapturePanel';
import { InsertComposerFn } from './ContextPackagePanel';
import { CreateProjectForm } from './CreateProjectForm';
import { GlobalSearchPanel } from './GlobalSearchPanel';
import { ProjectDetail } from './ProjectDetail';
import { QuickSyncBar } from './QuickSyncBar';
import './App.css';

interface AppProps {
  repository?: ProjectRepository;
  conversationRepository?: ConversationRepository;
  markRepository?: MarkRepository;
  fileRepository?: FileRepository;
  backupRepository?: BackupRepository;
  onCaptureTab?: CaptureTabFn;
  onDetectActivePlatform?: () => Promise<SupportedActivePlatform | null>;
  onInsertComposer?: InsertComposerFn;
}

export function App({
  repository: providedRepository,
  conversationRepository: providedConversationRepository,
  markRepository: providedMarkRepository,
  fileRepository: providedFileRepository,
  backupRepository: providedBackupRepository,
  onCaptureTab,
  onDetectActivePlatform,
  onInsertComposer,
}: AppProps) {
  const repository = useMemo(
    () => providedRepository ?? new IndexedDBProjectRepository(),
    [providedRepository],
  );
  const conversationRepository = useMemo(
    () => providedConversationRepository ?? new IndexedDBConversationRepository(),
    [providedConversationRepository],
  );
  const markRepository = useMemo(
    () => providedMarkRepository ?? new IndexedDBMarkRepository(),
    [providedMarkRepository],
  );
  const fileRepository = useMemo(
    () => providedFileRepository ?? new IndexedDBFileRepository(),
    [providedFileRepository],
  );
  const backupRepository = useMemo(
    () => providedBackupRepository ?? new IndexedDBBackupRepository(),
    [providedBackupRepository],
  );

  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [advancedMode, setAdvancedMode] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showBackupPanel, setShowBackupPanel] = useState(false);
  const [showCapturePanel, setShowCapturePanel] = useState(false);
  const [showSearchPanel, setShowSearchPanel] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [quickSyncVersion, setQuickSyncVersion] = useState(0);

  const fetchProjects = useCallback(async () => {
    const list = await repository.listProjects();
    setProjects(list);
    setSelectedId((prev) => {
      if (prev && list.some((project) => project.id === prev)) {
        return prev;
      }
      return list[0]?.id ?? null;
    });
  }, [repository]);

  const handleRetryLoad = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      await fetchProjects();
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : 'Unable to load local projects.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [fetchProjects]);

  useEffect(() => {
    let cancelled = false;
    void repository
      .listProjects()
      .then((list) => {
        if (cancelled) return;
        setProjects(list);
        setLoadError(null);
        setSelectedId((prev) => {
          if (prev && list.some((project) => project.id === prev)) {
            return prev;
          }
          return list[0]?.id ?? null;
        });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadError(
          error instanceof Error
            ? error.message
            : 'Unable to load local projects.',
        );
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
      if (!providedRepository) {
        repository.close?.();
      }
      if (!providedConversationRepository) {
        conversationRepository.close();
      }
      if (!providedMarkRepository) {
        markRepository.close();
      }
      if (!providedBackupRepository) {
        backupRepository.close();
      }
    };
  }, [
    backupRepository,
    conversationRepository,
    markRepository,
    providedBackupRepository,
    providedConversationRepository,
    providedMarkRepository,
    providedRepository,
    repository,
  ]);

  const selectedProject =
    projects.find((project) => project.id === selectedId) ?? null;

  async function handleCreate(input: { name: string; brief: string }) {
    setIsBusy(true);
    setActionError(null);
    try {
      const created = await repository.createProject(input);
      const updatedList = await repository.listProjects();
      setProjects(updatedList);
      setSelectedId(created.id);
      setShowCreateForm(false);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Failed to create project.',
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function handleRename(projectId: string, newName: string): Promise<boolean> {
    setIsBusy(true);
    setActionError(null);
    try {
      await repository.renameProject(projectId, newName);
      const updatedList = await repository.listProjects();
      setProjects(updatedList);
      setSelectedId(projectId);
      return true;
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Failed to rename project.',
      );
      return false;
    } finally {
      setIsBusy(false);
    }
  }

  async function handleSaveBrief(projectId: string, newBrief: string): Promise<boolean> {
    setIsBusy(true);
    setActionError(null);
    try {
      await repository.updateProjectBrief(projectId, newBrief);
      const updatedList = await repository.listProjects();
      setProjects(updatedList);
      setSelectedId(projectId);
      return true;
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Failed to save project brief.',
      );
      return false;
    } finally {
      setIsBusy(false);
    }
  }

  async function handleSaveContinuity(
    projectId: string,
    input: ProjectContinuityInput,
  ): Promise<boolean> {
    if (!repository.updateProjectContinuity) return false;
    setIsBusy(true);
    setActionError(null);
    try {
      await repository.updateProjectContinuity(projectId, input);
      const updatedList = await repository.listProjects();
      setProjects(updatedList);
      setSelectedId(projectId);
      return true;
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Failed to save continuity metadata.',
      );
      return false;
    } finally {
      setIsBusy(false);
    }
  }

  function handleOpenFullTab() {
    const chromeApi = (
      globalThis as {
        chrome?: {
          tabs?: { create(opts: { url: string }): Promise<unknown> };
          runtime?: { getURL(path: string): string };
        };
      }
    ).chrome;
    const url = chromeApi?.runtime?.getURL?.('index.html') ?? window.location.href;
    if (chromeApi?.tabs?.create) {
      void chromeApi.tabs.create({ url });
    } else if (typeof window.open === 'function') {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }

  async function handleDelete(projectId: string): Promise<boolean> {
    setIsBusy(true);
    setActionError(null);
    try {
      await repository.deleteProject(projectId);
      const updatedList = await repository.listProjects();
      setProjects(updatedList);
      setSelectedId(updatedList[0]?.id ?? null);
      return true;
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Failed to delete project.',
      );
      return false;
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand-block">
          <img
            src="./icons/logo.png"
            alt="DevBridge logo"
            className="brand-logo"
            width={36}
            height={36}
          />
          <div>
            <h1>DevBridge</h1>
            <p className="subtitle">Save &amp; continue AI chats across ChatGPT, Gemini &amp; Claude</p>
          </div>
        </div>
        {!isLoading && !loadError && (
          <div className="header-actions">
            <button
              type="button"
              className={`btn btn-sm ${advancedMode ? 'btn-primary' : 'btn-secondary'}`}
              aria-pressed={advancedMode}
              disabled={isBusy}
              onClick={() => {
                setActionError(null);
                setAdvancedMode((prev) => {
                  const next = !prev;
                  if (!next) {
                    setShowBackupPanel(false);
                    setShowCapturePanel(false);
                    setShowSearchPanel(false);
                  }
                  return next;
                });
              }}
            >
              Advanced
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={isBusy}
              onClick={() => {
                setActionError(null);
                setShowBackupPanel(false);
                setShowCapturePanel(false);
                setShowSearchPanel(false);
                setShowCreateForm(true);
              }}
            >
              + New project
            </button>
          </div>
        )}
      </header>

      {!isLoading && !loadError && advancedMode && (
        <div className="advanced-toolbar" role="region" aria-label="Advanced tools">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={isBusy}
            onClick={() => {
              setActionError(null);
              setShowCreateForm(false);
              setShowBackupPanel(false);
              setShowSearchPanel(false);
              setShowCapturePanel((prev) => !prev);
            }}
          >
            {showCapturePanel ? 'Back to project' : 'Save / Paste chat'}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={isBusy}
            onClick={() => {
              setActionError(null);
              setShowCreateForm(false);
              setShowCapturePanel(false);
              setShowSearchPanel(false);
              setShowBackupPanel((prev) => !prev);
            }}
          >
            {showBackupPanel ? 'Back to project' : 'Backup & Restore'}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={isBusy}
            onClick={() => {
              setActionError(null);
              setShowCreateForm(false);
              setShowCapturePanel(false);
              setShowBackupPanel(false);
              setShowSearchPanel((prev) => !prev);
            }}
          >
            {showSearchPanel ? 'Back to project' : 'Search all'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={isBusy}
            onClick={handleOpenFullTab}
            title="Open DevBridge in a full browser tab"
          >
            Full view
          </button>
        </div>
      )}

      {loadError ? (
        <main className="main-single">
          <div className="card error-state" role="alert">
            <h2>Could not open local storage</h2>
            <p>{loadError}</p>
            <button type="button" className="btn btn-primary" onClick={() => void handleRetryLoad()}>
              Retry
            </button>
          </div>
        </main>
      ) : isLoading ? (
        <main className="main-single">
          <div className="card empty-state">
            <p>Loading local projects...</p>
          </div>
        </main>
      ) : showCapturePanel ? (
        <main className="main-single">
          <CapturePanel
            projects={projects}
            defaultProjectId={selectedId}
            projectRepository={repository}
            conversationRepository={conversationRepository}
            onCaptureTab={onCaptureTab}
            onSaved={async (targetProjectId) => {
              await fetchProjects();
              setSelectedId(targetProjectId);
              setQuickSyncVersion((v) => v + 1);
            }}
            onClose={() => setShowCapturePanel(false)}
          />
        </main>
      ) : showBackupPanel ? (
        <main className="main-single">
          <BackupRestorePanel
            repository={backupRepository}
            markRepository={markRepository}
            onRestored={fetchProjects}
            onClose={() => setShowBackupPanel(false)}
          />
        </main>
      ) : showSearchPanel ? (
        <main className="main-single">
          <GlobalSearchPanel
            projectRepository={repository}
            conversationRepository={conversationRepository}
            fileRepository={fileRepository}
            onSelectProject={(targetId) => {
              setSelectedId(targetId);
              setShowSearchPanel(false);
              setShowCreateForm(false);
            }}
            onClose={() => setShowSearchPanel(false)}
          />
        </main>
      ) : projects.length === 0 && !showCreateForm ? (
        <main className="main-single">
          <div className="card empty-state">
            <h2>No projects yet</h2>
            <p>
              Create a project to save chats &amp; shared files locally in Chrome Side Panel.
              Everything stays on your device.
            </p>
            <ol className="onboarding-steps">
              <li>
                <strong>1. Create a project:</strong> One workspace per topic across ChatGPT,
                Gemini, and Claude.
              </li>
              <li>
                <strong>2. Click Save chat:</strong> Saves the active conversation plus generated
                docs/code files in 1 click.
              </li>
              <li>
                <strong>3. Switch AI &amp; click Load context:</strong> Inserts full history +
                shared files into the next AI chat box.
              </li>
            </ol>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setActionError(null);
                setShowCreateForm(true);
              }}
            >
              Create your first project
            </button>
          </div>
        </main>
      ) : (
        <>
          {!showCreateForm && projects.length > 1 && (
            <div className="project-switcher-compact">
              <label htmlFor="compact-project-select">Project:</label>
              <select
                id="compact-project-select"
                value={selectedProject?.id ?? ''}
                onChange={(e) => {
                  setActionError(null);
                  setShowCreateForm(false);
                  setSelectedId(e.target.value);
                }}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {!showCreateForm && selectedProject && (
            <QuickSyncBar
              key={`sync-${selectedProject.id}`}
              project={selectedProject}
              conversationRepository={conversationRepository}
              markRepository={markRepository}
              fileRepository={fileRepository}
              onCaptureTab={onCaptureTab}
              onDetectActivePlatform={onDetectActivePlatform}
              onInsertComposer={onInsertComposer}
              onQuickSaved={async () => {
                await fetchProjects();
                setQuickSyncVersion((v) => v + 1);
              }}
            />
          )}
          <main className="workspace-grid">
          <aside className="project-sidebar" aria-label="Projects">
            <div className="sidebar-heading">
              <span>Projects</span>
              <span className="badge">{projects.length}</span>
            </div>

            {projects.length === 0 ? (
              <p className="sidebar-empty">No saved projects yet.</p>
            ) : (
              <ul className="project-list">
                {projects.map((project) => {
                  const isSelected = !showCreateForm && project.id === selectedProject?.id;
                  return (
                    <li key={project.id}>
                      <button
                        type="button"
                        className={`project-item ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => {
                          setActionError(null);
                          setShowCreateForm(false);
                          setSelectedId(project.id);
                        }}
                      >
                        <span className="project-item-name">{project.name}</span>
                        <span className="project-item-brief">
                          {project.brief ? project.brief : 'No brief yet'}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>

          <div className="workspace-main">
            {actionError && !showCreateForm && (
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

            {showCreateForm ? (
              <CreateProjectForm
                existingProjects={projects}
                isSubmitting={isBusy}
                serverError={actionError}
                onCreate={handleCreate}
                onCancel={() => {
                  setActionError(null);
                  setShowCreateForm(false);
                }}
              />
            ) : selectedProject ? (
              <ProjectDetail
                key={selectedProject.id}
                project={selectedProject}
                allProjects={projects}
                isBusy={isBusy}
                conversationRepository={conversationRepository}
                markRepository={markRepository}
                fileRepository={fileRepository}
                advancedMode={advancedMode}
                externalRefreshTrigger={quickSyncVersion}
                onLibraryChanged={() => {
                  void fetchProjects();
                }}
                onRename={handleRename}
                onSaveBrief={handleSaveBrief}
                onSaveContinuity={handleSaveContinuity}
                onInsertComposer={onInsertComposer}
                onDelete={handleDelete}
              />
            ) : null}
          </div>
        </main>
        </>
      )}
    </div>
  );
}
