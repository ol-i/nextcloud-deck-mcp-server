import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import fs from 'fs';
import { z } from 'zod';
import { maskSecret, resolveBoardId, envelope } from './utils.js';
import { DeckApiClient } from './deck-api-client.js';

// Load .env from the script directory so the server works regardless of cwd
const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load environment variables from a few possible locations while preserving
// existing process.env values (they take precedence).
// Order of attempted loads (earlier are consulted first; dotenv only sets
// variables that are undefined in process.env):
// 1. File pointed to by MCP_ENV_FILE (process.env.MCP_ENV_FILE)
// 2. __dirname/../.env (server-local .env - preferred to avoid pulling in a
//    caller/workspace .env when launched from another workspace)
// 3. ${workspaceRoot}/.env (process.cwd() - fallback)
function loadEnvFiles() {
  const candidates = [] as string[];
  if (process.env.MCP_ENV_FILE) candidates.push(process.env.MCP_ENV_FILE);
  // fallback to the original location next to the script's parent (prefer this)
  candidates.push(path.join(__dirname, '..', '.env'));
  // workspace .env (last - avoid loading env from caller workspace by default)
  candidates.push(path.join(process.cwd(), '.env'));

  for (const p of candidates) {
    try {
      if (p && fs.existsSync(p)) {
        // dotenv.config will only set variables that are undefined in process.env
        dotenv.config({ path: p });
        console.error(`Loaded env from ${p}`);
        // continue loading others in case they provide additional vars
      }
    } catch (e) {
      // log to stderr; do not crash startup for missing/invalid files
      console.error(`Failed to load env file ${p}:`, e && ((e as Error).message || e));
    }
  }

  return candidates;
}

const LOADED_ENV_FILES = loadEnvFiles();

const BASE_URL = (process.env.NEXTCLOUD_BASE_URL || '').replace(/\/$/, '');
const TOKEN = process.env.NEXTCLOUD_APP_PASSWORD;
const USER = process.env.NEXTCLOUD_USER;
// Accept either NEXTCLOUD_PASSWORD (preferred) or NEXTCLOUD_PASS (legacy/typo)
const PASS = process.env.NEXTCLOUD_PASSWORD || process.env.NEXTCLOUD_PASS;
const API_BASE = `${BASE_URL}/index.php/apps/deck/api/v1.0`;
const DEFAULT_BOARD_ID = process.env.MCP_DECK_BOARD_ID || null;

// Small startup diagnostic (non-secret): report which env files were loaded
// and whether key variables are present. This prints to stderr only so it
// doesn't interfere with MCP stdio messaging on stdout.
console.error('mcp-deck diagnostic: env files checked:', LOADED_ENV_FILES && LOADED_ENV_FILES.length ? LOADED_ENV_FILES.join(', ') : '<none>');
console.error('mcp-deck diagnostic: NEXTCLOUD_BASE_URL set?', !!process.env.NEXTCLOUD_BASE_URL);
console.error('mcp-deck diagnostic: NEXTCLOUD_APP_PASSWORD', maskSecret(process.env.NEXTCLOUD_APP_PASSWORD));
console.error('mcp-deck diagnostic: NEXTCLOUD_USER', process.env.NEXTCLOUD_USER ? '<set>' : '<unset>');
console.error('mcp-deck diagnostic: NEXTCLOUD_PASSWORD', maskSecret(process.env.NEXTCLOUD_PASSWORD || process.env.NEXTCLOUD_PASS));
console.error('mcp-deck diagnostic: MCP_DECK_BOARD_ID', DEFAULT_BOARD_ID ? DEFAULT_BOARD_ID : '<unset>');

// Resolve and enforce board id rules:
// - If DEFAULT_BOARD_ID is set, all operations must target that board. If a
//   different boardId is provided the request will be rejected. If no
//   boardId is provided, DEFAULT_BOARD_ID is used.
// - If DEFAULT_BOARD_ID is not set, the provided boardId is returned (may be null).
function resolveBoardIdForServer(requested?: string | null) {
  return resolveBoardId(requested, DEFAULT_BOARD_ID || undefined);
}

