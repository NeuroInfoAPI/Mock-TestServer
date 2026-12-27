import { NeuroInfoApiClient } from "@neuroinfoapi-client/bun";
import { isXFeedAccount, type ImportTarget, type XFeedAccount } from "../core/contracts";

const UPSTREAM_API_BASE_URL = "neuroinfoapi.dev/api/v2";

export interface ImportRequest {
  target: ImportTarget;
  token?: string;
  year?: number;
  week?: number;
  raw?: boolean;
  user?: XFeedAccount;
}

export type ImportResult =
  | { ok: true; data: unknown }
  | { ok: false; status: number; details: unknown; message: string };

type ClientCallResult<T> = { data: T | null; error: unknown | null };

function toImportError(error: unknown): Exclude<ImportResult, { ok: true }> {
  if (error && typeof error === "object") {
    const { status, message } = error as { status?: unknown; message?: unknown };
    if (typeof status === "number" && typeof message === "string") {
      return { ok: false, status, details: error, message };
    }
  }

  return {
    ok: false,
    status: 502,
    details: String(error),
    message: "Failed to reach upstream API",
  };
}

async function callUpstream<T>(
  token: string | undefined,
  call: (client: NeuroInfoApiClient) => Promise<ClientCallResult<T>>,
): Promise<ImportResult> {
  try {
    const client = new NeuroInfoApiClient(token?.trim() || undefined, {
      apiBaseUrl: UPSTREAM_API_BASE_URL,
      useTls: true,
    });
    const result = await call(client);
    return result.error ? toImportError(result.error) : { ok: true, data: result.data };
  } catch (error) {
    return toImportError(error);
  }
}

export async function importFromUpstream(input: ImportRequest): Promise<ImportResult> {
  switch (input.target) {
    case "stream":
      return callUpstream(undefined, (c) => c.getCurrentStream());

    case "streams":
      return callUpstream(input.token, (c) => c.getStreamArchive({ limit: 100 }));

    case "scheduleLatest":
      return callUpstream(undefined, (c) => c.getLatestSchedule());

    case "scheduleWeek":
      if (!Number.isInteger(input.week) || input.week! < 1 || input.week! > 53) {
        return { ok: false, status: 400, details: null, message: "week must be between 1 and 53" };
      }
      return callUpstream(input.token, (c) => c.getSchedule(input.week!, input.year));

    case "subathonCurrent":
      return callUpstream(undefined, (c) => c.getCurrentSubathons());

    case "subathonYear":
      if (!Number.isInteger(input.year)) {
        return { ok: false, status: 400, details: null, message: "year is required" };
      }
      return callUpstream(input.token, (c) => c.getSubathon(input.year!));

    case "devstreamtimes":
      return callUpstream(undefined, (c) => c.getDevstreamTimes());

    case "blogFeed":
      return callUpstream(input.token, (c) => c.getBlogFeed(Boolean(input.raw)));

    case "xFeed":
      if (!isXFeedAccount(input.user)) {
        return { ok: false, status: 400, details: null, message: "A supported X feed user is required" };
      }
      return callUpstream(input.token, (c) => c.getXFeed(input.user!));

    case "scheduleLinkedStreams":
      return callUpstream(undefined, (c) => c.getScheduleLinkedStreams());

    case "shopProducts":
      return callUpstream(input.token, (c) => c.getShopProducts());
  }
}
