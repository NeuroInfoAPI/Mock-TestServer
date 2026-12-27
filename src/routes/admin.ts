import {
  ALL_EVENT_TYPES,
  ALL_SCHEDULE_STATUSES,
  isImportTarget,
  isWsEventType,
  isXFeedAccount,
  type BlogFeedData,
  type ImportTarget,
  type MockState,
  type ScheduleLinkedStreamInfo,
  type ScheduleResponse,
  type ScheduleStatus,
  type ShopProduct,
  type SubathonData,
  type TwitchArchivedStream,
  type TwitchStreamData,
  type WsEventType,
  type XFeedAccount,
  type XFeedEntry,
} from "../core/contracts";
import { getScheduleKey } from "../core/defaults";
import { json, parseJsonBody } from "../core/http";
import { importFromUpstream } from "../services/upstream";
import type { StateStore } from "../state/store";
import type { WsHub } from "../ws/hub";

export interface AdminContext {
  stateStore: StateStore;
  wsHub: WsHub;
}

function broadcastShopIfChanged(wsHub: WsHub, previous: ShopProduct[], next: ShopProduct[]): void {
  if (JSON.stringify(previous) === JSON.stringify(next)) return;
  wsHub.broadcast("shopProductsUpdate", { products: next });
}

function updateXFeedAndBroadcast(stateStore: StateStore, wsHub: WsHub, user: XFeedAccount, entries: XFeedEntry[]): void {
  const previousIds = new Set(stateStore.getSnapshot().xFeed[user].map((entry) => entry.id));
  stateStore.setXFeed(user, entries);
  const newEntries = entries.filter((entry) => !previousIds.has(entry.id));
  if (newEntries.length > 0) {
    const eventData = { user, entries: newEntries };
    wsHub.broadcast("xFeedNewEntries", eventData);
    wsHub.broadcast("xFeedUpdate", eventData);
  }
}

export async function handleAdminRoute(request: Request, url: URL, path: string, ctx: AdminContext): Promise<Response | null> {
  if (!path.startsWith("/__test/")) return null;

  const { stateStore, wsHub } = ctx;
  const key = `${request.method} ${path}`;

  switch (key) {
    case "GET /__test/state":
      return json({
        state: stateStore.getSnapshot(),
        ws: {
          clients: wsHub.getConnectionCount(),
          eventSubscriptions: wsHub.getSubscriptionCounts(),
        },
        events: [...ALL_EVENT_TYPES],
      });

    case "PUT /__test/state": {
      const body = await parseJsonBody<{ state?: MockState } | MockState>(request);
      const nextState = body && typeof body === "object" && "state" in body ? body.state : body;
      if (!nextState || typeof nextState !== "object") return json({ error: "Invalid payload" }, 400);

      stateStore.replaceState(nextState as MockState);
      return json({ ok: true });
    }

    case "POST /__test/reset":
      stateStore.resetToDefaults();
      return json({ ok: true });

    case "PATCH /__test/twitch/stream": {
      const body = await parseJsonBody<TwitchStreamData>(request);
      if (!body || typeof body !== "object") return json({ error: "Invalid payload" }, 400);

      stateStore.setStream(body);
      return json({ ok: true });
    }

    case "PUT /__test/twitch/streams": {
      const body = await parseJsonBody<TwitchArchivedStream[]>(request);
      if (!Array.isArray(body)) return json({ error: "Invalid payload" }, 400);

      stateStore.setStreams(body);
      return json({ ok: true });
    }

    case "PUT /__test/twitch/scheduleLinkedStreams": {
      const body = await parseJsonBody<ScheduleLinkedStreamInfo[]>(request);
      if (!Array.isArray(body)) return json({ error: "Invalid payload" }, 400);

      stateStore.setScheduleLinkedStreams(body);
      return json({ ok: true });
    }

    case "PUT /__test/shop/products": {
      const products = await parseJsonBody<ShopProduct[]>(request);
      if (!Array.isArray(products)) return json({ error: "Invalid payload" }, 400);

      const previous = stateStore.getSnapshot().shop.products;
      stateStore.setShopProducts(products);
      broadcastShopIfChanged(wsHub, previous, products);
      return json({ ok: true });
    }

    case "POST /__test/schedule": {
      const body = await parseJsonBody<{
        year: number;
        week: number;
        schedule: ScheduleResponse["schedule"];
        status?: ScheduleStatus;
        imageUrl?: string | null;
        setAsLatest?: boolean;
      }>(request);

      if (!body || !Number.isInteger(body.year) || !Number.isInteger(body.week) || !Array.isArray(body.schedule)) {
        return json({ error: "Invalid payload" }, 400);
      }

      const status = body.status && (ALL_SCHEDULE_STATUSES as readonly string[]).includes(body.status) ? body.status : "auto_twitch";
      const previous = stateStore.getSnapshot().schedule.weeks[getScheduleKey(body.year, body.week)];

      const schedule: ScheduleResponse = {
        year: body.year,
        week: body.week,
        schedule: body.schedule.map((entry) => ({
          ...entry,
          segments: Array.isArray(entry.segments) ? entry.segments : [],
        })),
        status,
        imageUrl: body.imageUrl === undefined ? (previous?.imageUrl ?? null) : body.imageUrl,
      };

      stateStore.upsertSchedule(schedule, Boolean(body.setAsLatest));
      wsHub.broadcast("scheduleUpdate", schedule);
      return json({ ok: true, schedule });
    }

    case "DELETE /__test/schedule": {
      const year = Number.parseInt(url.searchParams.get("year") ?? "", 10);
      const week = Number.parseInt(url.searchParams.get("week") ?? "", 10);
      if (!Number.isInteger(year) || !Number.isInteger(week)) {
        return json({ error: "year and week are required" }, 400);
      }

      return json({ ok: stateStore.deleteSchedule(year, week) });
    }

    case "PUT /__test/schedule/devstreamtimes": {
      const body = await parseJsonBody<number[]>(request);
      if (!Array.isArray(body) || body.some((n) => typeof n !== "number" || !Number.isFinite(n))) {
        return json({ error: "Invalid payload" }, 400);
      }

      stateStore.setDevstreamTimes(body);
      return json({ ok: true });
    }

    case "PATCH /__test/subathon": {
      const body = await parseJsonBody<SubathonData>(request);
      if (!body || !Number.isInteger(body.year) || typeof body.name !== "string") {
        return json({ error: "Invalid payload" }, 400);
      }

      stateStore.upsertSubathon(body);
      wsHub.broadcast("subathonUpdate", body);
      return json({ ok: true });
    }

    case "DELETE /__test/subathon": {
      const year = Number.parseInt(url.searchParams.get("year") ?? "", 10);
      if (!Number.isInteger(year)) return json({ error: "year is required" }, 400);

      return json({ ok: stateStore.deleteSubathon(year) });
    }

    case "PUT /__test/blog/feed": {
      const feed = await parseJsonBody<BlogFeedData>(request);
      if (!feed || !Array.isArray(feed.entries)) return json({ error: "Invalid payload" }, 400);

      stateStore.setBlogFeed(feed);
      wsHub.broadcast("blogFeedUpdate", feed);
      return json({ ok: true });
    }

    case "PUT /__test/x-feed": {
      const body = await parseJsonBody<{ user: XFeedAccount; entries: XFeedEntry[] }>(request);
      if (!body || !isXFeedAccount(body.user)) return json({ error: "A supported X feed user is required" }, 400);
      if (!Array.isArray(body.entries)) return json({ error: "Invalid entries" }, 400);

      updateXFeedAndBroadcast(stateStore, wsHub, body.user, body.entries);
      return json({ ok: true });
    }

    case "POST /__test/emit": {
      const body = await parseJsonBody<{ eventType: WsEventType; eventData: unknown; timestamp?: number }>(request);
      if (!body || !isWsEventType(body.eventType)) return json({ error: "Invalid eventType" }, 400);

      const timestamp = Number.isFinite(body.timestamp) ? Number(body.timestamp) : Date.now();
      wsHub.broadcast(body.eventType, body.eventData as never, timestamp);
      return json({ ok: true, eventType: body.eventType, timestamp });
    }

    case "POST /__test/import":
      return handleUpstreamImport(request, ctx);

    default:
      return null;
  }
}

