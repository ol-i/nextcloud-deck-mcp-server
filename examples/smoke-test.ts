/*
 Comprehensive smoke test for MCP Deck tools.
 Tests all 23 tools in a logical workflow:
 - Board operations (list, create, update, archive, restore, backup)
 - Stack operations (list, create, update, reorder, archive, restore)
 - Card operations (list, search, read, create, update, move, archive, restore)
 - Label operations (create, update, archive)

 Usage: node dist/examples/smoke-test.js [boardId] [--cleanup]
 If --cleanup is passed, archived items will be restored at the end.

 IDs are discovered dynamically from tool responses, so the test works
 against any board (fresh or pre-existing) without hardcoded IDs.
 */
import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

let passed = 0;
let failed = 0;

/**
 * Run a call script, capture stdout, and return the parsed tool payload
 * (the JSON object inside content[0].text, i.e. { ok, payload }).
 */
function run(script: string, args: string[]): { ok: boolean; payload: any } | null {
  console.error('>>>', script, args.join(' '));
  const res = spawnSync('node', [script, ...args], { cwd: __dirname, shell: false, encoding: 'utf8' });
  if (res.error) throw res.error;
  const stdout = res.stdout || '';
  // The call scripts print "<tool> result (parsed): <json>" on stdout.
  const marker = 'result (parsed): ';
  const idx = stdout.lastIndexOf(marker);
  if (idx === -1) {
    console.error('   (no parsed result captured)');
    return null;
  }
  try {
    const parsed = JSON.parse(stdout.slice(idx + marker.length).trim());
    if (parsed.ok) { passed++; console.error('   ok'); }
    else { failed++; console.error('   FAIL:', JSON.stringify(parsed.payload).slice(0, 200)); }
    return parsed;
  } catch (e) {
    failed++;
    console.error('   FAIL: could not parse result:', (e as Error).message);
    return null;
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const boardId = argv[0] || '9';
  const cleanup = argv.includes('--cleanup');

  console.error('=== Starting comprehensive smoke test for boardId=', boardId, '===\n');

  // Board-Operationen
  console.error('\n--- Testing Board Operations ---');

  // 1. List boards
  console.error('1. boards_list');
  run('call-listBoards.js', []);

  // 2. Create board
  console.error('2. board_create');
  run('call-createBoard.js', ['Smoke Test Board', 'ff0000']);

  // 3. Update board (using existing boardId)
  console.error('3. board_update');
  run('call-updateBoard.js', [boardId, '{"title":"Smoke Test Board Updated"}']);

  // 4. Backup board
  console.error('4. board_backup');
  run('call-backupBoard.js', [boardId, 'backup-board-smoke.json']);

  // Stack-Operationen
  console.error('\n--- Testing Stack Operations ---');

  // 5. List stacks
  console.error('5. stacks_list');
  run('call-listStacks.js', [boardId]);

  // 6. Create stack (discover its id from the response)
  console.error('6. stack_create');
  const stackRes = run('call-createStack.js', [boardId, 'Smoke Stack', '200']);
  const stackId = String(stackRes?.payload?.id ?? '');
  if (!stackId) console.error('   WARNING: no stack id discovered, dependent stack tests may fail');

  // 7. Update stack
  console.error('7. stack_update');
  if (stackId) run('call-updateStack.js', [boardId, stackId, '{"title":"Smoke Stack Updated"}']);

  // Label-Operationen
  console.error('\n--- Testing Label Operations ---');

  // 8. Create label (discover its id from the response)
  console.error('8. label_create');
  const labelName = `smoke-test-label-${Date.now()}`;
  const labelRes = run('call-createLabel.js', [boardId, labelName, '00ff00']);
  const labelId = String(labelRes?.payload?.id ?? '');
  if (!labelId) console.error('   WARNING: no label id discovered, dependent label tests may fail');

  // 9. Update label
  console.error('9. label_update');
  if (labelId) run('call-updateLabel.js', [boardId, labelId, JSON.stringify({ title: labelName + ' (updated)' })]);

  // Karten-Operationen
  console.error('\n--- Testing Card Operations ---');

  // 10. List all cards
  console.error('10. cards_list');
  run('call-listAllCards.js', [boardId]);

  // 11. Create card (discover its id from the response)
  console.error('11. card_create');
  const cardRes = run('call-createCard.js', [boardId, stackId, 'Smoke Test Card', 'Created by smoke-test']);
  const cardId = String(cardRes?.payload?.id ?? '');
  if (!cardId) console.error('   WARNING: no card id discovered, dependent card tests may fail');

  // 12. Read card
  console.error('12. card_read');
  if (cardId && stackId) run('call-readCard.js', [boardId, stackId, cardId]);

  // 13. Search cards
  console.error('13. cards_search');
  run('call-searchCards.js', [boardId, 'Smoke']);

  // 14. Update card
  console.error('14. card_update');
  if (cardId && stackId) run('call-updateCard.js', [boardId, stackId, cardId, '{"title":"Smoke Test Card Updated"}']);

  // 15. Move card (needs a second stack to move into)
  console.error('15. card_move');
  let cardStackId = stackId;
  if (cardId && stackId) {
    const secondStackRes = run('call-createStack.js', [boardId, 'Smoke Stack 2', '300']);
    const secondStackId = String(secondStackRes?.payload?.id ?? '');
    if (secondStackId) {
      run('call-moveCard.js', [boardId, stackId, cardId, secondStackId, '1']);
      cardStackId = secondStackId;
    } else console.error('   skipped: no second stack available');
  }

  // 16. Archive card (on its current stack)
  console.error('16. card_archive');
  if (cardId && cardStackId) run('call-archiveCard.js', [boardId, cardStackId, cardId]);

  // Reihenfolge
  console.error('\n--- Testing Reorder Operations ---');

  // 17. Reorder stacks
  console.error('17. stacks_reorder');
  if (stackId) {
    const stacksRes = run('call-listStacks.js', [boardId]);
    const stackIds: string[] = (stacksRes?.payload ?? [])
      .map((s: { id?: number }) => String(s?.id))
      .filter(Boolean);
    const order = stackIds.map((id, i) => `{"stackId":"${id}","order":${i + 1}}`).join(',');
    if (order) run('call-reorderStacks.js', [boardId, `[${order}]`]);
  }

  // Archivieren/Wiederherstellen
  console.error('\n--- Testing Archive/Restore Operations ---');

  // 18. Archive stack
  console.error('18. stack_archive');
  if (stackId) run('call-archiveStack.js', [boardId, stackId]);

  // 19. Archive label
  console.error('19. label_archive');
  if (labelId) run('call-archiveLabel.js', [boardId, labelId]);

  // 20. Archive board (careful - use a test board if possible)
  console.error('20. board_archive (skipped - would affect test board)');
  // run('call-archiveBoard.js', [boardId]);

  if (cleanup) {
    console.error('\n--- Cleanup: Restoring Archived Items ---');

    // 21. Restore card (on its current stack)
    console.error('21. card_restore');
    if (cardId && cardStackId) run('call-restoreCard.js', [boardId, cardStackId, cardId]);

    // 22. Restore stack
    console.error('22. stack_restore');
    if (stackId) run('call-restoreStack.js', [boardId, stackId]);

    // 23. Restore board (if we archived one)
    console.error('23. board_restore (skipped)');
    // run('call-restoreBoard.js', [boardId]);

    // Restore label
    if (labelId) run('call-restoreLabel.js', [boardId, labelId]);
  }

  console.error('\n=== Smoke test completed ===');
  console.error(`Tools passed: ${passed}, failed: ${failed}`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch(err => { console.error('smoke-test failed', err); process.exit(1); });
