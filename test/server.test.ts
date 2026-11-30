import { describe, it, expect } from 'vitest';
import { resolveBoardId, envelope, maskSecret } from '../src/utils.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

// Helper to safely extract text from CallToolResult
function getTextContent(result: CallToolResult): string | null {
  const firstContent = result.content[0];
  if (firstContent && firstContent.type === 'text') {
    return firstContent.text;
  }
  return null;
}

describe('resolveBoardId', () => {
  it('should return requested boardId when no default is set', () => {
    expect(resolveBoardId('123', null)).toBe('123');
    expect(resolveBoardId('456', null)).toBe('456');
  });

  it('should return null when requested is null and no default is set', () => {
    expect(resolveBoardId(null, null)).toBe(null);
    expect(resolveBoardId(undefined, null)).toBe(null);
  });

  it('should return default boardId when requested is null', () => {
    expect(resolveBoardId(null, '999')).toBe('999');
    expect(resolveBoardId(undefined, '999')).toBe('999');
  });

  it('should return default boardId when requested matches', () => {
    expect(resolveBoardId('999', '999')).toBe('999');
  });

  it('should throw error when requesting different board than locked default', () => {
    expect(() => resolveBoardId('123', '999')).toThrow(
      'Server configured with MCP_DECK_BOARD_ID=999; operations are limited to that board. Provided boardId=123 is not allowed.'
    );
  });

  it('should handle string number comparisons', () => {
    expect(resolveBoardId('123', '123')).toBe('123');
    expect(() => resolveBoardId('124', '123')).toThrow();
  });
});

describe('envelope', () => {
  it('should wrap payload in CallToolResult format with ok=true', () => {
    const result = envelope({ data: 'test' });
    expect(result).toHaveProperty('content');
    expect(Array.isArray(result.content)).toBe(true);
    const textContent = getTextContent(result);
    expect(textContent).toBe(JSON.stringify({ ok: true, payload: { data: 'test' } }));
  });

  it('should wrap payload with ok=false when specified', () => {
    const result = envelope({ error: 'failed' }, false);
    const textContent = getTextContent(result);
    expect(textContent).not.toBeNull();
    const parsed = JSON.parse(textContent!);
    expect(parsed.ok).toBe(false);
    expect(parsed.payload).toEqual({ error: 'failed' });
  });

  it('should handle null payload', () => {
    const result = envelope(null);
    const textContent = getTextContent(result);
    expect(textContent).not.toBeNull();
    const parsed = JSON.parse(textContent!);
    expect(parsed.ok).toBe(true);
    expect(parsed.payload).toBe(null);
  });

  it('should handle array payload', () => {
    const result = envelope([1, 2, 3]);
    const textContent = getTextContent(result);
    expect(textContent).not.toBeNull();
    const parsed = JSON.parse(textContent!);
    expect(parsed.payload).toEqual([1, 2, 3]);
  });

  it('should handle complex nested objects', () => {
    const complexData = {
      board: { id: 1, title: 'Test' },
      stacks: [{ id: 1, title: 'Stack1' }]
    };
    const result = envelope(complexData);
    const textContent = getTextContent(result);
    expect(textContent).not.toBeNull();
    const parsed = JSON.parse(textContent!);
    expect(parsed.payload).toEqual(complexData);
  });
});

describe('maskSecret', () => {
  it('should return <unset> for null or undefined', () => {
    expect(maskSecret(null)).toBe('<unset>');
    expect(maskSecret(undefined)).toBe('<unset>');
    expect(maskSecret('')).toBe('<unset>');
  });

  it('should mask secret with length', () => {
    expect(maskSecret('password123')).toBe('<set:11 chars>');
    expect(maskSecret('abc')).toBe('<set:3 chars>');
  });

  it('should handle very long secrets', () => {
    const longSecret = 'a'.repeat(100);
    expect(maskSecret(longSecret)).toBe('<set:100 chars>');
  });

  it('should handle special characters', () => {
    expect(maskSecret('p@ssw0rd!#$%')).toBe('<set:12 chars>');
  });
});
