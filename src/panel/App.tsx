import { useCallback, useEffect, useMemo, useState } from 'react';
import { Project } from '../domain/project';
import {
  BackupRepository,
  IndexedDBBackupRepository,
} from '../storage/backupRepository';
import {
  ConversationRepository,
  IndexedDBConversationRepository,
} from '../storage/conversationRepository';
import {
  IndexedDBProjectRepository,
  ProjectRepository,
} from '../storage/projectRepository';
import { BackupRestorePanel } from './BackupRestorePanel';
import { CapturePanel, CaptureTabFn } from './CapturePanel';
import { CreateProjectForm } from './CreateProjectForm';
import { ProjectDetail } from './ProjectDetail';
import './App.css';

interface AppProps {
  repository?: ProjectRepository;
  conversationRepository?: ConversationRepository;
  backupRepository?: BackupRepository;
  onCaptureTab?: CaptureTabFn;
}

export function App({
  repository: providedRepository,
  conversationRepository: providedConversationRepository,
  backupRepository: providedBackupRepository,
  onCaptureTab,
}: AppProps) {
  const repository = useMemo(
    () => providedRepository ?? new IndexedDBProjectRepository(),
    [providedRepository],
  );
  const conversationRepository = useMemo(
    () => providedConversationRepository ?? new IndexedDBConversationRepository(),
    [providedConversationRepository],
  );
  const backupRepository = useMemo(
    () => providedBackupRepository ?? new IndexedDBBackupRepository(),
    [providedBackupRepository],
  );

  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showBackupPanel, setShowBackupPanel] = useState(false);
  const [showCapturePanel, setShowCapturePanel] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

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
      if (!providedBackupRepository) {
        backupRepository.close();
      }
    };
  }, [
    backupRepository,
    conversationRepository,
    providedBackupRepository,
    providedConversationRepository,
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
        <div>
          <h1>DevBridge</h1>
          <p className="subtitle">Local-only context bridge (IndexedDB • unencrypted)</p>
        </div>
        {!isLoading && !loadError && (
          <div className="header-actions">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={isBusy}
              onClick={() => {
                setActionError(null);
                setShowCreateForm(false);
                setShowBackupPanel(false);
                setShowCapturePanel((prev) => !prev);
              }}
            >
              {showCapturePanel ? 'Projects' : 'Capture / Import'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={isBusy}
              onClick={() => {
                setActionError(null);
                setShowCreateForm(false);
                setShowCapturePanel(false);
                setShowBackupPanel((prev) => !prev);
              }}
            >
              {showBackupPanel ? 'Projects' : 'Backup & Restore'}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={isBusy}
              onClick={() => {
                setActionError(null);
                setShowBackupPanel(false);
                setShowCapturePanel(false);
                setShowCreateForm(true);
              }}
            >
              + New project
            </button>
          </div>
        )}
      </header>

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
            }}
            onClose={() => setShowCapturePanel(false)}
          />
        </main>
      ) : showBackupPanel ? (
        <main className="main-single">
          <BackupRestorePanel
            repository={backupRepository}
            onRestored={fetchProjects}
            onClose={() => setShowBackupPanel(false)}
          />
        </main>
      ) : projects.length === 0 && !showCreateForm ? (
        <main className="main-single">
          <div className="card empty-state">
            <h2>No projects yet</h2>
            <p>
              Create a project to store a brief and conversation library locally on this browser.
              All data stays on your device.
            </p>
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
                onLibraryChanged={() => {
                  void fetchProjects();
                }}
                onRename={handleRename}
                onSaveBrief={handleSaveBrief}
                onDelete={handleDelete}
              />
            ) : null}
          </div>
        </main>
      )}
    </div>
  );
}
