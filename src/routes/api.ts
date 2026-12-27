import {
  ALL_SCHEDULE_DAY_TYPES,
  isXFeedAccount,
  type BlogFeedData,
  type MockState,
  type ScheduleResponse,
  type ScheduleSearchResultItem,
  type TwitchArchivedStream,
  type TwitchVod,
} from "../core/contracts";
import { compareYearWeek, getIsoWeekAndYear, getScheduleKey } from "../core/defaults";
import { isApiErrorCode } from "../core/errors";
import { apiError, hasRepeatedParam, json, parseIntParam, requireBearerToken } from "../core/http";
import { convertShopProduct, parseShopCurrency } from "../services/shop";
import type { StateStore } from "../state/store";
import type { TicketStore } from "../ws/tickets";

const DEFAULT_STREAM_ARCHIVE_LIMIT = 25;

const VOD_DEPRECATION_HEADERS = {
  Deprecation: "true",
  Link: '<https://docs.neuroinfoapi.dev/>; rel="deprecation"',
};

export interface ApiContext {
  stateStore: StateStore;
  tickets: TicketStore;
  port: number;
}

export function handleMetaRoutes(request: Request, url: URL): Response | null {
  if (request.method !== "GET") return null;

  if (url.pathname === "/health") {
    return json({ status: "ok", service: "nia-mock-test-server" });
  }

  if (url.pathname === "/api/info") {
    return json({
      data: {
        latestVersion: "v2",
        versions: {
          v2: {
            status: "current",
            docsUrl: "https://neuroinfoapi.dev/api/docs",
          },
        },
      },
    });
  }

  if (url.pathname === "/api/test/geterror") {
    const code = url.searchParams.get("code");
    if (!isApiErrorCode(code)) return json({ error: "Not Found" }, 404);
    return apiError(code, 418);
  }

  return null;
}

export function handleApiV2Route(request: Request, url: URL, path: string, ctx: ApiContext): Response | null {
  if (request.method !== "GET") return null;

  switch (path) {
    case "/ws/ticket": {
      const auth = requireBearerToken(request, url.pathname);
      if ("response" in auth) return auth.response;

      const ticket = ctx.tickets.issue(auth.token);
      return json(
        {
          data: {
            ticket,
            expiresIn: ctx.tickets.ttlSeconds,
            usage: `Connect with ws://localhost:${ctx.port}/api/v2/ws?ticket=<ticket>`,
          },
        },
        200,
        { "Cache-Control": "no-store, no-cache, must-revalidate" },
      );
    }

    case "/twitch/stream":
      return json(ctx.stateStore.getSnapshot().twitch.stream, 200, { "Cache-Control": "public, max-age=30" });

    case "/twitch/scheduleLinkedStreams":
      return json(ctx.stateStore.getSnapshot().twitch.scheduleLinkedStreams, 200, { "Cache-Control": "public, max-age=5" });

    case "/twitch/streams":
      return handleTwitchStreams(request, url, ctx.stateStore);

    case "/twitch/vods":
      return handleTwitchVods(request, url, ctx.stateStore);

    case "/twitch/vod":
      return handleTwitchVod(request, url, ctx.stateStore);

    case "/schedule":
      return handleScheduleWeek(request, url, ctx.stateStore);

    case "/schedule/latest":
      return handleScheduleLatest(ctx.stateStore);

    case "/schedule/weeks":
      return json(makeScheduleWeeksIndex(ctx.stateStore.getSnapshot()), 200, { "Cache-Control": "public, max-age=300" });

    case "/schedule/search":
      return handleScheduleSearch(request, url, ctx.stateStore);

    case "/devstream/times":
      return json(ctx.stateStore.getSnapshot().schedule.devstreamtimes, 200, { "Cache-Control": "public, max-age=300" });

    case "/subathon/current":
      return handleSubathonCurrent(ctx.stateStore);

    case "/subathon/years":
      return json(makeSubathonYears(ctx.stateStore.getSnapshot()), 200, { "Cache-Control": "public, max-age=300" });

    case "/subathon":
      return url.searchParams.has("year")
        ? handleSubathonYear(request, url, ctx.stateStore)
        : handleSubathonCurrent(ctx.stateStore);

    case "/blog":
    case "/blog/feed": {
      const auth = requireBearerToken(request, url.pathname);
      if ("response" in auth) return auth.response;

      const includeRaw = url.searchParams.get("raw") === "true";
      const feed = makeBlogFeedResponse(ctx.stateStore.getSnapshot().blog.feed, includeRaw);
      return json(feed, 200, { "Cache-Control": "private, max-age=300" });
    }

    case "/x-feed": {
      const auth = requireBearerToken(request, url.pathname);
      if ("response" in auth) return auth.response;

      const user = url.searchParams.get("user");
      if (!isXFeedAccount(user)) {
        return json(
          { error: { code: "INVALID_USER", message: "A supported X feed user is required", timestamp: Date.now(), path: url.pathname } },
          400,
        );
      }

      return json(ctx.stateStore.getSnapshot().xFeed[user], 200, { "Cache-Control": "private, max-age=300" });
    }

    case "/shop/products":
    case "/shop/product":
      return handleShop(request, url, path === "/shop/product", ctx.stateStore);

    default:
      return null;
  }
}

