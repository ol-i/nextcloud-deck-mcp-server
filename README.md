# Nextcloud Deck MCP Server

Minimal MCP server that exposes Nextcloud Deck boards, stacks, cards, and labels as tools for agents.

## Features

- MCP stdio server for Nextcloud Deck
- Token or username/password auth
- Optional board lock via `MCP_DECK_BOARD_ID`
- Tool wrappers for common Deck actions

## Prerequisites

- Node.js 18+ (ESM)
- A Nextcloud instance with Deck enabled
- A Deck API token or user credentials

## Install

1) Install dependencies

```
npm install
```

2) Build TypeScript

```
npm run build
```

## Configure

Create a `.env` file at the repo root:

```
NEXTCLOUD_BASE_URL=https://your.nextcloud.tld

# Authentication: Use EITHER app password OR username+password
# Option 1: App password with Bearer auth (current implementation)
NEXTCLOUD_APP_PASSWORD=your-app-password-here

# Option 2: Username + Password with Basic auth
# NEXTCLOUD_USER=your-username
# NEXTCLOUD_PASSWORD=your-password

# Optional: lock all operations to a single board
MCP_DECK_BOARD_ID=123

# Optional: default directory for board backups (defaults to current working directory)
MCP_DECK_BACKUP_DIR=/path/to/backups
```

### Authentication

Generate an app password in **Nextcloud Settings -> Security -> Devices & sessions** (more secure than using your main password).

**Configuration options:**

1. **App password only** (Bearer auth) - Set `NEXTCLOUD_APP_PASSWORD`
2. **Username + password** (Basic auth) - Set `NEXTCLOUD_USER` + `NEXTCLOUD_PASSWORD`

The server will use option 1 if `NEXTCLOUD_APP_PASSWORD` is set, otherwise option 2.

**Optional Configuration:**

- **`MCP_DECK_BOARD_ID`**: Lock all operations to a single board. When set, the server will reject requests for other boards and use this as the default boardId.
- **`MCP_DECK_BACKUP_DIR`**: Default directory for board backup files. When using `board_backup` with a relative path, backups are saved to this directory. Defaults to the current working directory if not set.

## Run the MCP server (stdio)

```
node dist/src/server-stdio.js
```

Or use the npm script:

```
npm run start:stdio
```

## VS Code + GitHub Copilot setup (MCP)

References:
- VS Code MCP servers: https://code.visualstudio.com/docs/copilot/customization/mcp-servers
- Copilot MCP setup: https://docs.github.com/copilot/customizing-copilot/using-model-context-protocol/extending-copilot-chat-with-mcp

### Workspace configuration (.vscode/mcp.json)

Create `.vscode/mcp.json` in this repo. You have two options for providing credentials:

**Option 1: Using .env file (recommended for development)**

```json
{
  "servers": {
    "nextcloudDeck": {
      "type": "stdio",
      "command": "node",
      "args": ["${workspaceFolder}/dist/src/server-stdio.js"],
      "envFile": "${workspaceFolder}/.env"
    }
  }
}
```

**Option 2: Inline environment variables (better for security)**

```json
{
  "servers": {
    "nextcloudDeck": {
      "type": "stdio",
      "command": "node",
      "args": ["${workspaceFolder}/dist/src/server-stdio.js"],
      "env": {
        "NEXTCLOUD_BASE_URL": "https://your.nextcloud.tld",
        "NEXTCLOUD_USER": "your-username",
        "NEXTCLOUD_APP_PASSWORD": "${input:nextcloud-app-pass}"
      }
    }
  },
  "inputs": [
    {
      "id": "nextcloud-app-pass",
      "type": "promptString",
      "description": "Nextcloud app password",
      "password": true
    }
  ]
}
```

The `${input:nextcloud-app-pass}` reference will prompt you for the password when the MCP server starts, keeping it out of version control.

VS Code will show a Start button in the file to launch the server and discover tools.

### User configuration (global)

Alternatively, add the same config to your user settings via `MCP: Open User Configuration`.

## Using the tools in Copilot Chat

