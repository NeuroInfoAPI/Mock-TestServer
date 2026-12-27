import { importOptions, openEditor, pages, payload, updateSubscribers } from "./editor.js";

const $ = (id) => document.getElementById(id);
const api = "/api/v2/__test/";
const tokenKey = "nia.mock.import.token";
const publicTargets = ["stream", "scheduleLatest", "subathonCurrent", "devstreamtimes", "scheduleLinkedStreams"];
const selected = {};
let page = "dashboard";
let snapshot;
let dirty = false;

function time() {
  return new Date().toLocaleTimeString("en-GB");
}

function log(message, error = false, notify = true) {
  const entry = document.createElement("div");
  entry.classList.toggle("danger", error);
  entry.textContent = `${time()}   ${message}`;
  $("log").prepend(entry);
  $("count").textContent = $("log").childElementCount;
  if (!notify) return;
  const toast = entry.cloneNode();
  toast.textContent = message;
  $("toasts").append(toast);
  setTimeout(() => toast.remove(), error ? 7000 : 3000);
}

async function request(url, method = "GET", data) {
  const response = await fetch(url, {
    method,
    headers: data ? { "Content-Type": "application/json" } : {},
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  let parsed = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }
  if (!response.ok) {
    const error = new Error(`${response.status} · ${text || response.statusText}`);
    error.status = response.status;
    error.code = parsed?.details?.code ?? parsed?.error?.code ?? "";
    error.apiMessage = parsed?.message ?? parsed?.error?.message ?? "";
    throw error;
  }
  return parsed;
}

function getFatalBatchReason(error) {
  const status = error?.status;
  const code = error?.code ?? "";
  if (status === 401 || status === 403 || /^AU\d+$/i.test(code)) return error.apiMessage || "Authentication failed";
  if (status === 429 || /^RL\d+$/i.test(code)) return error.apiMessage || "Rate limit exceeded";
  if (status === 502 || status === 503 || status === 504) return error.apiMessage || "Upstream API unavailable";
  if (!status && (error instanceof TypeError || error?.name === "TimeoutError" || error?.name === "AbortError")) {
    return error?.message || "Network error";
  }
  return null;
}

function createRecords(state) {
  const latest = state.schedule.weeks[state.schedule.latestKey];
  const year = new Date().getUTCFullYear();
  const yearField = `<input name="year" type="number" aria-label="Year" min="1" value="${year}" required />`;
  const weekField = '<input name="week" type="number" aria-label="Week" min="1" max="53" required />';
  const rows = [
    ["stream", "Twitch stream"],
    ["streams", "Stream archive"],
    ["scheduleLinkedStreams", "Linked streams"],
    ["scheduleLatest", "Latest schedule", "", "scheduleWeek"],
    ["scheduleWeek", "Schedule week", yearField + weekField],
    ["devstreamtimes", "Devstream times"],
    ["subathonCurrent", "Current subathon", "", "subathonYear"],
    ["subathonYear", "Subathon year", yearField],
    ["blogFeed", "Blog feed", '<label class="check"><input name="raw" type="checkbox" /> Raw content</label>'],
    ["xFeed", "X feed", '<select name="user" aria-label="X account"></select>'],
    ["shopProducts", "Shop products"],
  ];
  $("importAll").onclick = () => run($("importAll"), () => importBatch(rows, $("importAll")));
  for (const [target, label, fields = "", editor = target] of rows) {
    const row = document.createElement("form");
    const suffix = publicTargets.includes(target) ? "" : " *";
    row.innerHTML = `
      <button type="button" class="open">${label}</button>
      <small id="count-${target}"></small>
      <div class="row">${fields}</div>
      <button>Import${suffix}</button>`;
    const inputs = row.elements;
    if (["scheduleWeek", "subathonYear", "xFeed"].includes(target)) {
      const all = document.createElement("button");
      all.type = "button";
      all.textContent = "All *";
      all.setAttribute("aria-label", `Import all · ${label}`);
      all.onclick = () => run(all, () => importBatch([[target, label]], all));
      row.querySelector(".row").append(all);
    }
    if (target === "scheduleWeek") {
      inputs.year.value = latest?.year ?? year;
      inputs.week.value = latest?.week ?? 1;
    }
    if (target === "xFeed") {
      for (const user of Object.keys(state.xFeed)) inputs.user.add(new Option(user, user));
    }
    row.querySelector(".open").onclick = () => {
      if (!row.reportValidity()) return;
      let key = inputs.user?.value;
      if (target === "scheduleLatest") key = snapshot.state.schedule.latestKey;
      if (target === "subathonCurrent") {
        const current = Object.values(snapshot.state.subathon.byYear).find((item) => item.isActive);
        key = current?.year.toString();
      }
      if (inputs.year) key = inputs.year.value;
      if (inputs.week) key = `${key}-${inputs.week.value}`;
      navigate(editor, key);
    };
    row.onsubmit = (event) => {
      event.preventDefault();
      const options = {};
      if (inputs.year) options.year = inputs.year.valueAsNumber;
      if (inputs.week) options.week = inputs.week.valueAsNumber;
      if (inputs.user) options.user = inputs.user.value;
      if (inputs.raw) options.raw = inputs.raw.checked;
      run(event.submitter, () => importData(target, options, label));
    };
    $("records").append(row);
  }
}

function renderRecords(state) {
  if (!$("records").childElementCount) createRecords(state);
  const posts = Object.values(state.xFeed).reduce((sum, entries) => sum + entries.length, 0);
  const active = Object.values(state.subathon.byYear).filter((entry) => entry.isActive);
  $("count-stream").textContent = state.twitch.stream.isLive ? "Live" : "Offline";
  $("count-streams").textContent = state.twitch.streams.length;
  $("count-scheduleLinkedStreams").textContent = state.twitch.scheduleLinkedStreams.length;
  $("count-scheduleLatest").textContent = state.schedule.latestKey ?? "—";
  $("count-scheduleWeek").textContent = Object.keys(state.schedule.weeks).length;
  $("count-devstreamtimes").textContent = state.schedule.devstreamtimes.length;
  $("count-subathonCurrent").textContent = active.map((entry) => entry.year).join(", ") || "—";
  $("count-subathonYear").textContent = Object.keys(state.subathon.byYear).length;
  $("count-blogFeed").textContent = state.blog.feed.entries.length;
  $("count-xFeed").textContent = posts;
  $("count-shopProducts").textContent = state.shop.products.length;
}

function renderDashboard({ state, ws }, health) {
  const { stream } = state.twitch;
  const subscriptions = Object.values(ws.eventSubscriptions).reduce((sum, n) => sum + n, 0);
  $("health").textContent = health.status === "ok" ? "Healthy" : health.status;
  $("health").classList.toggle("good", health.status === "ok");
  $("service").textContent = health.service;
  $("clients").textContent = ws.clients;
  $("subscriptions").textContent = `${subscriptions} active subscriptions`;
  $("live").textContent = stream.isLive ? "Live" : "Offline";
  $("live").classList.toggle("good", stream.isLive);
  const channel = stream.channel.displayName;
  $("summary").textContent = stream.isLive ? `${channel} · ${stream.viewerCount} viewers` : channel;
  $("summary").title = stream.title;
  renderRecords(state);
}

function navigate(next, key) {
  if (dirty && !confirm("Discard unsaved changes?")) return false;
  if (key !== undefined) selected[next] = key;
  page = next;
  dirty = false;
  for (const button of document.querySelectorAll("nav button")) {
    const active = button.dataset.page === page;
    button.classList.toggle("selected", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  $("dashboard").hidden = page !== "dashboard";
  $("editor").hidden = page === "dashboard";
  $("controls").replaceChildren();
  if (page !== "dashboard") openEditor(page, snapshot, selected, navigate);
  return true;
}

async function refresh(automatic = false) {
  try {
    const [health, data] = await Promise.all([request("/health"), request(api + "state")]);
    renderDashboard(data, health);
    const first = !snapshot;
    snapshot = data;
    if (first) {
      document.querySelector("nav").inert = false;
      $("upstream").inert = false;
    }
    $("sync").textContent = `Synced ${time()}`;
    if (first || (!automatic && !dirty)) navigate(page);
    else if (page === "emit") updateSubscribers(data);
  } catch (error) {
    $("health").textContent = "Unavailable";
    $("health").classList.remove("good");
    const previous = $("sync").textContent;
    $("sync").textContent = "Sync failed";
    if (!automatic || previous !== "Sync failed") log(error.message, true);
  }
}

function rememberTarget(target, options) {
  if (target === "scheduleWeek") selected[target] = `${options.year}-${options.week}`;
  if (target === "subathonYear") selected[target] = String(options.year);
  if (target === "xFeed") selected[target] = options.user;
}

async function mutate(method, path, body, message, target, options) {
  const editor = $("controls").firstElementChild;
  const previous = $("json").value;
  await request(api + path, method, body);
  log(message);
  if (method === "DELETE") delete selected[target];
  else if (target) rememberTarget(target, options);
  if (editor === $("controls").firstElementChild && previous === $("json").value) dirty = false;
  await refresh();
}

function targetName(target, name, options) {
  if (target === "scheduleWeek") return `${name} · ${options.year} / W${options.week}`;
  if (target === "subathonYear") return `${name} · ${options.year}`;
  if (target === "xFeed") return `${name} · @${options.user}`;
  return name;
}

async function importData(target, options, name) {
  const label = targetName(target, name, options);
  if (!confirm(`Import ${label} and replace the corresponding local data?`)) return;
  const token = $("token").value.trim();
  await mutate("POST", "import", { target, token, ...options }, `Imported ${label}`, target, options);
}

async function batchOptions(target, raw) {
  if (target === "xFeed") return Object.keys(snapshot.state.xFeed).map((user) => ({ user }));
  if (target === "blogFeed") return [{ raw }];
  if (target !== "scheduleWeek" && target !== "subathonYear") return [{}];

  const path = target === "scheduleWeek" ? "schedule/weeks" : "subathon/years";
  const { data } = await request(`https://neuroinfoapi.dev/api/v2/${path}`);
  const options = [];
  for (const [key, value] of Object.entries(data)) {
    const year = Number(key);
    if (!Number.isInteger(year)) throw new Error("Invalid upstream year");
    if (target === "subathonYear") {
      options.push({ year });
      continue;
    }
    if (!Array.isArray(value)) throw new Error(`Invalid week list for ${year}`);
    for (const week of value) {
      if (!Number.isInteger(week) || week < 1 || week > 53) throw new Error(`Invalid week for ${year}`);
      options.push({ year, week });
    }
  }
  return options;
}

async function importBatch(rows, button) {
  const token = $("token").value.trim();
  const raw = $("records").querySelector("[name=raw]").checked;
  const original = button.textContent;
  const jobs = [];
  const summary = [];
  let failures = 0;
  let abortedReason = null;
  button.textContent = "…";
  try {
    for (const [target, name] of rows) {
      if (!token && !publicTargets.includes(target)) continue;
      try {
        const options = await batchOptions(target, raw);
        if (!options.length) throw new Error("No entries available");
        summary.push(`${name} (${options.length})`);
        for (const params of options) {
          jobs.push({ target, params, label: targetName(target, name, params) });
        }
      } catch (error) {
        failures++;
        log(`${name} · ${error.message}`, true);
        abortedReason = getFatalBatchReason(error);
        if (abortedReason) {
          log(`Import aborted (${abortedReason})`, true);
          return;
        }
      }
    }
    if (!jobs.length) {
      if (!token) log("Enter an API token to import this source.", true);
      return;
    }
    const notice = token ? "" : "No token · Public sources only.\n";
    if (!confirm(`${notice}Import and overwrite the following local data?\n\n${summary.join("\n")}`)) return;
    let imported = 0;
    for (const [index, job] of jobs.entries()) {
      button.textContent = `${index + 1}/${jobs.length}`;
      try {
        await request(api + "import", "POST", { target: job.target, token, ...job.params });
        imported++;
      } catch (error) {
        failures++;
        log(`${job.label} · ${error.message}`, true, false);
        abortedReason = getFatalBatchReason(error);
        if (abortedReason) break;
      }
    }
    if (abortedReason) {
      log(`Import aborted (${abortedReason}) · ${imported} of ${jobs.length} imported`, true);
    } else {
      const result = failures ? ` · ${failures} failed. See Activity.` : "";
      log(`Imported ${imported} of ${jobs.length}${result}`, failures > 0);
    }
    await refresh(true);
  } finally {
    button.textContent = original;
  }
}

async function save() {
  const body = payload(page);
  if (page === "emit") {
    await request(api + "emit", "POST", body);
    log(`Emitted ${body.eventType}`);
    dirty = false;
    return;
  }
  const { method = "PUT", path, name } = pages[page];
  const options = importOptions(page);
  const label = targetName(page, name, options);
  if (!confirm(`Save ${label} and overwrite the local data?`)) return;
  await mutate(method, path, body, `Saved ${label}`, page, options);
}

async function remove() {
  const options = importOptions(page);
  const label = page === "scheduleWeek" ? `week ${options.week} of ${options.year}` : `subathon ${options.year}`;
  if (!confirm(`Delete ${label}?`)) return;
  const path = `${pages[page].path}?${new URLSearchParams(options)}`;
  await mutate("DELETE", path, undefined, `Deleted ${label}`, page, options);
}

async function run(button, action) {
  button.disabled = true;
  try {
    await action();
  } catch (error) {
    log(error.message, true);
  } finally {
    button.disabled = false;
  }
}

function bind() {
  document.querySelector("nav").inert = true;
  $("upstream").inert = true;
  $("host").textContent = location.host;
  for (const button of document.querySelectorAll("nav button")) {
    button.onclick = () => navigate(button.dataset.page);
  }
  $("token").value = localStorage.getItem(tokenKey) ?? "";
  $("token").oninput = () => localStorage.setItem(tokenKey, $("token").value);
  $("edit").oninput = ({ target }) => {
    if (!["selection", "account", "raw"].includes(target.id)) dirty = true;
  };
  $("edit").onsubmit = (event) => {
    event.preventDefault();
    run($("save"), save);
  };
  $("import").onclick = () => {
    if ($("controls").querySelector(":invalid")?.reportValidity() === false) return;
    run($("import"), () => importData(page, importOptions(page), pages[page].name));
  };
  $("remove").onclick = () => {
    if ($("controls").querySelector(":invalid")?.reportValidity() === false) return;
    run($("remove"), remove);
  };
  $("refresh").onclick = () => run($("refresh"), () => refresh());
  $("reset").onclick = () => {
    if (!confirm("Replace all mock data and unsaved edits with server defaults?")) return;
    for (const key of Object.keys(selected)) delete selected[key];
    run($("reset"), () => mutate("POST", "reset", undefined, "Reset mock state"));
  };
  $("activity").onclick = () => $("drawer").showModal();
  $("close").onclick = () => $("drawer").close();
  $("clear").onclick = () => {
    $("log").replaceChildren();
    $("count").textContent = "0";
  };
}

bind();
await refresh();
setInterval(() => {
  if (!document.hidden && ["dashboard", "emit"].includes(page)) refresh(true);
}, 10000);
