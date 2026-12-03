import { afterEach, describe, expect, it } from 'vitest';
import { ProjectNotFoundError, ProjectValidationError } from '../domain/project';
import { IndexedDBProjectRepository } from './projectRepository';

function uniqueDbName(label: string): string {
  return `devbridge_test_${label}_${Math.random().toString(36).slice(2, 10)}`;
}

describe('IndexedDBProjectRepository', () => {
  const openRepos: IndexedDBProjectRepository[] = [];

  function createRepo(dbName: string): IndexedDBProjectRepository {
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

  it('persists created, renamed, and brief-updated projects across repository reload', async () => {
    const dbName = uniqueDbName('persistence');
    const repoBeforeReload = createRepo(dbName);

    const created = await repoBeforeReload.createProject({
      name: 'DevBridge M1',
      brief: 'Initial brief',
    });
    await repoBeforeReload.renameProject(created.id, 'DevBridge Foundation');
    await repoBeforeReload.updateProjectBrief(
      created.id,
      'Local-first project management slice.',
    );

    repoBeforeReload.close();

    const repoAfterReload = createRepo(dbName);
    const list = await repoAfterReload.listProjects();
    expect(list).toHaveLength(1);
    expect(list[0]?.id).toBe(created.id);
    expect(list[0]?.name).toBe('DevBridge Foundation');
    expect(list[0]?.brief).toBe('Local-first project management slice.');
  });

  it('deletes a project and persists deletion across reload', async () => {
    const dbName = uniqueDbName('delete');
    const repo = createRepo(dbName);

    const first = await repo.createProject({ name: 'Keep Me' });
    const second = await repo.createProject({ name: 'Delete Me' });

    await repo.deleteProject(second.id);
    repo.close();

    const reloaded = createRepo(dbName);
    const remaining = await reloaded.listProjects();
    expect(remaining.map((p) => p.id)).toEqual([first.id]);
    expect(await reloaded.getProject(second.id)).toBeNull();
  });

  it('enforces uniqueness and validation at the repository boundary', async () => {
    const dbName = uniqueDbName('validation');
    const repo = createRepo(dbName);

    const first = await repo.createProject({ name: 'Alpha' });
    await repo.createProject({ name: 'Beta' });

    await expect(repo.createProject({ name: 'alpha' })).rejects.toThrow(
      ProjectValidationError,
    );
    await expect(repo.renameProject(first.id, 'BETA')).rejects.toThrow(
      ProjectValidationError,
    );
    await expect(repo.createProject({ name: '   ' })).rejects.toThrow(
      ProjectValidationError,
    );
  });

  it('throws ProjectNotFoundError when mutating or deleting a missing project', async () => {
    const dbName = uniqueDbName('missing');
    const repo = createRepo(dbName);

    await expect(repo.renameProject('missing-id', 'New Name')).rejects.toThrow(
      ProjectNotFoundError,
    );
    await expect(
      repo.updateProjectBrief('missing-id', 'Some brief'),
    ).rejects.toThrow(ProjectNotFoundError);
    await expect(repo.deleteProject('missing-id')).rejects.toThrow(
      ProjectNotFoundError,
    );
  });
});
