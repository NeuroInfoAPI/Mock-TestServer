import { NeuroInfoApiClient } from "@neuroinfoapi-client/bun";
import {
  BlogFeedData,
  ImportTarget,
  isXFeedAccount,
  ScheduleLinkedStreamInfo,
  ScheduleResponse,
  ShopProduct,
  SubathonData,
  TwitchArchivedStream,
  TwitchStreamData,
  XFeedAccount,
  XFeedEntry,
} from "./contracts";

const API_BASE_URL = "neuroinfoapi.dev/api/v2";

export type ImportRequest = {
  target: ImportTarget;
  token: string;
  year?: number;
  week?: number;
  raw?: boolean;
  user?: XFeedAccount;
};

export type ImportResult =
  | { ok: true; data: unknown }
  | {
      ok: false;
      status: number;
      details: unknown;
      message: string;
    };

type ClientCallResult<T> = { data: T | null; error: unknown | null };

function createClient(token: string | null): NeuroInfoApiClient {
  const trimmedToken = token?.trim() || undefined;
  return new NeuroInfoApiClient(trimmedToken, { apiBaseUrl: API_BASE_URL, useTls: true });
}

function toImportError(error: unknown): Exclude<ImportResult, { ok: true }> {
  if (error && typeof error === "object") {
    const maybeStatus = (error as { status?: unknown }).status;
    const maybeMessage = (error as { message?: unknown }).message;
    if (typeof maybeStatus === "number" && typeof maybeMessage === "string") {
      return {
        ok: false,
        status: maybeStatus,
        details: error,
        message: maybeMessage,
      };
    }
  }

  return {
    ok: false,
    status: 502,
    details: String(error),
    message: "Failed to reach upstream API",
  };
}

function toImportResult<T>(result: ClientCallResult<T>): ImportResult {
  if (result.error) return toImportError(result.error);
  return { ok: true, data: result.data };
}

async function callWithClient<T>(
  token: string | null,
  call: (client: NeuroInfoApiClient) => Promise<ClientCallResult<T>>,
): Promise<ImportResult> {
  try {
    const client = createClient(token);
    const result = await call(client);
    return toImportResult(result);
  } catch (error) {
    return toImportError(error);
  }
}

export async function importFromUpstream(input: ImportRequest): Promise<ImportResult> {
  switch (input.target) {
    case "stream":
      return callWithClient(null, (client) => client.getCurrentStream());

    case "streams":
      return callWithClient(input.token, (client) => client.getStreamArchive({ limit: 100 }));

    case "scheduleLatest":
      return callWithClient(null, (client) => client.getLatestSchedule());

    case "scheduleWeek": {
      if (!Number.isInteger(input.week) || input.week! < 1 || input.week! > 53) {
        return {
          ok: false,
          status: 400,
          details: null,
          message: "week must be between 1 and 53",
        };
      }
      return callWithClient(input.token, (client) => client.getSchedule(input.week!, input.year));
    }

    case "subathonCurrent":
      return callWithClient(null, (client) => client.getCurrentSubathons());

    case "subathonYear": {
      if (!Number.isInteger(input.year)) {
        return {
          ok: false,
          status: 400,
          details: null,
          message: "year is required",
        };
      }
      return callWithClient(input.token, (client) => client.getSubathon(input.year!));
    }

    case "devstreamtimes":
      return callWithClient(null, (client) => client.getDevstreamTimes());

    case "blogFeed":
      return callWithClient(input.token, (client) => client.getBlogFeed(!!input.raw));

    case "xFeed":
      if (!isXFeedAccount(input.user)) return { ok: false, status: 400, details: null, message: "A supported X feed user is required" };
      return callWithClient(input.token, (client) => client.getXFeed(input.user!));

    case "scheduleLinkedStreams":
      return callWithClient(null, (client) => client.getScheduleLinkedStreams());

    case "shopProducts":
      return callWithClient(input.token, (client) => client.getShopProducts());

    default:
      return {
        ok: false,
        status: 400,
        details: null,
        message: `Unsupported import target: ${String(input.target)}`,
      };
  }
}

