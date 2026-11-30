import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

/**
 * Mask sensitive information for logging
 */
export function maskSecret(s?: string | null): string {
  if (!s) return '<unset>';
  try { return `<set:${String(s).length} chars>`; } catch (e) { return '<set>'; }
}

/**
 * Resolve and enforce board id rules
 */
export function resolveBoardId(
  requested?: string | null,
  defaultBoardId?: string | null
): string | null {
  if (defaultBoardId) {
    if (requested && String(requested) !== String(defaultBoardId)) {
      throw new Error(
        `Server configured with MCP_DECK_BOARD_ID=${defaultBoardId}; operations are limited to that board. Provided boardId=${requested} is not allowed.`
      );
    }
    return String(defaultBoardId);
  }
  return requested || null;
}

/**
 * Wrap payload in MCP CallToolResult format
 */
export function envelope(payload: unknown, ok = true): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify({ ok: !!ok, payload }) }] };
}
