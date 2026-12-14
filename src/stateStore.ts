import { dirname, join } from "node:path";
import { mkdir, readFile, rename } from "node:fs/promises";
import {
  ALL_X_FEED_ACCOUNTS,
  BlogFeedData,
  MockState,
  ScheduleLinkedStreamInfo,
  ScheduleResponse,
  ShopProduct,
  SubathonData,
  TwitchArchivedStream,
  TwitchStreamData,
  TwitchStreamState,
  TwitchVod,
  XFeedAccount,
  XFeedEntry,
} from "./contracts";
import {
  compareYearWeek,
  computeStreamScheduleEntries,
  createDefaultMockState,
  DEFAULT_MAIN_CHANNEL,
  deepClone,
  getScheduleKey,
  splitScheduleKey,
} from "./defaults";

export class StateStore {
  private readonly filePath: string;
  private state: MockState;
  private writeQueue: Promise<void> = Promise.resolve();

  private constructor(filePath: string, initialState: MockState) {
    this.filePath = filePath;
    this.state = initialState;
  }

  static async create(baseDir: string): Promise<StateStore> {
    const filePath = join(baseDir, "mock-state.json");
    const file = Bun.file(filePath);

    if (!(await file.exists())) {
      const defaults = createDefaultMockState();
      const store = new StateStore(filePath, defaults);
      await store.saveNow();
      return store;
    }

    try {
      const parsed = JSON.parse(await readFile(filePath, "utf8")) as MockState;
      if (!parsed || parsed.version !== 1) throw new Error("Unsupported state version");
      const sanitized = sanitizeState(parsed);
      const store = new StateStore(filePath, sanitized);
      if (stateNeedsPersistenceMigration(parsed, sanitized)) {
        await store.saveNow();
      }
      return store;
    } catch {
      const defaults = createDefaultMockState();
      const store = new StateStore(filePath, defaults);
      await store.saveNow();
      return store;
    }
  }

  getSnapshot(): MockState {
    return deepClone(this.state);
  }

  replaceState(nextState: MockState): void {
    this.state = sanitizeState(nextState);
    this.state.updatedAt = Date.now();
    this.saveQueued();
  }

  resetToDefaults(): void {
    this.state = createDefaultMockState();
    this.state.updatedAt = Date.now();
    this.saveQueued();
  }

  setStream(stream: TwitchStreamData): void {
    this.state.twitch.stream = normalizeStreamState(stream, this.state.schedule.weeks);
    this.bumpAndSave();
  }

  setStreams(streams: TwitchArchivedStream[]): void {
    this.state.twitch.streams = deepClone(streams);
    this.bumpAndSave();
  }

  setScheduleLinkedStreams(streams: ScheduleLinkedStreamInfo[]): void {
    this.state.twitch.scheduleLinkedStreams = deepClone(streams).map((entry) => ({
      ...entry,
      channel: { ...entry.channel, profileImageUrl: entry.channel.profileImageUrl ?? null },
    }));
    this.bumpAndSave();
  }

  setShopProducts(products: ShopProduct[]): void {
    this.state.shop.products = deepClone(products);
    this.bumpAndSave();
  }

  upsertSchedule(schedule: ScheduleResponse, setAsLatest: boolean): void {
    const key = getScheduleKey(schedule.year, schedule.week);
    this.state.schedule.weeks[key] = deepClone({
      ...schedule,
      imageUrl: schedule.imageUrl ?? null,
      schedule: schedule.schedule.map((entry) => ({
        ...entry,
        segments: Array.isArray(entry.segments) ? entry.segments : [],
      })),
    });
    if (setAsLatest || !this.state.schedule.latestKey) {
      this.state.schedule.latestKey = key;
    }
    this.ensureLatestKey();
    this.bumpAndSave();
  }

  setLatestSchedule(year: number, week: number): boolean {
    const key = getScheduleKey(year, week);
    if (!this.state.schedule.weeks[key]) return false;
    this.state.schedule.latestKey = key;
    this.bumpAndSave();
    return true;
  }

  deleteSchedule(year: number, week: number): boolean {
    const key = getScheduleKey(year, week);
    if (!this.state.schedule.weeks[key]) return false;
    delete this.state.schedule.weeks[key];
    if (this.state.schedule.latestKey === key) {
      this.state.schedule.latestKey = null;
      this.ensureLatestKey();
    }
    this.bumpAndSave();
    return true;
  }

