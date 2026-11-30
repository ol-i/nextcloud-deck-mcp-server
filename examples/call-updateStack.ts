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

  const transport = new StdioClientTransport({ command: process.execPath, args: [serverScript], env, cwd: __dirname, stderr: 'pipe' });
  console.error('client: connecting to server via stdio transport...');
  const client = new Client({ name: 'mcp-deck-client', version: '0.1.0' });
  await client.connect(transport);
  console.error('client: connected');
  try { const st = transport.stderr; if (st) st.on('data', (chunk) => process.stderr.write('[server-stderr] ' + chunk.toString())); } catch (e) { console.error('failed to attach to transport.stderr', e); }

  const argv = process.argv.slice(2);
  const [boardId='9', stackId='1', patchJson='{"title":"Updated Stack Title"}'] = argv;
  const patch = JSON.parse(patchJson);

  console.error('client: calling updateStack tool...');
  const result = await client.callTool({ name: 'stack_update', arguments: { boardId: String(boardId), stackId: String(stackId), patch } });
  console.error('client: updateStack returned');
  console.log('updateStack result (raw):', JSON.stringify(result, null, 2));
  if (result && (result as { isError?: boolean }).isError) { const first = (result as { content?: Array<{ type?: string; text?: string }> }).content?.[0]; if (first && first.type === 'text') console.error('updateStack error:', first.text); }
  else { const first = (result as { content?: Array<{ type?: string; text?: string }> }).content?.[0]; if (first && first.type === 'text') { try { console.log('updateStack result (parsed):', JSON.stringify(JSON.parse(first.text || ''), null, 2)); } catch (e) { console.error('failed to parse updateStack text', e); } } }

  await client.close();
}

main().catch(err => { console.error(err); process.exit(1); });