async function handleUpstreamImport(request: Request, { stateStore, wsHub }: AdminContext): Promise<Response> {
  const body = await parseJsonBody<{
    target: ImportTarget;
    token?: string;
    year?: number;
    week?: number;
    raw?: boolean;
    user?: XFeedAccount;
  }>(request);

  if (!body || !isImportTarget(body.target)) {
    return json({ error: "Invalid payload" }, 400);
  }

  const result = await importFromUpstream(body);
  if (!result.ok) {
    return json(
      {
        error: "Import failed",
        message: result.message,
        upstreamStatus: result.status,
        details: result.details,
      },
      result.status,
    );
  }

  switch (body.target) {
    case "stream":
      stateStore.setStream(result.data as TwitchStreamData);
      break;
    case "streams":
      stateStore.setStreams(result.data as TwitchArchivedStream[]);
      break;
    case "scheduleLatest":
      stateStore.upsertSchedule(result.data as ScheduleResponse, true);
      break;
    case "scheduleWeek":
      stateStore.upsertSchedule(result.data as ScheduleResponse, false);
      break;
    case "subathonCurrent":
      for (const subathon of result.data as SubathonData[]) stateStore.upsertSubathon(subathon);
      break;
    case "subathonYear":
      stateStore.upsertSubathon(result.data as SubathonData);
      break;
    case "devstreamtimes":
      stateStore.setDevstreamTimes(result.data as number[]);
      break;
    case "blogFeed": {
      const feed = result.data as BlogFeedData;
      stateStore.setBlogFeed(feed);
      wsHub.broadcast("blogFeedUpdate", feed);
      break;
    }
    case "xFeed":
      if (isXFeedAccount(body.user)) {
        updateXFeedAndBroadcast(stateStore, wsHub, body.user, result.data as XFeedEntry[]);
      }
      break;
    case "scheduleLinkedStreams":
      stateStore.setScheduleLinkedStreams(result.data as ScheduleLinkedStreamInfo[]);
      break;
    case "shopProducts": {
      const products = result.data as ShopProduct[];
      const previous = stateStore.getSnapshot().shop.products;
      stateStore.setShopProducts(products);
      broadcastShopIfChanged(wsHub, previous, products);
      break;
    }
  }

  return json({ ok: true, target: body.target });
}