if (!BASE_URL) {
  console.error('NEXTCLOUD_BASE_URL missing in .env');
  process.exit(1);
}
if (!TOKEN && (!USER || !PASS)) {
  console.error('Provide NEXTCLOUD_APP_PASSWORD or NEXTCLOUD_USER + NEXTCLOUD_PASSWORD (or NEXTCLOUD_PASS) in env/mcp.json');
  process.exit(1);
}

// Initialize the API client
const apiClient = new DeckApiClient(BASE_URL, {
  token: TOKEN,
  username: USER,
  password: PASS
});

const server = new McpServer({ name: 'mcp-deck', version: '0.1.0' });

// Helper to wrap handlers so they always return a structured envelope on success
// and a structured error envelope on failure. This prevents raw thrown errors
// from producing inconsistent client responses.
function wrapHandler(fn: (args: Record<string, unknown>) => Promise<unknown>) {
  return async (args: Record<string, unknown>, _extra: unknown): Promise<CallToolResult> => {
    try {
      const res = await fn(args);
      // If the handler returned an envelope-like object, pass it through.
      if (res && (res as { content?: unknown }).content) return res as CallToolResult;
      return envelope(res, true);
    } catch (err) {
      console.error('wrapped handler error:', err && ((err as Error).stack || err));
      const payload = { error: String((err as Error)?.message || err), code: (err as { code?: number }).code ? (err as { code?: number }).code : 500 };
      return envelope(payload, false);
    }
  };
}

// Tool: boards_list
server.registerTool('boards_list', { 
  title: 'List Nextcloud Deck Boards', 
  description: DEFAULT_BOARD_ID ? `Server locked to board ${DEFAULT_BOARD_ID} - returns configured board only` : 'Return boards available in Nextcloud Deck',
  inputSchema: {} as any
}, wrapHandler(async () => {
  if (DEFAULT_BOARD_ID) {
    try {
      const board = await apiClient.getBoard(DEFAULT_BOARD_ID);
      // return as array for client compatibility
      return Array.isArray(board) ? board : [board];
    } catch (e) {
      console.error('listBoards: failed to fetch configured board', e && ((e as Error).message || e));
      return [];
    }
  }
  const boards = await apiClient.getBoards();
  return boards;
}));

// Tool: stacks_list
server.registerTool('stacks_list', { 
  title: 'List stacks for a board', 
  description: 'Provide boardId to list stacks',
  inputSchema: {
    boardId: z.string().optional()
  } as any
}, wrapHandler(async ({ boardId }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId is required; set MCP_DECK_BOARD_ID or provide boardId argument');
  const stacks = await apiClient.getStacks(resolvedBoardId);
  return stacks;
}));

// Tool: board_create
server.registerTool('board_create', { 
  title: 'Create Nextcloud Deck board', 
  description: 'Create a board (title, optional color)',
  inputSchema: {
    title: z.string(),
    color: z.string().optional()
  } as any
}, wrapHandler(async ({ title, color }) => {
  const body = { title: String(title), color: color ? String(color).toLowerCase() : undefined };
  const board = await apiClient.createBoard(body);
  console.error(`createBoard handler: created id=${board.id}`);
  return board;
}));

// Tool: board_update
server.registerTool('board_update', { 
  title: 'Update a board', 
  description: 'Update board fields',
  inputSchema: {
    boardId: z.string().optional(),
    patch: z.record(z.unknown())
  } as any
}, wrapHandler(async ({ boardId, patch }) => {
  console.error(`updateBoard handler: board=${boardId} patch=${JSON.stringify(patch)}`);
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  let existing = null;
  try { existing = await apiClient.getBoard(resolvedBoardId); } catch (e) { console.error('updateBoard: GET /boards/{id} failed, will merge blindly', e && ((e as Error).message || e)); }
  const merged = existing ? { ...existing, ...(patch as Record<string, unknown>) } : { ...(patch as Record<string, unknown>) };
  const result = await apiClient.updateBoard(resolvedBoardId, merged);
  console.error(`updateBoard handler: success board=${resolvedBoardId}`);
  return result;
}));

