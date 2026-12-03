/* global fetch */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createHardenedBridgeServer } from './bridgeServer.mjs';
import { createMcpHandler } from './mcpServer.mjs';
import { CompanionAccessError, SqliteCompanionStore } from './store.mjs';

function makeSampleBackup() {
  return {
    app: 'devbridge',
    backupSchemaVersion: 1,
    exportedAt: '2026-12-03T12:00:00.000Z',
    dbVersion: 3,
    data: {
      projects: [
        {
          id: 'proj-alpha',
          name: 'Alpha Bridge',
          brief: 'Cross-platform bridge core',
          goals: ['Chronological history', 'Human approval'],
          constraints: ['No auto-send'],
          relevantFiles: ['src/domain/contextPackage.ts'],
          progressSummary: 'M5–M7 active',
          createdAt: '2026-12-03T09:00:00.000Z',
          updatedAt: '2026-12-03T12:00:00.000Z',
          schemaVersion: 1,
        },
        {
          id: 'proj-beta',
          name: 'Isolated Beta',
          brief: 'Private workspace',
          createdAt: '2026-12-03T09:00:00.000Z',
          updatedAt: '2026-12-03T09:00:00.000Z',
          schemaVersion: 1,
        },
      ],
      conversations: [
        {
          id: 'conv-gpt',
          projectId: 'proj-alpha',
          platform: 'chatgpt',
          title: 'ChatGPT Spec',
          sourceUrl: 'https://chatgpt.com/c/alpha-1',
          createdAt: '2026-12-03T10:00:00.000Z',
          updatedAt: '2026-12-03T10:05:00.000Z',
          latestCaptureId: 'cap-1',
          messageCount: 2,
          contentFingerprint: 'fp-1',
          schemaVersion: 1,
        },
        {
          id: 'conv-gem',
          projectId: 'proj-alpha',
          platform: 'gemini',
          title: 'Gemini Followup',
          sourceUrl: 'https://gemini.google.com/app/alpha-2',
          createdAt: '2026-12-03T11:00:00.000Z',
          updatedAt: '2026-12-03T11:05:00.000Z',
          latestCaptureId: 'cap-2',
          messageCount: 1,
          contentFingerprint: 'fp-2',
          schemaVersion: 1,
        },
        {
          id: 'conv-beta',
          projectId: 'proj-beta',
          platform: 'claude',
          title: 'Beta Secret',
          createdAt: '2026-12-03T11:30:00.000Z',
          updatedAt: '2026-12-03T11:30:00.000Z',
          latestCaptureId: 'cap-3',
          messageCount: 1,
          contentFingerprint: 'fp-3',
          schemaVersion: 1,
        },
      ],
      captures: [],
      messages: [
        {
          id: 'msg-1',
          projectId: 'proj-alpha',
          conversationId: 'conv-gpt',
          platform: 'chatgpt',
          order: 0,
          role: 'user',
          text: 'Design continuity protocol.',
          contentHash: 'hash1',
          capturedAt: '2026-12-03T10:00:00.000Z',
        },
        {
          id: 'msg-2',
          projectId: 'proj-alpha',
          conversationId: 'conv-gpt',
          platform: 'chatgpt',
          order: 1,
          role: 'assistant',
          text: 'Store immutable turns chronologically.',
          contentHash: 'hash2',
          capturedAt: '2026-12-03T10:01:00.000Z',
        },
        {
          id: 'msg-3',
          projectId: 'proj-alpha',
          conversationId: 'conv-gem',
          platform: 'gemini',
          order: 0,
          role: 'assistant',
          text: 'Also validate MCP origin headers.',
          contentHash: 'hash3',
          capturedAt: '2026-12-03T11:00:00.000Z',
        },
        {
          id: 'msg-beta',
          projectId: 'proj-beta',
          conversationId: 'conv-beta',
          platform: 'claude',
          order: 0,
          role: 'user',
          text: 'Secret Beta message.',
          contentHash: 'hashb',
          capturedAt: '2026-12-03T11:30:00.000Z',
        },
      ],
      marks: [
        {
          id: 'mark-approved',
          projectId: 'proj-alpha',
          conversationId: 'conv-gpt',
          captureId: 'cap-1',
          messageId: 'msg-2',
          kind: 'decision_candidate',
          status: 'approved',
          origin: 'capture',
          platform: 'chatgpt',
          sourceUrl: 'https://chatgpt.com/c/alpha-1',
          capturedAt: '2026-12-03T10:01:00.000Z',
          textSnapshot: 'Store immutable turns chronologically.',
          contentHash: 'hash2',
          statement: 'Preserve full chronological turns in IndexedDB.',
          userNote: 'Approved for M4/M5',
          approvedAt: '2026-12-03T10:10:00.000Z',
          createdAt: '2026-12-03T10:05:00.000Z',
          updatedAt: '2026-12-03T10:10:00.000Z',
        },
        {
          id: 'mark-proposed-browser',
          projectId: 'proj-alpha',
          conversationId: 'conv-gem',
          captureId: 'cap-2',
          messageId: 'msg-3',
          kind: 'decision_candidate',
          status: 'proposed',
          origin: 'capture',
          platform: 'gemini',
          capturedAt: '2026-12-03T11:00:00.000Z',
          textSnapshot: 'Also validate MCP origin headers.',
          contentHash: 'hash3',
          statement: 'MUST_NOT_LEAK_AS_APPROVED',
          userNote: '',
          createdAt: '2026-12-03T11:01:00.000Z',
          updatedAt: '2026-12-03T11:01:00.000Z',
        },
        {
          id: 'mark-oq',
          projectId: 'proj-alpha',
          conversationId: 'conv-gpt',
          captureId: 'cap-1',
          messageId: 'msg-1',
          kind: 'open_question',
          status: 'proposed',
          origin: 'capture',
          platform: 'chatgpt',
          capturedAt: '2026-12-03T10:00:00.000Z',
          textSnapshot: 'Design continuity protocol.',
          contentHash: 'hash1',
          statement: 'Verify Antigravity rules size threshold?',
          userNote: '',
          createdAt: '2026-12-03T10:02:00.000Z',
          updatedAt: '2026-12-03T10:02:00.000Z',
        },
      ],
    },
  };
}

