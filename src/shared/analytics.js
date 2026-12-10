// Pure analytics helpers for the Country Journal: opener win-rate, region rollup,
// Near-Me vs Global, day-of-week activity, first-mover stats and message highlights.
//
// Everything here is side-effect free: no chrome.* APIs, no storage, no DOM.
// Rates are rounded to 4 decimals, averages to 2 decimals, durations to whole
// seconds, so repeated calls return identical numbers.
import { getCountryName, getCountryRegion, getFlagEmoji } from "./countries.js";

export const OPENER_MAX_LEN = 140;

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function round(n, places) {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

function roundRate(part, whole) {
  if (!whole) return 0;
  return round(part / whole, 4);
}

function roundAvg(sum, count) {
  if (!count) return 0;
  return round(sum / count, 2);
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function hasText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/** Pairing/chat message counts, tolerant of partial records. */
function countsOf(record) {
  const myMsgCount = num(record?.myMsgCount);
  const theirMsgCount = num(record?.theirMsgCount);
  const rawTotal = record?.totalMsgCount;
  const totalMsgCount = rawTotal === null || rawTotal === undefined
    ? myMsgCount + theirMsgCount
    : num(rawTotal);
  return { myMsgCount, theirMsgCount, totalMsgCount };
}

function pick(a, b) {
  if (a !== null && a !== undefined) return a;
  return b === null || b === undefined ? null : b;
}

/** Merge counts/duration from the full chat record with the pairing summary. */
function mergeCounts(chat, pairing) {
  const source = {
    myMsgCount: pick(chat?.myMsgCount, pairing?.myMsgCount),
    theirMsgCount: pick(chat?.theirMsgCount, pairing?.theirMsgCount),
    totalMsgCount: pick(chat?.totalMsgCount, pairing?.totalMsgCount),
    durationSec: pick(chat?.durationSec, pairing?.durationSec)
  };
  const rawDur = source.durationSec;
  return {
    ...countsOf(source),
    durationSec: rawDur === null || rawDur === undefined ? null : num(rawDur)
  };
}

/**
 * Normalise an opening message for grouping: trim, collapse runs of whitespace
 * (including newlines) into one space, and cut to OPENER_MAX_LEN characters.
 * Returns { key, label } or null when there is nothing to group.
 */
export function normalizeOpener(text) {
  if (typeof text !== "string") return null;
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (!collapsed) return null;
  const label = collapsed.slice(0, OPENER_MAX_LEN);
  return { key: label.toLowerCase(), label };
}

/** First message the user sent in a chat, or null. */
function firstMyMsgText(chat) {
  if (!chat || !Array.isArray(chat.events)) return null;
  const ev = chat.events.find((e) => e && e.kind === "msg" && e.sender === "me");
  return ev && hasText(ev.text) ? ev.text : null;
}

function dayIndexOf(pairing) {
  const dow = Number(pairing?.dayOfWeek);
  if (Number.isInteger(dow) && dow >= 0 && dow <= 6) return dow;
  const ts = num(pairing?.startedAt);
  if (!ts) return null;
  const d = new Date(ts);
  const derived = d.getDay();
  return Number.isInteger(derived) && derived >= 0 && derived <= 6 ? derived : null;
}

/** Shared rollup of a set of pairings: paired/talked/skips/msg and duration averages. */
function rollup(pairings) {
  let talked = 0;
  let zeroSkips = 0;
  let msgSum = 0;
  let msgCount = 0;
  let durSum = 0;
  let durCount = 0;

  for (const p of pairings) {
    const { myMsgCount, theirMsgCount, totalMsgCount } = countsOf(p);
    if (myMsgCount >= 1 && theirMsgCount >= 1) talked += 1;
    if (myMsgCount === 0 && theirMsgCount === 0) zeroSkips += 1;
    msgSum += totalMsgCount;
    msgCount += 1;
    if (p && p.durationSec !== null && p.durationSec !== undefined) {
      durSum += num(p.durationSec);
      durCount += 1;
    }
  }

  return {
    paired: pairings.length,
    talked,
    zeroSkips,
    avgMsgs: roundAvg(msgSum, msgCount),
    avgDurSec: durCount ? Math.round(durSum / durCount) : null
  };
}

/**
 * Opener win-rate: group the user's opening messages and measure what happened next.
 * Returns [{ key, label, count, replied, replyRate, bothSpoke, talkRate, avgMsgs, avgDurSec }]
 * sorted by count desc, then replyRate desc.
 */
export function computeOpenerStats(chats = [], pairings = []) {
  const chatList = Array.isArray(chats) ? chats.filter(Boolean) : [];
  const pairingList = Array.isArray(pairings) ? pairings.filter(Boolean) : [];
  const chatById = new Map();
  for (const chat of chatList) {
    if (chat && chat.id !== undefined && chat.id !== null) chatById.set(chat.id, chat);
  }

  const pairs = pairingList.map((p) => ({
    pairing: p,
    chat: p && p.id !== undefined && p.id !== null ? chatById.get(p.id) || null : null
  }));

  const pairedIds = new Set(pairingList.map((p) => p?.id));
  for (const chat of chatList) {
    if (!chat || chat.id === undefined || chat.id === null) continue;
    if (!pairedIds.has(chat.id)) pairs.push({ pairing: null, chat });
  }

  const groups = new Map();

  for (const { pairing, chat } of pairs) {
    const explicit = hasText(pairing?.firstMyMsg) ? pairing.firstMyMsg : null;
    const text = explicit || firstMyMsgText(chat);
    const normalized = normalizeOpener(text);
    if (!normalized) continue;

    const { myMsgCount, theirMsgCount, totalMsgCount, durationSec } = mergeCounts(chat, pairing);
    const replied = theirMsgCount >= 1;
    const bothSpoke = myMsgCount >= 1 && theirMsgCount >= 1;

    let group = groups.get(normalized.key);
    if (!group) {
      group = {
        key: normalized.key,
        label: normalized.label,
        count: 0,
        replied: 0,
        bothSpoke: 0,
        msgSum: 0,
        durSum: 0,
        durCount: 0
      };
      groups.set(normalized.key, group);
    }

    group.count += 1;
    if (replied) group.replied += 1;
    if (bothSpoke) group.bothSpoke += 1;
    group.msgSum += totalMsgCount;
    if (durationSec !== null) {
      group.durSum += durationSec;
      group.durCount += 1;
    }
  }

  return [...groups.values()]
    .map((g) => ({
      key: g.key,
      label: g.label,
      count: g.count,
      replied: g.replied,
      replyRate: roundRate(g.replied, g.count),
      bothSpoke: g.bothSpoke,
      talkRate: roundRate(g.bothSpoke, g.count),
      avgMsgs: roundAvg(g.msgSum, g.count),
      avgDurSec: g.durCount ? Math.round(g.durSum / g.durCount) : null
    }))
    .sort((a, b) => b.count - a.count || b.replyRate - a.replyRate || a.key.localeCompare(b.key));
}

/**
 * Region rollup over pairings, sorted by paired desc.
 * Returns [{ region, paired, talked, talkRate, zeroSkips, skipRate, avgMsgs, avgDurSec }]
 */
export function computeRegionStats(pairings = []) {
  const list = Array.isArray(pairings) ? pairings.filter(Boolean) : [];
  const buckets = new Map();

  for (const p of list) {
    const region = getCountryRegion(p.country);
    const bucket = buckets.get(region) || [];
    bucket.push(p);
    buckets.set(region, bucket);
  }

  return [...buckets.entries()]
    .map(([region, group]) => {
      const stats = rollup(group);
      return {
        region,
        paired: stats.paired,
        talked: stats.talked,
        talkRate: roundRate(stats.talked, stats.paired),
        zeroSkips: stats.zeroSkips,
        skipRate: roundRate(stats.zeroSkips, stats.paired),
        avgMsgs: stats.avgMsgs,
        avgDurSec: stats.avgDurSec
      };
    })
    .sort((a, b) => b.paired - a.paired || b.talkRate - a.talkRate || a.region.localeCompare(b.region));
}

/**
 * Near-Me vs Global comparison.
 * Returns { near: {...}, global: {...}, quickQueueCount }
 */
export function computeNearVsGlobal(pairings = []) {
  const list = Array.isArray(pairings) ? pairings.filter(Boolean) : [];
  const near = list.filter((p) => Boolean(p.nearMode));
  const global = list.filter((p) => !p.nearMode);
  const quickQueueCount = list.filter((p) => Boolean(p.quickQueue)).length;

  const shape = (group) => {
    const stats = rollup(group);
    return {
      paired: stats.paired,
      talked: stats.talked,
      talkRate: roundRate(stats.talked, stats.paired),
      zeroSkips: stats.zeroSkips,
      skipRate: roundRate(stats.zeroSkips, stats.paired),
      avgMsgs: stats.avgMsgs
    };
  };

  return { near: shape(near), global: shape(global), quickQueueCount };
}

/**
 * Day-of-week matrix, always 7 entries (0 = Sunday).
 * Returns [{ dayIndex, label, paired, talked, skipped, talkRate }]
 */
export function computeDayOfWeekStats(pairings = []) {
  const list = Array.isArray(pairings) ? pairings.filter(Boolean) : [];
  const buckets = DAY_LABELS.map(() => []);

  for (const p of list) {
    const idx = dayIndexOf(p);
    if (idx === null) continue;
    const { myMsgCount, theirMsgCount } = countsOf(p);
    buckets[idx].push({ myMsgCount, theirMsgCount });
  }

  return buckets.map((group, dayIndex) => {
    let talked = 0;
    let skipped = 0;
    for (const c of group) {
      if (c.myMsgCount >= 1 && c.theirMsgCount >= 1) talked += 1;
      if (c.myMsgCount === 0 && c.theirMsgCount === 0) skipped += 1;
    }
    return {
      dayIndex,
      label: DAY_LABELS[dayIndex],
      paired: group.length,
      talked,
      skipped,
      talkRate: roundRate(talked, group.length)
    };
  });
}

/**
 * First-mover stats: who opened the conversation and how long it took.
 * Returns { youOpened: { count, talked, talkRate, avgDelaySec },
 *           themOpened: {...}, nobodyOpened: { count } }
 */
export function computeFirstMoverStats(pairings = []) {
  const list = Array.isArray(pairings) ? pairings.filter(Boolean) : [];
  const buckets = {
    me: { count: 0, talked: 0, delaySum: 0, delayCount: 0 },
    them: { count: 0, talked: 0, delaySum: 0, delayCount: 0 },
    nobody: { count: 0 }
  };

  for (const p of list) {
    const who = p.firstMsgBy === "me" ? "me" : p.firstMsgBy === "them" ? "them" : "nobody";
    const bucket = buckets[who];
    bucket.count += 1;
    if (who === "nobody") continue;

    const { myMsgCount, theirMsgCount } = countsOf(p);
    if (myMsgCount >= 1 && theirMsgCount >= 1) bucket.talked += 1;

    const startedAt = num(p.startedAt);
    const firstMsgAt = num(p.firstMsgAt);
    if (startedAt && firstMsgAt && firstMsgAt >= startedAt) {
      bucket.delaySum += (firstMsgAt - startedAt) / 1000;
      bucket.delayCount += 1;
    }
  }

  const shape = (bucket) => ({
    count: bucket.count,
    talked: bucket.talked,
    talkRate: roundRate(bucket.talked, bucket.count),
    avgDelaySec: bucket.delayCount ? Math.round(bucket.delaySum / bucket.delayCount) : null
  });

  return {
    youOpened: shape(buckets.me),
    themOpened: shape(buckets.them),
    nobodyOpened: { count: buckets.nobody.count }
  };
}

/**
 * Every highlighted message across chats, newest first.
 * Returns [{ chatId, msgId, country, countryName, flag, chatTitle, sender, text, ts, tags }]
 */
export function extractHighlights(chats = [], { country = "", query = "" } = {}) {
  const list = Array.isArray(chats) ? chats.filter(Boolean) : [];
  const countryFilter = typeof country === "string" ? country.trim().toUpperCase() : "";
  const needle = typeof query === "string" ? query.trim().toLowerCase() : "";
  const out = [];

  for (const chat of list) {
    const code = chat.country || "XX";
    const countryName = getCountryName(code);
    const chatTitle = typeof chat.title === "string" ? chat.title : "";
    const tags = Array.isArray(chat.tags) ? chat.tags : [];
    const events = Array.isArray(chat.events) ? chat.events : [];

    if (countryFilter && String(code).toUpperCase() !== countryFilter) continue;
    if (needle) {
      const haystack = [
        chatTitle,
        countryName,
        ...tags.map((t) => (t === null || t === undefined ? "" : String(t)))
      ];
      for (const ev of events) {
        if (ev && ev.kind === "msg" && typeof ev.text === "string") haystack.push(ev.text);
      }
      const hit = haystack.some((value) => String(value).toLowerCase().includes(needle));
      if (!hit) continue;
    }

    for (const ev of events) {
      if (!ev || ev.kind !== "msg" || ev.highlighted !== true) continue;
      out.push({
        chatId: chat.id ?? null,
        msgId: ev.msgId ?? null,
        country: code,
        countryName,
        flag: getFlagEmoji(code),
        chatTitle,
        sender: ev.sender || "",
        text: typeof ev.text === "string" ? ev.text : "",
        ts: num(ev.ts),
        tags: [...tags]
      });
    }
  }

  return out.sort((a, b) => b.ts - a.ts);
}