export function asTwitchStreamData(value: unknown): TwitchStreamData | null {
  if (!value || typeof value !== "object") return null;
  if (typeof (value as { isLive?: unknown }).isLive !== "boolean") return null;
  return value as TwitchStreamData;
}

export function asTwitchArchivedStreams(value: unknown): TwitchArchivedStream[] | null {
  if (!Array.isArray(value)) return null;
  for (const stream of value) {
    if (!stream || typeof stream.streamId !== "string" || !Number.isFinite(stream.startedAt)) return null;
    if (stream.endedAt !== null && !Number.isFinite(stream.endedAt)) return null;
    if (typeof stream.title !== "string" || !Array.isArray(stream.games)) return null;
    if (stream.vod !== null && (typeof stream.vod?.id !== "string" || typeof stream.vod?.isAvailable !== "boolean")) return null;
  }
  return value as TwitchArchivedStream[];
}

export function asScheduleResponse(value: unknown): ScheduleResponse | null {
  if (!value || typeof value !== "object") return null;
  const schedule = value as ScheduleResponse;
  if (!Array.isArray(schedule.schedule)) return null;
  return {
    ...schedule,
    schedule: schedule.schedule.map((entry) => ({
      ...entry,
      segments: Array.isArray(entry.segments) ? entry.segments : [],
    })),
  };
}

export function asSubathonArray(value: unknown): SubathonData[] | null {
  if (!Array.isArray(value)) return null;
  return value as SubathonData[];
}

export function asSubathonData(value: unknown): SubathonData | null {
  if (!value || typeof value !== "object") return null;
  return value as SubathonData;
}

export function asNumberArray(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  if (!value.every((entry) => typeof entry === "number")) return null;
  return value as number[];
}

export function asBlogFeedData(value: unknown): BlogFeedData | null {
  if (!value || typeof value !== "object") return null;
  if (!Array.isArray((value as { entries?: unknown }).entries)) return null;
  return value as BlogFeedData;
}

export function asXFeedEntries(value: unknown): XFeedEntry[] | null {
  if (!Array.isArray(value)) return null;
  for (const entry of value) {
    if (!entry || typeof entry.id !== "string" || !["tweet", "reply", "retweet"].includes(entry.type)) return null;
    if (typeof entry.author?.username !== "string" || typeof entry.url !== "string" || typeof entry.content !== "string") return null;
    if (!Number.isFinite(entry.createdTimestamp) || !Array.isArray(entry.media)) return null;
  }
  return value as XFeedEntry[];
}

export function asScheduleLinkedStreams(value: unknown): ScheduleLinkedStreamInfo[] | null {
  if (!Array.isArray(value)) return null;
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return null;
    if (entry.status !== "live" && entry.status !== "waiting") return null;
    if (entry.linkType !== "on" && entry.linkType !== "collab") return null;
    if (typeof entry.channel?.id !== "string" || typeof entry.channel?.name !== "string") return null;
    if (entry.channel.profileImageUrl != null && typeof entry.channel.profileImageUrl !== "string") return null;
    if (!entry.scheduleEntry || typeof entry.scheduleEntry !== "object") return null;
    if (typeof entry.stream?.isLive !== "boolean") return null;
  }
  return value as ScheduleLinkedStreamInfo[];
}

export function asShopProducts(value: unknown): ShopProduct[] | null {
  if (!Array.isArray(value)) return null;
  for (const product of value) {
    if (!product || typeof product !== "object") return null;
    if (typeof product.id !== "string" || !/^\d{1,20}$/.test(product.id)) return null;
    if (typeof product.title !== "string" || !Array.isArray(product.variants)) return null;
  }
  return value as ShopProduct[];
}
