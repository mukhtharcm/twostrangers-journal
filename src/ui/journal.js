import {
  getCountryName,
  getFlagEmoji,
  getCountryRegion,
  formatEndReason
} from "../shared/countries.js";
import {
  chatToMarkdown,
  chatToHtml,
  chatToText,
  chatToSingleJson,
  chatsToMarkdownBundle,
  chatsToJson,
  chatsToCsv,
  pairingsToCsv,
  chatToAiPrompt,
  formatDateTime,
  formatTime,
  formatDuration,
  formatIsoDate,
  makeSafeFilename
} from "../shared/exporter.js";
import {
  computeOpenerStats,
  computeRegionStats,
  computeNearVsGlobal,
  computeDayOfWeekStats,
  computeFirstMoverStats,
  extractHighlights
} from "../shared/analytics.js";
import { renderWorldMap, exportWorldMapPng } from "./world-map.js";
import {
  DEFAULT_OPENERS,
  getAllChats,
  getAllCountryNotes,
  getAllPairings,
  getSettings
} from "../shared/db.js";
import {
  TRANSLATOR_PRESETS,
  SUPPORTED_LANGUAGES,
  normalizeTranslatorConfig,
  getOriginPattern,
  getDefaultLanguageForCountry
} from "../shared/translator.js";

const RELEASES_URL =
  "https://api.github.com/repos/mukhtharcm/twostrangers-journal/releases/latest";

const state = {
  view: "chats",           // "chats" | "map" | "patterns"
  chats: [],
  countryNotes: {},
  pairings: [],
  settings: { enabled: true, saveMode: "any", showHud: true },
  filterMode: "all",       // "all" | "starred" | "noted" | "highlights"
  selectedCountry: "",     // "" or ISO-2 code
  selectedTag: "",         // "" or tag string
  countrySort: "count",    // "count" | "recent" | "alpha"
  patCountrySort: "paired",
  patFeedFilter: "all",    // "all" | "zero" | "they_skip" | "you_skip" | "talked"
  mapMetric: "chats",      // "chats" | "talkRate" | "pairings"
  searchQuery: "",
  selectedChatId: null
};

const el = (id) => document.getElementById(id);

const workspace = el("workspace");
const patternsPane = el("patterns-pane");
const mapPane = el("map-pane");
const tabChats = el("tab-chats");
const tabMap = el("tab-map");
const tabPatterns = el("tab-patterns");
const patKpis = el("pat-kpis");
const patCountrySort = el("pat-country-sort");
const patCountryBody = el("pat-country-body");
const patOpenersBody = el("pat-openers-body");
const patRegionBody = el("pat-region-body");
const patNearGlobal = el("pat-near-global");
const patFirstMover = el("pat-firstmover");
const patHours = el("pat-hours");
const patDow = el("pat-dow");
const patFeed = el("pat-feed");
const worldMapHost = el("world-map-host");
const mapSub = el("map-sub");
const mapHint = el("map-hint");
const mapChips = el("map-chips");
const mapExportPng = el("map-export-png");
const mapMetrics = el("map-metrics");
const loggingPill = el("logging-pill");
const loggingLabel = el("logging-label");
const statCountries = el("stat-countries");
const statChats = el("stat-chats");
const statMsgs = el("stat-msgs");
const countAll = el("count-all");
const countStarred = el("count-starred");
const countNoted = el("count-noted");
const countHighlights = el("count-highlights");
const countrySort = el("country-sort");
const countryList = el("country-list");
const tagsSection = el("tags-section");
const tagCloud = el("tag-cloud");
const searchInput = el("search-input");
const compactCountry = el("compact-country");
const compactStarred = el("compact-starred");
const compactNoted = el("compact-noted");
const compactHighlights = el("compact-highlights");
const countryDossier = el("country-dossier");
const dossierTitle = el("dossier-title");
const dossierStatus = el("dossier-status");
const dossierNotes = el("dossier-notes");
const listMeta = el("list-meta");
const chatList = el("chat-list");
const readerEmpty = el("reader-empty");
const readerContent = el("reader-content");
const btnBack = el("btn-back");
const rFlag = el("r-flag");
const rCountry = el("r-country");
const rSub = el("r-sub");
const rStar = el("r-star");
const rCopyAi = el("r-copy-ai");
const rExport = el("r-export");
const rDelete = el("r-delete");
const rSaveBadge = el("r-save-badge");
const chatJournalDetails = el("chat-journal");
const rJournalSummary = el("r-journal-summary");
const rTitle = el("r-title");
const rNotes = el("r-notes");
const rTags = el("r-tags");
const rTagInput = el("r-tag-input");
const rTranscript = el("r-transcript");
const modalExport = el("modal-export");
const modalChatExport = el("modal-chat-export");
const ceSub = el("ce-sub");
const ceMyName = el("ce-my-name");
const ceTheirName = el("ce-their-name");
const ceIncludeNotes = el("ce-include-notes");
const ceMsg = el("ce-msg");
const modalSettings = el("modal-settings");
const exportScopeText = el("export-scope-text");
const exportMsg = el("export-msg");
const lastBackupLine = el("last-backup-line");
const openersList = el("openers-list");
const openerNew = el("opener-new");
const openerAdd = el("opener-add");
const updateCurrent = el("update-current");
const updateCheck = el("update-check");
const updateResult = el("update-result");
const toastEl = el("toast");

let toastTimer = null;
let noteDebounce = null;
let pendingReaderFlush = null;
let dossierDebounce = null;
let pendingDossierFlush = null;
let pendingFocusMsgId = null;
let flashTimer = null;

function flushReaderSave() {
  if (pendingReaderFlush) {
    clearTimeout(noteDebounce);
    noteDebounce = null;
    const fn = pendingReaderFlush;
    pendingReaderFlush = null;
    fn();
  }
}

function flushDossierSave() {
  if (pendingDossierFlush) {
    clearTimeout(dossierDebounce);
    dossierDebounce = null;
    const fn = pendingDossierFlush;
    pendingDossierFlush = null;
    fn();
  }
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 2400);
}

function sendBg(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (resp) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(resp || { ok: false });
    });
  });
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("FileReader failed"));
    reader.readAsDataURL(blob);
  });
}

function waitChromeDownload(downloadId, timeoutMs = 6000) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { chrome.downloads.onChanged.removeListener(onChanged); } catch {}
      resolve(result);
    };
    const inspect = () => {
      chrome.downloads.search({ id: downloadId }, (items) => {
        const item = items?.[0];
        if (!item) return;
        if (item.state === "complete") {
          finish({ ok: true, path: item.filename || "", method: "chrome.downloads" });
        } else if (item.state === "interrupted") {
          finish({ ok: false, error: item.error || "INTERRUPTED", method: "chrome.downloads" });
        }
      });
    };
    const onChanged = (delta) => {
      if (delta.id !== downloadId) return;
      if (delta.state?.current === "complete" || delta.state?.current === "interrupted") {
        inspect();
      }
    };
    chrome.downloads.onChanged.addListener(onChanged);
    const timer = setTimeout(() => {
      chrome.downloads.search({ id: downloadId }, (items) => {
        const item = items?.[0];
        if (item?.filename) {
          finish({ ok: true, path: item.filename, method: "chrome.downloads" });
        } else {
          finish({ ok: true, path: "", method: "chrome.downloads" });
        }
      });
    }, timeoutMs);
    inspect();
  });
}

async function downloadBlob(blob, filename) {
  let chromeErr = "";

  // Tier 1: Chrome Downloads API with data: URL (reliable across Side Panel, modals & full tabs).
  if (typeof chrome !== "undefined" && chrome.downloads && typeof chrome.downloads.download === "function") {
    try {
      const url = blob.size <= 15 * 1024 * 1024 ? await blobToDataUrl(blob) : URL.createObjectURL(blob);
      const isBlobUrl = url.startsWith("blob:");
      const started = await new Promise((resolve) => {
        chrome.downloads.download({ url, filename, conflictAction: "uniquify", saveAs: false }, (downloadId) => {
          const err = chrome.runtime.lastError?.message;
          if (err || !downloadId) resolve({ ok: false, error: err || "No downloadId" });
          else resolve({ ok: true, downloadId });
        });
      });
      if (started.ok) {
        const done = await waitChromeDownload(started.downloadId);
        if (isBlobUrl) setTimeout(() => URL.revokeObjectURL(url), 10000);
        if (done.ok) return done;
        chromeErr = done.error || "Interrupted";
      } else {
        if (isBlobUrl) URL.revokeObjectURL(url);
        chromeErr = started.error || "Download rejected";
      }
    } catch (err) {
      chromeErr = err?.message || String(err);
    }
  }

  // Tier 2: Native File System Access Save Picker (works offline without Chrome Downloads).
  if (typeof window.showSaveFilePicker === "function") {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: filename });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return { ok: true, path: handle.name || filename, method: "savePicker" };
    } catch (err) {
      if (err?.name === "AbortError") return { ok: false, cancelled: true };
      chromeErr = chromeErr || err?.message || String(err);
    }
  }

  // Tier 3: Anchor fallback inside open top-layer <dialog> (never inert document.body).
  try {
    const url = URL.createObjectURL(blob);
    const host = document.querySelector("dialog[open]") || document.body;
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = "none";
    host.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
    return { ok: true, path: "", method: "anchor", warning: chromeErr };
  } catch (err) {
    return { ok: false, error: chromeErr || err?.message || String(err) };
  }
}

function downloadFile(content, filename, mime) {
  return downloadBlob(new Blob([content], { type: mime }), filename);
}

function formatDownloadResult(res, fallbackName, extra = "") {
  if (res?.cancelled) return "Save cancelled.";
  if (!res?.ok) return `Download failed: ${res?.error || "Unknown error"}`;
  const where = res.path ? `Saved to ${res.path}` : `Saved ${fallbackName}`;
  return extra ? `${where} (${extra})` : where;
}