1) Open Copilot Chat.
2) Choose Agent mode.
3) Use the tool picker to enable tools from `nextcloudDeck`.
4) Ask for actions, for example:
   - “List my Deck boards.”
   - “Create a card in stack 19 called ‘Sprint Review’.”

You can also reference tools explicitly with `#toolName`.
### Example: Creating a board and locking to it

You can ask the agent to create a board and automatically configure it as the locked board:

```
Create a new Nextcloud Deck board called "Project Alpha" with color blue.
After creating it, update the MCP_DECK_BOARD_ID in .vscode/mcp.json (or .env)
with the new board ID to lock all operations to this board.
```

The agent will:
1. Call `board_create` to create the board
2. Get the board ID from the response
3. Update your configuration file with `MCP_DECK_BOARD_ID=<new-id>`
4. Prompt you to restart the MCP server for changes to take effect
## Available tools

All tools follow the `{resource}_{action}` naming convention for better organization.

**Boards**
- `boards_list` - List all boards (or locked board if MCP_DECK_BOARD_ID is set)
- `board_create` - Create a new board (title, optional color)
- `board_update` - Update board fields
- `board_archive` - Archive (soft-delete) a board
- `board_restore` - Unarchive a board
- `board_backup` - Backup board data to JSON

**Stacks (Lists)**
- `stacks_list` - List stacks for a board
- `stack_create` - Create a stack on a board
- `stack_update` - Update stack fields
- `stacks_reorder` - Reorder multiple stacks
- `stack_archive` - Archive a stack
- `stack_restore` - Unarchive a stack

**Cards**
- `cards_list` - List all cards on a board
- `cards_search` - Search cards by title/description
- `card_read` - Get details of a single card
- `card_create` - Create a card in a stack
- `card_update` - Update card fields
- `card_move` - Move/reorder card between stacks
- `card_archive` - Archive a card
- `card_restore` - Unarchive a card

**Labels**
- `label_create` - Create a label on a board
- `label_update` - Update label fields
- `label_archive` - Archive a label
- `label_restore` - Unarchive a label

Implementation details and full tool definitions live in [src/server-stdio.ts](src/server-stdio.ts).

## Testing and Examples

### Unit Tests

The project uses [Vitest](https://vitest.dev/) for unit testing. Run tests with:

```bash
# Run tests once
npm test

# Run tests in watch mode
npm run test:watch

# Run tests with coverage
npm run test:coverage
```

Unit tests are located in `test/` and validate core functionality:
- `resolveBoardId`: Board locking logic and validation
- `envelope`: MCP response formatting
- `maskSecret`: Sensitive data masking for logs

All helper functions are extracted to `src/utils.ts` for easy testing.

### Integration Testing

The `examples/` folder contains CLI scripts demonstrating each tool. After building, run them from the project root:

```bash
# List boards
node dist/examples/call-listBoards.js

# Create a board
node dist/examples/call-createBoard.js "My Board" "blue"

# Create a card
node dist/examples/call-createCard.js 9 19 "Task title"
```

### Comprehensive Smoke Test

Run the automated smoke test to verify all 20+ tools work together.
The board must be owned by (or shared with) the authenticated user:

```bash
# Run smoke test against board 9
node dist/examples/smoke-test.js 9

# Run with cleanup (restores archived items)
node dist/examples/smoke-test.js 9 --cleanup
```

The test discovers stack/card/label IDs dynamically from tool responses,
so it works against any board and can be re-run repeatedly.
It exits non-zero if any tool fails.

The smoke test exercises:
- **Board operations**: list, create, update, backup
- **Stack operations**: list, create, update, reorder, archive, restore
- **Card operations**: list, search, read, create, update, move, archive, restore
- **Label operations**: create, update, archive

Each example script connects to the MCP server via stdio and calls one tool, displaying the results.

## Troubleshooting

- Ensure the MCP server is running and trusted in VS Code.
- Check the MCP output log via `MCP: List Servers` -> select server -> Show Output.
- Verify your `.env` values are correct and reachable.

## Security

MCP servers can run arbitrary code. Only run trusted MCP servers and protect your Nextcloud credentials.

## License

MIT – see [LICENSE](./LICENSE).
