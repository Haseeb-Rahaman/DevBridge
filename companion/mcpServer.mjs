/* global process, console */
import { createInterface } from 'node:readline';
import { CompanionAccessError, CompanionValidationError } from './store.mjs';

const PROTOCOL_VERSION = '2024-11-05';

function buildToolDefinitions(readOnly) {
  const readTools = [
    {
      name: 'devbridge_list_projects',
      description:
        'List DevBridge projects authorized for this workspace session (strictly isolated if --project is configured).',
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
    {
      name: 'devbridge_get_project_context',
      description:
        'Retrieve human-approved decisions, brief, goals, constraints, relevant files, progress, and open questions for a single project.',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string', description: 'Target DevBridge project ID.' },
        },
        required: ['projectId'],
        additionalProperties: false,
      },
    },
    {
      name: 'devbridge_get_conversation_history',
      description:
        'Retrieve complete chronological multi-platform conversation history for a project with speaker, platform, timestamp, and provenance.',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          conversationId: { type: 'string' },
          platform: { type: 'string', enum: ['chatgpt', 'claude', 'gemini', 'other'] },
          dateFrom: { type: 'string' },
          dateTo: { type: 'string' },
          limit: { type: 'integer', minimum: 1, maximum: 1000 },
          offset: { type: 'integer', minimum: 0 },
        },
        required: ['projectId'],
        additionalProperties: false,
      },
    },
    {
      name: 'devbridge_get_provenance',
      description:
        'Retrieve immutable captured source evidence (platform, URL, timestamp, SHA-256 hash, untrusted excerpt) for a mark in the project.',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          markId: { type: 'string' },
        },
        required: ['projectId', 'markId'],
        additionalProperties: false,
      },
    },
    {
      name: 'devbridge_list_open_questions',
      description: 'List unresolved open questions for a DevBridge project.',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
        },
        required: ['projectId'],
        additionalProperties: false,
      },
    },
  ];

  if (readOnly) {
    return readTools;
  }

  return [
    ...readTools,
    {
      name: 'devbridge_propose_decision',
      description:
        'Submit a new PROPOSED decision candidate or open question for human review in DevBridge. Cannot approve, overwrite, or delete decisions.',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          kind: { type: 'string', enum: ['decision_candidate', 'open_question'] },
          statement: { type: 'string' },
          userNote: { type: 'string' },
          proposedBy: { type: 'string', description: 'Calling agent/client name (e.g. antigravity, codex, claude-code).' },
          proposedSupersedesId: { type: 'string' },
          sourceLabel: { type: 'string' },
        },
        required: ['projectId', 'statement', 'proposedBy'],
        additionalProperties: false,
      },
    },
  ];
}

export function createMcpHandler(store, options = {}) {
  const scopedProjectId = options.scopedProjectId ?? null;
  const readOnly = Boolean(options.readOnly);
  const tools = buildToolDefinitions(readOnly);

  function resolveTargetProjectId(args) {
    if (args && typeof args.projectId === 'string' && args.projectId.trim()) {
      return args.projectId.trim();
    }
    if (scopedProjectId) {
      return scopedProjectId;
    }
    throw new CompanionValidationError('projectId is required.');
  }

  function executeTool(name, args = {}) {
    switch (name) {
      case 'devbridge_list_projects':
        return store.listProjects(scopedProjectId);
      case 'devbridge_get_project_context':
        return store.getProjectContext(resolveTargetProjectId(args), scopedProjectId);
      case 'devbridge_get_conversation_history':
        return store.getConversationHistory(resolveTargetProjectId(args), args, scopedProjectId);
      case 'devbridge_get_provenance':
        return store.getProvenance(resolveTargetProjectId(args), args.markId, scopedProjectId);
      case 'devbridge_list_open_questions':
        return store.listOpenQuestions(resolveTargetProjectId(args), scopedProjectId);
      case 'devbridge_propose_decision':
        if (readOnly) {
          throw new CompanionAccessError(
            'MCP server is running in --read-only mode; write proposals are disabled.',
          );
        }
        return store.proposeDecision(resolveTargetProjectId(args), args, scopedProjectId);
      default:
        throw new CompanionValidationError(`Unknown or forbidden MCP tool: "${name}".`);
    }
  }

  return function handleJsonRpcMessage(request) {
    if (!request || request.jsonrpc !== '2.0' || typeof request.method !== 'string') {
      return {
        jsonrpc: '2.0',
        id: request?.id ?? null,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request.' },
      };
    }

    const { id, method, params } = request;
    if (id === undefined) {
      // Notification (e.g. notifications/initialized) — no response frame on stdout.
      return null;
    }

    try {
      if (method === 'initialize') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: { name: 'devbridge-mcp', version: '1.0.0' },
          },
        };
      }

      if (method === 'ping') {
        return { jsonrpc: '2.0', id, result: {} };
      }

      if (method === 'tools/list') {
        return { jsonrpc: '2.0', id, result: { tools } };
      }

      if (method === 'tools/call') {
        const toolName = params?.name;
        const toolArgs = params?.arguments ?? {};
        try {
          const data = executeTool(toolName, toolArgs);
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
            },
          };
        } catch (toolError) {
          return {
            jsonrpc: '2.0',
            id,
            result: {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: toolError instanceof Error ? toolError.message : 'MCP tool execution failed.',
                },
              ],
            },
          };
        }
      }

      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : 'Internal MCP server error.',
        },
      };
    }
  };
}

export function startStdioMcpServer(store, options = {}) {
  const handle = createMcpHandler(store, options);
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Invalid JSON received on stdin.' },
        })}\n`,
      );
      return;
    }

    const response = handle(parsed);
    if (response !== null) {
      process.stdout.write(`${JSON.stringify(response)}\n`);
    }
  });

  rl.on('close', () => {
    store.close();
  });

  console.error(
    `[devbridge-mcp] Ready on stdio (readOnly=${Boolean(options.readOnly)}, projectScope=${options.scopedProjectId ?? 'none'})`,
  );
  return rl;
}
