import {
  CaptureSnapshot,
  Conversation,
  ConversationNotFoundError,
  Message,
} from '../domain/conversation';
import {
  MARK_SCHEMA_VERSION,
  Mark,
  MarkKind,
  MarkNotFoundError,
  MarkOverlayUpdate,
  MarkStatus,
  MarkValidationError,
  approveMarkRecord,
  createAgentProposalMark,
  createMarkFromMessage,
  rejectMarkRecord,
  supersedeMarkRecord,
  updateMarkOverlayRecord,
} from '../domain/mark';
import { Project, ProjectNotFoundError } from '../domain/project';
import {
  CAPTURES_STORE,
  CONVERSATIONS_STORE,
  DEFAULT_DB_NAME,
  MARKS_STORE,
  MESSAGES_STORE,
  PROJECTS_STORE,
  openDatabase,
  requestToPromise,
  transactionDone,
} from './db';

export interface CreateMarkInput {
  projectId: string;
  conversationId: string;
  captureId: string;
  messageId: string;
  kind: MarkKind;
  statement?: string;
  userNote?: string;
}

export interface AgentProposalImportInput {
  id: string;
  projectId: string;
  kind: MarkKind;
  statement: string;
  userNote?: string;
  proposedBy: string;
  proposedSupersedesId?: string;
  sourceLabel?: string;
  createdAt?: string;
}

export interface MarkRepository {
  listMarksByProject(projectId: string, statusFilter?: MarkStatus): Promise<Mark[]>;
  listMarksByConversation(conversationId: string): Promise<Mark[]>;
  getMark(markId: string): Promise<Mark | null>;
  createMark(input: CreateMarkInput): Promise<Mark>;
  importAgentProposals?(proposals: readonly AgentProposalImportInput[]): Promise<number>;
  approveMark(markId: string, opts?: MarkOverlayUpdate): Promise<Mark>;
  rejectMark(markId: string, opts?: { userNote?: string }): Promise<Mark>;
  updateMarkOverlay(markId: string, opts: MarkOverlayUpdate): Promise<Mark>;
  supersedeMark(
    markId: string,
    replacementMarkId: string,
    opts?: { userNote?: string },
  ): Promise<Mark>;
  close(): void;
}