function handleTwitchStreams(request: Request, url: URL, stateStore: StateStore): Response {
  const auth = requireBearerToken(request, url.pathname);
  if ("response" in auth) return auth.response;

  const streamId = url.searchParams.get("streamId");
  const vodId = url.searchParams.get("vodId");
  const limit = parseIntParam(url, "limit", 1, 100);
  const before = parseIntParam(url, "before", 0);
  if (streamId === "" || vodId === "" || limit === undefined || before === undefined) {
    return apiError("AP4", 400, url.pathname);
  }

  const streams = stateStore.getSnapshot().twitch.streams;
  const cache = { "Cache-Control": "private, max-age=60" };

  if (vodId || streamId) {
    const stream = vodId ? streams.find((entry) => entry.vod?.id === vodId) : streams.find((entry) => entry.streamId === streamId);
    if (!stream) return apiError("VD3", 404, url.pathname);
    return json(stream, 200, cache);
  }

  const page = streams
    .filter((entry) => before === null || entry.startedAt < before)
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, limit ?? DEFAULT_STREAM_ARCHIVE_LIMIT);
  return json(page, 200, cache);
}

function handleTwitchVods(request: Request, url: URL, stateStore: StateStore): Response {
  const auth = requireBearerToken(request, url.pathname);
  if ("response" in auth) return auth.response;

  const vods = getAvailableVods(stateStore.getSnapshot().twitch.streams);
  if (vods.length === 0) return apiError("VD2", 404, url.pathname, VOD_DEPRECATION_HEADERS);
  return json(vods, 200, { "Cache-Control": "public, max-age=900", ...VOD_DEPRECATION_HEADERS });
}

function handleTwitchVod(request: Request, url: URL, stateStore: StateStore): Response {
  const auth = requireBearerToken(request, url.pathname);
  if ("response" in auth) return auth.response;

  const streamId = String(url.searchParams.get("streamId") || url.searchParams.get("id") || "").trim();
  if (!streamId) return apiError("VD1", 400, url.pathname, VOD_DEPRECATION_HEADERS);

  const vod = getAvailableVods(stateStore.getSnapshot().twitch.streams).find((entry) => entry.streamId === streamId);
  if (!vod) return apiError("VD1", 404, url.pathname, VOD_DEPRECATION_HEADERS);
  return json(vod, 200, { "Cache-Control": "public, max-age=3600", ...VOD_DEPRECATION_HEADERS });
}

function handleScheduleWeek(request: Request, url: URL, stateStore: StateStore): Response {
  const auth = requireBearerToken(request, url.pathname);
  if ("response" in auth) return auth.response;

  const currentYear = getIsoWeekAndYear(new Date()).year;
  const week = Number.parseInt(url.searchParams.get("week") ?? "", 10);
  const year = Number.parseInt(url.searchParams.get("year") ?? String(currentYear), 10);

  if (!Number.isInteger(week) || !Number.isInteger(year) || week < 1 || week > 53 || year < 2023 || year > currentYear) {
    return apiError("SC2", 400, url.pathname);
  }

  const schedule = stateStore.getSnapshot().schedule.weeks[getScheduleKey(year, week)];
  if (!schedule) return apiError("SC1", 404, url.pathname);
  return json(schedule, 200, { "Cache-Control": "public, max-age=1800" });
}

