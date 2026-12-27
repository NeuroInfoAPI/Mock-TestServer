import type {
  BlogEntryBodySection,
  BlogFeedData,
  BlogFeedEntry,
  ScheduleEntry,
  ScheduleLatestResponse,
  ScheduleLinkedStreamInfo,
  ScheduleResponse,
  ScheduleSearchCursor,
  ScheduleSearchResponse,
  ScheduleSearchResultItem,
  ScheduleStatus,
  ScheduleWeeksResponse,
  ShopMoney,
  ShopProduct,
  SubathonData,
  SubathonGoal,
  SubathonYearsResponse,
  TwitchArchivedStream,
  TwitchChannel,
  TwitchOfflineStreamData,
  TwitchStreamData,
  TwitchStreamState,
  TwitchVod,
  WsEventDataMap,
  WsEventType,
  WsInvalidReason,
  XFeedAccount,
  XFeedEntry,
} from "@neuroinfoapi-client/bun";

export type {
  BlogEntryBodySection,
  BlogFeedData,
  BlogFeedEntry,
  ScheduleEntry,
  ScheduleLatestResponse,
  ScheduleLinkedStreamInfo,
  ScheduleResponse,
  ScheduleSearchCursor,
  ScheduleSearchResponse,
  ScheduleSearchResultItem,
  ScheduleStatus,
  ScheduleWeeksResponse,
  ShopMoney,
  ShopProduct,
  SubathonData,
  SubathonGoal,
  SubathonYearsResponse,
  TwitchArchivedStream,
  TwitchChannel,
  TwitchOfflineStreamData,
  TwitchStreamData,
  TwitchStreamState,
  TwitchVod,
  WsEventDataMap,
  WsEventType,
  WsInvalidReason,
  XFeedAccount,
  XFeedEntry,
};

export type ScheduleDayType = ScheduleEntry["type"];

export const ALL_SCHEDULE_STATUSES = ["auto_twitch", "auto_discord", "confirmed"] as const satisfies readonly ScheduleStatus[];

export const ALL_SCHEDULE_DAY_TYPES = ["normal", "offline", "canceled", "TBD", "unknown"] as const satisfies readonly ScheduleDayType[];

export const ALL_EVENT_TYPES = [
  "shopProductsUpdate",
  "blogFeedUpdate",
  "xFeedNewEntries",
  "xFeedUpdate",
  "scheduleUpdate",
  "subathonUpdate",
  "subathonGoalUpdate",
  "streamOnline",
  "streamUpdate",
  "streamOffline",
  "secretneuroaccountOnline",
  "scheduleLinkedStreamOnline",
  "scheduleLinkedStreamUpdate",
  "scheduleLinkedStreamOffline",
  "streamRaidIncoming",
  "streamRaidOutgoing",
] as const satisfies readonly WsEventType[];

export const ALL_X_FEED_ACCOUNTS = ["NeurosamaAI", "EvilNeuroAI", "Vedal987"] as const satisfies readonly XFeedAccount[];

export const ALL_IMPORT_TARGETS = [
  "stream",
  "streams",
  "scheduleLatest",
  "scheduleWeek",
  "subathonCurrent",
  "subathonYear",
  "devstreamtimes",
  "blogFeed",
  "xFeed",
  "scheduleLinkedStreams",
  "shopProducts",
] as const;

export type ImportTarget = (typeof ALL_IMPORT_TARGETS)[number];

export function isXFeedAccount(value: unknown): value is XFeedAccount {
  return typeof value === "string" && (ALL_X_FEED_ACCOUNTS as readonly string[]).includes(value);
}

export function isWsEventType(value: unknown): value is WsEventType {
  return typeof value === "string" && (ALL_EVENT_TYPES as readonly string[]).includes(value);
}

export function isImportTarget(value: unknown): value is ImportTarget {
  return typeof value === "string" && (ALL_IMPORT_TARGETS as readonly string[]).includes(value);
}

export interface MockState {
  version: 1;
  updatedAt: number;
  twitch: {
    stream: TwitchStreamState;
    streams: TwitchArchivedStream[];
    scheduleLinkedStreams: ScheduleLinkedStreamInfo[];
  };
  schedule: {
    weeks: Record<string, ScheduleResponse>;
    latestKey: string | null;
    devstreamtimes: number[];
  };
  subathon: {
    byYear: Record<string, SubathonData>;
  };
  blog: {
    feed: BlogFeedData;
  };
  xFeed: Record<XFeedAccount, XFeedEntry[]>;
  shop: {
    products: ShopProduct[];
  };
}

export type ApiErrorCode =
  | "AP1"
  | "AP3"
  | "AP4"
  | "SC1"
  | "SC2"
  | "SC3"
  | "SC4"
  | "VD1"
  | "VD2"
  | "VD3"
  | "SB1"
  | "SB2"
  | "SB3"
  | "SB4"
  | "SH1"
  | "SH2"
  | "AU1"
  | "AU2"
  | "RL2"
  | "RL3"
  | "RL4"
  | "RL5"
  | "RL6"
  | "RL7"
  | "RL8";

export interface ApiErrorPayload {
  error: {
    code: ApiErrorCode;
    message: string;
    timestamp: number;
    path: string;
  };
}

export interface ConnectionData {
  sessionId: string;
  authKey: string;
  openedAt: number;
  subscriptions: Set<WsEventType>;
}
