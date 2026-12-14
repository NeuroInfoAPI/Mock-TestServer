import {
  BlogFeedData,
  MockState,
  ScheduleEntry,
  ScheduleResponse,
  ShopProduct,
  SubathonData,
  TwitchArchivedStream,
  TwitchChannel,
  TwitchStreamState,
} from "./contracts";

const DAY_MS = 24 * 60 * 60 * 1000;
const CURRENT_MATCH_WINDOW_MS = 3 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const STREAM_SCHEDULE_TYPES = new Set<ScheduleEntry["type"]>(["normal", "TBD"]);

export const DEFAULT_MAIN_CHANNEL: TwitchChannel = {
  id: "85498365",
  name: "vedal987",
  displayName: "vedal987",
  profileImageUrl: "https://static-cdn.jtvnw.net/jtv_user_pictures/vedal987-profile_image.png",
};

export function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function getScheduleKey(year: number, week: number): string {
  return `${year}-${week}`;
}

export function splitScheduleKey(key: string): { year: number; week: number } | null {
  const [yearRaw, weekRaw] = key.split("-");
  const year = Number.parseInt(yearRaw ?? "", 10);
  const week = Number.parseInt(weekRaw ?? "", 10);
  if (!Number.isInteger(year) || !Number.isInteger(week)) return null;
  return { year, week };
}

export function compareYearWeek(a: { year: number; week: number }, b: { year: number; week: number }): number {
  if (a.year !== b.year) return a.year - b.year;
  return a.week - b.week;
}

export function getIsoWeekAndYear(date: Date): { week: number; year: number } {
  const utcDate = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((utcDate.getTime() - yearStart.getTime()) / DAY_MS + 1) / 7);
  return { week, year: utcDate.getUTCFullYear() };
}

export function startOfIsoWeek(input: Date): Date {
  const date = new Date(Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - day + 1);
  date.setUTCHours(0, 0, 0, 0);
  return date;
}

function buildScheduleFromWeekStart(weekStart: Date, year: number, week: number, seed: number): ScheduleResponse {
  const entries = [
    {
      day: 2,
      hour: 19,
      minute: 0,
      message: seed % 2 === 0 ? "Neuro Stream" : "Neuro Karaoke",
      type: "normal" as const,
    },
    {
      day: 4,
      hour: 19,
      minute: 30,
      message: seed % 3 === 0 ? "Evil Stream" : "Collab Stream",
      type: seed % 3 === 0 ? ("normal" as const) : ("TBD" as const),
    },
    {
      day: 6,
      hour: 18,
      minute: 0,
      message: "Offline",
      type: "offline" as const,
    },
  ];

  return {
    year,
    week,
    status: seed % 2 === 0 ? "confirmed" : "auto_twitch",
    imageUrl: null,
    schedule: entries.map((entry) => ({
      day: entry.day,
      time: weekStart.getTime() + ((entry.day + 6) % 7) * DAY_MS + entry.hour * 60 * 60 * 1000 + entry.minute * 60 * 1000,
      message: entry.message,
      type: entry.type,
      segments: [],
    })),
  };
}

export function computeStreamScheduleEntries(
  weeks: Record<string, ScheduleResponse>,
  stream: { isLive: true; startedAt?: number } | { isLive: false },
  now: number = Date.now(),
): { currentScheduleEntry: ScheduleEntry | null; nextScheduleEntry: ScheduleEntry | null } {
  const getStreamEntries = (times: number[]): ScheduleEntry[] => {
    const keys = new Set<string>();
    for (const time of times) {
      const { year, week } = getIsoWeekAndYear(new Date(time));
      keys.add(getScheduleKey(year, week));
    }

    const entries: ScheduleEntry[] = [];
    for (const key of keys) {
      const schedule = weeks[key];
      if (!schedule) continue;
      for (const entry of schedule.schedule) {
        if (STREAM_SCHEDULE_TYPES.has(entry.type)) entries.push(deepClone(entry));
      }
    }
    return entries.sort((a, b) => a.time - b.time);
  };

  let currentScheduleEntry: ScheduleEntry | null = null;
  if (stream.isLive && typeof stream.startedAt === "number" && Number.isFinite(stream.startedAt)) {
    for (const entry of getStreamEntries([stream.startedAt - CURRENT_MATCH_WINDOW_MS, stream.startedAt + CURRENT_MATCH_WINDOW_MS])) {
      const distance = Math.abs(entry.time - stream.startedAt);
      if (distance <= CURRENT_MATCH_WINDOW_MS && (!currentScheduleEntry || distance < Math.abs(currentScheduleEntry.time - stream.startedAt))) {
        currentScheduleEntry = entry;
      }
    }
  }

  const nextScheduleEntry =
    getStreamEntries([now, now + WEEK_MS]).find((entry) => entry.time > now && entry.time !== currentScheduleEntry?.time) ?? null;

  return { currentScheduleEntry, nextScheduleEntry };
}

