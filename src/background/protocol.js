// Pure protocol reducer for twostrangers.xyz WebSocket events.
// Keeps conversation state accurate across replies, reactions, icebreakers, games, and reconnects.

import { normalizeCountryCode } from "../shared/countries.js";

const GAME_LABELS = {
  wyr: "Would You Rather",
  meld: "Mind Meld",
  rps: "Rock Paper Scissors",
  ttt: "Tic-Tac-Toe",
  c4: "Connect 4",
  mem: "Memory"
};

const RPS_NAMES = ["Rock", "Paper", "Scissors"];
const KLIPY_GIF_RE = /^https:\/\/([a-z0-9-]+\.)*klipy\.com\/[\w\-./%~+=&?:]+$/i;

export function normalizeGif(raw) {
  if (!raw || typeof raw !== "object") return null;
  const { u, w, h } = raw;
  if (typeof u !== "string" || u.length > 600 || !KLIPY_GIF_RE.test(u)) return null;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > 4000 || h > 4000) {
    return null;
  }
  return { u, w, h };
}

export function makeChatId(sessionKey, pairId) {
  return `${sessionKey || "anon"}:${pairId}`;
}

export function createChatRecord({ id, sessionKey, pairId, country, myCountry, startedAt }) {
  const now = startedAt || Date.now();
  return {
    id,
    sessionKey: sessionKey || "",
    pairId,
    country: normalizeCountryCode(country),
    myCountry: normalizeCountryCode(myCountry),
    startedAt: now,
    firstMsgAt: null,
    firstMsgBy: null,
    endedAt: null,
    endReason: null,
    title: "",
    notes: "",
    tags: [],
    starred: false,
    myMsgCount: 0,
    theirMsgCount: 0,
    totalMsgCount: 0,
    preview: "",
    events: [],
    updatedAt: now
  };
}

export function summarizeGame(payload) {
  const k = payload.k;
  const label = GAME_LABELS[k] || String(k || "Game");
  let summary = "";

  if (k === "wyr" && Array.isArray(payload.o)) {
    const [a, b] = payload.o;
    const both = payload.me !== -1 && payload.them !== -1;
    if (both) {
      if (payload.me === payload.them) {
        summary = `"${a}" vs "${b}" — Both chose "${payload.o[payload.me]}"`;
      } else {
        summary = `"${a}" vs "${b}" — You: "${payload.o[payload.me]}", Them: "${payload.o[payload.them]}"`;
      }
    } else {
      summary = `"${a}" vs "${b}"`;
    }
  } else if (k === "meld" && Array.isArray(payload.rounds)) {
    const roundsStr = payload.rounds.map(([meW, themW]) => `${meW} / ${themW}`).join(" → ");
    if (payload.won) {
      const n = payload.rounds.length;
      summary = `${roundsStr} (Matched in ${n} ${n === 1 ? "round" : "rounds"}!)`;
    } else {
      summary = roundsStr || "Started Mind Meld";
    }
  } else if (k === "rps") {
    const both = payload.me !== -1 && payload.them !== -1;
    const score = Array.isArray(payload.score) ? ` (Score ${payload.score[0]}–${payload.score[1]})` : "";
    if (both) {
      summary = `You: ${RPS_NAMES[payload.me] || "?"}, Them: ${RPS_NAMES[payload.them] || "?"}${score}`;
    } else {
      summary = `In progress${score}`;
    }
  } else if (k === "ttt" || k === "c4") {
    if (payload.won === "=") summary = "Draw";
    else if (payload.won) summary = payload.won === payload.me ? "You won" : "They won";
    else summary = "Game in progress";
  } else if (k === "mem") {
    const score = Array.isArray(payload.score) ? ` (${payload.score[0]}–${payload.score[1]})` : "";
    if (payload.won === "=") summary = `Draw${score}`;
    else if (payload.won === "me") summary = `You won${score}`;
    else if (payload.won) summary = `They won${score}`;
    else summary = `In progress${score}`;
  } else {
    summary = "Mini-game played";
  }

  return { label, summary };
}

function recalcCounters(chat) {
  let myCount = 0;
  let theirCount = 0;
  let firstMsg = "";

  for (const ev of chat.events) {
    if (ev.kind === "msg") {
      if (ev.sender === "me") myCount++;
      else theirCount++;
      if (!firstMsg && ev.text) {
        firstMsg = ev.text.replace(/\s+/g, " ").slice(0, 140);
      }
    }
  }

  chat.myMsgCount = myCount;
  chat.theirMsgCount = theirCount;
  chat.totalMsgCount = myCount + theirCount;
  chat.preview = firstMsg;
}

/**
 * Toggles the star/highlight flag on a single message inside a chat transcript.
 * Pure: returns a shallow-cloned chat, never mutates the input.
 *
 * @param {object} chat chat record holding `events`
 * @param {number} msgId the message id to toggle (-n for mine, +n for theirs)
 * @returns {{ chat: object, highlighted: boolean, found: boolean }}
 */
