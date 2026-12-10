import {
  getCountryName,
  getFlagEmoji,
  getCountryRegion,
  formatEndReason
} from "../shared/countries.js";
import {
  chatToMarkdown,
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

const state = {
  view: "chats",           // "chats" | "patterns"
  chats: [],
  countryNotes: {},
  pairings: [],
  settings: { enabled: true, saveMode: "any", showHud: true },
  filterMode: "all",       // "all" | "starred" | "noted"
  selectedCountry: "",     // "" or ISO-2 code
  selectedTag: "",         // "" or tag string
  countrySort: "count",    // "count" | "recent" | "alpha"
  patCountrySort: "paired",
  patFeedFilter: "all",    // "all" | "zero" | "they_skip" | "you_skip" | "talked"
  searchQuery: "",
  selectedChatId: null
};

const el = (id) => document.getElementById(id);

const workspace = el("workspace");
const patternsPane = el("patterns-pane");
const tabChats = el("tab-chats");
const tabPatterns = el("tab-patterns");
const patKpis = el("pat-kpis");
const patCountrySort = el("pat-country-sort");
const patCountryBody = el("pat-country-body");
const patHours = el("pat-hours");
const patFeed = el("pat-feed");
const loggingPill = el("logging-pill");
const loggingLabel = el("logging-label");
const statCountries = el("stat-countries");
const statChats = el("stat-chats");
const statMsgs = el("stat-msgs");
const countAll = el("count-all");
const countStarred = el("count-starred");
const countNoted = el("count-noted");
const countrySort = el("country-sort");
const countryList = el("country-list");
const tagsSection = el("tags-section");
const tagCloud = el("tag-cloud");
const searchInput = el("search-input");
const compactCountry = el("compact-country");
const compactStarred = el("compact-starred");
const compactNoted = el("compact-noted");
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
const rExportMd = el("r-export-md");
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
const modalSettings = el("modal-settings");
const exportScopeText = el("export-scope-text");
const exportMsg = el("export-msg");
const toastEl = el("toast");

let toastTimer = null;
let noteDebounce = null;
let pendingReaderFlush = null;
let dossierDebounce = null;
let pendingDossierFlush = null;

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

function downloadFile(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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

function renderTopStats() {
  const countries = new Set(state.chats.map((c) => c.country));
  const totalMsgs = state.chats.reduce((sum, c) => sum + (c.totalMsgCount || 0), 0);
  statCountries.textContent = String(countries.size);
  statChats.textContent = String(state.chats.length);
  statMsgs.textContent = totalMsgs.toLocaleString("en");

  countAll.textContent = String(state.chats.length);
  countStarred.textContent = String(state.chats.filter((c) => c.starred).length);
  countNoted.textContent = String(state.chats.filter((c) => c.notes && c.notes.trim()).length);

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

function renderChatList() {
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
      bubble.className = "bubble";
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
      body.append(highlightNode(ev.text, q));
      bubble.appendChild(body);
      row.appendChild(bubble);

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

  if (syncInputs || prevScrollBottom) {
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
  workspace.hidden = isPatterns;
  patternsPane.hidden = !isPatterns;
  tabChats.classList.toggle("active", !isPatterns);
  tabChats.setAttribute("aria-selected", String(!isPatterns));
  tabPatterns.classList.toggle("active", isPatterns);
  tabPatterns.setAttribute("aria-selected", String(isPatterns));
  if (isPatterns) renderPatterns();
  else renderAll(false);
}

function renderAll(syncReaderInputs = false) {
  renderTopStats();
  if (state.view === "patterns") {
    renderPatterns();
    return;
  }
  renderRail();
  renderCountryDossier();
  renderChatList();
  renderReader(syncReaderInputs);
}

async function loadData(preserveSelection = true) {
  const res = await sendBg({ type: "GET_ALL_DATA" });
  if (!res?.ok) return;
  state.chats = res.chats || [];
  state.countryNotes = res.countryNotes || {};
  state.pairings = res.pairings || [];
  state.settings = res.settings || state.settings;
  if (!preserveSelection || !state.chats.some((c) => c.id === state.selectedChatId)) {
    state.selectedChatId = null;
  }
  renderAll(true);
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
tabPatterns.addEventListener("click", () => setView("patterns"));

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

rExportMd.addEventListener("click", () => {
  const chat = getSelectedChat();
  if (!chat) return;
  const md = chatToMarkdown(chat, true);
  const name = makeSafeFilename(
    `${formatIsoDate(chat.startedAt)}-${getCountryName(chat.country)}-${chat.title || chat.pairId}`,
    "md"
  );
  downloadFile(md, name, "text/markdown;charset=utf-8");
  showToast(`Saved ${name}`);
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
  modalExport.showModal();
});

el("exp-md-filtered").addEventListener("click", () => {
  const filtered = getFilteredChats();
  const md = chatsToMarkdownBundle(filtered, state.countryNotes);
  const suffix = state.selectedCountry ? getCountryName(state.selectedCountry) : "archive";
  const name = makeSafeFilename(`twostrangers-${suffix}-${formatIsoDate(Date.now())}`, "md");
  downloadFile(md, name, "text/markdown;charset=utf-8");
  exportMsg.textContent = `Downloaded ${name} (${filtered.length} chats).`;
});

el("exp-json-all").addEventListener("click", () => {
  const json = chatsToJson(state.chats, state.countryNotes, state.pairings);
  const name = makeSafeFilename(`twostrangers-backup-${formatIsoDate(Date.now())}`, "json");
  downloadFile(json, name, "application/json;charset=utf-8");
  exportMsg.textContent = `Downloaded ${name} (${state.chats.length} chats, ${state.pairings.length} pairings).`;
});

el("exp-csv-filtered").addEventListener("click", () => {
  const filtered = getFilteredChats();
  const csv = chatsToCsv(filtered);
  const name = makeSafeFilename(`twostrangers-${formatIsoDate(Date.now())}`, "csv");
  downloadFile(csv, name, "text/csv;charset=utf-8");
  exportMsg.textContent = `Downloaded ${name} (${filtered.length} chats).`;
});

el("exp-csv-pairings").addEventListener("click", () => {
  const csv = pairingsToCsv(state.pairings);
  const name = makeSafeFilename(`twostrangers-pairings-${formatIsoDate(Date.now())}`, "csv");
  downloadFile(csv, name, "text/csv;charset=utf-8");
  exportMsg.textContent = `Downloaded ${name} (${state.pairings.length} pairings).`;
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
  modalSettings.showModal();
});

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
for (const dlg of [modalExport, modalSettings]) {
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) dlg.close();
  });
}

// Live sync from background service worker
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "PAIRING_UPDATED" && msg.pairing) {
    const idx = state.pairings.findIndex((p) => p.id === msg.pairing.id);
    if (idx !== -1) state.pairings[idx] = msg.pairing;
    else state.pairings.unshift(msg.pairing);
    state.pairings.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
    if (state.view === "patterns") renderPatterns();
  } else if (msg?.type === "CHAT_UPDATED" && msg.chat) {
    upsertChatLocal(msg.chat);
    const editingThis = msg.chat.id === state.selectedChatId &&
      (document.activeElement === rTitle || document.activeElement === rNotes);
    renderTopStats();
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
