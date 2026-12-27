import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { ConnectionData, WsEventType } from "./core/contracts";
import { CORS_HEADERS, extractBearerToken, isUnlimitedToken, noContent, text } from "./core/http";
import { handleAdminRoute } from "./routes/admin";
import { handleApiV2Route, handleMetaRoutes } from "./routes/api";
import { handleUiRequest } from "./routes/ui";
import { StateStore } from "./state/store";
import { WsHub } from "./ws/hub";
import { TicketStore } from "./ws/tickets";

export interface MockServerOptions {
  host?: string;
  port?: number;
  stateDir?: string;
  uiDir?: string;
  ticketTtlMs?: number;
}

export interface MockServerInstance {
  server: Bun.Server<ConnectionData>;
  stateStore: StateStore;
  wsHub: WsHub;
  tickets: TicketStore;
  port: number;
  stop: () => Promise<void>;
}

const API_V2_PREFIX = "/api/v2";

function getApiV2Path(pathname: string): string | null {
  return pathname.startsWith(`${API_V2_PREFIX}/`) ? pathname.slice(API_V2_PREFIX.length) : null;
}

export async function createMockServer(options: MockServerOptions = {}): Promise<MockServerInstance> {
  const host = options.host ?? process.env.NIA_TEST_HOST ?? "0.0.0.0";
  const port = options.port ?? Number(process.env.NIA_TEST_PORT ?? 8787);
  const stateDir = options.stateDir ?? process.env.NIA_TEST_STATE_DIR ?? import.meta.dir;
  const uiDir = options.uiDir ?? join(import.meta.dir, "ui");

  const stateStore = await StateStore.create(stateDir);
  const wsHub = new WsHub();
  const tickets = new TicketStore(options.ticketTtlMs ?? 30_000);

  const server = Bun.serve<ConnectionData>({
    hostname: host,
    port,
    fetch: async (request, bunServer) => {
      if (request.method === "OPTIONS") return noContent();

      const url = new URL(request.url);
      const apiPath = getApiV2Path(url.pathname);

      if (apiPath === "/ws") {
        return handleWsUpgrade(request, url, bunServer, tickets, wsHub);
      }

      const uiResponse = await handleUiRequest(url.pathname, uiDir);
      if (uiResponse) return uiResponse;

      const metaResponse = handleMetaRoutes(request, url);
      if (metaResponse) return metaResponse;

      if (!apiPath) return text("Not Found", 404);

      const adminResponse = await handleAdminRoute(request, url, apiPath, { stateStore, wsHub });
      if (adminResponse) return adminResponse;

      const apiResponse = handleApiV2Route(request, url, apiPath, {
        stateStore,
        tickets,
        port: bunServer.port ?? port,
      });
      if (apiResponse) return apiResponse;

      return text("Not Found", 404);
    },
    websocket: {
      open: (ws) => wsHub.onOpen(ws),
      close: (ws) => wsHub.onClose(ws),
      message: (ws, message) => wsHub.onMessage(ws, message),
      sendPings: true,
      idleTimeout: 60,
    },
  });

  return {
    server,
    stateStore,
    wsHub,
    tickets,
    port: server.port ?? port,
    stop: async () => {
      await stateStore.flush();
      server.stop(true);
    },
  };
}

function handleWsUpgrade(
  request: Request,
  url: URL,
  bunServer: Bun.Server<ConnectionData>,
  tickets: TicketStore,
  wsHub: WsHub,
): Response | undefined {
  const ticket = url.searchParams.get("ticket");
  let authKey: string | null = null;

  if (ticket) {
    const consumed = tickets.consume(ticket);
    if (!consumed) return text("Invalid or expired ticket", 401);
    authKey = consumed.authKey;
  } else {
    const token = extractBearerToken(request);
    if (!token) return text("Missing authentication (ticket or token required)", 401);
    authKey = token;
  }

  if (!isUnlimitedToken(authKey) && wsHub.getConnectionCountForAuth(authKey) >= 5) {
    return text("Connection limit reached (max 5)", 429);
  }

  const upgraded = bunServer.upgrade(request, {
    headers: CORS_HEADERS,
    data: {
      sessionId: randomUUID(),
      authKey,
      openedAt: Date.now(),
      subscriptions: new Set<WsEventType>(),
    },
  });

  return upgraded ? undefined : text("Upgrade failed", 500);
}
