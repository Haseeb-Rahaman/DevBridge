import {
  CaptureDiffResult,
  CaptureSnapshot,
  Conversation,
  ConversationNotFoundError,
  ConversationValidationError,
  Message,
  SaveCaptureInput,
  buildCapturePlan,
  normalizeSourceUrl,
} from '../domain/conversation';
import { Project, ProjectNotFoundError } from '../domain/project';
import {
  CAPTURES_STORE,
  CONVERSATIONS_STORE,
  DEFAULT_DB_NAME,
  MARKS_STORE,
  MESSAGES_STORE,
  PROJECTS_STORE,
  deleteByIndex,
  openDatabase,
  requestToPromise,
  transactionDone,
} from './db';

export interface ConversationRepository {
  listConversationsByProject(projectId: string): Promise<Conversation[]>;
  getConversation(conversationId: string): Promise<Conversation | null>;
  listCapturesByConversation(conversationId: string): Promise<CaptureSnapshot[]>;
  getConversationMessages(
    conversationId: string,
    captureId?: string,
  ): Promise<Message[]>;
  saveCapture(input: SaveCaptureInput): Promise<CaptureDiffResult>;
  setExcludedFromContext?(conversationId: string, excluded: boolean): Promise<Conversation>;
  deleteConversation(conversationId: string): Promise<void>;
  close(): void;
}

function sortConversations(conversations: Conversation[]): Conversation[] {
  return [...conversations].sort((a, b) => {
    const timeDiff = b.updatedAt.localeCompare(a.updatedAt);
    if (timeDiff !== 0) {
      return timeDiff;
    }
    return a.title.localeCompare(b.title);
  });
}

function sortCapturesDesc(captures: CaptureSnapshot[]): CaptureSnapshot[] {
  return [...captures].sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
}

export class IndexedDBConversationRepository implements ConversationRepository {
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

  async listConversationsByProject(projectId: string): Promise<Conversation[]> {
    const db = await this.getDb();
    const tx = db.transaction(CONVERSATIONS_STORE, 'readonly');
    const index = tx.objectStore(CONVERSATIONS_STORE).index('by_projectId');
    const items = await requestToPromise(
      index.getAll(projectId) as IDBRequest<Conversation[]>,
      'Failed to load project conversations.',
    );
    await transactionDone(tx, 'Failed to complete conversation list transaction.');
    return sortConversations(items);
  }

  async getConversation(conversationId: string): Promise<Conversation | null> {
    const db = await this.getDb();
    const tx = db.transaction(CONVERSATIONS_STORE, 'readonly');
    const item = await requestToPromise(
      tx.objectStore(CONVERSATIONS_STORE).get(conversationId) as IDBRequest<
        Conversation | undefined
      >,
      'Failed to load conversation.',
    );
    await transactionDone(tx, 'Failed to complete conversation read transaction.');
    return item ?? null;
  }

  async listCapturesByConversation(
    conversationId: string,
  ): Promise<CaptureSnapshot[]> {
    const db = await this.getDb();
    const tx = db.transaction(CAPTURES_STORE, 'readonly');
    const index = tx.objectStore(CAPTURES_STORE).index('by_conversationId');
    const items = await requestToPromise(
      index.getAll(conversationId) as IDBRequest<CaptureSnapshot[]>,
      'Failed to load conversation captures.',
    );
    await transactionDone(tx, 'Failed to complete capture list transaction.');
    return sortCapturesDesc(items);
  }

  async getConversationMessages(
    conversationId: string,
    captureId?: string,
  ): Promise<Message[]> {
    const db = await this.getDb();
    const tx = db.transaction(
      [CONVERSATIONS_STORE, CAPTURES_STORE, MESSAGES_STORE],
      'readonly',
    );
    const conversation = await requestToPromise(
      tx.objectStore(CONVERSATIONS_STORE).get(conversationId) as IDBRequest<
        Conversation | undefined
      >,
      'Failed to read conversation.',
    );
    if (!conversation) {
      throw new ConversationNotFoundError(conversationId);
    }

    const targetCaptureId = captureId ?? conversation.latestCaptureId;
    const capture = await requestToPromise(
      tx.objectStore(CAPTURES_STORE).get(targetCaptureId) as IDBRequest<
        CaptureSnapshot | undefined
      >,
      'Failed to read capture snapshot.',
    );
    const allMessages = await requestToPromise(
      tx
        .objectStore(MESSAGES_STORE)
        .index('by_conversationId')
        .getAll(conversationId) as IDBRequest<Message[]>,
      'Failed to load conversation messages.',
    );
    await transactionDone(tx, 'Failed to complete message read transaction.');

    if (!capture) {
      return [...allMessages].sort((a, b) => a.order - b.order);
    }

    const byId = new Map(allMessages.map((msg) => [msg.id, msg]));
    return capture.messageIds
      .map((id, index) => {
        const msg = byId.get(id);
        return msg ? { ...msg, order: index } : undefined;
      })
      .filter((msg): msg is Message => Boolean(msg));
  }

