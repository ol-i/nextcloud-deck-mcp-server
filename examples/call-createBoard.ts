import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createStdioTransport } from './stdio-client-factory.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverScript = path.join(__dirname, '..', 'src', 'server-stdio.js');

async function main() {
  const envResult = dotenv.config({ path: path.join(__dirname, '..', '.env') });
  const env = Object.assign({}, process.env, envResult.parsed || {});

  // Create a transport that prefers attaching to an existing stdio server when
  // MCP_SPAWN_SERVER=false or MCP_ATTACH=1 in the env. Otherwise it will spawn
  // the bundled `server-stdio.js`.
  const transport = createStdioTransport({ env, cwd: __dirname, serverScript, stderr: 'pipe' });
  console.error('client: connecting to server via stdio transport...');
  const client = new Client({ name: 'mcp-deck-client', version: '0.1.0' });
  await client.connect(transport);
  console.error('client: connected');
  try { const st = transport.stderr; if (st) st.on('data', (chunk) => process.stderr.write('[server-stderr] ' + chunk.toString())); } catch (e) { console.error('failed to attach to transport.stderr', e); }

  const argv = process.argv.slice(2);
  const [title='Demo Board from MCP', color='ff9900'] = argv;

  console.error('client: calling board_create tool...');
  const result = await client.callTool({ name: 'board_create', arguments: { title: String(title), color: String(color) } });
  console.error('client: board_create returned');
  console.log('board_create result (raw):', JSON.stringify(result, null, 2));
  if (result && (result as { isError?: boolean }).isError) { const first = (result as { content?: Array<{ type?: string; text?: string }> }).content?.[0]; if (first && first.type === 'text') console.error('board_create error:', first.text); }
  else { const first = (result as { content?: Array<{ type?: string; text?: string }> }).content?.[0]; if (first && first.type === 'text') { try { console.log('board_create result (parsed):', JSON.stringify(JSON.parse(first.text || ''), null, 2)); } catch (e) { console.error('failed to parse board_create text', e); } } }

  await client.close();
}

main().catch(err => { console.error(err); process.exit(1); });
