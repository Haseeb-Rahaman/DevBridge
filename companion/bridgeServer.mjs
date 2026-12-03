/* global Buffer, URL, console */
import { timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { CompanionAccessError, CompanionValidationError } from './store.mjs';

function constantTimeTokenMatch(provided, expected) {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function isAllowedOrigin(origin, allowedOriginPrefix) {
  if (!origin) return true; // Non-browser CLI / curl callers omit Origin header.
  if (allowedOriginPrefix) {
    return origin === allowedOriginPrefix;
  }
  return origin.startsWith('chrome-extension://') || origin.startsWith('moz-extension://');
}

function isAllowedHost(hostHeader) {
  if (!hostHeader) return false;
  const hostname = hostHeader.split(':')[0]?.toLowerCase();
  return hostname === '127.0.0.1' || hostname === 'localhost';
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, maxBytes = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new CompanionValidationError('Request payload exceeds maximum allowed size.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new CompanionValidationError('Request body must be valid JSON.'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * Starts a hardened loopback-only HTTP companion server (`127.0.0.1`) requiring:
 * 1. Host header limited to 127.0.0.1 / localhost (DNS rebinding protection)
 * 2. Strict Origin validation returning 403 Forbidden for untrusted web origins
 * 3. High-entropy pairing bearer token verified in constant time
 */
export function createHardenedBridgeServer(store, options) {
  if (!options?.token || options.token.length < 16) {
    throw new Error('Bridge server requires a pairing token of at least 16 characters.');
  }

  const server = createServer(async (req, res) => {
    const origin = req.headers.origin;
    const host = req.headers.host;

    if (!isAllowedHost(host) || !isAllowedOrigin(origin, options.allowedOrigin)) {
      sendJson(res, 403, { error: 'Forbidden origin or host header.' });
      return;
    }

    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Vary', 'Origin');
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const authHeader = req.headers.authorization ?? '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!bearer || !constantTimeTokenMatch(bearer, options.token)) {
      sendJson(res, 401, { error: 'Missing or invalid pairing bearer token.' });
      return;
    }

    try {
      const url = new URL(req.url ?? '/', `http://${host}`);

      if (req.method === 'GET' && url.pathname === '/health') {
        sendJson(res, 200, {
          ok: true,
          service: 'devbridge-bridge',
          storage: 'sqlite-wal',
          version: '1.0.0',
        });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/proposals') {
        const projectId = url.searchParams.get('projectId') || null;
        const proposals = store.listAgentProposals(projectId);
        sendJson(res, 200, { proposals });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/sync') {
        const body = await readJsonBody(req);
        const synced = store.syncFromBackup(body);
        const proposals = store.listAgentProposals();
        sendJson(res, 200, { synced, pendingProposals: proposals });
        return;
      }

      sendJson(res, 404, { error: 'Route not found.' });
    } catch (err) {
      if (err instanceof CompanionAccessError) {
        sendJson(res, 403, { error: err.message });
        return;
      }
      if (err instanceof CompanionValidationError) {
        sendJson(res, 400, { error: err.message });
        return;
      }
      console.error('[devbridge-bridge] error:', err);
      sendJson(res, 500, { error: 'Internal companion bridge error.' });
    }
  });

  return server;
}
