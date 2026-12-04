import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { createBackupPayload } from '../domain/backup';
import { buildCapturePlan } from '../domain/conversation';
import { createProjectRecord } from '../domain/project';
import { IndexedDBBackupRepository } from '../storage/backupRepository';
import { IndexedDBConversationRepository } from '../storage/conversationRepository';
import { IndexedDBFileRepository } from '../storage/fileRepository';
import { IndexedDBMarkRepository } from '../storage/markRepository';
import {
  IndexedDBProjectRepository,
  ProjectRepository,
  StorageError,
} from '../storage/projectRepository';
import { App } from './App';

function uniqueDbName(label: string): string {
  return `devbridge_ui_${label}_${Math.random().toString(36).slice(2, 10)}`;
}

describe('App project management workflow', () => {
  const openRepos: Array<{ close(): void }> = [];

  function makeRepo(dbName: string): IndexedDBProjectRepository {
    const repo = new IndexedDBProjectRepository(dbName);
    openRepos.push(repo);
    return repo;
  }

  function makeRepos(dbName: string) {
    const projectRepo = new IndexedDBProjectRepository(dbName);
    const convRepo = new IndexedDBConversationRepository(dbName);
    const markRepo = new IndexedDBMarkRepository(dbName);
    const fileRepo = new IndexedDBFileRepository(dbName);
    const backupRepo = new IndexedDBBackupRepository(dbName);
    openRepos.push(projectRepo, convRepo, markRepo, fileRepo, backupRepo);
    return { projectRepo, convRepo, markRepo, fileRepo, backupRepo };
  }

  afterEach(() => {
    for (const repo of openRepos) {
      repo.close();
    }
    openRepos.length = 0;
  });

  it('shows empty state, validates input, creates a project, edits brief, and persists across reload', async () => {
    const user = userEvent.setup();
    const dbName = uniqueDbName('create_reload');
    const repo1 = makeRepo(dbName);

    const { unmount } = render(<App repository={repo1} />);

    expect(await screen.findByText('No projects yet')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Create your first project' }));
    await user.click(screen.getByRole('button', { name: 'Create project' }));

    expect(screen.getByText('Project name is required.')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Project name/i), 'Bridge Core');
    await user.type(screen.getByLabelText(/Project brief/i), 'Initial scope');
    await user.click(screen.getByRole('button', { name: 'Create project' }));

    expect(await screen.findByRole('heading', { name: 'Bridge Core' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    const briefInput = screen.getByLabelText('Project brief');
    await user.clear(briefInput);
    await user.type(briefInput, 'Updated local brief');
    await user.click(screen.getByRole('button', { name: 'Save brief' }));

    expect(await screen.findByText('Saved locally')).toBeInTheDocument();

    unmount();
    repo1.close();

    const repo2 = makeRepo(dbName);
    render(<App repository={repo2} />);

    expect(await screen.findByRole('heading', { name: 'Bridge Core' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    expect(screen.getByLabelText('Project brief')).toHaveValue('Updated local brief');
  });

  it('supports renaming with validation and confirmed deletion', async () => {
    const user = userEvent.setup();
    const dbName = uniqueDbName('rename_delete');
    const repo = makeRepo(dbName);

    await repo.createProject({ name: 'Existing Project', brief: 'Keep' });
    await repo.createProject({ name: 'Target Project', brief: 'To rename' });

    render(<App repository={repo} />);

    const targetBtn = await screen.findByRole('button', { name: /Target Project/i });
    await user.click(targetBtn);
    await user.click(screen.getByRole('button', { name: 'Advanced' }));

    await user.click(screen.getByRole('button', { name: 'Rename' }));
    const renameInput = screen.getByLabelText('Project name');
    await user.clear(renameInput);
    await user.type(renameInput, 'existing project');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect(
      screen.getByText('A project with this name already exists.'),
    ).toBeInTheDocument();

    await user.clear(renameInput);
    await user.type(renameInput, 'Renamed Target');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect(
      await screen.findByRole('heading', { name: 'Renamed Target' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(
      screen.getByRole('alertdialog', { name: /Delete .Renamed Target./i }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/permanently removes this project, its brief/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('heading', { name: 'Renamed Target' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { name: 'Renamed Target' }),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: 'Existing Project' })).toBeInTheDocument();
  });

  it('displays an error state and retries when storage fails to load', async () => {
    const user = userEvent.setup();
    let shouldFail = true;

    const flakyRepo: ProjectRepository = {
      async listProjects() {
        if (shouldFail) {
          throw new StorageError('IndexedDB unavailable');
        }
        return [];
      },
      async getProject() {
        return null;
      },
      async createProject() {
        throw new Error('Not used');
      },
      async renameProject() {
        throw new Error('Not used');
      },
      async updateProjectBrief() {
        throw new Error('Not used');
      },
      async deleteProject() {
        throw new Error('Not used');
      },
      close() {},
    };

    render(<App repository={flakyRepo} />);

    expect(await screen.findByText('Could not open local storage')).toBeInTheDocument();
    expect(screen.getByText('IndexedDB unavailable')).toBeInTheDocument();

    shouldFail = false;
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('No projects yet')).toBeInTheDocument();
  });

  it('browses project-scoped conversations, messages, and snapshots in the library', async () => {
    const user = userEvent.setup();
    const dbName = uniqueDbName('library_ui');
    const { projectRepo, convRepo, backupRepo } = makeRepos(dbName);

    const project = await projectRepo.createProject({ name: 'Context Bridge' });
    await convRepo.saveCapture({
      projectId: project.id,
      platform: 'claude',
      title: 'Schema Migration Notes',
      externalId: 'claude-42',
      capturedAt: '2026-12-03T11:00:00.000Z',
      messages: [
        { role: 'user', text: 'Plan DB v2 upgrade.' },
        { role: 'assistant', text: 'Keep existing v1 projects store untouched.' },
      ],
    });

    render(
      <App
        repository={projectRepo}
        conversationRepository={convRepo}
        backupRepository={backupRepo}
      />,
    );

    expect(await screen.findByText('1 saved conversation')).toBeInTheDocument();
    expect(screen.getByText('Schema Migration Notes')).toBeInTheDocument();
    expect(screen.getByText('Claude')).toBeInTheDocument();
    expect(screen.getByText('2 messages')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Schema Migration Notes/i }));

    expect(await screen.findByText('Plan DB v2 upgrade.')).toBeInTheDocument();
    expect(
      screen.getByText('Keep existing v1 projects store untouched.'),
    ).toBeInTheDocument();
  });

  it('rejects invalid backup files and previews conflicts before confirming restore', async () => {
    const user = userEvent.setup();
    const dbName = uniqueDbName('backup_ui');
    const { projectRepo, convRepo, backupRepo } = makeRepos(dbName);

    await projectRepo.createProject({
      name: 'Alpha',
      brief: 'Original local brief',
    });

    render(
      <App
        repository={projectRepo}
        conversationRepository={convRepo}
        backupRepository={backupRepo}
      />,
    );

    await screen.findByRole('heading', { name: 'Alpha' });
    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    await user.click(screen.getByRole('button', { name: 'Backup & Restore' }));

    const fileInput = screen.getByLabelText('Select backup JSON file');
    const badFile = new File(['{"invalid": true}'], 'bad.json', {
      type: 'application/json',
    });
    await user.upload(fileInput, badFile);

    expect(
      await screen.findByText(/Unsupported backup file: missing DevBridge identifier/i),
    ).toBeInTheDocument();

    const importedProject = createProjectRecord({
      id: 'proj-imported-alpha',
      name: 'Alpha',
      brief: 'Restored brief',
      now: '2026-12-03T12:00:00.000Z',
    });
    const plan = buildCapturePlan(
      {
        projectId: importedProject.id,
        conversationId: 'conv-imported-1',
        platform: 'gemini',
        title: 'Imported Discussion',
        capturedAt: '2026-12-03T12:05:00.000Z',
        messages: [{ role: 'user', text: 'Imported message body' }],
      },
      null,
      [],
      null,
    );
    const validBackup = createBackupPayload(
      {
        projects: [importedProject],
        conversations: [plan.conversation],
        captures: [plan.capture],
        messages: plan.newMessages,
      },
      2,
      '2026-12-03T12:10:00.000Z',
    );
    const validFile = new File([JSON.stringify(validBackup)], 'backup.json', {
      type: 'application/json',
    });

    await user.upload(fileInput, validFile);

    expect(await screen.findByRole('region', { name: 'Import preview' })).toBeInTheDocument();
    expect(screen.getByText(/Conflicting projects: 1/i)).toBeInTheDocument();

    // Select merge so existing project brief stays intact while conversation is added.
    await user.click(screen.getByRole('radio', { name: /Merge into existing/i }));
    await user.click(screen.getByRole('button', { name: 'Confirm restore' }));

    expect(await screen.findByText(/Restore complete \(merge\)/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back to projects' }));

    expect(await screen.findByRole('heading', { name: 'Alpha' })).toBeInTheDocument();
    expect(screen.getByLabelText('Project brief')).toHaveValue('Original local brief');
    expect(await screen.findByText('Imported Discussion')).toBeInTheDocument();
  });

  it('refuses streaming ChatGPT capture, previews partial capture with new project creation, and deduplicates repeats', async () => {
    const user = userEvent.setup();
    const dbName = uniqueDbName('capture_ui');
    const { projectRepo, convRepo, backupRepo } = makeRepos(dbName);

    let mode: 'streaming' | 'partial' = 'streaming';
    const mockCaptureTab = async () => {
      if (mode === 'streaming') {
        return {
          kind: 'streaming' as const,
          reason: 'ChatGPT is still generating a response.',
        };
      }
      return {
        kind: 'extracted' as const,
        platform: 'chatgpt' as const,
        extractorVersion: 'm3-multi-1' as const,
        strategy: 'guest_transcript' as const,
        title: 'Live Capture Thread',
        sourceUrl: 'https://chatgpt.com/c/live-123',
        externalId: 'live-123',
        status: 'partial' as const,
        partialReason: 'Earlier turns appear unloaded.',
        extractedAt: '2026-12-03T18:00:00.000Z',
        messages: [
          { order: 0, role: 'user' as const, text: 'How should we handle M3?' },
          { order: 1, role: 'assistant' as const, text: 'Keep DB_VERSION = 2.' },
        ],
      };
    };

    render(
      <App
        repository={projectRepo}
        conversationRepository={convRepo}
        backupRepository={backupRepo}
        onCaptureTab={mockCaptureTab}
      />,
    );

    expect(await screen.findByText('No projects yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    await user.click(screen.getByRole('button', { name: 'Save / Paste chat' }));

    // Streaming refusal saves nothing.
    await user.click(screen.getByRole('button', { name: 'Capture current AI chat' }));
    expect(
      await screen.findByText('ChatGPT is still generating a response.'),
    ).toBeInTheDocument();
    expect(await projectRepo.listProjects()).toHaveLength(0);

    // Partial capture shows warning, creates a new project inline, and saves on explicit confirmation.
    mode = 'partial';
    await user.click(screen.getByRole('button', { name: 'Capture current AI chat' }));

    expect(await screen.findByText('Partial capture')).toBeInTheDocument();
    expect(screen.getByText('Earlier turns appear unloaded.')).toBeInTheDocument();
    expect(screen.getByText('2 messages')).toBeInTheDocument();

    await user.type(screen.getByLabelText('New project name'), 'M3 Live Project');
    await user.click(screen.getByRole('button', { name: 'Confirm & save to project' }));

    expect(await screen.findByText(/Saved initial capture with 2 messages/i)).toBeInTheDocument();

    // Repeat capture into the created project yields 0 duplicates.
    await user.click(screen.getByRole('button', { name: 'Capture another' }));
    await user.click(screen.getByRole('button', { name: 'Capture current AI chat' }));
    await user.click(await screen.findByRole('button', { name: 'Confirm & save to project' }));

    expect(
      await screen.findByText(/Repeated capture matches existing snapshot/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'View in project' }));
    expect(await screen.findByRole('heading', { name: 'M3 Live Project' })).toBeInTheDocument();
    expect(await screen.findByText('Live Capture Thread')).toBeInTheDocument();
  });

  it('imports a manual pasted transcript via preview and explicit confirmation', async () => {
    const user = userEvent.setup();
    const dbName = uniqueDbName('paste_ui');
    const { projectRepo, convRepo, backupRepo } = makeRepos(dbName);

    await projectRepo.createProject({ name: 'Paste Target' });

    render(
      <App
        repository={projectRepo}
        conversationRepository={convRepo}
        backupRepository={backupRepo}
      />,
    );

    await screen.findByRole('heading', { name: 'Paste Target' });
    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    await user.click(screen.getByRole('button', { name: 'Save / Paste chat' }));
    await user.click(screen.getByRole('tab', { name: 'Paste transcript' }));

    await user.click(screen.getByRole('button', { name: 'Preview transcript' }));
    expect(
      await screen.findByText(/Paste a conversation transcript before previewing/i),
    ).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Source platform'), 'claude');
    await user.type(screen.getByLabelText('Title (optional)'), 'Claude Architecture Notes');
    await user.type(
      screen.getByLabelText('Transcript'),
      'You: Should we use SQLite yet?\nClaude: No, stay on IndexedDB v2 for v0.1.',
    );
    await user.click(screen.getByRole('button', { name: 'Preview transcript' }));

    expect(await screen.findByText('Claude')).toBeInTheDocument();
    expect(screen.getByText('2 messages')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm & save to project' }));

    expect(await screen.findByText(/Saved to .Paste Target./i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'View in project' }));
    expect(await screen.findByText('Claude Architecture Notes')).toBeInTheDocument();
  });

  it('curates decision candidates and open questions in the Decision ledger with explicit approval, supersession, and project isolation', async () => {
    const user = userEvent.setup();
    const dbName = uniqueDbName('ledger_ui');
    const { projectRepo, convRepo, markRepo, backupRepo } = makeRepos(dbName);

    const projectA = await projectRepo.createProject({ name: 'Ledger Alpha' });
    const projectB = await projectRepo.createProject({ name: 'Isolated Beta' });

    await convRepo.saveCapture({
      projectId: projectA.id,
      platform: 'chatgpt',
      title: 'Persistence Architecture',
      sourceUrl: 'https://chatgpt.com/c/ledger-1',
      capturedAt: '2026-12-03T12:00:00.000Z',
      messages: [
        { role: 'user', text: 'Should we keep IndexedDB or switch to SQLite?' },
        { role: 'assistant', text: 'Use IndexedDB v3 in v0.1.' },
        { role: 'assistant', text: 'Add JSON backup backward compatibility for v2 exports.' },
      ],
    });

    render(
      <App
        repository={projectRepo}
        conversationRepository={convRepo}
        markRepository={markRepo}
        backupRepository={backupRepo}
      />,
    );

    const alphaButton = await screen.findByRole('button', { name: /Ledger Alpha/i });
    await user.click(alphaButton);
    await user.click(screen.getByRole('button', { name: 'Advanced' }));

    await user.click(await screen.findByRole('button', { name: /Persistence Architecture/i }));
    await screen.findByText('Use IndexedDB v3 in v0.1.');

    // 1. Mark assistant message #2 as Decision candidate -> starts proposed (OD-05 Option a).
    const candidateButtons = screen.getAllByRole('button', { name: '+ Decision candidate' });
    await user.click(candidateButtons[1]!);
    await user.type(screen.getByLabelText('User note (optional)'), 'Initial v0.1 storage choice');
    await user.click(screen.getByRole('button', { name: 'Save as proposed' }));

    expect(
      await screen.findByText('Saved decision candidate as proposed in Decision ledger.'),
    ).toBeInTheDocument();

    // Verify ledger lists it as Proposed with Approve button.
    const approveBtn = await screen.findByRole('button', { name: 'Approve' });
    const ledgerRegion = screen.getByRole('region', { name: 'Decision ledger' });
    expect(ledgerRegion).toHaveTextContent('1 proposed');
    await user.click(approveBtn);
    expect(await screen.findByText('Approved decision with UTC timestamp.')).toBeInTheDocument();

    // 2. Mark user message #1 as Open question (no Approve button allowed).
    const questionButtons = screen.getAllByRole('button', { name: '+ Open question' });
    await user.click(questionButtons[0]!);
    await user.click(screen.getByRole('button', { name: 'Save open question' }));
    expect(await screen.findByText('Saved open question in Decision ledger.')).toBeInTheDocument();
    expect(await screen.findByRole('tab', { name: /Proposed \(1\)/i })).toBeInTheDocument();

    // 3. Mark assistant message #3 as another Decision candidate and supersede the first.
    const updatedCandidateButtons = screen.getAllByRole('button', { name: '+ Decision candidate' });
    await user.click(updatedCandidateButtons[2]!);
    await user.click(screen.getByRole('button', { name: 'Save as proposed' }));

    const nextApproveBtns = await screen.findAllByRole('button', { name: 'Approve' });
    expect(nextApproveBtns).toHaveLength(1);
    await user.click(nextApproveBtns[0]!);
    expect(await screen.findByRole('tab', { name: /Approved \(2\)/i })).toBeInTheDocument();

    // Filter to Approved -> supersede the original IndexedDB decision with the backup compatibility one.
    await user.click(screen.getByRole('tab', { name: /Approved \(2\)/i }));
    const supersedeButtons = await screen.findAllByRole('button', { name: 'Supersede' });
    await user.click(supersedeButtons[1]!);
    await user.click(screen.getByRole('button', { name: 'Confirm supersede' }));

    expect(
      await screen.findByText('Marked decision as superseded while preserving historical provenance.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /Superseded \(1\)/i }));
    expect(await screen.findByText(/Superseded by:/i)).toBeInTheDocument();

    // 4. Switching to Project B shows strict per-project isolation (0 marks).
    await user.click(screen.getByRole('button', { name: new RegExp(projectB.name) }));
    expect(
      await screen.findByText(/No decision candidates or open questions marked yet/i),
    ).toBeInTheDocument();
  });

  it('builds cross-platform continuity packages, handles composer-insert fallback, searches, and reviews agent proposals', async () => {
    const user = userEvent.setup();
    const dbName = uniqueDbName('continuity_ui');
    const { projectRepo, convRepo, markRepo, fileRepo, backupRepo } = makeRepos(dbName);

    const project = await projectRepo.createProject({
      name: 'Unified Continuity',
      brief: 'Connect ChatGPT, Gemini, Claude, and IDE agents.',
    });
    const gptCap = await convRepo.saveCapture({
      projectId: project.id,
      platform: 'chatgpt',
      title: 'ChatGPT Spec',
      capturedAt: '2026-12-03T10:00:00.000Z',
      messages: [{ role: 'assistant', text: 'Keep immutable messages chronologically.' }],
    });
    await convRepo.saveCapture({
      projectId: project.id,
      platform: 'gemini',
      title: 'Gemini UI Review',
      capturedAt: '2026-12-03T11:00:00.000Z',
      messages: [{ role: 'user', text: 'Use Neo-Brutalist contrast.' }],
    });

    const approvedMark = await markRepo.createMark({
      projectId: project.id,
      conversationId: gptCap.conversation.id,
      captureId: gptCap.capture.id,
      messageId: gptCap.newMessages[0]!.id,
      kind: 'decision_candidate',
      statement: 'Preserve full chronological history.',
    });
    await markRepo.approveMark(approvedMark.id);

    // Import a proposed-only decision from M7 agent companion -> must start as proposed!
    await markRepo.importAgentProposals?.([
      {
        id: 'agent-prop-1',
        projectId: project.id,
        kind: 'decision_candidate',
        statement: 'Add --read-only flag support in Antigravity MCP.',
        proposedBy: 'antigravity',
        sourceLabel: 'IDE workspace review',
      },
    ]);

    const mockInsertComposer = async () => ({
      ok: false as const,
      platform: 'gemini' as const,
      code: 'composer_missing' as const,
      reason: 'Gemini composer was not found on active tab.',
    });

    render(
      <App
        repository={projectRepo}
        conversationRepository={convRepo}
        markRepository={markRepo}
        fileRepository={fileRepo}
        backupRepository={backupRepo}
        onInsertComposer={mockInsertComposer}
      />,
    );

    expect(await screen.findByRole('heading', { name: 'Unified Continuity' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Advanced' }));

    // Agent proposal shows clearly in Decision ledger as proposed (never auto-approved).
    expect(await screen.findByText('Agent proposal (antigravity)')).toBeInTheDocument();
    expect(
      screen.getByText('Add --read-only flag support in Antigravity MCP.'),
    ).toBeInTheDocument();

    // Search/filter conversations works.
    await user.selectOptions(screen.getByLabelText('Filter conversations by platform'), 'gemini');
    expect(screen.getByText('Gemini UI Review')).toBeInTheDocument();
    expect(screen.queryByText('ChatGPT Spec')).not.toBeInTheDocument();

    // Expand Continuity Builder and verify full history + approved decision + copy fallback on insert failure.
    await user.click(screen.getByRole('button', { name: 'Build continuity package' }));
    const previewBox = await screen.findByLabelText('Package preview (editable before send/copy)');
    expect((previewBox as HTMLTextAreaElement).value).toContain(
      'Preserve full chronological history.',
    );
    expect((previewBox as HTMLTextAreaElement).value).toContain('Use Neo-Brutalist contrast.');
    expect((previewBox as HTMLTextAreaElement).value).not.toContain(
      'Add --read-only flag support in Antigravity MCP.',
    );

    await user.click(screen.getByRole('button', { name: 'Insert into active composer' }));
    expect(
      await screen.findByText(/Gemini composer was not found on active tab/i),
    ).toBeInTheDocument();

    // Live reactivity: approving the agent proposal updates Decision ledger badge AND open ContextPackagePanel immediately.
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Approved decision with UTC timestamp.')).toBeInTheDocument();
    await waitFor(() => {
      expect((previewBox as HTMLTextAreaElement).value).toContain(
        'Add --read-only flag support in Antigravity MCP.',
      );
    });
  });

  it('supports 1-click Quick Sync, Shared Project Files & Claude Artifacts across ChatGPT, Claude, and Gemini', async () => {
    const user = userEvent.setup();
    const dbName = uniqueDbName('quick_sync_files');
    const { projectRepo, convRepo, markRepo, fileRepo, backupRepo } = makeRepos(dbName);

    await projectRepo.createProject({
      name: 'IoT Plant Monitor',
      brief: 'ESP32 soil sensor project.',
    });

    let captureTurn = 0;
    const insertedPrompts: Array<{ text: string; target?: string }> = [];
    let failInsertOnce = true;

    render(
      <App
        repository={projectRepo}
        conversationRepository={convRepo}
        markRepository={markRepo}
        fileRepository={fileRepo}
        backupRepository={backupRepo}
        onDetectActivePlatform={async () => 'gemini'}
        onCaptureTab={async () => {
          captureTurn += 1;
          if (captureTurn === 1) {
            return {
              kind: 'extracted' as const,
              platform: 'chatgpt' as const,
              extractorVersion: 'm3-multi-1' as const,
              strategy: 'turn_shell' as const,
              title: 'IoT Brainstorm',
              sourceUrl: 'https://chatgpt.com/c/iot-1',
              externalId: 'iot-1',
              status: 'complete' as const,
              extractedAt: '2026-10-12T10:05:00.000Z',
              messages: [
                { order: 0, role: 'user' as const, text: 'Give me IoT project ideas.' },
                {
                  order: 1,
                  role: 'assistant' as const,
                  text: [
                    'Idea 2: ESP32 Smart Plant Monitor.',
                    'Use `config.h`:',
                    '```cpp',
                    '#define SOIL_PIN 34',
                    '#define SAMPLE_MS 5000',
                    '```',
                  ].join('\n'),
                },
              ],
            };
          }
          if (captureTurn === 2) {
            return {
              kind: 'extracted' as const,
              platform: 'claude' as const,
              extractorVersion: 'm5-claude-1' as const,
              strategy: 'testid_turns' as const,
              title: 'Claude Wiring Doc',
              sourceUrl: 'https://claude.ai/chat/iot-claude-1',
              externalId: 'iot-claude-1',
              status: 'complete' as const,
              extractedAt: '2026-10-12T10:08:00.000Z',
              messages: [{ order: 0, role: 'assistant' as const, text: 'Generated your wiring guide.' }],
              artifacts: [{ name: 'wiring-guide.md', content: '# Wiring\nConnect VCC to 3V3.' }],
            };
          }
          return {
            kind: 'extracted' as const,
            platform: 'gemini' as const,
            extractorVersion: 'm5-gemini-1' as const,
            strategy: 'turn_components' as const,
            title: 'IoT BOM Check',
            sourceUrl: 'https://gemini.google.com/app/iot-2',
            externalId: 'iot-2',
            status: 'partial' as const,
            partialReason: 'Earlier turns scrolled out.',
            extractedAt: '2026-10-12T10:10:00.000Z',
            messages: [
              {
                order: 0,
                role: 'assistant' as const,
                text: 'Use capacitive soil sensor v2.0 + 18650 battery.',
              },
            ],
          };
        }}
        onInsertComposer={async (text, target) => {
          if (failInsertOnce) {
            failInsertOnce = false;
            return {
              ok: false as const,
              platform: 'gemini' as const,
              code: 'composer_missing' as const,
              reason: 'Gemini composer was not found on active tab.',
            };
          }
          insertedPrompts.push({ text, target });
          return {
            ok: true as const,
            platform: 'gemini' as const,
            insertedChars: text.length,
            selectorUsed: 'div.ql-editor[contenteditable="true"]',
          };
        }}
      />,
    );

    // Quick Sync bar + Simple Mode tabs appear immediately when project is selected.
    expect(await screen.findByRole('region', { name: 'Quick Sync' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Timeline' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^Files \(0\)/i })).toBeInTheDocument();

    // 1. Complete ChatGPT chat saves in 1 CLICK (no second confirm step) and extracts config.h.
    await user.click(screen.getByRole('button', { name: 'Save chat' }));
    expect(await screen.findByText('IoT Brainstorm')).toBeInTheDocument();
    expect(await screen.findByText(/\+ 1 file\(s\) saved to Files tab/i)).toBeInTheDocument();
    expect(await screen.findByRole('tab', { name: 'Files (1)' })).toBeInTheDocument();

    // 2. Load context into Gemini -> copies fallback on failure, then injects ChatGPT history + config.h cleanly.
    await user.click(screen.getByRole('button', { name: 'Load context' }));
    expect(
      await screen.findByText(/Gemini composer was not found on active tab/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy context instead' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Load context' }));
    expect(await screen.findByText(/Loaded 2 message\(s\), 1 file\(s\)/i)).toBeInTheDocument();
    expect(insertedPrompts).toHaveLength(1);
    expect(insertedPrompts[0].text).toContain('Continue helping me with "IoT Plant Monitor"');
    expect(insertedPrompts[0].text).toContain('Target destination: Gemini composer');
    expect(insertedPrompts[0].text).toContain('## Shared Project Files');
    expect(insertedPrompts[0].text).toContain('config.h');
    expect(insertedPrompts[0].text).toContain('#define SOIL_PIN 34');
    expect(insertedPrompts[0].text).toContain('--- MY NEXT QUESTION / TASK ---');

    // 3. Claude session with open Artifact saves both chat + wiring-guide.md in 1 click.
    await user.click(screen.getByRole('button', { name: 'Save chat' }));
    expect(await screen.findByText('Claude Wiring Doc')).toBeInTheDocument();

    // Files tab lets user verify both saved files with live Files (2) badge.
    await user.click(await screen.findByRole('tab', { name: 'Files (2)' }));
    expect(await screen.findByText('config.h')).toBeInTheDocument();
    expect(screen.getByText('wiring-guide.md')).toBeInTheDocument();
    expect(screen.getAllByText('Saved ✓').length).toBeGreaterThanOrEqual(2);

    // 4. Partial capture on Gemini still asks explicit confirmation before saving.
    await user.click(screen.getByRole('button', { name: 'Save chat' }));
    const confirmPartialBtn = await screen.findByRole('button', { name: 'Confirm save (partial)' });
    await user.click(confirmPartialBtn);
    await user.click(screen.getByRole('tab', { name: 'Timeline' }));
    expect(await screen.findByText('IoT BOM Check')).toBeInTheDocument();

    // 5. Uncheck "Include" on IoT BOM Check -> excluded cleanly from Load context.
    await user.click(screen.getByRole('checkbox', { name: 'Include IoT BOM Check in context' }));
    expect(await screen.findByText(/excluded from Load context/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Load context' }));
    await waitFor(() => expect(insertedPrompts).toHaveLength(2));
    expect(insertedPrompts[1]?.text).not.toContain('Use capacitive soil sensor v2.0');
    expect(insertedPrompts[1]?.text).toContain('IoT Brainstorm');

    // 6. Single conversation viewer exposes Export .md and Export .json buttons.
    await user.click(screen.getByRole('button', { name: /IoT Brainstorm/i }));
    expect(await screen.findByRole('button', { name: 'Export .md' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export .json' })).toBeInTheDocument();

    // 7. Global Search across all projects finds files & chats cleanly.
    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    await user.click(screen.getByRole('button', { name: 'Search all' }));
    await user.type(screen.getByLabelText('Search keyword'), 'wiring-guide.md');
    expect(await screen.findByText('wiring-guide.md')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open project' })).toBeInTheDocument();
  });
});
