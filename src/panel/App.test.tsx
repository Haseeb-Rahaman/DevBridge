import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { createBackupPayload } from '../domain/backup';
import { buildCapturePlan } from '../domain/conversation';
import { createProjectRecord } from '../domain/project';
import { IndexedDBBackupRepository } from '../storage/backupRepository';
import { IndexedDBConversationRepository } from '../storage/conversationRepository';
import {
  IndexedDBProjectRepository,
  ProjectRepository,
  StorageError,
} from '../storage/projectRepository';
import { App } from './App';

function uniqueDbName(label: string): string {
  return `devbridge_ui_${label}_${Math.random().toString(36).slice(2, 10)}`;
}

describe('App project management workflow', () => {
  const openRepos: Array<{ close(): void }> = [];

  function makeRepo(dbName: string): IndexedDBProjectRepository {
    const repo = new IndexedDBProjectRepository(dbName);
    openRepos.push(repo);
    return repo;
  }

  function makeRepos(dbName: string) {
    const projectRepo = new IndexedDBProjectRepository(dbName);
    const convRepo = new IndexedDBConversationRepository(dbName);
    const backupRepo = new IndexedDBBackupRepository(dbName);
    openRepos.push(projectRepo, convRepo, backupRepo);
    return { projectRepo, convRepo, backupRepo };
  }

  afterEach(() => {
    for (const repo of openRepos) {
      repo.close();
    }
    openRepos.length = 0;
  });

  it('shows empty state, validates input, creates a project, edits brief, and persists across reload', async () => {
    const user = userEvent.setup();
    const dbName = uniqueDbName('create_reload');
    const repo1 = makeRepo(dbName);

    const { unmount } = render(<App repository={repo1} />);

    expect(await screen.findByText('No projects yet')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Create your first project' }));
    await user.click(screen.getByRole('button', { name: 'Create project' }));

    expect(screen.getByText('Project name is required.')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Project name/i), 'Bridge Core');
    await user.type(screen.getByLabelText(/Project brief/i), 'Initial scope');
    await user.click(screen.getByRole('button', { name: 'Create project' }));

    expect(await screen.findByRole('heading', { name: 'Bridge Core' })).toBeInTheDocument();

    const briefInput = screen.getByLabelText('Project brief');
    await user.clear(briefInput);
    await user.type(briefInput, 'Updated local brief');
    await user.click(screen.getByRole('button', { name: 'Save brief' }));

    expect(await screen.findByText('Saved locally')).toBeInTheDocument();

    unmount();
    repo1.close();

    const repo2 = makeRepo(dbName);
    render(<App repository={repo2} />);

    expect(await screen.findByRole('heading', { name: 'Bridge Core' })).toBeInTheDocument();
    expect(screen.getByLabelText('Project brief')).toHaveValue('Updated local brief');
  });

  it('supports renaming with validation and confirmed deletion', async () => {
    const user = userEvent.setup();
    const dbName = uniqueDbName('rename_delete');
    const repo = makeRepo(dbName);

    await repo.createProject({ name: 'Existing Project', brief: 'Keep' });
    await repo.createProject({ name: 'Target Project', brief: 'To rename' });

    render(<App repository={repo} />);

    const targetBtn = await screen.findByRole('button', { name: /Target Project/i });
    await user.click(targetBtn);

    await user.click(screen.getByRole('button', { name: 'Rename' }));
    const renameInput = screen.getByLabelText('Project name');
    await user.clear(renameInput);
    await user.type(renameInput, 'existing project');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect(
      screen.getByText('A project with this name already exists.'),
    ).toBeInTheDocument();

    await user.clear(renameInput);
    await user.type(renameInput, 'Renamed Target');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect(
      await screen.findByRole('heading', { name: 'Renamed Target' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(
      screen.getByRole('alertdialog', { name: /Delete .Renamed Target./i }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/permanently removes this project, its brief/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('heading', { name: 'Renamed Target' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { name: 'Renamed Target' }),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: 'Existing Project' })).toBeInTheDocument();
  });

  it('displays an error state and retries when storage fails to load', async () => {
    const user = userEvent.setup();
    let shouldFail = true;

    const flakyRepo: ProjectRepository = {
      async listProjects() {
        if (shouldFail) {
          throw new StorageError('IndexedDB unavailable');
        }
        return [];
      },
      async getProject() {
        return null;
      },
      async createProject() {
        throw new Error('Not used');
      },
      async renameProject() {
        throw new Error('Not used');
      },
      async updateProjectBrief() {
        throw new Error('Not used');
      },
      async deleteProject() {
        throw new Error('Not used');
      },
      close() {},
    };

    render(<App repository={flakyRepo} />);

    expect(await screen.findByText('Could not open local storage')).toBeInTheDocument();
    expect(screen.getByText('IndexedDB unavailable')).toBeInTheDocument();

    shouldFail = false;
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('No projects yet')).toBeInTheDocument();
  });

  it('browses project-scoped conversations, messages, and snapshots in the library', async () => {
    const user = userEvent.setup();
    const dbName = uniqueDbName('library_ui');
    const { projectRepo, convRepo, backupRepo } = makeRepos(dbName);

    const project = await projectRepo.createProject({ name: 'Context Bridge' });
    await convRepo.saveCapture({
      projectId: project.id,
      platform: 'claude',
      title: 'Schema Migration Notes',
      externalId: 'claude-42',
      capturedAt: '2026-12-03T11:00:00.000Z',
      messages: [
        { role: 'user', text: 'Plan DB v2 upgrade.' },
        { role: 'assistant', text: 'Keep existing v1 projects store untouched.' },
      ],
    });

    render(
      <App
        repository={projectRepo}
        conversationRepository={convRepo}
        backupRepository={backupRepo}
      />,
    );

    expect(await screen.findByText('1 saved conversation')).toBeInTheDocument();
    expect(screen.getByText('Schema Migration Notes')).toBeInTheDocument();
    expect(screen.getByText('Claude')).toBeInTheDocument();
    expect(screen.getByText('2 messages')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Schema Migration Notes/i }));

    expect(await screen.findByText('Plan DB v2 upgrade.')).toBeInTheDocument();
    expect(
      screen.getByText('Keep existing v1 projects store untouched.'),
    ).toBeInTheDocument();
  });

  it('rejects invalid backup files and previews conflicts before confirming restore', async () => {
    const user = userEvent.setup();
    const dbName = uniqueDbName('backup_ui');
    const { projectRepo, convRepo, backupRepo } = makeRepos(dbName);

    await projectRepo.createProject({
      name: 'Alpha',
      brief: 'Original local brief',
    });

    render(
      <App
        repository={projectRepo}
        conversationRepository={convRepo}
        backupRepository={backupRepo}
      />,
    );

    await screen.findByRole('heading', { name: 'Alpha' });
    await user.click(screen.getByRole('button', { name: 'Backup & Restore' }));

    const fileInput = screen.getByLabelText('Select backup JSON file');
    const badFile = new File(['{"invalid": true}'], 'bad.json', {
      type: 'application/json',
    });
    await user.upload(fileInput, badFile);

    expect(
      await screen.findByText(/Unsupported backup file: missing DevBridge identifier/i),
    ).toBeInTheDocument();

    const importedProject = createProjectRecord({
      id: 'proj-imported-alpha',
      name: 'Alpha',
      brief: 'Restored brief',
      now: '2026-12-03T12:00:00.000Z',
    });
    const plan = buildCapturePlan(
      {
        projectId: importedProject.id,
        conversationId: 'conv-imported-1',
        platform: 'gemini',
        title: 'Imported Discussion',
        capturedAt: '2026-12-03T12:05:00.000Z',
        messages: [{ role: 'user', text: 'Imported message body' }],
      },
      null,
      [],
      null,
    );
    const validBackup = createBackupPayload(
      {
        projects: [importedProject],
        conversations: [plan.conversation],
        captures: [plan.capture],
        messages: plan.newMessages,
      },
      2,
      '2026-12-03T12:10:00.000Z',
    );
    const validFile = new File([JSON.stringify(validBackup)], 'backup.json', {
      type: 'application/json',
    });

    await user.upload(fileInput, validFile);

    expect(await screen.findByRole('region', { name: 'Import preview' })).toBeInTheDocument();
    expect(screen.getByText(/Conflicting projects: 1/i)).toBeInTheDocument();

    // Select merge so existing project brief stays intact while conversation is added.
    await user.click(screen.getByRole('radio', { name: /Merge into existing/i }));
    await user.click(screen.getByRole('button', { name: 'Confirm restore' }));

    expect(await screen.findByText(/Restore complete \(merge\)/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back to projects' }));

    expect(await screen.findByRole('heading', { name: 'Alpha' })).toBeInTheDocument();
    expect(screen.getByLabelText('Project brief')).toHaveValue('Original local brief');
    expect(await screen.findByText('Imported Discussion')).toBeInTheDocument();
  });
});
