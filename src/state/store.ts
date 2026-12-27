import { mkdir, rename } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  ALL_X_FEED_ACCOUNTS,
  type BlogFeedData,
  type MockState,
  type ScheduleLinkedStreamInfo,
  type ScheduleResponse,
  type ShopProduct,
  type SubathonData,
  type TwitchArchivedStream,
  type TwitchStreamData,
  type TwitchStreamState,
  type XFeedAccount,
  type XFeedEntry,
} from "../core/contracts";
import {
  compareYearWeek,
  computeStreamScheduleEntries,
  createDefaultMockState,
  DEFAULT_MAIN_CHANNEL,
  deepClone,
  getScheduleKey,
  splitScheduleKey,
} from "../core/defaults";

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

    if (await file.exists()) {
      try {
        const parsed = (await file.json()) as MockState;
        if (parsed?.version === 1) {
          return new StateStore(filePath, normalizeState(parsed));
        }
      } catch {
        // Fall through to default state creation
      }
    }

    const store = new StateStore(filePath, createDefaultMockState());
    await store.saveNow();
    return store;
  }

  getSnapshot(): MockState {
    return deepClone(this.state);
  }

  replaceState(nextState: MockState): void {
    this.state = normalizeState(nextState);
    this.bumpAndSave();
  }

  resetToDefaults(): void {
    this.state = createDefaultMockState();
    this.bumpAndSave();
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
    this.writeQueue = this.writeQueue.then(() => this.saveNow()).catch(() => this.saveNow());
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

  private async saveNow(): Promise<void> {
    const tempPath = `${this.filePath}.tmp`;
    await mkdir(dirname(this.filePath), { recursive: true });
    await Bun.write(tempPath, JSON.stringify(this.state, null, 2));
    await rename(tempPath, this.filePath);
  }
}

function normalizeState(input: Partial<MockState>): MockState {
  const defaults = createDefaultMockState();
  const next = deepClone(input) as MockState;

  const weeks = next.schedule?.weeks ?? defaults.schedule.weeks;
  const xFeed = next.xFeed ?? defaults.xFeed;
  for (const account of ALL_X_FEED_ACCOUNTS) {
    if (!Array.isArray(xFeed[account])) xFeed[account] = [];
  }

  return {
    version: 1,
    updatedAt: next.updatedAt || Date.now(),
    twitch: {
      stream: normalizeStreamState(next.twitch?.stream ?? defaults.twitch.stream, weeks),
      streams: Array.isArray(next.twitch?.streams) ? next.twitch.streams : defaults.twitch.streams,
      scheduleLinkedStreams: Array.isArray(next.twitch?.scheduleLinkedStreams) ? next.twitch.scheduleLinkedStreams : [],
    },
    schedule: {
      weeks,
      latestKey: next.schedule?.latestKey ?? null,
      devstreamtimes: Array.isArray(next.schedule?.devstreamtimes) ? next.schedule.devstreamtimes : defaults.schedule.devstreamtimes,
    },
    subathon: {
      byYear: next.subathon?.byYear ?? defaults.subathon.byYear,
    },
    blog: {
      feed: next.blog?.feed ?? defaults.blog.feed,
    },
    xFeed,
    shop: {
      products: Array.isArray(next.shop?.products) ? next.shop.products : defaults.shop.products,
    },
  };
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