// Tool: board_archive (soft archive)
server.registerTool('board_archive', { 
  title: 'Archive a board', 
  description: 'Archive (soft-delete) a board by setting archived=true',
  inputSchema: {
    boardId: z.string().optional()
  } as any
}, wrapHandler(async ({ boardId }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`archiveBoard handler: board=${resolvedBoardId}`);
  let existing = null;
  try { existing = await apiClient.getBoard(resolvedBoardId); } catch (e) { console.error('archiveBoard: GET failed', e && ((e as Error).message || e)); }
  const result = await apiClient.archiveBoard(resolvedBoardId, existing || undefined);
  console.error(`archiveBoard handler: success board=${resolvedBoardId}`);
  return result;
}));

// Tool: stack_create (list)
server.registerTool('stack_create', { 
  title: 'Create a stack (list) on a board', 
  description: 'Create a stack on a board (title, optional order)',
  inputSchema: {
    boardId: z.string().optional(),
    title: z.string(),
    order: z.number().optional()
  } as any
}, wrapHandler(async ({ boardId, title, order }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`createStack handler: board=${resolvedBoardId} title=${title} order=${order}`);
  const body = { title: String(title), order: typeof order !== 'undefined' ? Number(order) : undefined };
  const stack = await apiClient.createStack(resolvedBoardId, body);
  console.error(`createStack handler: created id=${stack.id}`);
  return stack;
}));

// Tool: stack_update
server.registerTool('stack_update', { 
  title: 'Update a stack', 
  description: 'Update stack fields',
  inputSchema: {
    boardId: z.string().optional(),
    stackId: z.string(),
    patch: z.record(z.unknown())
  } as any
}, wrapHandler(async ({ boardId, stackId, patch }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`updateStack handler: board=${resolvedBoardId} stack=${stackId} patch=${JSON.stringify(patch)}`);
  let existing = null;
  try { existing = await apiClient.getStack(resolvedBoardId, String(stackId)); } catch (e) { console.error('updateStack: GET failed', e && ((e as Error).message || e)); }
  const merged = existing ? { ...existing, ...(patch as Record<string, unknown>) } : { ...(patch as Record<string, unknown>) };
  const result = await apiClient.updateStack(resolvedBoardId, String(stackId), merged);
  console.error(`updateStack handler: success stack=${stackId}`);
  return result;
}));

// Tool: stack_archive
server.registerTool('stack_archive', { 
  title: 'Archive a stack', 
  description: 'Archive (soft-delete) a stack/list by setting archived=true',
  inputSchema: {
    boardId: z.string().optional(),
    stackId: z.string()
  } as any
}, wrapHandler(async ({ boardId, stackId }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`archiveStack handler: board=${resolvedBoardId} stack=${stackId}`);
  let existing = null;
  try { existing = await apiClient.getStack(resolvedBoardId, String(stackId)); } catch (e) { console.error('archiveStack: GET failed', e && ((e as Error).message || e)); }
  const result = await apiClient.archiveStack(resolvedBoardId, String(stackId), existing || undefined);
  console.error(`archiveStack handler: success stack=${stackId}`);
  return result;
}));

// Tool: cards_list (collect cards across all stacks on a board)
server.registerTool('cards_list', { 
  title: 'List all cards on a board', 
  description: 'Return all cards from all stacks on a board (optionally include archived if API exposes them)',
  inputSchema: {
    boardId: z.string().optional(),
    includeArchived: z.boolean().optional()
  } as any
}, wrapHandler(async ({ boardId, includeArchived=false }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`listAllCards handler: board=${resolvedBoardId} includeArchived=${includeArchived}`);
  const cards = await apiClient.getAllCards(resolvedBoardId, includeArchived as boolean);
  return cards;
}));

// Tool: cards_search (title/description substring match)
server.registerTool('cards_search', { 
  title: 'Search cards by query', 
  description: 'Search cards on a board by title/description substring (case-insensitive)',
  inputSchema: {
    boardId: z.string().optional(),
    query: z.string()
  } as any
}, wrapHandler(async ({ boardId, query }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`searchCards handler: board=${resolvedBoardId} query=${query}`);
  const matches = await apiClient.searchCards(resolvedBoardId, String(query));
  return matches;
}));