function sortMarksDesc(marks: Mark[]): Mark[] {
  return [...marks].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export class IndexedDBMarkRepository implements MarkRepository {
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

  async listMarksByProject(projectId: string, statusFilter?: MarkStatus): Promise<Mark[]> {
    const db = await this.getDb();
    const tx = db.transaction(MARKS_STORE, 'readonly');
    const index = tx.objectStore(MARKS_STORE).index('by_projectId');
    const items = await requestToPromise(
      index.getAll(projectId) as IDBRequest<Mark[]>,
      'Failed to load project decision marks.',
    );
    await transactionDone(tx, 'Failed to complete decision marks list transaction.');
    const filtered = statusFilter
      ? items.filter((item) => item.status === statusFilter)
      : items;
    return sortMarksDesc(filtered);
  }

  async listMarksByConversation(conversationId: string): Promise<Mark[]> {
    const db = await this.getDb();
    const tx = db.transaction(MARKS_STORE, 'readonly');
    const index = tx.objectStore(MARKS_STORE).index('by_conversationId');
    const items = await requestToPromise(
      index.getAll(conversationId) as IDBRequest<Mark[]>,
      'Failed to load conversation marks.',
    );
    await transactionDone(tx, 'Failed to complete conversation marks transaction.');
    return sortMarksDesc(items);
  }

  async getMark(markId: string): Promise<Mark | null> {
    const db = await this.getDb();
    const tx = db.transaction(MARKS_STORE, 'readonly');
    const item = await requestToPromise(
      tx.objectStore(MARKS_STORE).get(markId) as IDBRequest<Mark | undefined>,
      'Failed to read decision mark.',
    );
    await transactionDone(tx, 'Failed to complete decision mark read transaction.');
    return item ?? null;
  }

  async createMark(input: CreateMarkInput): Promise<Mark> {
    const db = await this.getDb();
    const tx = db.transaction(
      [PROJECTS_STORE, CONVERSATIONS_STORE, CAPTURES_STORE, MESSAGES_STORE, MARKS_STORE],
      'readwrite',
    );

    const projectStore = tx.objectStore(PROJECTS_STORE);
    const convStore = tx.objectStore(CONVERSATIONS_STORE);
    const captureStore = tx.objectStore(CAPTURES_STORE);
    const messageStore = tx.objectStore(MESSAGES_STORE);
    const markStore = tx.objectStore(MARKS_STORE);

    const [project, conversation, capture, message] = await Promise.all([
      requestToPromise(
        projectStore.get(input.projectId) as IDBRequest<Project | undefined>,
        'Failed to verify project for mark.',
      ),
      requestToPromise(
        convStore.get(input.conversationId) as IDBRequest<Conversation | undefined>,
        'Failed to load source conversation for mark.',
      ),
      requestToPromise(
        captureStore.get(input.captureId) as IDBRequest<CaptureSnapshot | undefined>,
        'Failed to load source capture snapshot for mark.',
      ),
      requestToPromise(
        messageStore.get(input.messageId) as IDBRequest<Message | undefined>,
        'Failed to load source message for mark.',
      ),
    ]);

    if (!project) {
      throw new ProjectNotFoundError(input.projectId);
    }
    if (!conversation) {
      throw new ConversationNotFoundError(input.conversationId);
    }
    if (!capture || capture.conversationId !== conversation.id || capture.projectId !== project.id) {
      throw new MarkValidationError('Capture snapshot does not match the target project conversation.');
    }
    if (!message || !capture.messageIds.includes(message.id)) {
      throw new MarkValidationError('Source message was not found in the referenced capture snapshot.');
    }

    const mark = createMarkFromMessage({
      projectId: project.id,
      conversation,
      captureId: capture.id,
      message,
      kind: input.kind,
      statement: input.statement,
      userNote: input.userNote,
    });

    await requestToPromise(markStore.add(mark), 'Failed to store decision mark.');
    await requestToPromise(
      projectStore.put({ ...project, updatedAt: mark.updatedAt }),
      'Failed to update project timestamp.',
    );
    await transactionDone(tx, 'Failed to commit decision mark creation.');
    return mark;
  }

  private async updateMarkTransition(
    markId: string,
    transition: (current: Mark) => Mark,
  ): Promise<Mark> {
    const db = await this.getDb();
    const tx = db.transaction([PROJECTS_STORE, MARKS_STORE], 'readwrite');
    const projectStore = tx.objectStore(PROJECTS_STORE);
    const markStore = tx.objectStore(MARKS_STORE);

    const existing = await requestToPromise(
      markStore.get(markId) as IDBRequest<Mark | undefined>,
      'Failed to look up decision mark.',
    );
    if (!existing) {
      throw new MarkNotFoundError(markId);
    }

    const next = transition(existing);
    await requestToPromise(markStore.put(next), 'Failed to update decision mark.');

    const project = await requestToPromise(
      projectStore.get(next.projectId) as IDBRequest<Project | undefined>,
      'Failed to update parent project timestamp.',
    );
    if (project) {
      await requestToPromise(
        projectStore.put({ ...project, updatedAt: next.updatedAt }),
        'Failed to persist parent project timestamp.',
      );
    }

    await transactionDone(tx, 'Failed to commit decision mark update.');
    return next;
  }

  async approveMark(markId: string, opts?: MarkOverlayUpdate): Promise<Mark> {
    return this.updateMarkTransition(markId, (current) => approveMarkRecord(current, opts));
  }

  async rejectMark(markId: string, opts?: { userNote?: string }): Promise<Mark> {
    return this.updateMarkTransition(markId, (current) => rejectMarkRecord(current, opts));
  }

  async updateMarkOverlay(markId: string, opts: MarkOverlayUpdate): Promise<Mark> {
    return this.updateMarkTransition(markId, (current) =>
      updateMarkOverlayRecord(current, opts),
    );
  }

  async supersedeMark(
    markId: string,
    replacementMarkId: string,
    opts?: { userNote?: string },
  ): Promise<Mark> {
    const db = await this.getDb();
    const tx = db.transaction([PROJECTS_STORE, MARKS_STORE], 'readwrite');
    const projectStore = tx.objectStore(PROJECTS_STORE);
    const markStore = tx.objectStore(MARKS_STORE);

    const [target, replacement] = await Promise.all([
      requestToPromise(
        markStore.get(markId) as IDBRequest<Mark | undefined>,
        'Failed to load decision being superseded.',
      ),
      requestToPromise(
        markStore.get(replacementMarkId) as IDBRequest<Mark | undefined>,
        'Failed to load replacement decision.',
      ),
    ]);

    if (!target) {
      throw new MarkNotFoundError(markId);
    }
    if (!replacement) {
      throw new MarkNotFoundError(replacementMarkId);
    }

    const projectMarks = await requestToPromise(
      markStore.index('by_projectId').getAll(target.projectId) as IDBRequest<Mark[]>,
      'Failed to verify supersession chain.',
    );

    const updated = supersedeMarkRecord(target, replacement, projectMarks, opts);
    await requestToPromise(markStore.put(updated), 'Failed to persist superseded decision.');

    const project = await requestToPromise(
      projectStore.get(updated.projectId) as IDBRequest<Project | undefined>,
      'Failed to look up project for timestamp update.',
    );
    if (project) {
      await requestToPromise(
        projectStore.put({ ...project, updatedAt: updated.updatedAt }),
        'Failed to persist project timestamp.',
      );
    }

    await transactionDone(tx, 'Failed to commit decision supersession.');
    return updated;
  }

  async importAgentProposals(proposals: readonly AgentProposalImportInput[]): Promise<number> {
    if (proposals.length === 0) {
      return 0;
    }
    const prepared = await Promise.all(proposals.map((item) => createAgentProposalMark(item)));

    const db = await this.getDb();
    const tx = db.transaction([PROJECTS_STORE, MARKS_STORE], 'readwrite');
    const projectStore = tx.objectStore(PROJECTS_STORE);
    const markStore = tx.objectStore(MARKS_STORE);

    let added = 0;
    for (const candidate of prepared) {
      const [project, existing] = await Promise.all([
        requestToPromise(
          projectStore.get(candidate.projectId) as IDBRequest<Project | undefined>,
          'Failed to verify project for agent proposal.',
        ),
        requestToPromise(
          markStore.get(candidate.id) as IDBRequest<Mark | undefined>,
          'Failed to check existing proposal ID.',
        ),
      ]);
      if (!project || existing) {
        continue;
      }
      await requestToPromise(
        markStore.add({ ...candidate, schemaVersion: MARK_SCHEMA_VERSION }),
        'Failed to store agent proposal mark.',
      );
      await requestToPromise(
        projectStore.put({ ...project, updatedAt: candidate.updatedAt }),
        'Failed to update project timestamp for proposal.',
      );
      added += 1;
    }

    await transactionDone(tx, 'Failed to commit agent proposals.');
    return added;
  }
}
