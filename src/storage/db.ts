export const DEFAULT_DB_NAME = 'devbridge_db';
export const DB_VERSION = 4;

export const PROJECTS_STORE = 'projects';
export const CONVERSATIONS_STORE = 'conversations';
export const CAPTURES_STORE = 'captures';
export const MESSAGES_STORE = 'messages';
export const MARKS_STORE = 'marks';
export const FILES_STORE = 'files';

export const ALL_STORES = [
  PROJECTS_STORE,
  CONVERSATIONS_STORE,
  CAPTURES_STORE,
  MESSAGES_STORE,
  MARKS_STORE,
  FILES_STORE,
] as const;

export class StorageError extends Error {
  override readonly cause?: unknown;

  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = 'StorageError';
    this.cause = cause;
  }
}

export function applySchemaMigration(db: IDBDatabase, oldVersion: number): void {
  if (oldVersion < 1 && !db.objectStoreNames.contains(PROJECTS_STORE)) {
    const projectsStore = db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
    projectsStore.createIndex('by_updatedAt', 'updatedAt', { unique: false });
  }

  if (oldVersion < 2) {
    if (!db.objectStoreNames.contains(CONVERSATIONS_STORE)) {
      const conversationsStore = db.createObjectStore(CONVERSATIONS_STORE, {
        keyPath: 'id',
      });
      conversationsStore.createIndex('by_projectId', 'projectId', { unique: false });
      conversationsStore.createIndex('by_updatedAt', 'updatedAt', { unique: false });
    }

    if (!db.objectStoreNames.contains(CAPTURES_STORE)) {
      const capturesStore = db.createObjectStore(CAPTURES_STORE, { keyPath: 'id' });
      capturesStore.createIndex('by_projectId', 'projectId', { unique: false });
      capturesStore.createIndex('by_conversationId', 'conversationId', {
        unique: false,
      });
      capturesStore.createIndex('by_capturedAt', 'capturedAt', { unique: false });
    }

    if (!db.objectStoreNames.contains(MESSAGES_STORE)) {
      const messagesStore = db.createObjectStore(MESSAGES_STORE, { keyPath: 'id' });
      messagesStore.createIndex('by_projectId', 'projectId', { unique: false });
      messagesStore.createIndex('by_conversationId', 'conversationId', {
        unique: false,
      });
    }
  }

  if (oldVersion < 3 && !db.objectStoreNames.contains(MARKS_STORE)) {
    const marksStore = db.createObjectStore(MARKS_STORE, { keyPath: 'id' });
    marksStore.createIndex('by_projectId', 'projectId', { unique: false });
    marksStore.createIndex('by_conversationId', 'conversationId', { unique: false });
    marksStore.createIndex('by_messageId', 'messageId', { unique: false });
    marksStore.createIndex('by_status', 'status', { unique: false });
  }

  if (oldVersion < 4 && !db.objectStoreNames.contains(FILES_STORE)) {
    const filesStore = db.createObjectStore(FILES_STORE, { keyPath: 'id' });
    filesStore.createIndex('by_projectId', 'projectId', { unique: false });
    filesStore.createIndex('by_conversationId', 'conversationId', { unique: false });
    filesStore.createIndex('by_contentHash', 'contentHash', { unique: false });
  }
}

export interface OpenDatabaseOptions {
  version?: number;
  migrate?: (db: IDBDatabase, oldVersion: number) => void;
}

export function openDatabase(
  dbName: string = DEFAULT_DB_NAME,
  options: OpenDatabaseOptions = {},
): Promise<IDBDatabase> {
  if (typeof globalThis.indexedDB === 'undefined') {
    return Promise.reject(
      new StorageError('IndexedDB is unavailable in this browser environment.'),
    );
  }

  const targetVersion = options.version ?? DB_VERSION;
  const migrate = options.migrate ?? applySchemaMigration;

  return new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(dbName, targetVersion);
    let migrationFailure: StorageError | null = null;

    request.onupgradeneeded = (event) => {
      try {
        migrate(request.result, event.oldVersion);
      } catch (err) {
        migrationFailure =
          err instanceof StorageError
            ? err
            : new StorageError('Failed to migrate local DevBridge storage.', err);
        try {
          request.transaction?.abort();
        } catch {
          // Ignore abort errors if transaction already ended.
        }
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      if (migrationFailure) {
        db.close();
        reject(migrationFailure);
        return;
      }
      db.onversionchange = () => {
        db.close();
      };
      resolve(db);
    };

    request.onerror = () => {
      reject(
        migrationFailure ??
          new StorageError(
            'Failed to open local DevBridge storage.',
            request.error,
          ),
      );
    };

    request.onblocked = () => {
      reject(
        new StorageError(
          'Local storage upgrade is blocked by another open DevBridge tab.',
        ),
      );
    };
  });
}

export function requestToPromise<T>(request: IDBRequest<T>, errorMessage: string): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new StorageError(errorMessage, request.error));
  });
}

export function transactionDone(
  tx: IDBTransaction,
  errorMessage: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(new StorageError(errorMessage, tx.error));
    tx.onabort = () =>
      reject(new StorageError(errorMessage, tx.error ?? new Error('Transaction aborted')));
  });
}

export async function deleteByIndex(
  store: IDBObjectStore,
  indexName: string,
  key: IDBValidKey,
  errorMessage: string,
): Promise<void> {
  const index = store.index(indexName);
  const matchingKeys = await requestToPromise(
    index.getAllKeys(key),
    errorMessage,
  );
  for (const itemKey of matchingKeys) {
    await requestToPromise(store.delete(itemKey), errorMessage);
  }
}