// Tool: label_create
server.registerTool('label_create', { 
  title: 'Create a label on a board', 
  description: 'Create a board label (title, color)',
  inputSchema: {
    boardId: z.string().optional(),
    title: z.string(),
    color: z.string().optional()
  } as any
}, wrapHandler(async ({ boardId, title, color }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`createLabel handler: board=${resolvedBoardId} title=${title} color=${color}`);
  const body = { title: String(title), color: color ? String(color) : undefined };
  const label = await apiClient.createLabel(resolvedBoardId, body);
  return label;
}));

// Tool: label_update
server.registerTool('label_update', { 
  title: 'Update a label', 
  description: 'Update label fields',
  inputSchema: {
    boardId: z.string().optional(),
    labelId: z.string(),
    patch: z.record(z.unknown())
  } as any
}, wrapHandler(async ({ boardId, labelId, patch }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`updateLabel handler: board=${resolvedBoardId} label=${labelId} patch=${JSON.stringify(patch)}`);
  let existing = null;
  try { existing = await apiClient.getLabel(resolvedBoardId, String(labelId)); } catch (e) { console.error('updateLabel: GET failed', e && ((e as Error).message || e)); }
  const merged = existing ? { ...existing, ...(patch as Record<string, unknown>) } : { ...(patch as Record<string, unknown>) };
  const result = await apiClient.updateLabel(resolvedBoardId, String(labelId), merged);
  return result;
}));

// Tool: label_archive
server.registerTool('label_archive', { 
  title: 'Archive a label', 
  description: 'Archive (soft-delete) a label',
  inputSchema: {
    boardId: z.string().optional(),
    labelId: z.string()
  } as any
}, wrapHandler(async ({ boardId, labelId }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`archiveLabel handler: board=${resolvedBoardId} label=${labelId}`);
  let existing = null;
  try { existing = await apiClient.getLabel(resolvedBoardId, String(labelId)); } catch (e) { console.error('archiveLabel: GET failed', e && ((e as Error).message || e)); }
  const result = await apiClient.archiveLabel(resolvedBoardId, String(labelId), existing || undefined);
  return result;
}));

// NOTE: hard-delete tools (deleteBoard/deleteStack/deleteCard) intentionally removed for safety.

// Tool: restore (unarchive) helpers
server.registerTool('board_restore', { 
  title: 'Restore board', 
  description: 'Unarchive a board (set archived=false)',
  inputSchema: {
    boardId: z.string().optional()
  } as any
}, wrapHandler(async ({ boardId }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`restoreBoard handler: board=${resolvedBoardId}`);
  let existing = null;
  try { existing = await apiClient.getBoard(resolvedBoardId); } catch (e) { console.error('restoreBoard GET failed', e && ((e as Error).message || e)); }
  const res = await apiClient.restoreBoard(resolvedBoardId, existing || undefined);
  return res;
}));

server.registerTool('stack_restore', { 
  title: 'Restore stack', 
  description: 'Unarchive a stack',
  inputSchema: {
    boardId: z.string().optional(),
    stackId: z.string()
  } as any
}, wrapHandler(async ({ boardId, stackId }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`restoreStack handler: board=${resolvedBoardId} stack=${stackId}`);
  let existing = null;
  try { existing = await apiClient.getStack(resolvedBoardId, String(stackId)); } catch (e) { console.error('restoreStack GET failed', e && ((e as Error).message || e)); }
  const res = await apiClient.restoreStack(resolvedBoardId, String(stackId), existing || undefined);
  return res;
}));

server.registerTool('label_restore', { 
  title: 'Restore label', 
  description: 'Unarchive a label',
  inputSchema: {
    boardId: z.string().optional(),
    labelId: z.string()
  } as any
}, wrapHandler(async ({ boardId, labelId }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`restoreLabel handler: board=${resolvedBoardId} label=${labelId}`);
  let existing = null;
  try { existing = await apiClient.getLabel(resolvedBoardId, String(labelId)); } catch (e) { console.error('restoreLabel GET failed', e && ((e as Error).message || e)); }
  const res = await apiClient.restoreLabel(resolvedBoardId, String(labelId), existing || undefined);
  return res;
}));

