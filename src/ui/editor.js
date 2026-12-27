import { getExampleArchivedStreams, getExampleLinkedStream, getDefaultEventPayload } from "./examples.js";

const $ = (id) => document.getElementById(id);
const currentYear = new Date().getUTCFullYear();

export const pages = {
  stream: { name: "Current stream", path: "twitch/stream", method: "PATCH" },
  streams: { name: "Stream archive", path: "twitch/streams" },
  scheduleLinkedStreams: { name: "Linked streams", path: "twitch/scheduleLinkedStreams" },
  scheduleWeek: { name: "Weekly schedule", path: "schedule", method: "POST" },
  devstreamtimes: { name: "Devstream times", path: "schedule/devstreamtimes" },
  subathonYear: { name: "Subathon", path: "subathon", method: "PATCH" },
  blogFeed: { name: "Blog feed", path: "blog/feed" },
  xFeed: { name: "X feed", path: "x-feed" },
  shopProducts: { name: "Products", path: "shop/products" },
  emit: { name: "Event", path: "emit", method: "POST" },
  state: { name: "Full state", path: "state" },
};

const yearInput = '<label>Year<input id="year" type="number" min="1" required /></label>';
const weekInput = '<label>Week<input id="week" type="number" min="1" max="53" required /></label>';
const accountInput = '<label>Account<select id="account"></select></label>';
const rawInput = '<label class="check"><input type="checkbox" id="raw" /> Include raw content</label>';

export function importOptions(target) {
  switch (target) {
    case "scheduleWeek": return { year: $("year").valueAsNumber, week: $("week").valueAsNumber };
    case "subathonYear": return { year: $("year").valueAsNumber };
    case "xFeed": return { user: $("account").value };
    case "blogFeed": return { raw: $("raw").checked };
    default: return {};
  }
}

const controls = {
  stream: `
    <label class="check"><input type="checkbox" id="isLive" /> Live</label>
    <label class="wide">Title<input id="streamTitle" /></label>
    <label>Game<input id="game" /></label>
    <label>Viewers<input id="viewers" type="number" min="0" required /></label>`,
  scheduleWeek: `
    <label>Saved weeks<select id="selection"></select></label>
    ${yearInput}${weekInput}
    <label>Status<select id="status">
      <option>auto_twitch</option><option>auto_discord</option><option>confirmed</option>
    </select></label>
    <label class="wide">Image URL<input type="url" id="imageUrl" placeholder="Optional" /></label>
    <label class="check"><input type="checkbox" id="latest" /> Set as latest</label>`,
  subathonYear: `<label>Saved years<select id="selection"></select></label>${yearInput}
    <small id="active"></small>`,
  xFeed: accountInput,
  blogFeed: rawInput,
  emit: `<label class="wide">Event · subscribers<select id="selection"></select></label>
    <label>Timestamp (ms)<input id="timestamp" type="number" placeholder="Server time" /></label>`,
};

function fillAccounts(state, user) {
  for (const account of Object.keys(state.xFeed)) $("account").add(new Option(account, account));
  if (user) $("account").value = user;
}

function weeklySchedule({ weeks, latestKey }, key) {
  const select = $("selection");
  const items = Object.values(weeks).sort((a, b) => b.year - a.year || b.week - a.week);
  for (const { year, week } of items) {
    const value = `${year}-${week}`;
    const suffix = value === latestKey ? " · Latest" : "";
    select.add(new Option(`${year} / W${week}${suffix}`, value));
  }
  select.add(new Option("New week", ""));
  const requested = key ?? latestKey ?? select.value;
  const item = weeks[requested];
  select.value = item ? requested : "";
  const [year, week] = requested.split("-");
  $("year").value = year || currentYear;
  $("week").value = week ?? "";
  $("status").value = item?.status ?? "auto_twitch";
  $("imageUrl").value = item?.imageUrl ?? "";
  $("latest").checked = !item || select.value === latestKey;
  return item?.schedule ?? [];
}