describe('M7 Local Companion Store, MCP Server & Hardened Bridge', () => {
  const tempDirs = [];
  const closables = [];

  afterEach(async () => {
    for (const item of closables) {
      if (typeof item.close === 'function') {
        await new Promise((resolve) => {
          if (item.close.length === 1) {
            item.close(() => resolve());
          } else {
            item.close();
            resolve();
          }
        });
      }
    }
    closables.length = 0;
    for (const dir of tempDirs) {
      rmSync(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  it('persists SQLite WAL data, enforces strict per-project isolation, and preserves full chronological history', () => {
    const dir = mkdtempSync(join(tmpdir(), 'devbridge-companion-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'companion.sqlite');

    const store = new SqliteCompanionStore(dbPath);
    closables.push(store);
    const synced = store.syncFromBackup(makeSampleBackup());
    expect(synced.projects).toBe(2);
    expect(synced.messages).toBe(4);

    // Project scope isolation
    const scopedProjects = store.listProjects('proj-alpha');
    expect(scopedProjects.map((p) => p.id)).toEqual(['proj-alpha']);

    expect(() => store.getProjectContext('proj-beta', 'proj-alpha')).toThrow(CompanionAccessError);
    expect(() => store.getProvenance('proj-alpha', 'mark-oq', 'proj-beta')).toThrow(CompanionAccessError);

    // Approved-only decisions in context; proposed excluded from approvedDecisions
    const ctx = store.getProjectContext('proj-alpha', 'proj-alpha');
    expect(ctx.approvedDecisions).toHaveLength(1);
    expect(ctx.approvedDecisions[0]?.statement).toBe('Preserve full chronological turns in IndexedDB.');
    expect(JSON.stringify(ctx.approvedDecisions)).not.toContain('MUST_NOT_LEAK_AS_APPROVED');
    expect(ctx.openQuestions).toHaveLength(1);

    // Chronological cross-platform history preserved
    const history = store.getConversationHistory('proj-alpha', {}, 'proj-alpha');
    expect(history.totalMessages).toBe(3);
    expect(history.messages.map((m) => `${m.platform}:${m.role}`)).toEqual([
      'chatgpt:user',
      'chatgpt:assistant',
      'gemini:assistant',
    ]);

    const prov = store.getProvenance('proj-alpha', 'mark-approved', 'proj-alpha');
    expect(prov.untrustedSourceExcerpt).toContain('<devbridge-untrusted>');
    expect(prov.untrustedSourceExcerpt).toContain('Store immutable turns chronologically.');
  });

  it('enforces MCP read-only mode vs proposed-only writes and never auto-approves or deletes', () => {
    const store = new SqliteCompanionStore(':memory:');
    closables.push(store);
    store.syncFromBackup(makeSampleBackup());

    // Read-only handler omits devbridge_propose_decision and refuses write calls
    const roHandler = createMcpHandler(store, { scopedProjectId: 'proj-alpha', readOnly: true });
    const roTools = roHandler({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const roNames = roTools.result.tools.map((t) => t.name);
    expect(roNames).toContain('devbridge_get_project_context');
    expect(roNames).toContain('devbridge_get_conversation_history');
    expect(roNames).not.toContain('devbridge_propose_decision');

    const deniedWrite = roHandler({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'devbridge_propose_decision',
        arguments: {
          projectId: 'proj-alpha',
          statement: 'Should be blocked',
          proposedBy: 'codex',
        },
      },
    });
    expect(deniedWrite.result.isError).toBe(true);

    // Proposal-enabled handler allows proposed-only submissions in isolated project
    const rwHandler = createMcpHandler(store, { scopedProjectId: 'proj-alpha', readOnly: false });
    const init = rwHandler({ jsonrpc: '2.0', id: 3, method: 'initialize' });
    expect(init.result.serverInfo.name).toBe('devbridge-mcp');

    const crossProjectCall = rwHandler({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'devbridge_get_project_context',
        arguments: { projectId: 'proj-beta' },
      },
    });
    expect(crossProjectCall.result.isError).toBe(true);

    const proposedRes = rwHandler({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'devbridge_propose_decision',
        arguments: {
          projectId: 'proj-alpha',
          kind: 'decision_candidate',
          statement: 'Use stdio MCP framing for Antigravity and Codex.',
          proposedBy: 'antigravity',
          sourceLabel: 'IDE architecture pass',
        },
      },
    });
    expect(proposedRes.result.isError).toBeUndefined();
    const proposalPayload = JSON.parse(proposedRes.result.content[0].text);
    expect(proposalPayload.status).toBe('proposed');
    expect(proposalPayload.origin).toBe('agent_proposal');

    // Syncing extension snapshot preserves unimported local agent proposal!
    store.syncFromBackup(makeSampleBackup());
    expect(store.listAgentProposals('proj-alpha')).toHaveLength(1);
    expect(store.getProjectContext('proj-alpha').approvedDecisions).toHaveLength(1);
  });

  it('hardens localhost HTTP bridge with Origin validation (403), bearer auth (401), and proposal sync', async () => {
    const store = new SqliteCompanionStore(':memory:');
    closables.push(store);
    const token = 'test-devbridge-pairing-token-123456';
    const server = createHardenedBridgeServer(store, { token });
    closables.push(server);

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // Untrusted web origin is blocked with 403 (DNS rebinding protection).
    const evilRes = await fetch(`${baseUrl}/health`, {
      headers: {
        Origin: 'https://evil.example',
        Authorization: `Bearer ${token}`,
      },
    });
    expect(evilRes.status).toBe(403);

    // Missing/wrong bearer token gets 401.
    const unauthRes = await fetch(`${baseUrl}/health`, {
      headers: {
        Origin: 'chrome-extension://abcdefghijklmnop',
        Authorization: 'Bearer wrong-token',
      },
    });
    expect(unauthRes.status).toBe(401);

    // Valid extension origin + token syncs data and returns agent proposals.
    const syncRes = await fetch(`${baseUrl}/sync`, {
      method: 'POST',
      headers: {
        Origin: 'chrome-extension://abcdefghijklmnop',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(makeSampleBackup()),
    });
    expect(syncRes.status).toBe(200);
    const syncBody = await syncRes.json();
    expect(syncBody.synced.projects).toBe(2);

    store.proposeDecision('proj-alpha', {
      kind: 'decision_candidate',
      statement: 'Add companion unit tests to CI.',
      proposedBy: 'claude-code',
    });

    const propsRes = await fetch(`${baseUrl}/proposals?projectId=proj-alpha`, {
      headers: {
        Origin: 'chrome-extension://abcdefghijklmnop',
        Authorization: `Bearer ${token}`,
      },
    });
    expect(propsRes.status).toBe(200);
    const propsBody = await propsRes.json();
    expect(propsBody.proposals).toHaveLength(1);
    expect(propsBody.proposals[0].proposedBy).toBe('claude-code');
  });

  it('executes companion CLI sync, print-config, and live stdio JSON-RPC framing cleanly with zero stdout leaks', () => {
    const dir = mkdtempSync(join(tmpdir(), 'devbridge-cli-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'cli.sqlite');
    const backupPath = join(dir, 'backup.json');
    const cliPath = resolve('companion', 'cli.mjs');

    writeFileSync(backupPath, JSON.stringify(makeSampleBackup()), 'utf8');

    const syncRun = spawnSync('node', ['--no-warnings', cliPath, 'sync', backupPath, '--db', dbPath], {
      encoding: 'utf8',
    });
    expect(syncRun.status).toBe(0);
    expect(syncRun.stdout).toContain('Synced DevBridge snapshot');

    const cfgRun = spawnSync(
      'node',
      ['--no-warnings', cliPath, 'print-config', '--client', 'codex', '--project', 'proj-alpha', '--read-only'],
      { encoding: 'utf8' },
    );
    expect(cfgRun.status).toBe(0);
    expect(cfgRun.stdout).toContain('[mcp_servers.devbridge]');
    expect(cfgRun.stdout).toContain('--read-only');

    const rpcInput = [
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
      JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
      JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'devbridge_get_project_context', arguments: { projectId: 'proj-alpha' } },
      }),
      JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'devbridge_get_project_context', arguments: { projectId: 'proj-beta' } },
      }),
    ].join('\n') + '\n';

    const mcpRun = spawnSync(
      'node',
      ['--no-warnings', cliPath, 'mcp', '--db', dbPath, '--project', 'proj-alpha'],
      { input: rpcInput, encoding: 'utf8' },
    );
    expect(mcpRun.status).toBe(0);

    // Every stdout line MUST be valid JSON-RPC 2.0 (diagnostics strictly on stderr).
    const outLines = mcpRun.stdout
      .trim()
      .split(/\r?\n/)
      .filter((l) => l.length > 0);
    expect(outLines).toHaveLength(4);
    const parsedFrames = outLines.map((line) => JSON.parse(line));
    expect(parsedFrames[0]?.result?.serverInfo?.name).toBe('devbridge-mcp');
    expect(parsedFrames[2]?.result?.isError).toBeUndefined();
    expect(parsedFrames[3]?.result?.isError).toBe(true);
    expect(mcpRun.stderr).toContain('[devbridge-mcp] Ready on stdio');
  });
});