  setDevstreamTimes(times: number[]): void {
    this.state.schedule.devstreamtimes = [...times].sort((a, b) => a - b);
    this.bumpAndSave();
  }

  upsertSubathon(subathon: SubathonData): void {
    this.state.subathon.byYear[String(subathon.year)] = deepClone(subathon);
    this.bumpAndSave();
  }

  deleteSubathon(year: number): boolean {
    const key = String(year);
    if (!this.state.subathon.byYear[key]) return false;
    delete this.state.subathon.byYear[key];
    this.bumpAndSave();
    return true;
  }

  setBlogFeed(feed: BlogFeedData): void {
    this.state.blog.feed = deepClone(feed);
    this.bumpAndSave();
  }

  setXFeed(user: XFeedAccount, entries: XFeedEntry[]): void {
    this.state.xFeed[user] = deepClone(entries);
    this.bumpAndSave();
  }

  async flush(): Promise<void> {
    await this.writeQueue;
  }

  private bumpAndSave(): void {
    this.state.updatedAt = Date.now();
    this.saveQueued();
  }

  private ensureLatestKey(): void {
    const keys = Object.keys(this.state.schedule.weeks);
    if (keys.length === 0) {
      this.state.schedule.latestKey = null;
      return;
    }

    if (this.state.schedule.latestKey && this.state.schedule.weeks[this.state.schedule.latestKey]) return;

    const latest = keys
      .map((key) => ({ key, value: splitScheduleKey(key) }))
      .filter((item): item is { key: string; value: { year: number; week: number } } => item.value != null)
      .sort((a, b) => compareYearWeek(b.value, a.value))[0];

    this.state.schedule.latestKey = latest?.key ?? null;
  }

  private saveQueued(): void {
    this.writeQueue = this.writeQueue.then(() => this.saveNow()).catch(() => this.saveNow());
  }

  private async saveNow(): Promise<void> {
    const targetDir = dirname(this.filePath);
    const tempPath = this.filePath + ".tmp";
    try {
      await mkdir(targetDir, { recursive: true });
    } catch (error: unknown) {
      if (!hasErrorCode(error, "EEXIST")) throw error;
    }

    const serialized = JSON.stringify(this.state, null, 2);
    await Bun.write(tempPath, serialized);
    await rename(tempPath, this.filePath);
  }
}

function stateNeedsPersistenceMigration(before: MockState, after: MockState): boolean {
  return JSON.stringify(before) !== JSON.stringify(after);
}

function hasErrorCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === code;
}

function sanitizeState(state: MockState): MockState {
  const next = deepClone(state);
  if (next.version !== 1) next.version = 1;
  if (!next.updatedAt) next.updatedAt = Date.now();

  if (!next.twitch) {
    next.twitch = createDefaultMockState().twitch;
  }
  if (!next.schedule) {
    next.schedule = createDefaultMockState().schedule;
  }
  if (!next.subathon) {
    next.subathon = createDefaultMockState().subathon;
  }
  if (!next.blog) {
    next.blog = createDefaultMockState().blog;
  }
  if (!next.shop || !Array.isArray(next.shop.products)) {
    next.shop = createDefaultMockState().shop;
  }

  next.schedule.weeks = migrateScheduleWeeks(next.schedule.weeks ?? {});
  next.schedule.latestKey = next.schedule.latestKey ?? null;
  next.schedule.devstreamtimes = Array.isArray(next.schedule.devstreamtimes) ? next.schedule.devstreamtimes : [];

  next.twitch.stream = normalizeStreamState(next.twitch.stream ?? { isLive: false }, next.schedule.weeks);
  next.twitch.streams = migrateStreamArchive(next.twitch);
  next.twitch.scheduleLinkedStreams = Array.isArray(next.twitch.scheduleLinkedStreams)
    ? next.twitch.scheduleLinkedStreams.map((entry) => ({
        ...entry,
        channel: { ...entry.channel, profileImageUrl: entry.channel.profileImageUrl ?? null },
        scheduleEntry: {
          ...entry.scheduleEntry,
          segments: Array.isArray(entry.scheduleEntry?.segments) ? entry.scheduleEntry.segments : [],
        },
      }))
    : [];

  next.subathon.byYear = next.subathon.byYear ?? {};
  next.blog.feed = normalizeBlogFeed(next.blog.feed) ?? createDefaultMockState().blog.feed;
  next.xFeed = next.xFeed ?? createDefaultMockState().xFeed;
  for (const user of ALL_X_FEED_ACCOUNTS) {
    if (!Array.isArray(next.xFeed[user])) next.xFeed[user] = [];
  }

  return next;
}