function subathon(byYear, key) {
  const years = Object.keys(byYear).sort((a, b) => b - a);
  const active = years.filter((year) => byYear[year].isActive);
  $("active").textContent = `Active years · ${active.join(", ") || "None"}`;
  const select = $("selection");
  for (const year of years) select.add(new Option(year, year));
  select.add(new Option("New year", ""));
  const year = Number(key ?? select.value) || currentYear;
  const item = byYear[key ?? select.value];
  select.value = item ? String(year) : "";
  $("year").value = year;
  return item ?? {
    year, name: "New subathon", subcount: 0, goals: {},
    isActive: false, startTimestamp: Date.now(),
  };
}

export function updateSubscribers({ events, ws }) {
  const select = $("selection");
  for (const [index, event] of events.entries()) {
    const count = ws.eventSubscriptions[event] ?? 0;
    if (!select.options[index]) select.add(new Option(event, event));
    select.options[index].text = `${event} · ${count}`;
  }
}

function template(event, state, selected) {
  const { weeks, latestKey } = state.schedule;
  const schedule = weeks[selected.scheduleWeek] ?? weeks[latestKey] ?? {
    year: currentYear, week: 1, status: "auto_twitch", imageUrl: null, schedule: [],
  };
  const year = Number(selected.subathonYear || Object.keys(state.subathon.byYear).at(-1)) || currentYear;
  const user = selected.xFeed || Object.keys(state.xFeed)[0];
  return getDefaultEventPayload(event, { state, user, schedule, year });
}

function exampleFor(page, state, selected) {
  switch (page) {
    case "streams": return getExampleArchivedStreams();
    case "scheduleLinkedStreams": return [getExampleLinkedStream()];
    case "blogFeed": return template("blogFeedUpdate", state, selected);
    case "xFeed": return template("xFeedNewEntries", state, selected).entries;
    case "emit": return template($("selection").value, state, selected);
  }
}

function initialData(page, snapshot, selected) {
  const { state } = snapshot;
  const key = selected[page];
  switch (page) {
    case "scheduleWeek": return weeklySchedule(state.schedule, key);
    case "devstreamtimes": return state.schedule.devstreamtimes;
    case "subathonYear": return subathon(state.subathon.byYear, key);
    case "blogFeed": return state.blog.feed;
    case "shopProducts": return state.shop.products;
    case "xFeed":
      fillAccounts(state, key);
      return state.xFeed[$("account").value];
    case "emit":
      updateSubscribers(snapshot);
      if (key) $("selection").value = key;
      return exampleFor(page, state, selected);
    case "state": return state;
    default: return state.twitch[page];
  }
}

function showStream(stream) {
  $("isLive").checked = stream.isLive;
  $("streamTitle").value = stream.title ?? "";
  $("game").value = stream.game?.name ?? "";
  $("viewers").disabled = !stream.isLive;
  $("viewers").value = stream.viewerCount ?? "";
}

function changeStream(stream, field, defaults) {
  switch (field.id) {
    case "streamTitle": return { ...stream, title: field.value };
    case "game": return { ...stream, game: { ...stream.game, name: field.value } };
    case "viewers": return { ...stream, viewerCount: field.valueAsNumber };
    case "isLive":
      if (field.checked) return { ...defaults, ...stream, isLive: true };
      const { id, viewerCount, startedAt, thumbnailUrl, currentScheduleEntry, ...offline } = stream;
      return { ...offline, isLive: false };
  }
}

function alignHighlight() {
  const field = $("json");
  $("highlight").style.transform = "translate(" + -field.scrollLeft + "px, " + -field.scrollTop + "px)";
}

function highlightJson(value) {
  const escaped = value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const tokens = /"(?:\\.|[^"\\\n])*"(\s*:)?|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\b(?:true|false|null)\b/g;
  $("highlight").innerHTML = escaped.replace(tokens, (token, colon) => {
    let kind = "literal";
    if (colon) kind = "key";
    else if (token.startsWith('"')) kind = "string";
    else if (/^[-\d]/.test(token)) kind = "number";
    return '<span class="' + kind + '">' + token + "</span>";
  });
  alignHighlight();
}