/** Turn a canvas data URL into a Blob without another network/DOM round trip. */
function dataUrlToBlob(dataUrl) {
  const comma = dataUrl.indexOf(",");
  const head = dataUrl.slice(0, comma);
  const body = dataUrl.slice(comma + 1);
  const mime = /:(.*?);/.exec(head)?.[1] || "image/png";
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** 0.5834 -> "58%" (keeps "—" for a missing denominator). */
function formatPct(rate) {
  if (typeof rate !== "number" || Number.isNaN(rate)) return "—";
  return `${Math.round(rate * 100)}%`;
}

function relativeAgo(ts) {
  const diff = Date.now() - ts;
  if (!Number.isFinite(diff) || diff < 0) return "just now";
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} month${months === 1 ? "" : "s"} ago`;
  return `${Math.floor(months / 12)}y ago`;
}

/** Numeric semver-ish compare; returns >0 when a is newer than b. */
function compareVersions(a, b) {
  const parse = (v) =>
    String(v || "")
      .replace(/^v/i, "")
      .split(/[.+-]/)
      .map((part) => Number.parseInt(part, 10))
      .map((n) => (Number.isFinite(n) ? n : 0));
  const left = parse(a);
  const right = parse(b);
  const len = Math.max(left.length, right.length);
  for (let i = 0; i < len; i++) {
    const l = left[i] || 0;
    const r = right[i] || 0;
    if (l !== r) return l - r;
  }
  return 0;
}

function currentVersion() {
  return chrome.runtime.getManifest?.().version || "1.1.0";
}

/** Saved openers, falling back to the defaults when none are stored yet. */
function getOpeners() {
  const saved = state.settings?.openers;
  if (Array.isArray(saved) && saved.length) {
    const clean = saved.map((o) => String(o ?? "").trim()).filter(Boolean);
    if (clean.length) return clean;
  }
  return [...DEFAULT_OPENERS];
}

function formatRelativeDate(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return formatTime(ts);
  const diffDays = Math.floor((now - d) / 86400000);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return d.toLocaleDateString("en", { weekday: "short" });
  return d.toLocaleDateString("en", { month: "short", day: "numeric" });
}

function highlightNode(text, query) {
  const frag = document.createDocumentFragment();
  if (!query) {
    frag.append(text);
    return frag;
  }
  const lower = text.toLowerCase();
  const q = query.toLowerCase();
  let pos = 0;
  let idx = lower.indexOf(q, pos);
  while (idx !== -1) {
    if (idx > pos) frag.append(text.slice(pos, idx));
    const mark = document.createElement("mark");
    mark.textContent = text.slice(idx, idx + q.length);
    frag.append(mark);
    pos = idx + q.length;
    idx = lower.indexOf(q, pos);
  }
  if (pos < text.length) frag.append(text.slice(pos));
  return frag;
}

function matchesSearch(chat, q) {
  if (!q) return true;
  const needle = q.toLowerCase();
  if (getCountryName(chat.country).toLowerCase().includes(needle)) return true;
  if ((chat.country || "").toLowerCase() === needle) return true;
  if ((chat.title || "").toLowerCase().includes(needle)) return true;
  if ((chat.notes || "").toLowerCase().includes(needle)) return true;
  if ((chat.tags || []).some((t) => t.toLowerCase().includes(needle))) return true;
  for (const ev of chat.events || []) {
    if (ev.text && ev.text.toLowerCase().includes(needle)) return true;
    if (ev.summary && ev.summary.toLowerCase().includes(needle)) return true;
  }
  return false;
}

function getSearchSnippet(chat, q) {
  if (!q) return chat.notes?.trim() || chat.preview || "(No messages yet)";
  const needle = q.toLowerCase();
  if (chat.notes && chat.notes.toLowerCase().includes(needle)) {
    return `📝 ${chat.notes.trim()}`;
  }
  for (const ev of chat.events || []) {
    if (ev.kind === "msg" && ev.text && ev.text.toLowerCase().includes(needle)) {
      return `${ev.sender === "me" ? "You: " : ""}${ev.text}`;
    }
    if (ev.kind === "question" && ev.text && ev.text.toLowerCase().includes(needle)) {
      return `❓ ${ev.text}`;
    }
  }
  return chat.preview || "(Matched metadata)";
}

function getFilteredChats() {
  const q = state.searchQuery.trim();
  return state.chats.filter((chat) => {
    if (state.filterMode === "starred" && !chat.starred) return false;
    if (state.filterMode === "noted" && !(chat.notes && chat.notes.trim())) return false;
    if (state.selectedCountry && chat.country !== state.selectedCountry) return false;
    if (state.selectedTag && !(chat.tags || []).includes(state.selectedTag)) return false;
    return matchesSearch(chat, q);
  });
}

function getSelectedChat() {
  return state.chats.find((c) => c.id === state.selectedChatId) || null;
}

function countHighlightedMessages() {
  let total = 0;
  for (const chat of state.chats) {
    for (const ev of chat.events || []) {
      if (ev && ev.kind === "msg" && ev.highlighted === true) total += 1;
    }
  }
  return total;
}

/** Jump from a highlight card straight to the exact bubble in its transcript. */
function openChatAtMessage(chatId, msgId) {
  if (chatId === null || chatId === undefined) return;
  flushReaderSave();
  state.selectedChatId = chatId;
  pendingFocusMsgId = msgId;
  workspace.classList.add("reading");
  renderChatList();
  renderReader(true);
}

function renderTopStats() {
  const countries = new Set(state.chats.map((c) => c.country));
  const totalMsgs = state.chats.reduce((sum, c) => sum + (c.totalMsgCount || 0), 0);
  statCountries.textContent = String(countries.size);
  statChats.textContent = String(state.chats.length);
  statMsgs.textContent = totalMsgs.toLocaleString("en");

  countAll.textContent = String(state.chats.length);
  countStarred.textContent = String(state.chats.filter((c) => c.starred).length);
  countNoted.textContent = String(state.chats.filter((c) => c.notes && c.notes.trim()).length);
  countHighlights.textContent = String(countHighlightedMessages());

  const enabled = state.settings.enabled !== false;
  loggingPill.classList.toggle("paused", !enabled);
  loggingLabel.textContent = enabled ? "Logging" : "Paused";
}

function renderRail() {
  // Update top filter nav states
  document.querySelectorAll(".nav-item[data-filter]").forEach((btn) => {
    const active = !state.selectedCountry && !state.selectedTag && btn.dataset.filter === state.filterMode;
    btn.classList.toggle("active", active);
  });
  compactStarred.classList.toggle("active", state.filterMode === "starred");
  compactNoted.classList.toggle("active", state.filterMode === "noted");
  compactHighlights.classList.toggle("active", state.filterMode === "highlights");

  // Aggregate countries
  const byCountry = new Map();
  for (const chat of state.chats) {
    const code = chat.country || "XX";
    const cur = byCountry.get(code) || { code, count: 0, latest: 0 };
    cur.count++;
    if ((chat.startedAt || 0) > cur.latest) cur.latest = chat.startedAt || 0;
    byCountry.set(code, cur);
  }
  const rows = Array.from(byCountry.values());
  if (state.countrySort === "alpha") {
    rows.sort((a, b) => getCountryName(a.code).localeCompare(getCountryName(b.code)));
  } else if (state.countrySort === "recent") {
    rows.sort((a, b) => b.latest - a.latest);
  } else {
    rows.sort((a, b) => b.count - a.count || b.latest - a.latest);
  }

  countryList.innerHTML = "";
  if (rows.length === 0) {
    const empty = document.createElement("div");
    empty.className = "list-empty";
    empty.textContent = "No countries yet";
    countryList.appendChild(empty);
  } else {
    for (const row of rows) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `country-row${state.selectedCountry === row.code ? " active" : ""}`;
      const hasDossier = Boolean(state.countryNotes[row.code]?.notes?.trim());
      btn.innerHTML = `
        <span class="c-flag">${getFlagEmoji(row.code)}</span>
        <span class="c-name"></span>
        ${hasDossier ? '<span class="c-note-dot" title="Has country notes"></span>' : ""}
        <span class="c-cnt">${row.count}</span>
      `;
      btn.querySelector(".c-name").textContent = getCountryName(row.code);
      btn.addEventListener("click", () => {
        flushDossierSave();
        state.selectedCountry = state.selectedCountry === row.code ? "" : row.code;
        state.selectedTag = "";
        renderAll();
      });
      countryList.appendChild(btn);
    }
  }

  // Sync compact country select (for side panel)
  const prevVal = state.selectedCountry;
  compactCountry.innerHTML = `<option value="">All countries (${rows.length})</option>`;
  for (const row of rows) {
    const opt = document.createElement("option");
    opt.value = row.code;
    opt.textContent = `${getFlagEmoji(row.code)} ${getCountryName(row.code)} (${row.count})`;
    compactCountry.appendChild(opt);
  }
  compactCountry.value = prevVal;

  // Aggregate tags
  const tagCounts = new Map();
  for (const chat of state.chats) {
    for (const tag of chat.tags || []) {
      tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
    }
  }
  const sortedTags = Array.from(tagCounts.entries()).sort((a, b) => b[1] - a[1]);
  tagsSection.hidden = sortedTags.length === 0;
  tagCloud.innerHTML = "";
  for (const [tag, cnt] of sortedTags) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `tag-pill${state.selectedTag === tag ? " active" : ""}`;
    btn.textContent = `#${tag} (${cnt})`;
    btn.addEventListener("click", () => {
      state.selectedTag = state.selectedTag === tag ? "" : tag;
      renderAll();
    });
    tagCloud.appendChild(btn);
  }
}

function renderCountryDossier() {
  if (!state.selectedCountry) {
    countryDossier.hidden = true;
    return;
  }
  countryDossier.hidden = false;
  const code = state.selectedCountry;
  dossierTitle.textContent = `${getFlagEmoji(code)} ${getCountryName(code)} — Country Notes`;
  const existing = state.countryNotes[code]?.notes || "";
  if (document.activeElement !== dossierNotes) {
    dossierNotes.value = existing;
  }
  dossierStatus.textContent = "";
}

function renderHighlights() {
  const q = state.searchQuery.trim();
  const items = extractHighlights(state.chats, {
    country: state.selectedCountry,
    query: q
  });

  listMeta.textContent = `✨ Highlights · ${items.length} message${items.length === 1 ? "" : "s"}`;
  chatList.innerHTML = "";

  if (items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "list-empty";
    empty.textContent = countHighlightedMessages()
      ? "No highlighted messages match this filter."
      : "No highlights yet. Tap ☆ beside any message in a transcript to keep the lines worth remembering here.";
    chatList.appendChild(empty);
    return;
  }

  for (const item of items.slice(0, 400)) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "hl-card";

    const top = document.createElement("div");
    top.className = "hl-top";

    const flag = document.createElement("span");
    flag.className = "hl-flag";
    flag.textContent = item.flag || "🌐";

    const country = document.createElement("span");
    country.className = "hl-country";
    const title = item.chatTitle?.trim();
    country.textContent = title ? `${item.countryName} · ${title}` : item.countryName;

    const who = document.createElement("span");
    who.className = `hl-who${item.sender === "me" ? "" : " them"}`;
    who.textContent = item.sender === "me" ? "You" : "Stranger";

    const date = document.createElement("span");
    date.className = "hl-date";
    date.textContent = formatRelativeDate(item.ts);

    top.append(flag, country, who, date);

    const quote = document.createElement("div");
    quote.className = "hl-quote";
    quote.append(highlightNode(item.text || "(empty message)", q));

    card.append(top, quote);
    card.addEventListener("click", () => openChatAtMessage(item.chatId, item.msgId));
    chatList.appendChild(card);
  }
}

