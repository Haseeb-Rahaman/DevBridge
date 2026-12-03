export const DEFAULT_DB_NAME = 'devbridge_db';
export const DB_VERSION = 1;
export const PROJECTS_STORE = 'projects';

export class StorageError extends Error {
  override readonly cause?: unknown;

  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = 'StorageError';
    this.cause = cause;
  }
}

export function openDatabase(dbName: string = DEFAULT_DB_NAME): Promise<IDBDatabase> {
  if (typeof globalThis.indexedDB === 'undefined') {
    return Promise.reject(
      new StorageError('IndexedDB is unavailable in this browser environment.'),
    );
  }

  return new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(dbName, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
        const store = db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
        store.createIndex('by_updatedAt', 'updatedAt', { unique: false });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
      };
      resolve(db);
    };

    request.onerror = () => {
      reject(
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