function createDefaultStream(now: number, weeks: Record<string, ScheduleResponse>): TwitchStreamState {
  const startedAt = now - 45 * 60 * 1000;
  const { currentScheduleEntry, nextScheduleEntry } = computeStreamScheduleEntries(weeks, { isLive: true, startedAt }, now);

  return {
    isLive: true,
    id: "331913732989",
    title: "Local Mock Stream: Testing NeuroInfo Client",
    game: {
      id: "509658",
      name: "Just Chatting",
    },
    language: "en",
    tags: ["Mock", "Testing", "NeuroInfoAPI"],
    isMature: false,
    viewerCount: 4242,
    startedAt,
    thumbnailUrl: "https://static-cdn.jtvnw.net/previews-ttv/live_user_vedal987-{width}x{height}.jpg",
    channel: deepClone(DEFAULT_MAIN_CHANNEL),
    currentScheduleEntry,
    nextScheduleEntry,
  };
}

function createDefaultStreams(now: number): TwitchArchivedStream[] {
  const liveStartedAt = now - 45 * 60 * 1000;
  const outerWildsStartedAt = now - 3 * DAY_MS;
  const firstStreamStartedAt = now - 7 * DAY_MS;

  return [
    {
      streamId: "331913732989",
      startedAt: liveStartedAt,
      endedAt: null,
      title: "Local Mock Stream: Testing NeuroInfo Client",
      games: [{ id: "509658", name: "Just Chatting", startedAt: liveStartedAt }],
      vod: null,
    },
    {
      streamId: "324276445817",
      startedAt: outerWildsStartedAt,
      endedAt: outerWildsStartedAt + (4 * 3600 + 27 * 60 + 10) * 1000,
      title: "OUTER WILDS w/ VEDAL AND NEURO",
      games: [
        { id: "509658", name: "Just Chatting", startedAt: outerWildsStartedAt },
        { id: "496712", name: "Outer Wilds", startedAt: outerWildsStartedAt + 20 * 60 * 1000 },
      ],
      vod: {
        id: "2534657392",
        streamId: "324276445817",
        title: "OUTER WILDS w/ VEDAL AND NEURO",
        url: "https://www.twitch.tv/videos/2534657392",
        viewable: "public",
        type: "archive",
        language: "en",
        duration: "4h27m10s",
        viewCount: 112395,
        createdAt: outerWildsStartedAt,
        publishedAt: outerWildsStartedAt,
        thumbnailUrl:
          "https://static-cdn.jtvnw.net/cf_vods/d3fi1amfgojobc/5f171bfa046b419abede_vedal987_324276445817_1754675999//thumb/thumb0-%{width}x%{height}.jpg",
        isAvailable: true,
      },
    },
    {
      streamId: "323888365817",
      startedAt: firstStreamStartedAt,
      endedAt: firstStreamStartedAt + (2 * 3600 + 21 * 60 + 20) * 1000,
      title: "My First Livestream - Neuro-sama",
      games: [],
      vod: {
        id: "2525705075",
        streamId: "323888365817",
        title: "My First Livestream - Neuro-sama",
        url: "https://www.twitch.tv/videos/2525705075",
        viewable: "public",
        type: "archive",
        language: "en",
        duration: "2h21m20s",
        viewCount: 80346,
        createdAt: firstStreamStartedAt,
        publishedAt: firstStreamStartedAt,
        thumbnailUrl:
          "https://static-cdn.jtvnw.net/cf_vods/d3fi1amfgojobc/392eb4c5d5a13379e26f_vedal987_323888365817_1753812000//thumb/thumb0-%{width}x%{height}.jpg",
        isAvailable: false,
        unavailableSince: now - DAY_MS,
      },
    },
  ];
}

function createDefaultSubathons(now: number, year: number): Record<string, SubathonData> {
  const current: SubathonData = {
    year,
    name: `Neuro-sama Subathon ${Math.max(1, year - 2022)}`,
    subcount: 132450,
    goals: {
      1000: { name: "Goal A", completed: true, reached: true },
      100000: { name: "Goal B", completed: false, reached: true },
      150000: { name: "Goal C", completed: false, reached: false },
    },
    isActive: true,
    startTimestamp: now - 5 * DAY_MS,
  };

  const previous: SubathonData = {
    year: year - 1,
    name: `Neuro-sama Subathon ${Math.max(1, year - 2023)}`,
    subcount: 82400,
    goals: {
      1000: { name: "Kickoff", completed: true, reached: true },
      20000: { name: "Song Cover", completed: true, reached: true },
      90000: { name: "Bonus Goal", completed: false, reached: false },
    },
    isActive: false,
    startTimestamp: now - 140 * DAY_MS,
    endTimestamp: now - 132 * DAY_MS,
  };

  return {
    [String(current.year)]: current,
    [String(previous.year)]: previous,
  };
}

function createDefaultBlogFeed(now: number): BlogFeedData {
  return {
    url: "https://neurosama.com/blog/feed",
    lastUpdated: now,
    title: "Neuro-sama Blog",
    subtitle: "Local mock blog feed",
    entries: [
      {
        title: "Mock blog entry",
        author: "NIA Mock",
        url: "https://neuroinfoapi.dev/blog/mock-entry",
        published: now - DAY_MS,
        updated: now - DAY_MS,
        summary: "Example blog entry returned by the local mock server.",
        content: [
          {
            header: "Overview",
            body: "This placeholder keeps the mock shape aligned with @neuroinfoapi-client.",
          },
        ],
      },
    ],
  };
}

