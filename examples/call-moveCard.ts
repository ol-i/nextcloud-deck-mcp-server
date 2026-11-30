import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverScript = path.join(__dirname, '..', 'src', 'server-stdio.js');

async function main() {
  const envResult = dotenv.config({ path: path.join(__dirname, '..', '.env') });
  const env = Object.assign({}, process.env, envResult.parsed || {});

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverScript],
    env,
    cwd: __dirname,
    stderr: 'pipe'
  });

  console.error('client: connecting to server via stdio transport...');
  const client = new Client({ name: 'mcp-deck-client', version: '0.1.0' });
  await client.connect(transport);
  console.error('client: connected');
  // pipe server stderr
  try {
    const st = transport.stderr;
    if (st) st.on('data', (chunk) => process.stderr.write('[server-stderr] ' + chunk.toString()));
  } catch (e) { console.error('failed to attach to transport.stderr', e); }

  // CLI args: boardId fromStackId cardId toStackId [order]
  const argv = process.argv.slice(2);
  const [boardId='8', fromStackId='14', cardId='19', toStackId='15', orderStr] = argv;
  const order = orderStr ? Number(orderStr) : undefined;

  console.error('client: calling moveCard tool...');
  const callPromise = client.callTool({ name: 'card_move', arguments: { boardId: String(boardId), fromStackId: String(fromStackId), cardId: String(cardId), toStackId: String(toStackId), order } });
  const timeoutMs = 10000;
  const result = await Promise.race([
    callPromise,
    new Promise((_, rej) => setTimeout(() => rej(new Error('callTool timeout')), timeoutMs))
  ]);
  console.error('client: moveCard returned');
  console.log('moveCard result (raw):', JSON.stringify(result, null, 2));
  try {
    const first = (result as { content?: Array<{ type?: string; text?: string }> }).content?.[0];
    if (first && first.type === 'text' && typeof first.text === 'string') {
      const parsed = JSON.parse(first.text);
      console.log('moveCard result (parsed):', JSON.stringify(parsed, null, 2));
    }
  } catch (e) {
    console.error('failed to parse text content', e);
  }

  await client.close();
}

main().catch(err => { console.error(err); process.exit(1); });