function normalizeBlogFeed(feed: unknown): BlogFeedData | null {
  if (!feed || typeof feed !== "object") return null;

  const maybeWrapped = feed as { data?: BlogFeedData };
  if (maybeWrapped.data && Array.isArray(maybeWrapped.data.entries)) {
    return maybeWrapped.data;
  }

  if (Array.isArray((feed as BlogFeedData).entries)) {
    return feed as BlogFeedData;
  }

  return null;
}

function migrateScheduleWeeks(weeks: Record<string, ScheduleResponse>): Record<string, ScheduleResponse> {
  const migrated: Record<string, ScheduleResponse> = {};

  for (const [key, schedule] of Object.entries(weeks)) {
    const legacy = schedule as ScheduleResponse & { isFinal?: boolean };
    const status = legacy.status ?? (legacy.isFinal ? "confirmed" : "auto_twitch");

    migrated[key] = {
      year: schedule.year,
      week: schedule.week,
      schedule: (schedule.schedule ?? []).map((entry) => ({
        ...entry,
        segments: Array.isArray(entry.segments) ? entry.segments : [],
      })),
      status,
      imageUrl: schedule.imageUrl ?? null,
    };
  }

  return migrated;
}

/** State files before the stream archive only stored `twitch.vods`; each VOD becomes an archived stream. */
function migrateStreamArchive(twitch: MockState["twitch"] & { vods?: TwitchVod[] }): TwitchArchivedStream[] {
  const legacyVods = twitch.vods;
  delete twitch.vods;

  if (Array.isArray(twitch.streams)) return twitch.streams;
  if (!Array.isArray(legacyVods)) return [];

  return legacyVods.map((vod) => ({
    streamId: vod.streamId,
    startedAt: vod.createdAt,
    endedAt: vod.createdAt + parseVodDurationMs(vod.duration),
    title: vod.title,
    games: [],
    vod: { ...vod, isAvailable: true },
  }));
}

/** Parses Twitch VOD durations such as `2h21m20s`. */
function parseVodDurationMs(duration: string): number {
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(duration);
  if (!match) return 0;
  const [, hours = "0", minutes = "0", seconds = "0"] = match;
  return ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000;
}

function normalizeStreamState(raw: TwitchStreamData, weeks: Record<string, ScheduleResponse>): TwitchStreamState {
  const cloned = deepClone(raw) as TwitchStreamData & { channel?: TwitchStreamState["channel"] };
  const channel = cloned.channel === undefined ? deepClone(DEFAULT_MAIN_CHANNEL) : cloned.channel;

  if (cloned.isLive) {
    const computed = computeStreamScheduleEntries(weeks, { isLive: true, startedAt: cloned.startedAt });
    return {
      isLive: true,
      id: cloned.id ?? "331913732989",
      title: cloned.title ?? "",
      game: cloned.game ?? { id: "509658", name: "Just Chatting" },
      language: cloned.language ?? "en",
      tags: Array.isArray(cloned.tags) ? cloned.tags : [],
      isMature: Boolean(cloned.isMature),
      viewerCount: typeof cloned.viewerCount === "number" ? cloned.viewerCount : 0,
      startedAt: typeof cloned.startedAt === "number" ? cloned.startedAt : Date.now(),
      thumbnailUrl: cloned.thumbnailUrl ?? "https://static-cdn.jtvnw.net/previews-ttv/live_user_vedal987-{width}x{height}.jpg",
      channel,
      currentScheduleEntry: cloned.currentScheduleEntry === undefined ? computed.currentScheduleEntry : cloned.currentScheduleEntry,
      nextScheduleEntry: cloned.nextScheduleEntry === undefined ? computed.nextScheduleEntry : cloned.nextScheduleEntry,
    };
  }

  const computed = computeStreamScheduleEntries(weeks, { isLive: false });
  return {
    isLive: false,
    title: cloned.title ?? null,
    game: cloned.game ?? null,
    language: cloned.language ?? null,
    tags: Array.isArray(cloned.tags) ? cloned.tags : null,
    isMature: typeof cloned.isMature === "boolean" ? cloned.isMature : null,
    channel,
    nextScheduleEntry: cloned.nextScheduleEntry === undefined ? computed.nextScheduleEntry : cloned.nextScheduleEntry,
  };
}
