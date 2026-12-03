import { describe, expect, it } from 'vitest';
import {
  CAPTURES_STORE,
  CONVERSATIONS_STORE,
  DB_VERSION,
  MESSAGES_STORE,
  PROJECTS_STORE,
  StorageError,
  openDatabase,
  requestToPromise,
  transactionDone,
} from './db';

function uniqueDbName(label: string): string {
  return `devbridge_mig_${label}_${Math.random().toString(36).slice(2, 10)}`;
}

describe('IndexedDB v1 to v2 migration', () => {
  it('preserves existing v1 projects when upgrading to v2 and creates v2 stores', async () => {
    const dbName = uniqueDbName('v1_to_v2');

    // Simulate an existing M1 v1 database containing a project.
    const v1Db = await openDatabase(dbName, {
      version: 1,
      migrate: (db) => {
        const store = db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
        store.createIndex('by_updatedAt', 'updatedAt', { unique: false });
      },
    });

    const v1Tx = v1Db.transaction(PROJECTS_STORE, 'readwrite');
    await requestToPromise(
      v1Tx.objectStore(PROJECTS_STORE).add({
        id: 'proj-v1',
        name: 'Legacy M1 Project',
        brief: 'Created before M2 migration',
        createdAt: '2026-12-03T09:00:00.000Z',
        updatedAt: '2026-12-03T09:00:00.000Z',
        schemaVersion: 1,
      }),
      'Failed to seed v1 project.',
    );
    await transactionDone(v1Tx, 'Failed to commit v1 project.');
    v1Db.close();

    // Open using default v2 migration.
    const v2Db = await openDatabase(dbName);
    expect(v2Db.version).toBe(DB_VERSION);
    expect(v2Db.objectStoreNames.contains(PROJECTS_STORE)).toBe(true);
    expect(v2Db.objectStoreNames.contains(CONVERSATIONS_STORE)).toBe(true);
    expect(v2Db.objectStoreNames.contains(CAPTURES_STORE)).toBe(true);
    expect(v2Db.objectStoreNames.contains(MESSAGES_STORE)).toBe(true);

    const readTx = v2Db.transaction(
      [PROJECTS_STORE, CONVERSATIONS_STORE, CAPTURES_STORE, MESSAGES_STORE],
      'readonly',
    );
    const projects = await requestToPromise(
      readTx.objectStore(PROJECTS_STORE).getAll(),
      'Failed to read migrated projects.',
    );
    expect(projects).toHaveLength(1);
    expect(projects[0]?.name).toBe('Legacy M1 Project');
    expect(projects[0]?.brief).toBe('Created before M2 migration');

    const convStore = readTx.objectStore(CONVERSATIONS_STORE);
    expect(convStore.indexNames.contains('by_projectId')).toBe(true);
    const captureStore = readTx.objectStore(CAPTURES_STORE);
    expect(captureStore.indexNames.contains('by_conversationId')).toBe(true);
    const messageStore = readTx.objectStore(MESSAGES_STORE);
    expect(messageStore.indexNames.contains('by_conversationId')).toBe(true);

    await transactionDone(readTx, 'Failed to verify v2 stores.');
    v2Db.close();
  });

  it('aborts safely and preserves v1 data if migration throws an error', async () => {
    const dbName = uniqueDbName('failed_migration');

    const v1Db = await openDatabase(dbName, {
      version: 1,
      migrate: (db) => {
        const store = db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
        store.createIndex('by_updatedAt', 'updatedAt', { unique: false });
      },
    });
    const tx = v1Db.transaction(PROJECTS_STORE, 'readwrite');
    await requestToPromise(
      tx.objectStore(PROJECTS_STORE).add({
        id: 'proj-safe',
        name: 'Must Survive',
        brief: 'Intact',
        createdAt: '2026-12-03T09:00:00.000Z',
        updatedAt: '2026-12-03T09:00:00.000Z',
        schemaVersion: 1,
      }),
      'Failed to seed project.',
    );
    await transactionDone(tx, 'Failed to commit seed.');
    v1Db.close();

    await expect(
      openDatabase(dbName, {
        version: 2,
        migrate: () => {
          throw new Error('Simulated migration failure');
        },
      }),
    ).rejects.toThrow(StorageError);

    // Reopening at v1 confirms original data was never deleted.
    const verifiedDb = await openDatabase(dbName, { version: 1 });
    const verifyTx = verifiedDb.transaction(PROJECTS_STORE, 'readonly');
    const items = await requestToPromise(
      verifyTx.objectStore(PROJECTS_STORE).getAll(),
      'Failed to verify surviving v1 projects.',
    );
    await transactionDone(verifyTx, 'Failed verify tx.');
    verifiedDb.close();

    expect(items).toHaveLength(1);
    expect(items[0]?.name).toBe('Must Survive');
  });
});
