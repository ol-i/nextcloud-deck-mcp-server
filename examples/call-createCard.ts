import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createStdioTransport } from './stdio-client-factory.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverScript = path.join(__dirname, '..', 'src', 'server-stdio.js');

async function main() {
  // Load .env from the server dir so we can pass NEXTCLOUD_* to the spawned server
  const envResult = dotenv.config({ path: path.join(__dirname, '..', '.env') });
  const env = Object.assign({}, process.env, envResult.parsed || {});

  const transport = createStdioTransport({ env, cwd: __dirname, serverScript, stderr: 'pipe' });

  console.error('client: connecting to server via stdio transport...');
  const client = new Client({ name: 'mcp-deck-client', version: '0.1.0' });
  await client.connect(transport);
  console.error('client: connected');
  // If the transport exposes stderr, pipe it to our stderr for visibility
  try {
    const st = transport.stderr;
    if (st) {
      st.on('data', (chunk) => {
        process.stderr.write('[server-stderr] ' + chunk.toString());
      });
    }
  } catch (e) {
    console.error('failed to attach to transport.stderr', e);
  }

  // CLI args: boardId stackId title description
  const argv = process.argv.slice(2);
  const [boardId='9', stackId='19', title='Smoke Card', description='Created via MCP server'] = argv;

  // call createCard tool (use strings as server expects)
  console.error('client: calling createCard tool...', { boardId, stackId, title });
  // use SDK callTool signature: { name, arguments }
  const callPromise = client.callTool({ name: 'card_create', arguments: { boardId: String(boardId), stackId: String(stackId), title, description } });
  // add a timeout to avoid indefinite hang
  const timeoutMs = 10000;
  const result = await Promise.race([
    callPromise,
    new Promise((_, rej) => setTimeout(() => rej(new Error('callTool timeout')), timeoutMs))
  ]);
  console.error('client: createCard returned');
  console.log('createCard result (raw):', JSON.stringify(result, null, 2));
  // If server returned text content, try to parse the JSON inside for easier consumption
  try {
    const first = (result as { content?: Array<{ type?: string; text?: string }> }).content?.[0];
    if (first && first.type === 'text' && typeof first.text === 'string') {
      const parsed = JSON.parse(first.text);
      console.log('createCard result (parsed):', JSON.stringify(parsed, null, 2));
    }
  } catch (e) {
    console.error('failed to parse text content', e);
  }

  // Close the client connection
  await client.close();
}

main().catch(err => { console.error(err); process.exit(1); });