function renderChatList() {
  if (state.filterMode === "highlights") {
    renderHighlights();
    return;
  }
  const filtered = getFilteredChats();
  const q = state.searchQuery.trim();

  const scopeLabel = state.selectedCountry
    ? `${getFlagEmoji(state.selectedCountry)} ${getCountryName(state.selectedCountry)}`
    : state.selectedTag
      ? `#${state.selectedTag}`
      : state.filterMode === "starred"
        ? "Starred"
        : state.filterMode === "noted"
          ? "With Notes"
          : "All Chats";

  listMeta.textContent = `${scopeLabel} · ${filtered.length} conversation${filtered.length === 1 ? "" : "s"}`;

  chatList.innerHTML = "";
  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "list-empty";
    empty.textContent =
      state.chats.length === 0
        ? "No conversations logged yet. Start chatting on twostrangers.xyz and they'll appear right here automatically."
        : "No conversations match this filter.";
    chatList.appendChild(empty);
    return;
  }

  for (const chat of filtered) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = `chat-card${chat.id === state.selectedChatId ? " selected" : ""}`;

    const top = document.createElement("div");
    top.className = "cc-top";

    const flag = document.createElement("span");
    flag.className = "cc-flag";
    flag.textContent = getFlagEmoji(chat.country);

    const title = document.createElement("span");
    title.className = "cc-title";
    title.textContent = chat.title?.trim() || getCountryName(chat.country);

    top.append(flag, title);
    if (chat.starred) {
      const star = document.createElement("span");
      star.className = "cc-star";
      star.textContent = "★";
      top.append(star);
    }

    const date = document.createElement("span");
    date.className = "cc-date";
    date.textContent = formatRelativeDate(chat.startedAt);
    top.append(date);

    const preview = document.createElement("div");
    preview.className = "cc-preview";
    preview.append(highlightNode(getSearchSnippet(chat, q), q));

    const foot = document.createElement("div");
    foot.className = "cc-foot";

    if (chat.title?.trim()) {
      const cBadge = document.createElement("span");
      cBadge.textContent = getCountryName(chat.country);
      foot.append(cBadge);
    }

    const msgBadge = document.createElement("span");
    msgBadge.className = `cc-badge${!chat.endedAt ? " live" : ""}`;
    msgBadge.textContent = !chat.endedAt
      ? `● Live · ${chat.totalMsgCount || 0} msgs`
      : `${chat.totalMsgCount || 0} msgs`;
    foot.append(msgBadge);

    if (chat.notes && chat.notes.trim()) {
      const noteBadge = document.createElement("span");
      noteBadge.className = "cc-badge note";
      noteBadge.textContent = "📝 Note";
      foot.append(noteBadge);
    }

    for (const tag of (chat.tags || []).slice(0, 3)) {
      const tBadge = document.createElement("span");
      tBadge.textContent = `#${tag}`;
      foot.append(tBadge);
    }

    card.append(top, preview, foot);
    card.addEventListener("click", () => {
      flushReaderSave();
      state.selectedChatId = chat.id;
      workspace.classList.add("reading");
      renderChatList();
      renderReader(true);
    });
    chatList.appendChild(card);
  }
}

function applyHighlight(ev, btn, bubble, on) {
  ev.highlighted = on;
  btn.classList.toggle("on", on);
  btn.textContent = on ? "★" : "☆";
  btn.title = on ? "Remove highlight" : "Highlight this message";
  btn.setAttribute("aria-pressed", String(on));
  if (bubble) bubble.classList.toggle("highlighted", on);
}

function makeStarButton(ev, bubble) {
  const on = ev.highlighted === true;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = `msg-star${on ? " on" : ""}`;
  btn.textContent = on ? "★" : "☆";
  btn.title = on ? "Remove highlight" : "Highlight this message";
  btn.setAttribute("aria-pressed", String(on));
  btn.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleMessageHighlight(ev, btn, bubble);
  });
  return btn;
}

async function toggleMessageHighlight(ev, btn, bubble) {
  const chat = getSelectedChat();
  if (!chat || ev.msgId === undefined || ev.msgId === null) return;

  const next = ev.highlighted !== true;
  applyHighlight(ev, btn, bubble, next);
  countHighlights.textContent = String(countHighlightedMessages());

  const res = await sendBg({ type: "TOGGLE_HIGHLIGHT", chatId: chat.id, msgId: ev.msgId });
  if (res?.ok) {
    if (res.chat) upsertChatLocal(res.chat);
    countHighlights.textContent = String(countHighlightedMessages());
    if (state.filterMode === "highlights") renderChatList();
    showToast(next ? "Highlighted ✨" : "Highlight removed");
    return;
  }

  if (/unknown message type/i.test(res?.error || "")) {
    // Older service worker without the handler: keep the flip for this session.
    showToast(next ? "Highlighted for this session" : "Highlight removed");
    return;
  }

  applyHighlight(ev, btn, bubble, !next);
  countHighlights.textContent = String(countHighlightedMessages());
  showToast("Couldn't save that highlight");
}

/* ---- Per-message translation (reader) ---- */

function translatorConfig() {
  return normalizeTranslatorConfig(state.settings?.translator);
}

function isTranslatorReady(cfg) {
  if (!cfg) return false;
  if (cfg.provider === "chrome") return true;
  const preset = TRANSLATOR_PRESETS[cfg.provider] || {};
  return Boolean(cfg.baseUrl && cfg.model && (!preset.requiresKey || cfg.apiKey));
}

/** Up to 10 messages before `index` in this chat, as reference for pronouns/slang/topic. */
function buildTranslateContext(chat, index) {
  const events = chat?.events || [];
  const context = [];
  for (let i = Math.min(index, events.length) - 1; i >= 0 && context.length < 10; i--) {
    const prev = events[i];
    if (prev?.kind !== "msg") continue;
    const text = String(prev.text || "").trim();
    if (!text) continue;
    context.unshift({ sender: prev.sender === "me" ? "me" : "them", text });
  }
  return context;
}

function findReplyQuoteText(chat, ev) {
  if (ev?.replyTo === undefined || ev?.replyTo === null) return "";
  const target = (chat?.events || []).find((e) => e?.kind === "msg" && e.msgId === ev.replyTo);
  return String(target?.text || "").trim().slice(0, 240);
}

function makeTranslateButton(ev, bubble, chat, index) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "msg-tr";
  btn.textContent = "\u6587A";
  btn.title = "Translate this message";
  btn.setAttribute("aria-label", "Translate this message");
  btn.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleMessageTranslation(ev, bubble, chat, index, btn);
  });
  return btn;
}

async function toggleMessageTranslation(ev, bubble, chat, index, btn) {
  const existing = bubble.querySelector(".bubble-tr");
  if (existing) {
    existing.hidden = !existing.hidden;
    btn.classList.toggle("on", !existing.hidden);
    return;
  }

  const cfg = translatorConfig();
  if (!isTranslatorReady(cfg)) {
    showToast("Set up Live Translator in Settings first");
    return;
  }

  const text = String(ev.text || "").trim();
  if (!text || text === "[GIF]") {
    showToast("Nothing to translate in this message");
    return;
  }

  const targetLang = cfg.myLanguage || "en";
  const sourceLang = getDefaultLanguageForCountry(chat.country).code || "auto";
  const context = buildTranslateContext(chat, index);
  const replyToText = findReplyQuoteText(chat, ev);

  btn.disabled = true;
  btn.textContent = "…";
  try {
    let translated = "";
    if (cfg.provider === "chrome") {
      const ChromeTranslator = typeof window !== "undefined" ? window.Translator : undefined;
      if (!ChromeTranslator || typeof ChromeTranslator.create !== "function") {
        showToast("Chrome on-device Translator is not available here");
        return;
      }
      const translator = await ChromeTranslator.create({
        sourceLanguage: sourceLang,
        targetLanguage: targetLang
      });
      try {
        translated = await translator.translate(text);
      } finally {
        try { translator.destroy?.(); } catch { /* ignore */ }
      }
    } else {
      const res = await sendBg({
        type: "TRANSLATE_TEXT",
        text: ev.text,
        targetLang,
        sourceLang,
        context,
        replyToText
      });
      if (!res?.ok) {
        showToast(res?.error || "Translation failed");
        return;
      }
      translated = String(res.translated || "").trim();
    }

    if (!translated) {
      showToast("Translation came back empty");
      return;
    }

    const node = document.createElement("div");
    node.className = "bubble-tr";
    node.dir = "auto";
    node.textContent = translated;
    bubble.appendChild(node);
    btn.classList.add("on");
  } catch (err) {
    showToast(err?.message || "Translation failed");
  } finally {
    btn.disabled = false;
    btn.textContent = "\u6587A";
  }
}