export function toggleMessageHighlight(chat, msgId) {
  const id = Number(msgId);
  const events = Array.isArray(chat?.events) ? chat.events : [];
  const idx = events.findIndex((ev) => ev.kind === "msg" && ev.msgId === id);
  if (idx === -1) {
    return { chat, highlighted: false, found: false };
  }

  const ev = events[idx];
  const nextEv = { ...ev };
  const highlighted = !ev.highlighted;
  if (highlighted) nextEv.highlighted = true;
  else delete nextEv.highlighted;

  const nextEvents = [...events];
  nextEvents[idx] = nextEv;

  const next = { ...chat, events: nextEvents, updatedAt: Date.now() };
  return { chat: next, highlighted: Boolean(nextEv.highlighted), found: true };
}

/**
 * Applies a single mirrored WebSocket event onto an existing (or newly created) chat object.
 * Mutates a shallow copy and returns { chat, changed, endedPreviousChatId?, endedReason? }.
 */
export function applyMessageEvent(chat, { dir, ts, payload }) {
  const now = ts || Date.now();
  const next = { ...chat, events: [...(chat.events || [])] };
  let changed = false;

  if (payload.t === "m") {
    // Outgoing: { t: "m", i, n, x, r?, f?, e2e? } -> msgId = -n, replyTo = r (already in our ID space)
    // Incoming replay of own message: { t: "m", i, n, x, r?, f?, me: true } -> msgId = -n, replyTo = r
    // Incoming from stranger: { t: "m", i, n, x, r?, f?, e2e? } -> msgId = +n, replyTo = r ? -r : undefined
    const isMe = dir === "out" || Boolean(payload.me);
    const n = Number(payload.n);
    const gif = normalizeGif(payload.f);
    const rawText = typeof payload.x === "string" ? payload.x : "";
    const text = rawText || (gif ? "[GIF]" : "");
    if (!Number.isFinite(n) || n <= 0 || !text) {
      return { chat: next, changed: false };
    }

    const msgId = isMe ? -n : n;
    const rawReply = payload.r;
    let replyTo;
    if (typeof rawReply === "number" && rawReply !== 0) {
      replyTo = isMe ? rawReply : -rawReply;
    }

    const existingIdx = next.events.findIndex((e) => e.kind === "msg" && e.msgId === msgId);
    if (existingIdx === -1) {
      const entry = {
        kind: "msg",
        msgId,
        sender: isMe ? "me" : "them",
        text,
        ts: now
      };
      if (replyTo !== undefined) entry.replyTo = replyTo;
      if (gif) entry.gif = gif;
      if (payload.e2e === true) {
        entry.e2e = true;
        next.e2e = true;
      }
      next.events.push(entry);
      if (!next.firstMsgAt) {
        next.firstMsgAt = now;
        next.firstMsgBy = isMe ? "me" : "them";
      }
      recalcCounters(next);
      next.updatedAt = now;
      changed = true;
    }
    return { chat: next, changed };
  }

  if (payload.t === "r") {
    const targetId = Number(payload.m);
    const emoji = typeof payload.e === "string" ? payload.e : "";
    const isMe = dir === "out" || Boolean(payload.me);
    const idx = next.events.findIndex((e) => e.kind === "msg" && e.msgId === targetId);
    if (idx !== -1) {
      const msg = { ...next.events[idx] };
      const reactions = { ...(msg.reactions || {}) };
      const side = isMe ? "me" : "them";
      if (emoji) reactions[side] = emoji;
      else delete reactions[side];

      if (Object.keys(reactions).length > 0) msg.reactions = reactions;
      else delete msg.reactions;

      next.events[idx] = msg;
      next.updatedAt = now;
      changed = true;
    }
    return { chat: next, changed };
  }

  if (payload.t === "q" && dir === "in" && typeof payload.x === "string" && payload.x.trim()) {
    const text = payload.x.trim();
    const dup = next.events.some((e) => e.kind === "question" && e.text === text);
    if (!dup) {
      next.events.push({
        kind: "question",
        text,
        by: payload.by || "",
        ts: now
      });
      next.updatedAt = now;
      changed = true;
    }
    return { chat: next, changed };
  }

  if (payload.t === "g" && dir === "in" && payload.k) {
    const gameKey = `${payload.k}:${payload.id ?? 0}`;
    const { label, summary } = summarizeGame(payload);
    const idx = next.events.findIndex((e) => e.kind === "game" && e.gameKey === gameKey);
    const entry = {
      kind: "game",
      gameKey,
      gameType: payload.k,
      gameLabel: label,
      summary,
      ts: idx !== -1 ? next.events[idx].ts : now
    };
    if (idx !== -1) {
      if (next.events[idx].summary !== summary) {
        next.events[idx] = entry;
        next.updatedAt = now;
        changed = true;
      }
    } else {
      next.events.push(entry);
      next.updatedAt = now;
      changed = true;
    }
    return { chat: next, changed };
  }

  if (payload.t === "left" && dir === "in") {
    if (!next.endedAt) {
      next.endedAt = now;
      next.endReason = payload.why || "left";
      next.updatedAt = now;
      changed = true;
    }
    return { chat: next, changed };
  }

  return { chat: next, changed };
}
