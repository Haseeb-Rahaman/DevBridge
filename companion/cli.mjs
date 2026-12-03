/* global process, console */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHardenedBridgeServer } from './bridgeServer.mjs';
import { startStdioMcpServer } from './mcpServer.mjs';
import { SqliteCompanionStore } from './store.mjs';

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--read-only') {
      args.readOnly = true;
    } else if (token.startsWith('--') && i + 1 < argv.length) {
      args[token.slice(2)] = argv[i + 1];
      i += 1;
    } else {
      args._.push(token);
    }
  }
  return args;
}

function defaultDbPath() {
  return join(homedir(), '.devbridge', 'devbridge-companion.sqlite');
}

function buildClientConfig(client, dbPath, projectId, readOnly) {
  const mcpArgs = [resolve('companion', 'cli.mjs'), 'mcp', '--db', dbPath];
  if (projectId) mcpArgs.push('--project', projectId);
  if (readOnly) mcpArgs.push('--read-only');

  if (client === 'codex') {
    const escaped = mcpArgs.map((a) => JSON.stringify(a)).join(', ');
    return [
      '# Add to ~/.codex/config.toml or trusted workspace .codex/config.toml',
      '[mcp_servers.devbridge]',
      'command = "node"',
      `args = [${escaped}]`,
    ].join('\n');
  }

  const targetHint =
    client === 'antigravity'
      ? '// Add to ~/.gemini/config/mcp_config.json or <workspace>/.agents/mcp_config.json'
      : '// Add to workspace .mcp.json or ~/.claude.json';

  return `${targetHint}\n${JSON.stringify(
    {
      mcpServers: {
        devbridge: {
          command: 'node',
          args: mcpArgs,
        },
      },
    },
    null,
    2,
  )}`;
}

const args = parseArgs(process.argv.slice(2));
const command = args._[0] ?? 'help';
const dbPath = args.db ? resolve(args.db) : defaultDbPath();

if (command === 'sync') {
  const backupFile = args._[1];
  if (!backupFile) {
    console.error('Usage: node companion/cli.mjs sync <devbridge-backup.json> [--db <path>]');
    process.exit(1);
  }
  const raw = readFileSync(resolve(backupFile), 'utf8');
  const store = new SqliteCompanionStore(dbPath);
  const result = store.syncFromBackup(JSON.parse(raw));
  store.close();
  console.log(`Synced DevBridge snapshot to ${dbPath}:`, result);
} else if (command === 'mcp') {
  const store = new SqliteCompanionStore(dbPath);
  startStdioMcpServer(store, {
    scopedProjectId: args.project ?? null,
    readOnly: Boolean(args.readOnly),
  });
} else if (command === 'serve') {
  const port = Number(args.port ?? 41937);
  const token = args.token ?? randomBytes(24).toString('hex');
  const store = new SqliteCompanionStore(dbPath);
  const server = createHardenedBridgeServer(store, { token });
  server.listen(port, '127.0.0.1', () => {
    console.log(`DevBridge Local Companion Bridge listening at http://127.0.0.1:${port}`);
    console.log(`SQLite WAL database: ${dbPath}`);
    console.log(`Pairing bearer token: ${token}`);
  });
} else if (command === 'print-config') {
  const client = args.client ?? 'antigravity';
  console.log(buildClientConfig(client, dbPath, args.project ?? null, Boolean(args.readOnly)));
} else {
  console.log(
    [
      'DevBridge Local Companion CLI (optional; extension works 100% standalone with Markdown export)',
      '',
      'Commands:',
      '  node companion/cli.mjs sync <backup.json> [--db <path>]',
      '  node companion/cli.mjs serve [--port 41937] [--token <secret>] [--db <path>]',
      '  node companion/cli.mjs mcp [--project <id>] [--read-only] [--db <path>]',
      '  node companion/cli.mjs print-config --client <antigravity|claude-code|codex> [--project <id>] [--read-only]',
    ].join('\n'),
  );
}