function renderReader(syncInputs = false) {
  const chat = getSelectedChat();
  if (!chat) {
    readerEmpty.hidden = false;
    readerContent.hidden = true;
    workspace.classList.remove("reading");
    return;
  }

  readerEmpty.hidden = true;
  readerContent.hidden = false;

  const countryName = getCountryName(chat.country);
  const region = getCountryRegion(chat.country);
  rFlag.textContent = getFlagEmoji(chat.country);
  rCountry.textContent = `${countryName} (${region})`;

  const parts = [formatDateTime(chat.startedAt)];
  if (chat.endedAt) {
    parts.push(formatDuration(chat.startedAt, chat.endedAt));
    parts.push(formatEndReason(chat.endReason));
  } else {
    parts.push("Active now");
  }
  parts.push(`${chat.totalMsgCount || 0} msgs`);
  rSub.textContent = parts.join(" · ");

  rStar.classList.toggle("starred", Boolean(chat.starred));

  if (syncInputs) {
    rTitle.value = chat.title || "";
    rNotes.value = chat.notes || "";
    rSaveBadge.textContent = "";
    const hasMeta = Boolean(chat.title?.trim() || chat.notes?.trim() || (chat.tags && chat.tags.length));
    // On narrow Side Panel, collapse empty notes drawer so the transcript gets maximum space
    if (window.innerWidth < 960) {
      chatJournalDetails.open = hasMeta;
    } else {
      chatJournalDetails.open = true;
    }
  }

  const metaBits = [];
  if (chat.notes?.trim()) metaBits.push("note");
  if (chat.tags?.length) metaBits.push(`${chat.tags.length} tag${chat.tags.length === 1 ? "" : "s"}`);
  rJournalSummary.textContent = metaBits.length
    ? `Journal Notes & Tags · ${metaBits.join(", ")}`
    : "Journal Notes & Tags";

  // Tags
  rTags.innerHTML = "";
  for (const tag of chat.tags || []) {
    const chip = document.createElement("span");
    chip.className = "r-tag";
    chip.textContent = `#${tag}`;
    const rm = document.createElement("button");
    rm.type = "button";
    rm.textContent = "×";
    rm.title = `Remove #${tag}`;
    rm.addEventListener("click", () => {
      const next = (chat.tags || []).filter((t) => t !== tag);
      updateChatMeta(chat.id, { tags: next });
    });
    chip.appendChild(rm);
    rTags.appendChild(chip);
  }

  // Transcript
  const q = state.searchQuery.trim();
  const prevScrollBottom =
    rTranscript.scrollHeight - rTranscript.scrollTop - rTranscript.clientHeight < 60;

  rTranscript.innerHTML = "";
  const events = chat.events || [];
  const msgById = new Map();
  const bubbleById = new Map();
  for (const ev of events) {
    if (ev.kind === "msg") msgById.set(ev.msgId, ev);
  }

  if (events.length === 0) {
    const empty = document.createElement("div");
    empty.className = "sys-card";
    empty.textContent = "No messages in this conversation yet.";
    rTranscript.appendChild(empty);
    return;
  }

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.kind === "msg") {
      const prev = events[i - 1];
      const next = events[i + 1];
      const samePrev =
        prev?.kind === "msg" &&
        prev.sender === ev.sender &&
        (!ev.ts || !prev.ts || ev.ts - prev.ts <= 120000);
      const sameNext =
        next?.kind === "msg" &&
        next.sender === ev.sender &&
        (!ev.ts || !next.ts || next.ts - ev.ts <= 120000) &&
        formatTime(ev.ts) === formatTime(next.ts);

      const row = document.createElement("div");
      const burstCls = samePrev && sameNext
        ? " burst-mid"
        : samePrev
          ? " burst-end"
          : sameNext
            ? " burst-start"
            : "";
      row.className = `msg-row${ev.sender === "me" ? " me" : ""}${burstCls}`;

      const bubble = document.createElement("div");
      bubble.className = `bubble${ev.highlighted === true ? " highlighted" : ""}`;
      bubbleById.set(ev.msgId, bubble);

      if (ev.replyTo !== undefined && ev.replyTo !== null) {
        const target = msgById.get(ev.replyTo);
        const qBtn = document.createElement("button");
        qBtn.type = "button";
        qBtn.className = "quote-box";
        qBtn.textContent = target ? target.text.slice(0, 140) : "Earlier message";
        qBtn.addEventListener("click", () => {
          const targetBubble = bubbleById.get(ev.replyTo);
          if (!targetBubble) return;
          targetBubble.scrollIntoView({ behavior: "smooth", block: "center" });
          targetBubble.classList.add("flash");
          setTimeout(() => targetBubble.classList.remove("flash"), 1000);
        });
        bubble.appendChild(qBtn);
      }

      const body = document.createElement("div");
      body.dir = "auto";
      if (ev.gif?.u && /^https:\/\/([a-z0-9-]+\.)*klipy\.com\//i.test(ev.gif.u)) {
        const img = document.createElement("img");
        img.className = "msg-gif";
        img.src = ev.gif.u;
        img.width = ev.gif.w || 220;
        img.height = ev.gif.h || 160;
        img.alt = ev.text || "GIF";
        img.loading = "lazy";
        img.referrerPolicy = "no-referrer";
        body.appendChild(img);
        if (ev.text && ev.text !== "[GIF]") {
          const cap = document.createElement("div");
          cap.className = "msg-gif-cap";
          cap.append(highlightNode(ev.text, q));
          body.appendChild(cap);
        }
      } else {
        body.append(highlightNode(ev.text, q));
      }
      bubble.appendChild(body);

      // Star + translate ride in a small gutter beside the bubble, so grouped bursts
      // keep their tight spacing (no extra line per message).
      const gutter = document.createElement("div");
      gutter.className = "msg-gutter";
      gutter.append(makeStarButton(ev, bubble), makeTranslateButton(ev, bubble, chat, i));
      const line = document.createElement("div");
      line.className = "msg-line";
      line.append(gutter, bubble);
      row.appendChild(line);

      const reactList = [];
      if (ev.reactions?.me) reactList.push(ev.reactions.me);
      if (ev.reactions?.them && ev.reactions.them !== ev.reactions?.me) {
        reactList.push(ev.reactions.them);
      }
      const showTime = Boolean(ev.ts && !sameNext);
      if (showTime || reactList.length) {
        const meta = document.createElement("div");
        meta.className = "msg-meta";
        if (showTime) {
          const tsSpan = document.createElement("span");
          tsSpan.textContent = formatTime(ev.ts);
          meta.appendChild(tsSpan);
        }
        if (reactList.length) {
          const rb = document.createElement("span");
          rb.className = "react-badge";
          const bothSame = ev.reactions?.me && ev.reactions.me === ev.reactions?.them;
          rb.textContent = bothSame ? `${ev.reactions.me} 2` : reactList.join(" ");
          meta.appendChild(rb);
        }
        row.appendChild(meta);
      }

      rTranscript.appendChild(row);
    } else if (ev.kind === "question") {
      const card = document.createElement("div");
      card.className = "sys-card";
      const b = document.createElement("b");
      b.textContent = "❓ Icebreaker Question";
      const p = document.createElement("div");
      p.append(highlightNode(ev.text, q));
      card.append(b, p);
      rTranscript.appendChild(card);
    } else if (ev.kind === "game") {
      const card = document.createElement("div");
      card.className = "sys-card";
      const b = document.createElement("b");
      b.textContent = `🎲 ${ev.gameLabel || ev.gameType}`;
      const p = document.createElement("div");
      p.append(highlightNode(ev.summary, q));
      card.append(b, p);
      rTranscript.appendChild(card);
    }
  }

  if (chat.endedAt) {
    const endCard = document.createElement("div");
    endCard.className = "sys-card";
    endCard.textContent = `Chat ended (${formatEndReason(chat.endReason)}) · ${formatTime(chat.endedAt)}`;
    rTranscript.appendChild(endCard);
  }

  const focusId = pendingFocusMsgId;
  pendingFocusMsgId = null;
  const focusBubble = focusId === null || focusId === undefined ? null : bubbleById.get(focusId);
  if (focusBubble) {
    focusBubble.scrollIntoView({ block: "center" });
    focusBubble.classList.add("flash");
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => focusBubble.classList.remove("flash"), 1500);
  } else if (syncInputs || prevScrollBottom) {
    rTranscript.scrollTop = rTranscript.scrollHeight;
  }
}