function handleScheduleLatest(stateStore: StateStore): Response {
  const state = stateStore.getSnapshot();
  const latest = latestScheduleFromState(state);
  if (!latest) return apiError("SC1", 404);

  const hasActiveSubathon = Object.values(state.subathon.byYear).some((entry) => entry.isActive);
  return json({ ...latest, hasActiveSubathon }, 200, { "Cache-Control": "public, max-age=60" });
}

function handleScheduleSearch(request: Request, url: URL, stateStore: StateStore): Response {
  const auth = requireBearerToken(request, url.pathname);
  if ("response" in auth) return auth.response;

  const query = (url.searchParams.get("query") ?? "").trim();
  if (!query) return apiError("SC3", 400, url.pathname);
  if (query.length < 3) return apiError("SC4", 400, url.pathname);

  const limit = parseIntParam(url, "limit", 1, 100);
  const yearFilter = parseIntParam(url, "year", 2023);
  const sortRaw = url.searchParams.get("sort") ?? "desc";
  const typeFilter = url.searchParams.get("type");
  const cursorYearRaw = url.searchParams.get("cursorYear");
  const cursorWeekRaw = url.searchParams.get("cursorWeek");

  if (limit === undefined || yearFilter === undefined) return apiError("SC2", 400, url.pathname);
  if (sortRaw !== "asc" && sortRaw !== "desc") return apiError("SC2", 400, url.pathname);
  if (typeFilter != null && !(ALL_SCHEDULE_DAY_TYPES as readonly string[]).includes(typeFilter)) {
    return apiError("SC2", 400, url.pathname);
  }

  const hasCursor = cursorYearRaw != null || cursorWeekRaw != null;
  let cursor: { year: number; week: number } | null = null;
  if (hasCursor) {
    if (cursorYearRaw == null || cursorWeekRaw == null) return apiError("SC2", 400, url.pathname);
    const year = Number.parseInt(cursorYearRaw, 10);
    const week = Number.parseInt(cursorWeekRaw, 10);
    if (!Number.isInteger(year) || !Number.isInteger(week) || year < 2023 || week < 1 || week > 53) {
      return apiError("SC2", 400, url.pathname);
    }
    cursor = { year, week };
  }

  const sort = sortRaw;
  const maxResults = limit ?? 25;
  const state = stateStore.getSnapshot();

  const weeks = Object.values(state.schedule.weeks)
    .filter((w) => yearFilter === null || w.year === yearFilter)
    .sort((a, b) => (sort === "asc" ? compareYearWeek(a, b) : compareYearWeek(b, a)))
    .filter((w) => {
      if (!cursor) return true;
      const cmp = compareYearWeek(w, cursor);
      return sort === "asc" ? cmp > 0 : cmp < 0;
    });

  const lowered = query.toLowerCase();
  const matches: ScheduleSearchResultItem[] = [];
  for (const week of weeks) {
    const matchedEntries = week.schedule.filter((entry) => {
      if (typeFilter != null && entry.type !== typeFilter) return false;
      return String(entry.message || "").toLowerCase().includes(lowered);
    });
    if (matchedEntries.length === 0) continue;

    matches.push({
      foundDays: [...new Set(matchedEntries.map((entry) => entry.day))].sort((a, b) => a - b),
      data: {
        year: week.year,
        week: week.week,
        schedule: matchedEntries,
        status: week.status,
        imageUrl: week.imageUrl,
      },
    });
  }

  const results = matches.slice(0, maxResults);
  const tail = matches.length > maxResults ? results[results.length - 1] : null;
  const nextCursor = tail ? { year: tail.data.year, week: tail.data.week } : null;

  return json({ nextCursor, results }, 200, { "Cache-Control": "public, max-age=30" });
}

