import {
  CreateProjectInput,
  Project,
  ProjectContinuityInput,
  ProjectNotFoundError,
  createProjectRecord,
  renameProjectRecord,
  updateProjectBriefRecord,
  updateProjectContinuityRecord,
} from '../domain/project';
import {
  CAPTURES_STORE,
  CONVERSATIONS_STORE,
  DEFAULT_DB_NAME,
  FILES_STORE,
  MARKS_STORE,
  MESSAGES_STORE,
  PROJECTS_STORE,
  StorageError,
  deleteByIndex,
  openDatabase,
  requestToPromise,
  transactionDone,
} from './db';

export interface ProjectRepository {
  listProjects(): Promise<Project[]>;
  getProject(id: string): Promise<Project | null>;
  createProject(input: CreateProjectInput): Promise<Project>;
  renameProject(id: string, newName: string): Promise<Project>;
  updateProjectBrief(id: string, newBrief: string): Promise<Project>;
  updateProjectContinuity?(id: string, input: ProjectContinuityInput): Promise<Project>;
  deleteProject(id: string): Promise<void>;
  close(): void;
}

function sortProjects(projects: Project[]): Project[] {
  return [...projects].sort((a, b) => {
    const timeDiff = b.updatedAt.localeCompare(a.updatedAt);
    if (timeDiff !== 0) {
      return timeDiff;
    }
    return a.name.localeCompare(b.name);
  });
}

export class IndexedDBProjectRepository implements ProjectRepository {
  private readonly dbName: string;
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(dbName: string = DEFAULT_DB_NAME) {
    this.dbName = dbName;
  }

  private async getDb(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openDatabase(this.dbName).catch((err) => {
        this.dbPromise = null;
        throw err;
      });
    }
    return this.dbPromise;
  }

  close(): void {
    if (this.dbPromise) {
      void this.dbPromise.then((db) => db.close()).catch(() => undefined);
      this.dbPromise = null;
    }
  }

  async listProjects(): Promise<Project[]> {
    const db = await this.getDb();
    const tx = db.transaction(PROJECTS_STORE, 'readonly');
    const store = tx.objectStore(PROJECTS_STORE);
    const items = await requestToPromise(
      store.getAll() as IDBRequest<Project[]>,
      'Failed to load projects from local storage.',
    );
    await transactionDone(tx, 'Failed to complete project list transaction.');
    return sortProjects(items);
  }

  async getProject(id: string): Promise<Project | null> {
    const db = await this.getDb();
    const tx = db.transaction(PROJECTS_STORE, 'readonly');
    const store = tx.objectStore(PROJECTS_STORE);
    const item = await requestToPromise(
      store.get(id) as IDBRequest<Project | undefined>,
      'Failed to read project from local storage.',
    );
    await transactionDone(tx, 'Failed to complete project read transaction.');
    return item ?? null;
  }

  async createProject(input: CreateProjectInput): Promise<Project> {
    const db = await this.getDb();
    const tx = db.transaction(PROJECTS_STORE, 'readwrite');
    const store = tx.objectStore(PROJECTS_STORE);

    const existing = await requestToPromise(
      store.getAll() as IDBRequest<Project[]>,
      'Failed to verify existing projects.',
    );
    const project = createProjectRecord(input, existing);

    await requestToPromise(
      store.add(project),
      'Failed to save new project to local storage.',
    );
    await transactionDone(tx, 'Failed to commit new project to local storage.');
    return project;
  }

  async renameProject(id: string, newName: string): Promise<Project> {
    const db = await this.getDb();
    const tx = db.transaction(PROJECTS_STORE, 'readwrite');
    const store = tx.objectStore(PROJECTS_STORE);

    const existing = await requestToPromise(
      store.getAll() as IDBRequest<Project[]>,
      'Failed to read projects before renaming.',
    );
    const current = existing.find((item) => item.id === id);
    if (!current) {
      throw new ProjectNotFoundError(id);
    }

    const updated = renameProjectRecord(current, newName, existing);
    await requestToPromise(
      store.put(updated),
      'Failed to update project name in local storage.',
    );
    await transactionDone(tx, 'Failed to commit project rename.');
    return updated;
  }

  async updateProjectBrief(id: string, newBrief: string): Promise<Project> {
    const db = await this.getDb();
    const tx = db.transaction(PROJECTS_STORE, 'readwrite');
    const store = tx.objectStore(PROJECTS_STORE);

    const current = await requestToPromise(
      store.get(id) as IDBRequest<Project | undefined>,
      'Failed to read project before updating brief.',
    );
    if (!current) {
      throw new ProjectNotFoundError(id);
    }

    const updated = updateProjectBriefRecord(current, newBrief);
    await requestToPromise(
      store.put(updated),
      'Failed to save project brief to local storage.',
    );
    await transactionDone(tx, 'Failed to commit project brief update.');
    return updated;
  }

  async updateProjectContinuity(
    id: string,
    input: ProjectContinuityInput,
  ): Promise<Project> {
    const db = await this.getDb();
    const tx = db.transaction(PROJECTS_STORE, 'readwrite');
    const store = tx.objectStore(PROJECTS_STORE);

    const current = await requestToPromise(
      store.get(id) as IDBRequest<Project | undefined>,
      'Failed to read project before updating continuity metadata.',
    );
    if (!current) {
      throw new ProjectNotFoundError(id);
    }

    const updated = updateProjectContinuityRecord(current, input);
    await requestToPromise(
      store.put(updated),
      'Failed to save project continuity metadata.',
    );
    await transactionDone(tx, 'Failed to commit project continuity update.');
    return updated;
  }

  async deleteProject(id: string): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(
      [PROJECTS_STORE, CONVERSATIONS_STORE, CAPTURES_STORE, MESSAGES_STORE, MARKS_STORE, FILES_STORE],
      'readwrite',
    );
    const projectStore = tx.objectStore(PROJECTS_STORE);

    const current = await requestToPromise(
      projectStore.get(id) as IDBRequest<Project | undefined>,
      'Failed to look up project before deletion.',
    );
    if (!current) {
      throw new ProjectNotFoundError(id);
    }

    await deleteByIndex(
      tx.objectStore(FILES_STORE),
      'by_projectId',
      id,
      'Failed to delete project files.',
    );
    await deleteByIndex(
      tx.objectStore(MARKS_STORE),
      'by_projectId',
      id,
      'Failed to delete project decision marks.',
    );
    await deleteByIndex(
      tx.objectStore(MESSAGES_STORE),
      'by_projectId',
      id,
      'Failed to delete project messages.',
    );
    await deleteByIndex(
      tx.objectStore(CAPTURES_STORE),
      'by_projectId',
      id,
      'Failed to delete project captures.',
    );
    await deleteByIndex(
      tx.objectStore(CONVERSATIONS_STORE),
      'by_projectId',
      id,
      'Failed to delete project conversations.',
    );
    await requestToPromise(
      projectStore.delete(id),
      'Failed to delete project from local storage.',
    );
    await transactionDone(tx, 'Failed to commit project deletion.');
  }
}

export { StorageError };