server.registerTool('card_restore', { 
  title: 'Restore card', 
  description: 'Unarchive a card',
  inputSchema: {
    boardId: z.string().optional(),
    stackId: z.string(),
    cardId: z.string()
  } as any
}, wrapHandler(async ({ boardId, stackId, cardId }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`restoreCard handler: board=${resolvedBoardId} stack=${stackId} card=${cardId}`);
  // Archived cards are not listed by the regular stack endpoints, so scan
  // every stack with the stack-scoped card GET to locate the card.
  let existing = await apiClient.findCard(resolvedBoardId, String(stackId), String(cardId));
  if (!existing) {
    existing = await apiClient.findCardAnywhere(resolvedBoardId, String(cardId));
  }
  if (!existing) {
    const err = new Error(`Card ${cardId} not found on board ${resolvedBoardId} (could not locate card data to restore). Locate the card id via listAllCards.`) as Error & { code?: number };
    err.code = 404;
    throw err;
  }
  // Use the dedicated unarchive endpoint (no full card payload required).
  const res = await apiClient.unarchiveCard(resolvedBoardId, String(stackId), String(cardId));
  return res;
}));

// Tool: reorderStacks (accepts array of {stackId, order})
server.registerTool('stacks_reorder', { 
  title: 'Reorder stacks', 
  description: 'Set order for multiple stacks on a board',
  inputSchema: {
    boardId: z.string().optional(),
    orders: z.array(z.object({ stackId: z.string(), order: z.number() }))
  } as any
}, wrapHandler(async ({ boardId, orders }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`reorderStacks handler: board=${resolvedBoardId} entries=${(orders as unknown[]).length}`);
  const results: unknown[] = [];
  for (const it of orders as { stackId: string; order: number }[]) {
    try {
      const res = await apiClient.updateStack(resolvedBoardId, it.stackId, { order: Number(it.order) });
      results.push(res);
    } catch (e) {
      console.error('reorderStacks: failed for', it.stackId, e && ((e as Error).message || e));
      results.push({ stackId: it.stackId, error: String((e as Error)?.message || e) });
    }
  }
  return results;
}));

// Tool: backupBoard (collects board, stacks, cards; optionally write to file)
server.registerTool('board_backup', { 
  title: 'Backup board', 
  description: 'Return JSON snapshot of board/stacks/cards; optional path to save on server',
  inputSchema: {
    boardId: z.string().optional(),
    outPath: z.string().optional()
  } as any
}, wrapHandler(async ({ boardId, outPath }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`backupBoard handler: board=${resolvedBoardId} outPath=${outPath}`);
  const snapshot = await apiClient.backupBoard(resolvedBoardId);
  const body = JSON.stringify(snapshot, null, 2);
  if (outPath) {
    try {
      const base = process.env.MCP_DECK_BACKUP_DIR || process.cwd();
      const resolved = path.isAbsolute(String(outPath)) ? String(outPath) : path.join(base, String(outPath));
      const dir = path.dirname(resolved);
      if (dir && dir !== '.') fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(resolved, body, 'utf8');
      console.error(`backupBoard: wrote snapshot to ${resolved}`);
    } catch (e) { console.error('backupBoard: failed to write file', e && ((e as Error).message || e)); }
  }
  return snapshot;
}));

// Tool: card_create
server.registerTool('card_create', { 
  title: 'Create card in stack', 
  description: 'Create a card on a board in a given stack',
  inputSchema: {
    boardId: z.string().optional(),
    stackId: z.string(),
    title: z.string(),
    description: z.string().optional()
  } as any
}, wrapHandler(async ({ boardId, stackId, title, description }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`createCard handler: received request board=${resolvedBoardId} stack=${stackId} title=${title}`);
  const body = { title: String(title), description: description ? String(description) : undefined };
  const card = await apiClient.createCard(resolvedBoardId, String(stackId), body);
  console.error(`createCard handler: success id=${card.id}`);
  return card;
}));