function formatSec(sec) {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return "—";
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return rem ? `${m}m ${rem}s` : `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function emptyTableRow(cols, text) {
  const tr = document.createElement("tr");
  tr.className = "row-empty";
  const td = document.createElement("td");
  td.colSpan = cols;
  td.className = "list-empty";
  td.textContent = text;
  tr.appendChild(td);
  return tr;
}

function renderPatterns() {
  const list = state.pairings || [];
  const savedIds = new Set(state.chats.map((c) => c.id));

  const total = list.length;
  const countries = new Set(list.map((p) => p.country));
  const talked = list.filter((p) => p.bothSpoke);
  const zeroSkips = list.filter((p) => (p.totalMsgCount || 0) === 0);
  const theySkipped = list.filter((p) => p.endReason === "skip");
  const youSkipped = list.filter((p) => p.endReason === "you_skipped");

  const skipDurations = zeroSkips
    .map((p) => p.durationSec)
    .filter((d) => typeof d === "number")
    .sort((a, b) => a - b);
  const medianSkip = skipDurations.length
    ? skipDurations[Math.floor(skipDurations.length / 2)]
    : null;

  const pct = (n) => (total ? `${Math.round((n / total) * 100)}%` : "0%");

  patKpis.innerHTML = "";
  const kpis = [
    { label: "Total Pairings", val: String(total), sub: `${countries.size} countries seen` },
    { label: "Both Spoke", val: pct(talked.length), sub: `${talked.length} real conversations` },
    {
      label: "0-Msg Skips",
      val: pct(zeroSkips.length),
      sub: medianSkip !== null ? `${zeroSkips.length} skips · median ${formatSec(medianSkip)}` : `${zeroSkips.length} instant skips`
    },
    {
      label: "Skip Direction",
      val: `${theySkipped.length} / ${youSkipped.length}`,
      sub: "They skipped / You skipped"
    }
  ];
  for (const k of kpis) {
    const card = document.createElement("div");
    card.className = "kpi-card";
    card.innerHTML = `<span class="kpi-label"></span><span class="kpi-val"></span><span class="kpi-sub"></span>`;
    card.querySelector(".kpi-label").textContent = k.label;
    card.querySelector(".kpi-val").textContent = k.val;
    card.querySelector(".kpi-sub").textContent = k.sub;
    patKpis.appendChild(card);
  }

  // Country stats table
  const byCountry = new Map();
  for (const p of list) {
    const code = p.country || "XX";
    const cur = byCountry.get(code) || {
      code,
      paired: 0,
      talked: 0,
      zero: 0,
      theySkip: 0,
      youSkip: 0,
      msgs: 0,
      durSum: 0,
      durCnt: 0
    };
    cur.paired++;
    if (p.bothSpoke) cur.talked++;
    if ((p.totalMsgCount || 0) === 0) cur.zero++;
    if (p.endReason === "skip") cur.theySkip++;
    if (p.endReason === "you_skipped") cur.youSkip++;
    cur.msgs += p.totalMsgCount || 0;
    if (typeof p.durationSec === "number") {
      cur.durSum += p.durationSec;
      cur.durCnt++;
    }
    byCountry.set(code, cur);
  }

  const rows = Array.from(byCountry.values()).map((r) => ({
    ...r,
    talkRate: r.paired ? r.talked / r.paired : 0,
    skipRate: r.paired ? r.zero / r.paired : 0,
    avgMsgs: r.paired ? r.msgs / r.paired : 0,
    avgDur: r.durCnt ? r.durSum / r.durCnt : null
  }));

  if (state.patCountrySort === "talkRate") {
    rows.sort((a, b) => b.talkRate - a.talkRate || b.paired - a.paired);
  } else if (state.patCountrySort === "skipRate") {
    rows.sort((a, b) => b.skipRate - a.skipRate || b.paired - a.paired);
  } else if (state.patCountrySort === "avgMsgs") {
    rows.sort((a, b) => b.avgMsgs - a.avgMsgs || b.paired - a.paired);
  } else if (state.patCountrySort === "alpha") {
    rows.sort((a, b) => getCountryName(a.code).localeCompare(getCountryName(b.code)));
  } else {
    rows.sort((a, b) => b.paired - a.paired || b.talked - a.talked);
  }

  patCountryBody.innerHTML = "";
  if (rows.length === 0) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 8;
    td.className = "list-empty";
    td.textContent = "No pairings recorded yet. Start chatting on twostrangers.xyz to see country & skip patterns.";
    tr.appendChild(td);
    patCountryBody.appendChild(tr);
  } else {
    for (const r of rows) {
      const tr = document.createElement("tr");
      const talkPct = Math.round(r.talkRate * 100);
      const zeroPct = Math.round(r.skipRate * 100);
      tr.innerHTML = `
        <td><span class="pf-flag">${getFlagEmoji(r.code)}</span> <span class="pt-name"></span></td>
        <td><b>${r.paired}</b></td>
        <td><span class="bar-mini"><span class="bar-track"><span class="bar-fill" style="width:${talkPct}%"></span></span>${talkPct}% (${r.talked})</span></td>
        <td>${r.zero} (${zeroPct}%)</td>
        <td>${r.theySkip}</td>
        <td>${r.youSkip}</td>
        <td>${r.avgMsgs.toFixed(1)}</td>
        <td>${formatSec(r.avgDur)}</td>
      `;
      tr.querySelector(".pt-name").textContent = getCountryName(r.code);
      tr.addEventListener("click", () => {
        state.selectedCountry = r.code;
        state.selectedTag = "";
        setView("chats");
      });
      patCountryBody.appendChild(tr);
    }
  }

  // Opener win-rate — your first message, and what came back
  const openerRows = computeOpenerStats(state.chats, list).slice(0, 15);
  patOpenersBody.innerHTML = "";
  if (openerRows.length === 0) {
    patOpenersBody.appendChild(
      emptyTableRow(5, "No openers recorded yet — the first message of each chat appears here.")
    );
  } else {
    for (const o of openerRows) {
      const tr = document.createElement("tr");
      tr.className = "row-static";
      tr.innerHTML = `
        <td class="pt-opener"></td>
        <td class="num" data-label="Used">${o.count}</td>
        <td class="num" data-label="Reply">${formatPct(o.replyRate)}</td>
        <td class="num" data-label="Both spoke">${formatPct(o.talkRate)}</td>
        <td class="num" data-label="Avg msgs">${Number(o.avgMsgs || 0).toFixed(1)}</td>
      `;
      tr.querySelector(".pt-opener").textContent = o.label;
      tr.title = `${o.count} used · ${o.replied} replied · ${o.bothSpoke} both spoke`;
      patOpenersBody.appendChild(tr);
    }
  }

  // Region rollup
  const regionRows = computeRegionStats(list);
  patRegionBody.innerHTML = "";
  if (regionRows.length === 0) {
    patRegionBody.appendChild(emptyTableRow(5, "No pairings recorded yet."));
  } else {
    for (const r of regionRows) {
      const tr = document.createElement("tr");
      tr.className = "row-static";
      tr.innerHTML = `
        <td class="pt-region"></td>
        <td class="num" data-label="Paired">${r.paired}</td>
        <td class="num" data-label="Both spoke">${formatPct(r.talkRate)}</td>
        <td class="num" data-label="0-msg skips">${r.zeroSkips} (${formatPct(r.skipRate)})</td>
        <td class="num" data-label="Avg msgs">${Number(r.avgMsgs || 0).toFixed(1)}</td>
      `;
      tr.querySelector(".pt-region").textContent = r.region;
      tr.title = `${r.talked} of ${r.paired} pairings got a reply from both sides`;
      patRegionBody.appendChild(tr);
    }
  }

  // Near Me vs. Global
  const ng = computeNearVsGlobal(list);
  patNearGlobal.innerHTML = "";
  const ngGrid = document.createElement("div");
  ngGrid.className = "ng-grid";
  for (const [label, data] of [
    ["Near you", ng.near],
    ["Global", ng.global]
  ]) {
    const block = document.createElement("div");
    block.className = "ng-block";
    block.innerHTML = `
      <span class="ng-title"></span>
      <div class="ng-row"><span>Paired</span><b>${data.paired}</b></div>
      <div class="ng-row"><span>Both spoke</span><b>${formatPct(data.talkRate)}</b></div>
      <div class="ng-row"><span>0-msg skips</span><b>${formatPct(data.skipRate)}</b></div>
      <div class="ng-row"><span>Avg msgs</span><b>${Number(data.avgMsgs || 0).toFixed(1)}</b></div>
    `;
    block.querySelector(".ng-title").textContent = label;
    ngGrid.appendChild(block);
  }
  patNearGlobal.appendChild(ngGrid);
  if (ng.quickQueueCount > 0) {
    const note = document.createElement("p");
    note.className = "ng-note";
    const b = document.createElement("b");
    b.textContent = String(ng.quickQueueCount);
    note.append(b, ` quick-skipper${ng.quickQueueCount === 1 ? "" : "s"} in the queue`);
    patNearGlobal.appendChild(note);
  }

  // Who broke the ice
  const fm = computeFirstMoverStats(list);
  patFirstMover.innerHTML = "";
  const fmList = document.createElement("div");
  fmList.className = "fm-list";
  for (const [label, data] of [
    ["You opened", fm.youOpened],
    ["They opened", fm.themOpened]
  ]) {
    const row = document.createElement("div");
    row.className = "fm-row";
    const who = document.createElement("span");
    who.className = "fm-who";
    who.textContent = label;
    const count = document.createElement("b");
    count.textContent = String(data.count);
    const sub = document.createElement("span");
    sub.className = "fm-sub";
    sub.textContent =
      data.avgDelaySec === null
        ? `${formatPct(data.talkRate)} talked`
        : `${formatPct(data.talkRate)} talked · ${formatSec(data.avgDelaySec)} to start`;
    row.append(who, count, sub);
    fmList.appendChild(row);
  }
  patFirstMover.appendChild(fmList);
  if (fm.nobodyOpened.count > 0) {
    const note = document.createElement("p");
    note.className = "ng-note";
    note.textContent = `${fm.nobodyOpened.count} pairing${fm.nobodyOpened.count === 1 ? "" : "s"} never got a first message`;
    patFirstMover.appendChild(note);
  }

  // Time-of-day 24-hour chart
  const hours = Array.from({ length: 24 }, () => ({ talk: 0, skip: 0 }));
  for (const p of list) {
    const h = typeof p.hourOfDay === "number" ? p.hourOfDay : new Date(p.startedAt || 0).getHours();
    if (h >= 0 && h < 24) {
      if (p.bothSpoke) hours[h].talk++;
      else hours[h].skip++;
    }
  }
  const maxHour = Math.max(1, ...hours.map((h) => h.talk + h.skip));
  patHours.innerHTML = "";
  hours.forEach((h, idx) => {
    const totalH = h.talk + h.skip;
    const col = document.createElement("div");
    col.className = "hour-col";
    col.title = `${String(idx).padStart(2, "0")}:00 — ${totalH} paired (${h.talk} talked, ${h.skip} skipped/1-sided)`;
    const stack = document.createElement("div");
    stack.className = "hour-stack";
    const hPx = totalH ? Math.max(8, Math.round((totalH / maxHour) * 82)) : 3;
    stack.style.height = `${hPx}px`;
    if (totalH) {
      const tDiv = document.createElement("div");
      tDiv.className = "hour-talk";
      tDiv.style.height = `${Math.round((h.talk / totalH) * 100)}%`;
      const sDiv = document.createElement("div");
      sDiv.className = "hour-skip";
      sDiv.style.height = `${Math.round((h.skip / totalH) * 100)}%`;
      stack.append(tDiv, sDiv);
    }
    const lbl = document.createElement("span");
    lbl.className = "hour-lbl";
    lbl.textContent = idx % 3 === 0 ? String(idx).padStart(2, "0") : "";
    col.append(stack, lbl);
    patHours.appendChild(col);
  });

  // Day-of-week chart, same stacked style as the hour chart
  const dow = computeDayOfWeekStats(list);
  const maxDow = Math.max(1, ...dow.map((d) => d.paired));
  patDow.innerHTML = "";
  for (const d of dow) {
    const col = document.createElement("div");
    col.className = "hour-col";
    const other = Math.max(0, d.paired - d.talked);
    col.title = `${d.label}: ${d.paired} paired (${d.talked} talked, ${other} skipped / 1-sided) · ${formatPct(d.talkRate)} talked`;
    const stack = document.createElement("div");
    stack.className = "hour-stack";
    const hPx = d.paired ? Math.max(8, Math.round((d.paired / maxDow) * 82)) : 3;
    stack.style.height = `${hPx}px`;
    if (d.paired) {
      const tDiv = document.createElement("div");
      tDiv.className = "hour-talk";
      tDiv.style.height = `${Math.round((d.talked / d.paired) * 100)}%`;
      const sDiv = document.createElement("div");
      sDiv.className = "hour-skip";
      sDiv.style.height = `${Math.round((other / d.paired) * 100)}%`;
      stack.append(tDiv, sDiv);
    }
    const lbl = document.createElement("span");
    lbl.className = "hour-lbl";
    lbl.textContent = d.label;
    col.append(stack, lbl);
    patDow.appendChild(col);
  }

  // Recent Pairings & Skips Feed
  const filteredFeed = list.filter((p) => {
    if (state.patFeedFilter === "zero") return (p.totalMsgCount || 0) === 0;
    if (state.patFeedFilter === "they_skip") return p.endReason === "skip";
    if (state.patFeedFilter === "you_skip") return p.endReason === "you_skipped";
    if (state.patFeedFilter === "talked") return p.bothSpoke;
    return true;
  });

  patFeed.innerHTML = "";
  if (filteredFeed.length === 0) {
    const empty = document.createElement("div");
    empty.className = "list-empty";
    empty.textContent = "No pairings match this filter yet.";
    patFeed.appendChild(empty);
  } else {
    for (const p of filteredFeed.slice(0, 150)) {
      const hasChat = savedIds.has(p.id);
      const row = document.createElement(hasChat ? "button" : "div");
      if (hasChat) row.type = "button";
      row.className = `pf-row${hasChat ? " clickable" : ""}`;

      const badgeClass = p.bothSpoke
        ? "talked"
        : p.endReason === "skip" || p.endReason === "you_skipped"
          ? "skip"
          : "";
      const outcome = p.endReason ? formatEndReason(p.endReason) : "Active";
      const firstWho =
        p.firstMsgBy === "me" ? " · you opened" : p.firstMsgBy === "them" ? " · they opened" : "";

      row.innerHTML = `
        <span class="pf-flag">${getFlagEmoji(p.country)}</span>
        <span class="pf-country"></span>
        <span class="pf-meta"></span>
        <span class="pf-badge ${badgeClass}"></span>
        <span class="pf-time"></span>
      `;
      row.querySelector(".pf-country").textContent = getCountryName(p.country);
      row.querySelector(".pf-meta").textContent = `${p.totalMsgCount || 0} msgs · ${formatSec(p.durationSec)}${firstWho}${hasChat ? " · Open chat →" : ""}`;
      row.querySelector(".pf-badge").textContent = outcome;
      row.querySelector(".pf-time").textContent = `${formatRelativeDate(p.startedAt)} ${formatTime(p.startedAt)}`;

      if (hasChat) {
        row.addEventListener("click", () => {
          state.selectedChatId = p.id;
          setView("chats");
          workspace.classList.add("reading");
          renderAll(true);
        });
      }
      patFeed.appendChild(row);
    }
  }
}

function setView(view) {
  state.view = view;
  const isPatterns = view === "patterns";
  const isMap = view === "map";
  workspace.hidden = isPatterns || isMap;
  mapPane.hidden = !isMap;
  patternsPane.hidden = !isPatterns;
  for (const [tab, on] of [
    [tabChats, view === "chats"],
    [tabMap, isMap],
    [tabPatterns, isPatterns]
  ]) {
    tab.classList.toggle("active", on);
    tab.setAttribute("aria-selected", String(on));
  }
  if (isPatterns) renderPatterns();
  else if (isMap) renderMap();
  else renderAll(false);
}

function renderMap() {
  const countries = new Set();
  for (const chat of state.chats) if (chat.country) countries.add(chat.country);
  for (const pairing of state.pairings) if (pairing?.country) countries.add(pairing.country);

  mapSub.textContent = countries.size
    ? `${countries.size} countr${countries.size === 1 ? "y" : "ies"} · ${state.chats.length} chat${state.chats.length === 1 ? "" : "s"} · ${state.pairings.length} pairing${state.pairings.length === 1 ? "" : "s"}`
    : "No pairings yet — the map fills in as you chat on twostrangers.xyz.";

  mapHint.textContent = countries.size
    ? "Tap a country or a chip to open its chats."
    : "Nothing to map yet — pair with someone on twostrangers.xyz and countries light up here.";

  for (const btn of mapMetrics.querySelectorAll("[data-metric]")) {
    const on = btn.dataset.metric === state.mapMetric;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", String(on));
  }

  let stats = null;
  try {
    const result = renderWorldMap(worldMapHost, {
      chats: state.chats,
      pairings: state.pairings,
      metric: state.mapMetric,
      selectedCountry: state.selectedCountry,
      onSelectCountry: (code) => {
        if (!code) return;
        flushDossierSave();
        state.selectedCountry = code;
        state.filterMode = "all";
        state.selectedTag = "";
        setView("chats");
      }
    });
    stats = result?.stats || null;
  } catch (err) {
    worldMapHost.innerHTML = "";
    const fail = document.createElement("div");
    fail.className = "map-empty";
    fail.textContent = `Could not draw the map: ${err?.message || err}`;
    worldMapHost.appendChild(fail);
  }

  mapChips.innerHTML = "";
  const rows = stats ? [...stats.values()] : [];
  if (rows.length === 0) {
    const empty = document.createElement("div");
    empty.className = "map-chips-empty";
    empty.textContent = "Countries you meet will appear here as chips you can tap.";
    mapChips.appendChild(empty);
    return;
  }

  rows.sort(
    (a, b) =>
      b.chats + b.pairings - (a.chats + a.pairings) ||
      b.talkRate - a.talkRate ||
      a.code.localeCompare(b.code)
  );

  for (const row of rows) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = `map-chip${row.code === state.selectedCountry ? " active" : ""}`;
    chip.title = `${getCountryName(row.code)} · ${formatPct(row.talkRate)} talked`;

    const flag = document.createElement("span");
    flag.className = "mc-flag";
    flag.textContent = getFlagEmoji(row.code);
    const name = document.createElement("span");
    name.className = "mc-name";
    name.textContent = getCountryName(row.code);
    const count = document.createElement("b");
    count.textContent = String(row.chats + row.pairings);

    chip.append(flag, name, count);
    chip.addEventListener("click", () => {
      flushDossierSave();
      state.selectedCountry = row.code;
      state.filterMode = "all";
      state.selectedTag = "";
      setView("chats");
    });
    mapChips.appendChild(chip);
  }
}

async function shareMapPng() {
  if (mapExportPng.disabled) return;
  const label = mapExportPng.textContent;
  mapExportPng.disabled = true;
  mapExportPng.textContent = "Preparing…";
  try {
    const dataUrl = await exportWorldMapPng({
      chats: state.chats,
      pairings: state.pairings,
      metric: state.mapMetric
    });
    const name = `twostrangers-map-${formatIsoDate(Date.now())}.png`;
    const res = await downloadBlob(dataUrlToBlob(dataUrl), name);
    showToast(formatDownloadResult(res, name));
  } catch (err) {
    showToast(`Could not build the PNG: ${err?.message || err}`);
  } finally {
    mapExportPng.disabled = false;
    mapExportPng.textContent = label;
  }
}

function renderAll(syncReaderInputs = false) {
  renderTopStats();
  if (state.view === "map") {
    renderMap();
    return;
  }
  if (state.view === "patterns") {
    renderPatterns();
    return;
  }
  renderRail();
  renderCountryDossier();
  renderChatList();
  renderReader(syncReaderInputs);
}

/**
 * Startup resilience: an MV3 service worker can be cold or mid-restart when the journal
 * asks for data, and a single failed round trip used to leave `state.chats = []` with a
 * blank archive. Retry a couple of times (250ms, 600ms), then read IndexedDB directly.
 */
let initialLoadDone = false;
let loadInFlight = null;

const LOAD_RETRY_DELAYS = [0, 250, 600];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchDataFromWorker() {
  for (let attempt = 0; attempt < LOAD_RETRY_DELAYS.length; attempt++) {
    if (LOAD_RETRY_DELAYS[attempt]) await sleep(LOAD_RETRY_DELAYS[attempt]);
    const res = await sendBg({ type: "GET_ALL_DATA" });
    if (res?.ok) return res;
  }
  return null;
}

/** Same payload shape as GET_ALL_DATA, straight from the shared IndexedDB layer. */
async function fetchDataFromDb() {
  const [chats, countryNotes, pairings, settings] = await Promise.all([
    getAllChats(),
    getAllCountryNotes(),
    getAllPairings(),
    getSettings()
  ]);
  return {
    ok: true,
    source: "indexeddb",
    chats: chats || [],
    countryNotes: countryNotes || {},
    pairings: pairings || [],
    settings: settings || state.settings
  };
}

async function loadData(preserveSelection = true) {
  if (loadInFlight) return loadInFlight;

  loadInFlight = (async () => {
    let res = null;
    try {
      res = await fetchDataFromWorker();
    } catch {
      res = null;
    }

    if (!res?.ok) {
      try {
        res = await fetchDataFromDb();
      } catch (err) {
        res = { ok: false, error: err?.message || String(err) };
      }
    }

    if (!res?.ok) return;

    state.chats = res.chats || [];
    state.countryNotes = res.countryNotes || {};
    state.pairings = res.pairings || [];
    state.settings = res.settings || state.settings;
    if (!preserveSelection || !state.chats.some((c) => c.id === state.selectedChatId)) {
      state.selectedChatId = null;
    }
    initialLoadDone = true;
    renderAll(true);
  })();

  try {
    await loadInFlight;
  } finally {
    loadInFlight = null;
  }
}

async function updateChatMeta(chatId, patch) {
  const res = await sendBg({ type: "UPDATE_CHAT_META", chatId, patch });
  if (res?.ok && res.chat) {
    upsertChatLocal(res.chat);
    renderAll(false);
    rSaveBadge.textContent = "Saved ✓";
  }
}

function upsertChatLocal(chat) {
  const idx = state.chats.findIndex((c) => c.id === chat.id);
  if (idx !== -1) state.chats[idx] = chat;
  else state.chats.unshift(chat);
  state.chats.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
}

tabChats.addEventListener("click", () => setView("chats"));
tabMap.addEventListener("click", () => setView("map"));
tabPatterns.addEventListener("click", () => setView("patterns"));

mapMetrics.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-metric]");
  if (!btn) return;
  state.mapMetric = btn.dataset.metric;
  renderMap();
});

mapExportPng.addEventListener("click", shareMapPng);

patCountrySort.addEventListener("change", () => {
  state.patCountrySort = patCountrySort.value;
  renderPatterns();
});

document.querySelectorAll("#pat-log-filters .chip-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.patFeedFilter = btn.dataset.pf;
    document.querySelectorAll("#pat-log-filters .chip-btn").forEach((b) =>
      b.classList.toggle("active", b === btn)
    );
    renderPatterns();
  });
});

el("pat-export-csv").addEventListener("click", () => {
  const csv = pairingsToCsv(state.pairings);
  const name = makeSafeFilename(`twostrangers-pairings-${formatIsoDate(Date.now())}`, "csv");
  downloadFile(csv, name, "text/csv;charset=utf-8");
  showToast(`Saved ${name} (${state.pairings.length} pairings)`);
});

// Event bindings
document.querySelectorAll(".nav-item[data-filter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.filterMode = btn.dataset.filter;
    state.selectedCountry = "";
    state.selectedTag = "";
    renderAll();
  });
});

countrySort.addEventListener("change", () => {
  state.countrySort = countrySort.value;
  renderRail();
});

searchInput.addEventListener("input", () => {
  state.searchQuery = searchInput.value;
  renderChatList();
  renderReader(false);
});

compactCountry.addEventListener("change", () => {
  flushDossierSave();
  state.selectedCountry = compactCountry.value;
  state.selectedTag = "";
  renderAll();
});

compactStarred.addEventListener("click", () => {
  state.filterMode = state.filterMode === "starred" ? "all" : "starred";
  renderAll();
});

compactNoted.addEventListener("click", () => {
  state.filterMode = state.filterMode === "noted" ? "all" : "noted";
  renderAll();
});

compactHighlights.addEventListener("click", () => {
  state.filterMode = state.filterMode === "highlights" ? "all" : "highlights";
  renderAll();
});

dossierNotes.addEventListener("input", () => {
  if (!state.selectedCountry) return;
  const country = state.selectedCountry;
  const text = dossierNotes.value;
  dossierStatus.textContent = "Saving…";
  clearTimeout(dossierDebounce);
  const run = async () => {
    pendingDossierFlush = null;
    const res = await sendBg({ type: "SAVE_COUNTRY_NOTE", country, notes: text });
    if (res?.ok) {
      if (text.trim()) state.countryNotes[country] = { country, notes: text, updatedAt: Date.now() };
      else delete state.countryNotes[country];
      if (state.selectedCountry === country) dossierStatus.textContent = "Saved ✓";
      renderRail();
    }
  };
  pendingDossierFlush = run;
  dossierDebounce = setTimeout(run, 350);
});

btnBack.addEventListener("click", () => {
  workspace.classList.remove("reading");
});

rStar.addEventListener("click", () => {
  const chat = getSelectedChat();
  if (!chat) return;
  updateChatMeta(chat.id, { starred: !chat.starred });
});

rCopyAi.addEventListener("click", async () => {
  const chat = getSelectedChat();
  if (!chat) return;
  try {
    await navigator.clipboard.writeText(chatToAiPrompt(chat));
    showToast("Copied transcript + AI summary prompt!");
  } catch {
    showToast("Could not copy to clipboard");
  }
});

/* ---- Single-chat export ---- */

// Their name starts blank on every open; the owner's is remembered for the session.
let lastExportMyName = "";

rExport.addEventListener("click", () => {
  const chat = getSelectedChat();
  if (!chat) return;
  const countryName = getCountryName(chat.country);
  const flag = getFlagEmoji(chat.country);
  const bits = [
    flag,
    countryName,
    `${chat.totalMsgCount || 0} messages`,
    formatDateTime(chat.startedAt)
  ];
  ceSub.textContent = bits.filter(Boolean).join(" · ");
  ceMyName.value = lastExportMyName;
  ceTheirName.value = "";
  ceTheirName.placeholder = `Stranger (${countryName})`;
  ceIncludeNotes.checked = false;
  ceMsg.textContent = "";
  modalChatExport.showModal();
});

/* ---- Single-chat export actions ---- */

function currentExportOpts() {
  const myName = ceMyName.value.trim();
  lastExportMyName = myName;
  return {
    myName,
    theirName: ceTheirName.value.trim(),
    includeNotes: ceIncludeNotes.checked === true
  };
}

function exportFilename(chat, theirName, ext) {
  return makeSafeFilename(
    `${formatIsoDate(chat.startedAt)}-${getCountryName(chat.country)}-${theirName || chat.title || chat.pairId}`,
    ext
  );
}

el("ce-html").addEventListener("click", async () => {
  const chat = getSelectedChat();
  if (!chat) return;
  const opts = currentExportOpts();
  const html = chatToHtml(chat, {
    myName: opts.myName,
    theirName: opts.theirName,
    includeNotes: opts.includeNotes,
    includeHighlights: true
  });
  const name = exportFilename(chat, opts.theirName, "html");
  const res = await downloadFile(html, name, "text/html;charset=utf-8");
  const msg = formatDownloadResult(res, name);
  ceMsg.textContent = msg;
  showToast(msg);
});

el("ce-copy-txt").addEventListener("click", async () => {
  const chat = getSelectedChat();
  if (!chat) return;
  const opts = currentExportOpts();
  try {
    await navigator.clipboard.writeText(
      chatToText(chat, {
        myName: opts.myName,
        theirName: opts.theirName,
        includeNotes: opts.includeNotes,
        includeTimestamps: true
      })
    );
    ceMsg.textContent = "Copied clean text to clipboard";
    showToast("Copied clean text");
  } catch {
    ceMsg.textContent = "Could not copy to clipboard";
    showToast("Could not copy to clipboard");
  }
});

el("ce-txt").addEventListener("click", async () => {
  const chat = getSelectedChat();
  if (!chat) return;
  const opts = currentExportOpts();
  const txt = chatToText(chat, {
    myName: opts.myName,
    theirName: opts.theirName,
    includeNotes: opts.includeNotes,
    includeTimestamps: true
  });
  const name = exportFilename(chat, opts.theirName, "txt");
  const res = await downloadFile(txt, name, "text/plain;charset=utf-8");
  const msg = formatDownloadResult(res, name);
  ceMsg.textContent = msg;
  showToast(msg);
});

el("ce-md").addEventListener("click", async () => {
  const chat = getSelectedChat();
  if (!chat) return;
  const opts = currentExportOpts();
  const md = chatToMarkdown(chat, true, {
    myName: opts.myName,
    theirName: opts.theirName,
    includeNotes: opts.includeNotes
  });
  const name = exportFilename(chat, opts.theirName, "md");
  const res = await downloadFile(md, name, "text/markdown;charset=utf-8");
  const msg = formatDownloadResult(res, name);
  ceMsg.textContent = msg;
  showToast(msg);
});

el("ce-json").addEventListener("click", async () => {
  const chat = getSelectedChat();
  if (!chat) return;
  const opts = currentExportOpts();
  const json = chatToSingleJson(
    chat,
    opts.includeNotes ? state.countryNotes[chat.country] || null : null
  );
  const name = exportFilename(chat, opts.theirName, "json");
  const res = await downloadFile(json, name, "application/json;charset=utf-8");
  const msg = formatDownloadResult(res, name);
  ceMsg.textContent = msg;
  showToast(msg);
});

rDelete.addEventListener("click", async () => {
  const chat = getSelectedChat();
  if (!chat) return;
  if (!confirm(`Delete this chat with ${getCountryName(chat.country)}? This cannot be undone.`)) {
    return;
  }
  const res = await sendBg({ type: "DELETE_CHAT", chatId: chat.id });
  if (res?.ok) {
    state.chats = state.chats.filter((c) => c.id !== chat.id);
    state.selectedChatId = null;
    renderAll(true);
    showToast("Chat deleted");
  }
});

const scheduleReaderSave = () => {
  const chat = getSelectedChat();
  if (!chat) return;
  const chatId = chat.id;
  const title = rTitle.value;
  const notes = rNotes.value;
  rSaveBadge.textContent = "Saving…";
  clearTimeout(noteDebounce);
  const run = () => {
    pendingReaderFlush = null;
    updateChatMeta(chatId, { title, notes });
  };
  pendingReaderFlush = run;
  noteDebounce = setTimeout(run, 320);
};
rTitle.addEventListener("input", scheduleReaderSave);
rNotes.addEventListener("input", scheduleReaderSave);
window.addEventListener("pagehide", () => {
  flushReaderSave();
  flushDossierSave();
});

rTagInput.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  const chat = getSelectedChat();
  if (!chat) return;
  const tag = rTagInput.value.trim().toLowerCase().replace(/^#+/, "");
  rTagInput.value = "";
  if (!tag) return;
  if (!(chat.tags || []).includes(tag)) {
    updateChatMeta(chat.id, { tags: [...(chat.tags || []), tag] });
  }
});

loggingPill.addEventListener("click", async () => {
  const next = state.settings.enabled === false;
  const res = await sendBg({ type: "SAVE_SETTINGS", settings: { enabled: next } });
  if (res?.ok) {
    state.settings = res.settings;
    renderTopStats();
    showToast(next ? "Auto-logging resumed" : "Auto-logging paused");
  }
});

el("btn-expand").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("src/ui/journal.html") });
});

// Export / Import Modal
el("btn-export").addEventListener("click", () => {
  const filtered = getFilteredChats();
  exportScopeText.textContent = `Currently showing ${filtered.length} of ${state.chats.length} saved chat(s).`;
  exportMsg.textContent = "";
  renderBackupLine();
  modalExport.showModal();
});

el("exp-md-filtered").addEventListener("click", async () => {
  const filtered = getFilteredChats();
  const md = chatsToMarkdownBundle(filtered, state.countryNotes);
  const suffix = state.selectedCountry ? getCountryName(state.selectedCountry) : "archive";
  const name = makeSafeFilename(`twostrangers-${suffix}-${formatIsoDate(Date.now())}`, "md");
  exportMsg.textContent = "Saving…";
  const res = await downloadFile(md, name, "text/markdown;charset=utf-8");
  exportMsg.textContent = formatDownloadResult(res, name, `${filtered.length} chats`);
});

el("exp-json-all").addEventListener("click", async () => {
  const json = chatsToJson(state.chats, state.countryNotes, state.pairings);
  const name = makeSafeFilename(`twostrangers-backup-${formatIsoDate(Date.now())}`, "json");
  exportMsg.textContent = "Saving…";
  const res = await downloadFile(json, name, "application/json;charset=utf-8");
  exportMsg.textContent = formatDownloadResult(
    res,
    name,
    `${state.chats.length} chats, ${state.pairings.length} pairings`
  );
  if (res?.ok) markBackupDone();
});

el("exp-csv-filtered").addEventListener("click", async () => {
  const filtered = getFilteredChats();
  const csv = chatsToCsv(filtered);
  const name = makeSafeFilename(`twostrangers-${formatIsoDate(Date.now())}`, "csv");
  exportMsg.textContent = "Saving…";
  const res = await downloadFile(csv, name, "text/csv;charset=utf-8");
  exportMsg.textContent = formatDownloadResult(res, name, `${filtered.length} chats`);
});

el("exp-csv-pairings").addEventListener("click", async () => {
  const csv = pairingsToCsv(state.pairings);
  const name = makeSafeFilename(`twostrangers-pairings-${formatIsoDate(Date.now())}`, "csv");
  exportMsg.textContent = "Saving…";
  const res = await downloadFile(csv, name, "text/csv;charset=utf-8");
  exportMsg.textContent = formatDownloadResult(res, name, `${state.pairings.length} pairings`);
});

el("imp-json-file").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const res = await sendBg({ type: "IMPORT_BACKUP", data });
    if (res?.ok) {
      await loadData(true);
      exportMsg.textContent = `Imported ${res.importedChats} chat(s), ${res.importedPairings || 0} pairing(s), and ${res.mergedNotes} country note(s).`;
    } else {
      exportMsg.textContent = `Import failed: ${res?.error || "Unknown error"}`;
    }
  } catch (err) {
    exportMsg.textContent = `Invalid JSON file: ${err.message}`;
  }
});

// Settings Modal
el("btn-settings").addEventListener("click", () => {
  el("set-enabled").checked = state.settings.enabled !== false;
  el("set-hud").checked = state.settings.showHud !== false;
  el("set-savemode").value = state.settings.saveMode || "any";
  renderOpeners();
  populateTranslatorForm();
  updateCurrent.textContent = `v${currentVersion()}`;
  updateResult.hidden = true;
  updateResult.textContent = "";
  updateResult.className = "update-result";
  modalSettings.showModal();
});

/* ---- Live translator settings ---- */

const TR_PROVIDER = () => el("tr-provider");
const TR_BASEURL = () => el("tr-baseurl");
const TR_APIKEY = () => el("tr-apikey");
const TR_MODEL = () => el("tr-model");
const TR_MYLANG = () => el("tr-mylang");
const TR_OUTGOING_MODE = () => el("tr-outgoing-mode");
const TR_RESULT = () => el("tr-test-result");

function setTranslatorResult(message, cls = "") {
  const box = TR_RESULT();
  box.hidden = false;
  box.className = cls ? `update-result ${cls}` : "update-result";
  box.textContent = message;
}

function clearTranslatorResult() {
  const box = TR_RESULT();
  box.hidden = true;
  box.className = "update-result";
  box.textContent = "";
}

function fillLanguageSelect(select, selected) {
  select.innerHTML = "";
  for (const lang of SUPPORTED_LANGUAGES) {
    const opt = document.createElement("option");
    opt.value = lang.code;
    opt.textContent = `${lang.name} (${lang.code})`;
    select.appendChild(opt);
  }
  select.value = selected || "en";
  if (!select.value) select.value = "en";
}

function populateTranslatorForm() {
  const cfg = translatorConfig();

  const providerSel = TR_PROVIDER();
  providerSel.innerHTML = "";
  for (const id of Object.keys(TRANSLATOR_PRESETS)) {
    const preset = TRANSLATOR_PRESETS[id];
    const opt = document.createElement("option");
    opt.value = preset.id || id;
    opt.textContent = preset.label || id;
    providerSel.appendChild(opt);
  }
  providerSel.value = cfg.provider;
  if (!providerSel.value) providerSel.value = "ollama_cloud";

  TR_BASEURL().value = cfg.baseUrl || "";
  TR_APIKEY().value = cfg.apiKey || "";
  TR_MODEL().value = cfg.model || "";
  fillLanguageSelect(TR_MYLANG(), cfg.myLanguage);
  TR_OUTGOING_MODE().value = cfg.autoTranslateOutgoing || "off";
  if (!TR_OUTGOING_MODE().value) TR_OUTGOING_MODE().value = "off";

  el("tr-hint").textContent = "";
  clearTranslatorResult();
  syncTranslatorFields();
}

/** Chrome on-device needs no endpoint/key/model, so hide those fields for it. */
function syncTranslatorFields() {
  const provider = TR_PROVIDER().value;
  const preset = TRANSLATOR_PRESETS[provider] || TRANSLATOR_PRESETS.ollama_cloud;
  const isChrome = provider === "chrome";
  el("tr-baseurl-wrap").hidden = isChrome;
  el("tr-apikey-wrap").hidden = isChrome;
  el("tr-model-wrap").hidden = isChrome;
  TR_APIKEY().placeholder = preset.keyPlaceholder || "API key";
}

/** Switching provider adopts its endpoint/model unless the preset has none (Custom). */
function onTranslatorProviderChange() {
  const preset = TRANSLATOR_PRESETS[TR_PROVIDER().value];
  if (preset) {
    if (preset.baseUrl) TR_BASEURL().value = preset.baseUrl;
    if (preset.defaultModel) TR_MODEL().value = preset.defaultModel;
  }
  syncTranslatorFields();
  clearTranslatorResult();
}

function readTranslatorForm() {
  const provider = TR_PROVIDER().value;
  // Chrome on-device does not use an endpoint, key or model: keep those out of the
  // saved config instead of storing whatever the hidden fields still hold.
  const onDevice = provider === "chrome";
  return normalizeTranslatorConfig({
    provider,
    baseUrl: onDevice ? "" : TR_BASEURL().value,
    apiKey: onDevice ? "" : TR_APIKEY().value,
    model: onDevice ? "" : TR_MODEL().value,
    myLanguage: TR_MYLANG().value,
    autoTranslateOutgoing: TR_OUTGOING_MODE().value
  });
}

async function saveTranslatorConfig(runTest = false) {
  const cfg = readTranslatorForm();

  let origin = "";
  if (cfg.provider !== "chrome") {
    origin = getOriginPattern(cfg.baseUrl);
    if (!origin) {
      setTranslatorResult("Enter a valid http:// or https:// Base URL", "error");
      return;
    }
    // Must run inside the click gesture, before any other await.
    if (typeof chrome !== "undefined" && chrome.permissions &&
        typeof chrome.permissions.request === "function") {
      let granted = false;
      try {
        granted = await chrome.permissions.request({ origins: [origin] });
      } catch {
        granted = false;
      }
      if (!granted) {
        setTranslatorResult(
          `Browser permission for ${origin} was declined — grant it to enable translation`,
          "error"
        );
        return;
      }
    }
  }

  el("tr-hint").textContent = "Saving…";
  const saveRes = await sendBg({ type: "SAVE_SETTINGS", settings: { translator: cfg } });
  if (!saveRes?.ok) {
    el("tr-hint").textContent = "";
    setTranslatorResult(`Could not save: ${saveRes?.error || "Unknown error"}`, "error");
    return;
  }
  state.settings = saveRes.settings || { ...state.settings, translator: cfg };

  if (!runTest) {
    el("tr-hint").textContent = "Saved locally";
    setTranslatorResult("Saved ✓");
    return;
  }

  const btn = el("tr-save-test");
  btn.disabled = true;
  btn.textContent = "Testing…";
  el("tr-hint").textContent = "";
  setTranslatorResult("Testing connection…");

  try {
    if (cfg.provider === "chrome") {
      const ChromeTranslator = typeof window !== "undefined" ? window.Translator : undefined;
      if (!ChromeTranslator) {
        setTranslatorResult(
          "Chrome on-device Translator is not available in this browser — pick an API provider instead",
          "error"
        );
        return;
      }
      const target = cfg.myLanguage === "es" ? "en" : cfg.myLanguage;
      let availability = "unknown";
      if (typeof ChromeTranslator.availability === "function") {
        try {
          availability = await ChromeTranslator.availability({
            sourceLanguage: "es",
            targetLanguage: target
          });
        } catch {
          availability = "unavailable";
        }
      }
      setTranslatorResult(`Chrome on-device Translator is available ✓ (${availability})`, "has-update");
      return;
    }

    const res = await sendBg({ type: "TEST_TRANSLATOR", config: cfg });
    if (res?.ok) {
      const model = res.model || cfg.model;
      setTranslatorResult(`Connected ✓ (${model}) — ${res.sample || ""}`, "has-update");
    } else {
      setTranslatorResult(`Test failed: ${res?.error || "Unknown error"}`, "error");
    }
  } catch (err) {
    setTranslatorResult(`Test failed: ${err?.message || err}`, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Save & Test";
  }
}

TR_PROVIDER().addEventListener("change", onTranslatorProviderChange);
el("tr-save").addEventListener("click", () => saveTranslatorConfig(false));
el("tr-save-test").addEventListener("click", () => saveTranslatorConfig(true));

async function persistSettingsFromModal() {
  const res = await sendBg({
    type: "SAVE_SETTINGS",
    settings: {
      enabled: el("set-enabled").checked,
      showHud: el("set-hud").checked,
      saveMode: el("set-savemode").value
    }
  });
  if (res?.ok) {
    state.settings = res.settings;
    renderTopStats();
  }
}

/* ---- Quick openers editor ---- */

async function persistOpeners(next) {
  const hint = el("opener-hint");
  const previous = getOpeners();
  // Show the change at once; the background call below makes it durable.
  state.settings = { ...state.settings, openers: next };
  renderOpeners();
  hint.textContent = "Saving…";
  try {
    const res = await sendBg({ type: "SAVE_SETTINGS", settings: { openers: next } });
    if (res?.ok) {
      state.settings = { ...state.settings, ...(res.settings || {}), openers: next };
      hint.textContent = "Saved ✓";
      setTimeout(() => {
        if (hint.textContent === "Saved ✓") hint.textContent = "Saved automatically";
      }, 1600);
      return true;
    }
  } catch {
    /* fall through to the revert below */
  }
  state.settings = { ...state.settings, openers: previous };
  renderOpeners();
  hint.textContent = "Could not save — try again";
  showToast("Could not save openers");
  return false;
}

function renderOpeners() {
  const openers = getOpeners();
  openersList.innerHTML = "";
  if (openers.length === 0) {
    const empty = document.createElement("div");
    empty.className = "opener-empty";
    empty.textContent = "No openers saved yet.";
    openersList.appendChild(empty);
    return;
  }
  openers.forEach((text, index) => {
    const row = document.createElement("div");
    row.className = "opener-row";

    const input = document.createElement("textarea");
    input.rows = Math.min(3, Math.max(1, text.split("\n").length));
    input.value = text;
    input.maxLength = 240;
    input.title = text;
    input.setAttribute("aria-label", `Opener ${index + 1}`);
    input.addEventListener("change", () => {
      const value = input.value.trim();
      if (!value) {
        input.value = text;
        return;
      }
      if (value === text) return;
      const next = getOpeners().slice();
      next[index] = value;
      persistOpeners(next);
    });

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "opener-rm";
    remove.title = "Remove this opener";
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      const next = getOpeners().slice();
      next.splice(index, 1);
      persistOpeners(next);
    });

    row.append(input, remove);
    openersList.appendChild(row);
  });
}

openerAdd.addEventListener("click", () => {
  const lines = openerNew.value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) {
    openerNew.focus();
    return;
  }
  const existing = getOpeners();
  const next = [...existing];
  for (const line of lines) {
    const capped = line.slice(0, 140);
    if (!next.includes(capped)) next.push(capped);
  }
  if (next.length > 20) next.length = 20;
  openerNew.value = "";
  persistOpeners(next);
});

/* ---- Opt-in update check ---- */

async function checkForUpdates() {
  if (updateCheck.disabled) return;
  updateCheck.disabled = true;
  updateCheck.textContent = "Checking…";
  updateResult.hidden = false;
  updateResult.className = "update-result";
  updateResult.textContent = "Checking GitHub releases…";

  try {
    const response = await fetch(RELEASES_URL, {
      headers: { Accept: "application/vnd.github+json" }
    });
    if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
    const data = await response.json();
    const tag = String(data?.tag_name || data?.name || "").trim();
    const latest = tag.replace(/^v/i, "");
    if (!latest) throw new Error("No release found");

    const current = currentVersion();
    if (compareVersions(latest, current) > 0) {
      updateResult.className = "update-result has-update";
      updateResult.textContent = "";
      const link = document.createElement("a");
      link.href = data.html_url || "https://github.com/mukhtharcm/twostrangers-journal/releases/latest";
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = `Update available: v${latest} ↗`;
      updateResult.appendChild(link);
    } else {
      updateResult.className = "update-result";
      updateResult.textContent = `Up to date — v${current} is the latest`;
    }
  } catch (err) {
    updateResult.className = "update-result error";
    updateResult.textContent = `Could not check: ${err?.message || err}`;
  } finally {
    updateCheck.disabled = false;
    updateCheck.textContent = "Check now";
  }
}

updateCheck.addEventListener("click", checkForUpdates);

/* ---- Last JSON backup indicator ---- */

function renderBackupLine() {
  const ts = state.settings?.lastBackupAt;
  lastBackupLine.innerHTML = "";
  if (!ts) {
    lastBackupLine.textContent = "No JSON backup saved yet";
    return;
  }
  const b = document.createElement("b");
  b.textContent = formatDateTime(ts);
  lastBackupLine.append("Last JSON backup: ", b, ` · ${relativeAgo(ts)}`);
}

async function markBackupDone() {
  state.settings = { ...state.settings, lastBackupAt: Date.now() };
  renderBackupLine();
  const res = await sendBg({ type: "MARK_BACKUP_DONE" });
  if (res?.ok && res.settings?.lastBackupAt) {
    state.settings = { ...state.settings, ...res.settings };
    renderBackupLine();
  }
}

el("set-enabled").addEventListener("change", persistSettingsFromModal);
el("set-hud").addEventListener("change", persistSettingsFromModal);
el("set-savemode").addEventListener("change", persistSettingsFromModal);

el("set-prune-empty").addEventListener("click", async () => {
  const res = await sendBg({ type: "PRUNE_EMPTY", saveMode: el("set-savemode").value });
  if (res?.ok) {
    await loadData(true);
    showToast(res.removed ? `Removed ${res.removed} empty/skipped chat(s)` : "No empty chats to clean up");
  }
});

el("set-clear-all").addEventListener("click", async () => {
  if (!confirm("Delete ALL saved chats and country notes permanently? Export a JSON backup first if you want to keep them.")) {
    return;
  }
  const res = await sendBg({ type: "CLEAR_ALL" });
  if (res?.ok) {
    state.chats = [];
    state.countryNotes = {};
    state.pairings = [];
    state.selectedChatId = null;
    state.selectedCountry = "";
    state.selectedTag = "";
    modalSettings.close();
    renderAll(true);
    showToast("All logs cleared");
  }
});

// Close dialogs on backdrop click
for (const dlg of [modalExport, modalSettings, modalChatExport]) {
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) dlg.close();
  });
}

// Live sync from background service worker
let mapRenderTimer = null;
function scheduleMapRender() {
  clearTimeout(mapRenderTimer);
  mapRenderTimer = setTimeout(() => {
    if (state.view === "map") renderMap();
  }, 150);
}

chrome.runtime.onMessage.addListener((msg) => {
  // The archive may still be empty because the service worker was cold on startup:
  // never fold a live event into nothing — reload the full dataset first.
  if (!initialLoadDone && (msg?.type === "CHAT_UPDATED" || msg?.type === "PAIRING_UPDATED")) {
    loadData(true);
    return;
  }

  if (msg?.type === "PAIRING_UPDATED" && msg.pairing) {
    const idx = state.pairings.findIndex((p) => p.id === msg.pairing.id);
    if (idx !== -1) state.pairings[idx] = msg.pairing;
    else state.pairings.unshift(msg.pairing);
    state.pairings.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
    if (state.view === "patterns") renderPatterns();
    else if (state.view === "map") scheduleMapRender();
  } else if (msg?.type === "CHAT_UPDATED" && msg.chat) {
    upsertChatLocal(msg.chat);
    const editingThis = msg.chat.id === state.selectedChatId &&
      (document.activeElement === rTitle || document.activeElement === rNotes);
    renderTopStats();
    if (state.view === "map") {
      scheduleMapRender();
      return;
    }
    renderRail();
    renderChatList();
    if (msg.chat.id === state.selectedChatId) {
      renderReader(!editingThis);
    }
  } else if (msg?.type === "CHAT_DELETED") {
    state.chats = state.chats.filter((c) => c.id !== msg.chatId);
    if (state.selectedChatId === msg.chatId) state.selectedChatId = null;
    renderAll(true);
  } else if (msg?.type === "COUNTRY_NOTE_UPDATED") {
    if (msg.notes?.trim()) {
      state.countryNotes[msg.country] = { country: msg.country, notes: msg.notes, updatedAt: Date.now() };
    } else {
      delete state.countryNotes[msg.country];
    }
    renderRail();
    renderCountryDossier();
  } else if (msg?.type === "SETTINGS_UPDATED" && msg.settings) {
    state.settings = msg.settings;
    renderTopStats();
  } else if (msg?.type === "DB_RELOAD") {
    loadData(true);
  }
});

// Hide "Expand to tab" button if we're already in a wide full-page tab
function updateExpandVisibility() {
  el("btn-expand").hidden = window.innerWidth >= 960;
}
window.addEventListener("resize", updateExpandVisibility);
updateExpandVisibility();

loadData(false);
