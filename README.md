# NIA Mock Test Server

Local Bun mock server for testing **NeuroInfoAPI v2** (REST, WebSocket, persistent state, and a web console).

## Quick Start

Requires [Bun](https://bun.sh/).

```bash
bun install
bun run start
```

Default URLs:

- **UI:** `http://localhost:8787/ui`
- **REST:** `http://localhost:8787/api/v2`
- **WebSocket:** `ws://localhost:8787/api/v2/ws`
- **Health:** `http://localhost:8787/health`

## Client Setup

Works with `@neuroinfoapi-client/bun`, `@neuroinfoapi-client/node`, and `@neuroinfoapi-client/native` (`2.13.0+`):

```ts
import { NeuroInfoApiClient, NeuroInfoApiWebsocketClient } from "@neuroinfoapi-client/bun";

const api = new NeuroInfoApiClient("mock-token", {
  apiBaseUrl: "localhost:8787/api/v2",
  useTls: false,
});

const ws = new NeuroInfoApiWebsocketClient("mock-token", {
  apiBaseUrl: "localhost:8787/api/v2",
  useTls: false,
});

await ws.connect();
```

Protected routes expect an `Authorization: Bearer <token>` header, but any non-empty token is accepted. WebSocket connections also support ticket auth via `/api/v2/ws/ticket`.

## Features

- **Mocked v2 API:** Twitch (stream, archive, VODs, linked streams), Schedule (weeks, latest, search, devstream times), Subathon, Blog, X Feed, Shop (with currency conversion), and WebSocket events.
- **Web Console (`/ui`):** Edit all mock data, emit WebSocket events, and import live data from `neuroinfoapi.dev` (single or batch).
- **Persistence:** State is saved to `src/mock-state.json`.

## Configuration

| Variable | Default | Description |
| :--- | :--- | :--- |
| `NIA_TEST_HOST` | `0.0.0.0` | Listen address |
| `NIA_TEST_PORT` | `8787` | Listen port |
| `NIA_TEST_STATE_DIR` | `src/` | Directory for `mock-state.json` |

## Scripts

```bash
bun run dev        # Start with watch mode
bun run start      # Start server
bun run typecheck  # TypeScript check
bun test           # Run tests
```

## License

[MIT](LICENSE)
