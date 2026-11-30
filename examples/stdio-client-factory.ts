import path from 'path';
import { fileURLToPath } from 'url';
import { StdioClientTransport, type StdioServerParameters } from '@modelcontextprotocol/sdk/client/stdio.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

type CreateStdioTransportOptions = {
  env?: Record<string, string | undefined> | NodeJS.ProcessEnv;
  cwd?: string;
  serverScript?: string;
  stderr?: StdioServerParameters['stderr'];
};

function normalizeEnv(env?: Record<string, string | undefined> | NodeJS.ProcessEnv): Record<string, string> {
  const result: Record<string, string> = {};
  if (!env) return result;
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === 'string') result[key] = value;
  }
  return result;
}

/**
 * Create a StdioClientTransport that prefers attaching to existing stdio
 * (for example when VS Code launches the MCP server and pipes stdio to the client).
 * If not possible, falls back to spawning the local server script.
 *
 * Behavior:
 * - If env.MCP_SPAWN_SERVER === 'false' or env.MCP_ATTACH === '1', try to attach
 *   to process stdio by passing { stdin: process.stdin, stdout: process.stdout, stderr }.
 * - If that fails or the env is not set, spawn node server-stdio.js from the same folder.
 */
export function createStdioTransport({ env = process.env, cwd = __dirname, serverScript = path.join(__dirname, '..', 'src', 'server-stdio.js'), stderr = 'pipe' }: CreateStdioTransportOptions = {}) {
  const normalizedEnv = normalizeEnv(env);
  const shouldAttach = String(env.MCP_SPAWN_SERVER || env.MCP_ATTACH || '').toLowerCase();
  if (shouldAttach === 'false' || shouldAttach === '0' || shouldAttach === '1') {
    try {
      // Best-effort: try constructing a transport that uses the current process stdio.
      // SDK implementations may accept `stdin`/`stdout` streams. If not, this will throw
      // and we'll fall back to spawning the server script.
      return new StdioClientTransport({ stdin: process.stdin, stdout: process.stdout, stderr } as unknown as StdioServerParameters);
    } catch (err) {
      // fall through to spawn fallback
      // eslint-disable-next-line no-console
      console.error('stdio-client-factory: attach attempt failed, will spawn server instead:', err && (err as Error).message);
    }
  }

  // Default: spawn the server script as a child process
  return new StdioClientTransport({ command: process.execPath, args: [serverScript], env: normalizedEnv, cwd, stderr });
}

export default createStdioTransport;
