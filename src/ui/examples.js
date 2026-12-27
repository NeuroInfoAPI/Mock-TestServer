export function getExampleLinkedStream(status = "live") {
  const now = Date.now();
  const stream =
    status === "live"
      ? {
          isLive: true,
          id: "secret-stream-id",
          title: "Evil Stream",
          game: { id: "509658", name: "Just Chatting" },
          language: "en",
          tags: ["mock"],
          isMature: false,
          viewerCount: 420,
          startedAt: now - 10 * 60000,
          thumbnailUrl: "https://static-cdn.jtvnw.net/previews-ttv/live_user_secretneuroaccount-{width}x{height}.jpg",
        }
      : { isLive: false };
  return {
    status,
    channel: {
      id: "1234567890",
      name: "secretneuroaccount",
      displayName: "secretneuroaccount",
      profileImageUrl: "https://static-cdn.jtvnw.net/jtv_user_pictures/secretneuroaccount-profile_image-300x300.png",
    },
    linkType: "on",
    scheduleEntry: {
      day: new Date(now).getUTCDay() || 7,
      time: now - 15 * 60000,
      message: "(on [secretneuroaccount](<https://twitch.tv/secretneuroaccount>)) Evil Stream",
      type: "normal",
      segments: [],
    },
    stream,
  };
}

function getExampleVod(streamId, vodId, title, createdAt, duration) {
  return {
    id: vodId,
    streamId,
    title,
    url: `https://www.twitch.tv/videos/${vodId}`,
    viewable: "public",
    type: "archive",
    language: "en",
    duration,
    viewCount: 54321,
    createdAt,
    publishedAt: createdAt,
    thumbnailUrl: `https://static-cdn.jtvnw.net/cf_vods/mock/vedal987_${streamId}//thumb/thumb0-%{width}x%{height}.jpg`,
  };
}

export function getExampleArchivedStreams() {
  const now = Date.now();
  const recentStart = now - 2 * 86400000;
  const oldStart = now - 70 * 86400000;
  return [
    {
      streamId: "318593799396",
      startedAt: recentStart,
      endedAt: recentStart + (2 * 3600 + 22 * 60 + 33) * 1000,
      title: "local tutel forgets to title his dev stream <--",
      games: [
        { id: "509658", name: "Just Chatting", startedAt: recentStart },
        { id: "1469308723", name: "Software and Game Development", startedAt: recentStart + 20 * 60000 },
      ],
      vod: { ...getExampleVod("318593799396", "2952188930", "local tutel forgets to title his dev stream <--", recentStart, "2h22m33s"), isAvailable: true },
    },
    {
      streamId: "323888365817",
      startedAt: oldStart,
      endedAt: oldStart + (2 * 3600 + 21 * 60 + 20) * 1000,
      title: "My First Livestream - Neuro-sama",
      games: [],
      vod: {
        ...getExampleVod("323888365817", "2525705075", "My First Livestream - Neuro-sama", oldStart, "2h21m20s"),
        isAvailable: false,
        unavailableSince: oldStart + 60 * 86400000,
      },
    },
  ];
}

export function getDefaultEventPayload(eventType, { state, user, schedule, year }) {
  const now = Date.now();
  if (eventType === "scheduleLinkedStreamOnline") {
    const { status, ...rest } = getExampleLinkedStream("live");
    return { trigger: "streamStart", ...rest };
  }
  if (eventType === "scheduleLinkedStreamUpdate") {
    const { status, stream, ...rest } = getExampleLinkedStream("live");
    return { ...rest, stream: { title: "Evil Stream (updated)", game: stream.game, language: stream.language, isMature: stream.isMature } };
  }
  if (eventType === "scheduleLinkedStreamOffline") {
    const { status, ...rest } = getExampleLinkedStream("waiting");
    return { reason: "streamEnd", ...rest };
  }
  if (eventType === "shopProductsUpdate") {
    return { products: state.shop.products };
  }
  if (eventType === "xFeedNewEntries" || eventType === "xFeedUpdate") {
    return {
      user,
      entries: [{
        id: "mock-post-1",
        type: "tweet",
        author: { username: user },
        url: `https://x.com/${user}/status/1`,
        createdTimestamp: now,
        content: "Local mock X feed entry",
        media: [],
      }],
    };
  }
  const mainChannel = {
    id: "85498365",
    name: "vedal987",
    displayName: "vedal987",
    profileImageUrl: "https://static-cdn.jtvnw.net/jtv_user_pictures/vedal987-profile_image.png",
  };
  const defaults = {
    streamOnline: {
      isLive: true,
      id: "local-stream-id",
      title: "Mock stream online",
      game: { id: "509658", name: "Just Chatting" },
      language: "en",
      tags: ["Mock"],
      isMature: false,
      viewerCount: 1234,
      startedAt: now - 120000,
      thumbnailUrl: "https://static-cdn.jtvnw.net/previews-ttv/live_user_vedal987-{width}x{height}.jpg",
      channel: mainChannel,
      currentScheduleEntry: null,
      nextScheduleEntry: null,
    },
    streamOffline: {
      isLive: false,
      title: "Mock stream offline",
      game: { id: "509658", name: "Just Chatting" },
      language: "en",
      tags: ["Mock"],
      isMature: false,
      channel: mainChannel,
      nextScheduleEntry: null,
    },
    streamUpdate: {
      isLive: true,
      title: "Updated title",
      game: { id: "509658", name: "Just Chatting" },
      language: "en",
      isMature: false,
      channel: mainChannel,
      currentScheduleEntry: null,
      nextScheduleEntry: null,
    },
    scheduleUpdate: schedule,
    subathonUpdate: {
      year,
      name: "Mock subathon",
      subcount: 100,
      goals: { 100: { name: "Kickoff", completed: true, reached: true } },
      isActive: true,
      startTimestamp: now - 60000,
    },
    subathonGoalUpdate: {
      year,
      goalNumber: 100,
      goal: { name: "Kickoff", completed: true, reached: true },
      subcount: 100,
    },
    secretneuroaccountOnline: {
      isLive: true,
      id: "secret-stream-id",
      title: "Secret neuro account online",
      game: { id: "509658", name: "Just Chatting" },
      language: "en",
      tags: ["secret", "mock"],
      isMature: false,
      viewerCount: 420,
      startedAt: now - 120000,
      thumbnailUrl: "https://static-cdn.jtvnw.net/previews-ttv/live_user_vedal987-{width}x{height}.jpg",
      channel: { id: "1234567890", name: "secretneuroaccount", displayName: "secretneuroaccount", profileImageUrl: null },
    },
    streamRaidIncoming: {
      channel: { displayName: "Incoming", name: "incoming", id: "123", profileImageUrl: null },
      viewerCount: 250,
    },
    streamRaidOutgoing: {
      channel: { displayName: "Outgoing", name: "outgoing", id: "456", profileImageUrl: null },
      viewerCount: 310,
    },
    blogFeedUpdate: {
      url: "https://neurosama.com/blog/feed",
      lastUpdated: now,
      title: "Neuro-sama Blog",
      subtitle: "Local mock blog feed",
      entries: [
        {
          title: "Mock blog entry",
          author: "NIA Mock",
          url: "https://neuroinfoapi.dev/blog/mock-entry",
          published: now - 86400000,
          updated: now - 86400000,
          summary: "Example blog entry returned by the local mock server.",
        },
      ],
    },
  };
  return defaults[eventType] || {};
}
