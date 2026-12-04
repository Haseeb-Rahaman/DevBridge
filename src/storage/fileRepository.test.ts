import { afterEach, describe, expect, it } from 'vitest';
import { IndexedDBFileRepository } from './fileRepository';
import { IndexedDBProjectRepository } from './projectRepository';

function uniqueDbName(label: string): string {
  return `devbridge_file_repo_${label}_${Math.random().toString(36).slice(2, 10)}`;
}

describe('IndexedDBFileRepository', () => {
  const openRepos: Array<{ close(): void }> = [];

  afterEach(() => {
    for (const repo of openRepos) {
      repo.close();
    }
    openRepos.length = 0;
  });

  it('saves, deduplicates, updates by filename, lists, and cascade-deletes files with parent project', async () => {
    const dbName = uniqueDbName('crud');
    const projectRepo = new IndexedDBProjectRepository(dbName);
    const fileRepo = new IndexedDBFileRepository(dbName);
    openRepos.push(projectRepo, fileRepo);

    const projectA = await projectRepo.createProject({ name: 'Project A', brief: '' });
    const projectB = await projectRepo.createProject({ name: 'Project B', brief: '' });

    const created = await fileRepo.saveFile({
      projectId: projectA.id,
      name: 'architecture.md',
      content: '# NetPulse Architecture\nInitial draft',
      source: 'claude',
      sourceLabel: 'Claude Artifact',
    });
    expect(created.outcome).toBe('created');

    // Exact duplicate returns unchanged.
    const repeat = await fileRepo.saveFile({
      projectId: projectA.id,
      name: 'architecture.md',
      content: '# NetPulse Architecture\nInitial draft',
      source: 'claude',
    });
    expect(repeat.outcome).toBe('unchanged');

    // Updated content with same filename updates existing entry cleanly.
    const updated = await fileRepo.saveFile({
      projectId: projectA.id,
      name: 'architecture.md',
      content: '# NetPulse Architecture\nUpdated v2',
      source: 'chatgpt',
    });
    expect(updated.outcome).toBe('updated');
    expect(updated.file.id).toBe(created.file.id);

    await fileRepo.saveFile({
      projectId: projectB.id,
      name: 'other.txt',
      content: 'Project B file',
      source: 'upload',
    });

    const aFiles = await fileRepo.listFilesByProject(projectA.id);
    expect(aFiles).toHaveLength(1);
    expect(aFiles[0]?.content).toContain('Updated v2');

    // Deleting Project A cascades cleanly to Project A files without touching Project B files.
    await projectRepo.deleteProject(projectA.id);
    expect(await fileRepo.listFilesByProject(projectA.id)).toHaveLength(0);
    expect(await fileRepo.listFilesByProject(projectB.id)).toHaveLength(1);
  });
});