function validate(page, sync = true) {
  const field = $("json");
  highlightJson(field.value);
  try {
    const data = JSON.parse(field.value);
    if (["stream", "subathonYear"].includes(page) && (data === null || Array.isArray(data) || Object(data) !== data)) {
      throw new Error("Expected a JSON object.");
    }
    if (sync && page === "stream") showStream(data);
    if (sync && page === "subathonYear") $("year").value = data.year ?? "";
    field.setCustomValidity("");
    $("validation").textContent = "✓ Valid JSON";
  } catch (error) {
    field.setCustomValidity(error.message);
    $("validation").textContent = error.message;
  }
  const invalid = !field.validity.valid;
  $("validation").classList.toggle("danger", invalid);
  $("format").disabled = invalid;
  $("save").disabled = invalid;
  if (page === "stream") {
    for (const input of $("controls").querySelectorAll("input")) {
      input.disabled = invalid || (input.id === "viewers" && !$("isLive").checked);
    }
  }
  if (page === "subathonYear") $("year").disabled = invalid;
}

function writeJson(page, data, sync = true) {
  $("json").value = JSON.stringify(data, null, 2);
  validate(page, sync);
}

export function openEditor(page, snapshot, selected, navigate) {
  const { method = "PUT", path } = pages[page];
  $("endpoint").textContent = `${method} /api/v2/__test/${path}`;
  $("controls").innerHTML = controls[page] || "";
  const data = initialData(page, snapshot, selected);
  const picker = $("selection") ?? $("account");
  if (picker) {
    selected[page] = picker.value;
    picker.onchange = () => {
      if (!navigate(page, picker.value)) picker.value = selected[page];
    };
  }
  $("remove").hidden = !["scheduleWeek", "subathonYear"].includes(page) || !picker.value;
  $("import").hidden = page === "state" || page === "emit";
  $("save").textContent = page === "emit" ? "Emit event" : "Save changes";
  $("example").hidden = !["streams", "scheduleLinkedStreams", "xFeed", "blogFeed", "emit"].includes(page);
  $("example").textContent = page === "emit" ? "Reset template" : "Load example";
  $("example").onclick = () => {
    if (!confirm("Replace the editor contents with the example payload?")) return;
    writeJson(page, exampleFor(page, snapshot.state, selected));
    $("edit").dispatchEvent(new Event("input"));
  };
  $("json").oninput = () => validate(page);
  $("json").onscroll = alignHighlight;
  $("format").onclick = () => writeJson(page, JSON.parse($("json").value));
  writeJson(page, data);

  let liveDefaults = data.isLive ? data : null;
  $("controls").oninput = ({ target }) => {
    if (page === "subathonYear" && target.id === "year") {
      const current = JSON.parse($("json").value);
      writeJson(page, { ...current, year: target.valueAsNumber }, false);
    }
    if (page !== "stream") return;
    const stream = JSON.parse($("json").value);
    if (stream.isLive) liveDefaults = stream;
    liveDefaults ??= template("streamOnline", snapshot.state, selected);
    writeJson(page, changeStream(stream, target, liveDefaults), target.id === "isLive");
  };
}

export function payload(page) {
  const data = JSON.parse($("json").value);
  switch (page) {
    case "scheduleWeek":
      return {
        ...importOptions(page), schedule: data, status: $("status").value,
        imageUrl: $("imageUrl").value.trim() || null, setAsLatest: $("latest").checked,
      };
    case "xFeed": return { ...importOptions(page), entries: data };
    case "state": return { state: data };
    case "emit":
      return {
        eventType: $("selection").value, eventData: data,
        timestamp: $("timestamp").value ? $("timestamp").valueAsNumber : undefined,
      };
    default: return data;
  }
}