function handleSubathonCurrent(stateStore: StateStore): Response {
  const active = Object.values(stateStore.getSnapshot().subathon.byYear)
    .filter((entry) => entry.isActive)
    .sort((a, b) => b.year - a.year);

  if (active.length === 0) return apiError("SB1", 404);
  return json(active, 200, { "Cache-Control": "public, max-age=60" });
}

function handleSubathonYear(request: Request, url: URL, stateStore: StateStore): Response {
  const auth = requireBearerToken(request, url.pathname);
  if ("response" in auth) return auth.response;

  const yearRaw = url.searchParams.get("year");
  if (!yearRaw || yearRaw.trim().length === 0) return apiError("SB2", 400, url.pathname);

  const year = Number.parseInt(yearRaw, 10);
  if (!Number.isInteger(year) || year > new Date().getFullYear()) return apiError("SB3", 400, url.pathname);

  const subathon = stateStore.getSnapshot().subathon.byYear[String(year)];
  if (!subathon) return apiError("SB4", 404, url.pathname);
  return json(subathon, 200, { "Cache-Control": "private, max-age=300" });
}

function handleShop(request: Request, url: URL, single: boolean, stateStore: StateStore): Response {
  const auth = requireBearerToken(request, url.pathname);
  if ("response" in auth) return auth.response;

  const noStore = { "Cache-Control": "no-store" };
  if (hasRepeatedParam(url, "currency", "id")) return apiError("AP4", 400, url.pathname, noStore);

  const currency = parseShopCurrency(url);
  if (currency === undefined) return apiError("AP4", 400, url.pathname, noStore);

  const products = stateStore.getSnapshot().shop.products;
  const cache = { "Cache-Control": "private, max-age=30" };
  if (!single) {
    return json(
      products.map((product) => convertShopProduct(product, currency)),
      200,
      cache,
    );
  }

  const id = url.searchParams.get("id") ?? "";
  if (!/^\d{1,20}$/.test(id)) return apiError("AP4", 400, url.pathname, noStore);

  const product = products.find((entry) => entry.id === id);
  if (!product) return apiError("SH1", 404, url.pathname, noStore);
  return json(convertShopProduct(product, currency), 200, cache);
}

function latestScheduleFromState(state: MockState): ScheduleResponse | null {
  if (state.schedule.latestKey && state.schedule.weeks[state.schedule.latestKey]) {
    return state.schedule.weeks[state.schedule.latestKey];
  }
  return Object.values(state.schedule.weeks).sort((a, b) => compareYearWeek(b, a))[0] ?? null;
}

function makeSubathonYears(state: MockState): Record<number, string> {
  const years: Record<number, string> = {};
  for (const year of Object.keys(state.subathon.byYear)
    .map(Number)
    .filter(Number.isInteger)
    .sort((a, b) => a - b)) {
    const entry = state.subathon.byYear[String(year)];
    if (entry) years[year] = entry.name;
  }
  return years;
}

function makeScheduleWeeksIndex(state: MockState): Record<number, number[]> {
  const grouped = new Map<number, Set<number>>();
  for (const schedule of Object.values(state.schedule.weeks)) {
    let weeks = grouped.get(schedule.year);
    if (!weeks) {
      weeks = new Set<number>();
      grouped.set(schedule.year, weeks);
    }
    weeks.add(schedule.week);
  }

  const result: Record<number, number[]> = {};
  for (const year of [...grouped.keys()].sort((a, b) => a - b)) {
    result[year] = [...grouped.get(year)!].sort((a, b) => a - b);
  }
  return result;
}

function makeBlogFeedResponse(feed: BlogFeedData, includeRaw: boolean): BlogFeedData {
  if (includeRaw) return feed;
  return {
    ...feed,
    entries: feed.entries.map(({ rawContent, ...entry }) => entry),
  };
}

function getAvailableVods(streams: TwitchArchivedStream[]): TwitchVod[] {
  return streams
    .flatMap((stream) => (stream.vod?.isAvailable ? [stream.vod] : []))
    .map(({ isAvailable, ...vod }) => vod)
    .sort((a, b) => b.createdAt - a.createdAt);
}
