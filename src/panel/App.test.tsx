import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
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
  const openRepos: IndexedDBProjectRepository[] = [];

  function makeRepo(dbName: string): IndexedDBProjectRepository {
    const repo = new IndexedDBProjectRepository(dbName);
    openRepos.push(repo);
    return repo;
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
});