  async saveCapture(input: SaveCaptureInput): Promise<CaptureDiffResult> {
    const db = await this.getDb();
    const tx = db.transaction(
      [PROJECTS_STORE, CONVERSATIONS_STORE, CAPTURES_STORE, MESSAGES_STORE],
      'readwrite',
    );

    const projectStore = tx.objectStore(PROJECTS_STORE);
    const convStore = tx.objectStore(CONVERSATIONS_STORE);
    const captureStore = tx.objectStore(CAPTURES_STORE);
    const messageStore = tx.objectStore(MESSAGES_STORE);

    const project = await requestToPromise(
      projectStore.get(input.projectId) as IDBRequest<Project | undefined>,
      'Failed to verify target project.',
    );
    if (!project) {
      throw new ProjectNotFoundError(input.projectId);
    }

    const projectConversations = await requestToPromise(
      convStore.index('by_projectId').getAll(input.projectId) as IDBRequest<
        Conversation[]
      >,
      'Failed to query project conversations.',
    );

    const normalizedUrl = normalizeSourceUrl(input.sourceUrl);
    const trimmedExternalId = input.externalId?.trim() || undefined;

    let existingConversation: Conversation | null = null;
    if (input.conversationId) {
      existingConversation =
        projectConversations.find((c) => c.id === input.conversationId) ?? null;
      if (!existingConversation) {
        const other = await requestToPromise(
          convStore.get(input.conversationId) as IDBRequest<
            Conversation | undefined
          >,
          'Failed to check existing conversation.',
        );
        if (other && other.projectId !== input.projectId) {
          throw new ConversationValidationError(
            'Conversation belongs to a different project.',
          );
        }
      }
    } else if (trimmedExternalId) {
      existingConversation =
        projectConversations.find(
          (c) =>
            c.platform === input.platform && c.externalId === trimmedExternalId,
        ) ?? null;
    } else if (normalizedUrl) {
      existingConversation =
        projectConversations.find(
          (c) => c.platform === input.platform && c.sourceUrl === normalizedUrl,
        ) ?? null;
    }

    let existingMessages: Message[] = [];
    let existingLatestCapture: CaptureSnapshot | null = null;
    if (existingConversation) {
      existingMessages = await requestToPromise(
        messageStore
          .index('by_conversationId')
          .getAll(existingConversation.id) as IDBRequest<Message[]>,
        'Failed to load existing conversation messages.',
      );
      existingLatestCapture =
        (await requestToPromise(
          captureStore.get(existingConversation.latestCaptureId) as IDBRequest<
            CaptureSnapshot | undefined
          >,
          'Failed to load latest capture snapshot.',
        )) ?? null;
    }

    const plan = buildCapturePlan(
      input,
      existingConversation,
      existingMessages,
      existingLatestCapture,
    );

    if (plan.outcome !== 'unchanged') {
      for (const msg of plan.newMessages) {
        await requestToPromise(
          messageStore.add(msg),
          'Failed to store captured message.',
        );
      }
      await requestToPromise(
        captureStore.add(plan.capture),
        'Failed to store capture snapshot.',
      );
      await requestToPromise(
        convStore.put(plan.conversation),
        'Failed to save conversation metadata.',
      );
      await requestToPromise(
        projectStore.put({
          ...project,
          updatedAt: plan.capture.capturedAt,
        }),
        'Failed to update project timestamp.',
      );
    }

    await transactionDone(tx, 'Failed to commit conversation capture.');
    return plan;
  }

  async setExcludedFromContext(
    conversationId: string,
    excluded: boolean,
  ): Promise<Conversation> {
    const db = await this.getDb();
    const tx = db.transaction(CONVERSATIONS_STORE, 'readwrite');
    const convStore = tx.objectStore(CONVERSATIONS_STORE);

    const existing = await requestToPromise(
      convStore.get(conversationId) as IDBRequest<Conversation | undefined>,
      'Failed to look up conversation.',
    );
    if (!existing) {
      throw new ConversationNotFoundError(conversationId);
    }

    const updated: Conversation = {
      ...existing,
      excludedFromContext: excluded ? true : undefined,
    };
    await requestToPromise(
      convStore.put(updated),
      'Failed to update conversation context inclusion setting.',
    );
    await transactionDone(tx, 'Failed to commit conversation inclusion setting.');
    return updated;
  }

  async deleteConversation(conversationId: string): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(
      [CONVERSATIONS_STORE, CAPTURES_STORE, MESSAGES_STORE, MARKS_STORE],
      'readwrite',
    );
    const convStore = tx.objectStore(CONVERSATIONS_STORE);

    const existing = await requestToPromise(
      convStore.get(conversationId) as IDBRequest<Conversation | undefined>,
      'Failed to look up conversation before deletion.',
    );
    if (!existing) {
      throw new ConversationNotFoundError(conversationId);
    }

    await deleteByIndex(
      tx.objectStore(MARKS_STORE),
      'by_conversationId',
      conversationId,
      'Failed to delete conversation decision marks.',
    );
    await deleteByIndex(
      tx.objectStore(MESSAGES_STORE),
      'by_conversationId',
      conversationId,
      'Failed to delete conversation messages.',
    );
    await deleteByIndex(
      tx.objectStore(CAPTURES_STORE),
      'by_conversationId',
      conversationId,
      'Failed to delete conversation captures.',
    );
    await requestToPromise(
      convStore.delete(conversationId),
      'Failed to delete conversation.',
    );
    await transactionDone(tx, 'Failed to commit conversation deletion.');
  }
}