// Tool: moveCard (reorder/move between stacks)
server.registerTool('card_move', { 
  title: 'Move card between stacks', 
  description: 'Move (reorder) a card from one stack to another',
  inputSchema: {
    boardId: z.string().optional(),
    fromStackId: z.string(),
    cardId: z.string(),
    toStackId: z.string(),
    order: z.number().optional()
  } as any
}, wrapHandler(async ({ boardId, fromStackId, cardId, toStackId, order }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`moveCard handler: received request board=${resolvedBoardId} from=${fromStackId} card=${cardId} to=${toStackId} order=${order}`);
  const body = { order: (order as number) ?? 100, stackId: Number(toStackId) };
  const result = await apiClient.moveCard(resolvedBoardId, String(fromStackId), String(cardId), body);
  console.error(`moveCard handler: success card=${cardId}`);
  return result;
}));

// Tool: updateCard (patch fields on a card)
server.registerTool('card_update', { 
  title: 'Update card fields', 
  description: 'Update card title/description/metadata',
  inputSchema: {
    boardId: z.string().optional(),
    stackId: z.string(),
    cardId: z.string(),
    patch: z.record(z.unknown())
  } as any
}, wrapHandler(async ({ boardId, stackId, cardId, patch }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`updateCard handler: received request board=${resolvedBoardId} stack=${stackId} card=${cardId} patch=${JSON.stringify(patch)}`);
  // Find existing card (searches the claimed stack then all stacks) and merge the patch into it
  const existing = await apiClient.findCard(resolvedBoardId, String(stackId), String(cardId));
  const merged = existing ? { ...existing, ...(patch as Record<string, unknown>) } : { ...(patch as Record<string, unknown>) };
  // ensure minimal required fields
  if (!merged.type) merged.type = 'plain';
  if (!merged.owner) merged.owner = (existing && existing.owner) ? existing.owner : { primaryKey: String(process.env.NEXTCLOUD_USER || 'unknown'), uid: String(process.env.NEXTCLOUD_USER || 'unknown'), type: 0 };
  if (typeof merged.order === 'undefined' && existing && typeof existing.order !== 'undefined') merged.order = Number(existing.order);
  console.error('updateCard handler: merged payload ->', JSON.stringify(merged));
  const result = await apiClient.updateCard(resolvedBoardId, String(stackId), String(cardId), merged);
  console.error(`updateCard handler: success card=${cardId}`);
  return result;
}));

// Tool: archiveCard (soft-delete / archive)
server.registerTool('card_archive', { 
  title: 'Archive a card', 
  description: 'Archive (soft-delete) a card by setting archived=true',
  inputSchema: {
    boardId: z.string().optional(),
    stackId: z.string(),
    cardId: z.string()
  } as any
}, wrapHandler(async ({ boardId, stackId, cardId }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`archiveCard handler: received request board=${resolvedBoardId} stack=${stackId} card=${cardId}`);
  // Use the dedicated archive endpoint (no full card payload required).
  const result = await apiClient.archiveCardDirect(resolvedBoardId, String(stackId), String(cardId));
  console.error(`archiveCard handler: success card=${cardId}`);
  return result;
}));

// Tool: readCard (fetch single card details)
server.registerTool('card_read', { 
  title: 'Read a single card', 
  description: 'Return a single card by id (boardId required)',
  inputSchema: {
    boardId: z.string().optional(),
    stackId: z.string().optional(),
    cardId: z.string()
  } as any
}, wrapHandler(async ({ boardId, stackId, cardId }) => {
  const resolvedBoardId = resolveBoardIdForServer(boardId as string | undefined);
  if (!resolvedBoardId) throw new Error('boardId required: provide boardId or set MCP_DECK_BOARD_ID');
  console.error(`readCard handler: received request board=${resolvedBoardId} stack=${stackId} card=${cardId}`);
  const card = await apiClient.findCard(resolvedBoardId, String(stackId || ''), String(cardId));
  if (!card) {
    const err = new Error(`Card ${cardId} not found on board ${resolvedBoardId}`) as Error & { code?: number };
    err.code = 404;
    throw err;
  }
  return card;
}));

(async () => {
  try {
    console.error('mcp-deck: starting stdio MCP server (waiting for MCP client on stdin/stdout)...');
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error('mcp-deck: connected to MCP client (stdio)');
  } catch (err) {
    console.error('mcp-deck: failed to connect MCP stdio transport:', err);
    // Exit with non-zero so VS Code knows start failed
    process.exit(1);
  }
})();