function createDefaultShopProducts(now: number): ShopProduct[] {
  const image = {
    url: "https://cdn.shopify.com/s/files/1/0000/0000/files/mock-neuro-plush.png",
    altText: "Neuro-sama plush",
    width: 1024,
    height: 1024,
  };

  return [
    {
      id: "1234567890123",
      title: "Neuro-sama Plush",
      handle: "neuro-sama-plush",
      url: "https://neurosama.shop/p/1234567890123",
      description: "Neuro-sama plush (local mock product).",
      descriptionHtml: "<p>Neuro-sama plush (local mock product).</p>",
      vendor: "Neuro-sama",
      productType: "Plush",
      tags: ["mock"],
      availableForSale: true,
      createdAt: now - 30 * DAY_MS,
      updatedAt: now - DAY_MS,
      publishedAt: now - 30 * DAY_MS,
      seo: { title: null, description: null },
      options: [{ name: "Size", values: ["One size"] }],
      images: [image],
      variants: [
        {
          id: "1234567890456",
          title: "One size",
          sku: null,
          availableForSale: true,
          price: { amount: "29.99", currencyCode: "USD" },
          compareAtPrice: null,
          selectedOptions: [{ name: "Size", value: "One size" }],
          image,
        },
      ],
      collections: [{ id: "123456789", title: "Neuro-sama" }],
      metafields: [],
    },
    {
      id: "1234567890789",
      title: "Evil Neuro Hoodie",
      handle: "evil-neuro-hoodie",
      url: "https://neurosama.shop/p/1234567890789",
      description: "Evil Neuro hoodie (local mock product).",
      descriptionHtml: "<p>Evil Neuro hoodie (local mock product).</p>",
      vendor: "Neuro-sama",
      productType: "Apparel",
      tags: ["mock", "evil"],
      availableForSale: false,
      createdAt: now - 120 * DAY_MS,
      updatedAt: now - 60 * DAY_MS,
      publishedAt: now - 120 * DAY_MS,
      seo: { title: null, description: null },
      options: [{ name: "Size", values: ["M", "L"] }],
      images: [],
      variants: ["M", "L"].map((size, index) => ({
        id: `123456789079${index}`,
        title: size,
        sku: `EVIL-HOODIE-${size}`,
        availableForSale: false,
        price: { amount: "54.99", currencyCode: "USD" },
        compareAtPrice: { amount: "64.99", currencyCode: "USD" },
        selectedOptions: [{ name: "Size", value: size }],
        image: null,
      })),
      collections: [{ id: "123456790", title: "Evil Neuro" }],
      metafields: [],
    },
  ];
}

export function createDefaultMockState(): MockState {
  const now = Date.now();
  const today = new Date(now);
  const currentIso = getIsoWeekAndYear(today);
  const monday = startOfIsoWeek(today);

  const previousWeekStart = new Date(monday.getTime() - 7 * DAY_MS);
  const nextWeekStart = new Date(monday.getTime() + 7 * DAY_MS);

  const previousIso = getIsoWeekAndYear(previousWeekStart);
  const nextIso = getIsoWeekAndYear(nextWeekStart);

  const previousSchedule = buildScheduleFromWeekStart(previousWeekStart, previousIso.year, previousIso.week, 1);
  const currentSchedule = buildScheduleFromWeekStart(monday, currentIso.year, currentIso.week, 2);
  const nextSchedule = buildScheduleFromWeekStart(nextWeekStart, nextIso.year, nextIso.week, 3);

  const previousKey = getScheduleKey(previousSchedule.year, previousSchedule.week);
  const currentKey = getScheduleKey(currentSchedule.year, currentSchedule.week);
  const nextKey = getScheduleKey(nextSchedule.year, nextSchedule.week);

  const weeks: Record<string, ScheduleResponse> = {
    [previousKey]: previousSchedule,
    [currentKey]: currentSchedule,
    [nextKey]: nextSchedule,
  };

  return {
    version: 1,
    updatedAt: now,
    twitch: {
      stream: createDefaultStream(now, weeks),
      streams: createDefaultStreams(now),
      scheduleLinkedStreams: [],
    },
    schedule: {
      weeks,
      latestKey: nextKey,
      devstreamtimes: [
        monday.getTime() - 14 * DAY_MS + 18 * 60 * 60 * 1000,
        monday.getTime() - 7 * DAY_MS + 18 * 60 * 60 * 1000,
        monday.getTime() + 18 * 60 * 60 * 1000,
      ],
    },
    subathon: {
      byYear: createDefaultSubathons(now, currentIso.year),
    },
    blog: {
      feed: createDefaultBlogFeed(now),
    },
    xFeed: {
      NeurosamaAI: [],
      EvilNeuroAI: [],
      Vedal987: [],
    },
    shop: {
      products: createDefaultShopProducts(now),
    },
  };
}
