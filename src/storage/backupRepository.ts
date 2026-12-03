import {
  BackupConflictStrategy,
  BackupDataSnapshot,
  BackupImportPreview,
  DevBridgeBackup,
  RestoreSummary,
  createBackupPayload,
  parseAndValidateBackup,
  planBackupRestore,
  previewBackupImport,
} from '../domain/backup';
import { CaptureSnapshot, Conversation, Message } from '../domain/conversation';
import { Project } from '../domain/project';
import {
  ALL_STORES,
  CAPTURES_STORE,
  CONVERSATIONS_STORE,
  DB_VERSION,
  DEFAULT_DB_NAME,
  MESSAGES_STORE,
  PROJECTS_STORE,
  openDatabase,
  requestToPromise,
  transactionDone,
} from './db';

export interface BackupPreviewResult {
  backup: DevBridgeBackup;
  preview: BackupImportPreview;
}

export interface BackupRepository {
  exportBackup(): Promise<DevBridgeBackup>;
  previewRestore(rawJson: string): Promise<BackupPreviewResult>;
  applyRestore(
    backup: DevBridgeBackup,
    strategy: BackupConflictStrategy,
  ): Promise<RestoreSummary>;
  close(): void;
}

async function readSnapshotFromTransaction(
  tx: IDBTransaction,
): Promise<BackupDataSnapshot> {
  const [projects, conversations, captures, messages] = await Promise.all([
    requestToPromise(
      tx.objectStore(PROJECTS_STORE).getAll() as IDBRequest<Project[]>,
      'Failed to read projects for backup.',
    ),
    requestToPromise(
      tx.objectStore(CONVERSATIONS_STORE).getAll() as IDBRequest<Conversation[]>,
      'Failed to read conversations for backup.',
    ),
    requestToPromise(
      tx.objectStore(CAPTURES_STORE).getAll() as IDBRequest<CaptureSnapshot[]>,
      'Failed to read captures for backup.',
    ),
    requestToPromise(
      tx.objectStore(MESSAGES_STORE).getAll() as IDBRequest<Message[]>,
      'Failed to read messages for backup.',
    ),
  ]);

  return { projects, conversations, captures, messages };
}

export class IndexedDBBackupRepository implements BackupRepository {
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

  async exportBackup(): Promise<DevBridgeBackup> {
    const db = await this.getDb();
    const tx = db.transaction([...ALL_STORES], 'readonly');
    const snapshot = await readSnapshotFromTransaction(tx);
    await transactionDone(tx, 'Failed to complete backup export transaction.');
    return createBackupPayload(snapshot, DB_VERSION);
  }

  async previewRestore(rawJson: string): Promise<BackupPreviewResult> {
    const backup = parseAndValidateBackup(rawJson);
    const db = await this.getDb();
    const tx = db.transaction([...ALL_STORES], 'readonly');
    const existing = await readSnapshotFromTransaction(tx);
    await transactionDone(tx, 'Failed to inspect local storage for preview.');
    return {
      backup,
      preview: previewBackupImport(backup, existing),
    };
  }

  async applyRestore(
    backup: DevBridgeBackup,
    strategy: BackupConflictStrategy,
  ): Promise<RestoreSummary> {
    const db = await this.getDb();
    const tx = db.transaction([...ALL_STORES], 'readwrite');
    const existing = await readSnapshotFromTransaction(tx);
    const { nextSnapshot, summary } = planBackupRestore(backup, existing, strategy);

    const projectStore = tx.objectStore(PROJECTS_STORE);
    const convStore = tx.objectStore(CONVERSATIONS_STORE);
    const captureStore = tx.objectStore(CAPTURES_STORE);
    const messageStore = tx.objectStore(MESSAGES_STORE);

    await Promise.all([
      requestToPromise(projectStore.clear(), 'Failed to update projects store.'),
      requestToPromise(convStore.clear(), 'Failed to update conversations store.'),
      requestToPromise(captureStore.clear(), 'Failed to update captures store.'),
      requestToPromise(messageStore.clear(), 'Failed to update messages store.'),
    ]);

    for (const project of nextSnapshot.projects) {
      await requestToPromise(projectStore.put(project), 'Failed to restore project.');
    }
    for (const conv of nextSnapshot.conversations) {
      await requestToPromise(convStore.put(conv), 'Failed to restore conversation.');
    }
    for (const cap of nextSnapshot.captures) {
      await requestToPromise(captureStore.put(cap), 'Failed to restore capture.');
    }
    for (const msg of nextSnapshot.messages) {
      await requestToPromise(messageStore.put(msg), 'Failed to restore message.');
    }

    await transactionDone(tx, 'Failed to commit backup restore.');
    return summary;
  }
}
