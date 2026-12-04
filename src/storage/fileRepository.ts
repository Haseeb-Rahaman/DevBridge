import {
  ProjectFile,
  SaveProjectFileInput,
  buildProjectFileRecord,
} from '../domain/projectFile';
import {
  DEFAULT_DB_NAME,
  FILES_STORE,
  StorageError,
  openDatabase,
  requestToPromise,
  transactionDone,
} from './db';

export interface SaveProjectFileResult {
  file: ProjectFile;
  outcome: 'created' | 'updated' | 'unchanged';
}

export interface FileRepository {
  listFilesByProject(projectId: string): Promise<ProjectFile[]>;
  saveFile(input: SaveProjectFileInput): Promise<SaveProjectFileResult>;
  deleteFile(fileId: string): Promise<void>;
  close(): void;
}

export class IndexedDBFileRepository implements FileRepository {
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

  async listFilesByProject(projectId: string): Promise<ProjectFile[]> {
    const db = await this.getDb();
    const tx = db.transaction(FILES_STORE, 'readonly');
    const store = tx.objectStore(FILES_STORE);
    const items = await requestToPromise(
      store.index('by_projectId').getAll(projectId) as IDBRequest<ProjectFile[]>,
      'Failed to load project files from local storage.',
    );
    await transactionDone(tx, 'Failed to complete project files read.');
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async saveFile(input: SaveProjectFileInput): Promise<SaveProjectFileResult> {
    const db = await this.getDb();
    const tx = db.transaction(FILES_STORE, 'readwrite');
    const store = tx.objectStore(FILES_STORE);

    const existingList = await requestToPromise(
      store.index('by_projectId').getAll(input.projectId) as IDBRequest<ProjectFile[]>,
      'Failed to check existing project files.',
    );

    const normalizedTarget = input.name.replace(/\\/g, '/').split('/').pop()?.trim().toLowerCase() ?? '';
    const existingSameName =
      existingList.find((item) => item.name.toLowerCase() === normalizedTarget) ?? null;

    const { file, outcome } = await buildProjectFileRecord(input, existingSameName);
    if (outcome !== 'unchanged') {
      await requestToPromise(
        store.put(file),
        'Failed to save file to local DevBridge storage.',
      );
    }

    await transactionDone(tx, 'Failed to commit saved project file.');
    return { file, outcome };
  }

  async deleteFile(fileId: string): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(FILES_STORE, 'readwrite');
    const store = tx.objectStore(FILES_STORE);
    await requestToPromise(store.delete(fileId), 'Failed to delete project file.');
    await transactionDone(tx, 'Failed to commit project file deletion.');
  }
}

export { StorageError };
