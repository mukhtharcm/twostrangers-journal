// Authoritative MV3 Background Service Worker.
// Persists chats into IndexedDB, handles live HUD actions, and broadcasts real-time updates to Journal UIs.

import {
  getChat,
  putChat,
  deleteChat,
  getAllChats,
  getAllCountryNotes,
  saveCountryNote,
  getSettings,
  saveSettings,
  importBackup,
  clearAllData,
  pruneEmptyChats,
  dedupeArchive,
  shouldPersistChat,
  getCountryVisitCount,
  chatToPairing,
  putPairing,
  getAllPairings
} from "../shared/db.js";
import { normalizeCountryCode } from "../shared/countries.js";
import { makeChatId, createChatRecord, applyMessageEvent, toggleMessageHighlight } from "./protocol.js";
import { formatCountryGlance } from "../shared/country-meta.js";
import {
  TRANSLATOR_PRESETS,
  SUPPORTED_LANGUAGES,
  getDefaultLanguageForCountry,
  normalizeTranslatorConfig,
  getOriginPattern,
  shouldSkipTranslation,
  translateViaOpenAI
} from "../shared/translator.js";

// In-memory draft cache for chats not yet persisted (e.g. 0-msg pairings before first message).
// Also survives normal chatting; if SW sleeps mid-chat, persisted chats are reloaded from IndexedDB seamlessly.
const draftChats = new Map(); // chatId -> chat object

// Per-chat serial promise queue to prevent race conditions when rapid WebSocket bursts arrive.
const chatQueues = new Map();

function enqueue(key, fn) {
  const prev = chatQueues.get(key) || Promise.resolve();
  const next = prev.then(fn, fn).finally(() => {
    if (chatQueues.get(key) === next) chatQueues.delete(key);
  });
  chatQueues.set(key, next);
  return next;
}

// Configure Chrome toolbar icon click to open the Side Panel directly,
// AND automatically re-attach bridge.js to already-open twostrangers.xyz tabs on extension reload!
async function reattachOpenTabs() {
  try {
    const tabs = await chrome.tabs.query({ url: "https://twostrangers.xyz/*" });
    for (const tab of tabs || []) {
      if (!tab.id) continue;
      chrome.scripting
        .executeScript({
          target: { tabId: tab.id },
          world: "MAIN",
          files: ["src/content/ws-hook.js"]
        })
        .catch(() => {});
      chrome.scripting
        .executeScript({
          target: { tabId: tab.id },
          files: ["src/content/bridge.js"]
        })
        .catch(() => {});
    }
  } catch {
    // Ignore if scripting unavailable
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});
  reattachOpenTabs();
});
chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});

function broadcast(message, includeContentTabs = false) {
  chrome.runtime.sendMessage(message).catch(() => {
    // No extension UI pages currently open — safe to ignore.
  });
  if (includeContentTabs) {
    // Extension UI pages (journal.html) may see the full settings, including the API
    // key, so Settings can display and edit it. Content scripts never get the key.
    const contentMessage =
      message?.type === "SETTINGS_UPDATED" && message.settings
        ? { ...message, settings: sanitizeSettingsForContent(message.settings) }
        : message;
    chrome.tabs.query({ url: "https://twostrangers.xyz/*" }, (tabs) => {
      for (const tab of tabs || []) {
        if (tab.id) chrome.tabs.sendMessage(tab.id, contentMessage).catch(() => {});
      }
    });
  }
}

/**
 * SECURITY: everything the HUD (content script) receives goes through here, so the
 * translator API key can never reach the page. Also pre-computes `configured` so
 * bridge.js never has to know which presets require a key.
 */
function sanitizeSettingsForContent(settings) {
  const cfg = normalizeTranslatorConfig(settings?.translator);
  const preset = TRANSLATOR_PRESETS[cfg.provider] || TRANSLATOR_PRESETS.ollama_cloud;
  const configured =
    cfg.provider === "chrome"
      ? true
      : Boolean(cfg.baseUrl && cfg.model && (!preset.requiresKey || cfg.apiKey));
  return {
    ...settings,
    translator: {
      provider: cfg.provider,
      providerLabel: preset.label,
      model: cfg.model,
      myLanguage: cfg.myLanguage,
      autoTranslateOutgoing: cfg.autoTranslateOutgoing,
      configured
    }
  };
}

function toHudState(chat, settings, glance = null) {
  const exposedSettings = sanitizeSettingsForContent(settings);
  if (!chat) {
    return {
      chatId: null,
      country: null,
      msgCount: 0,
      saved: false,
      starred: false,
      title: "",
      notes: "",
      tags: [],
      ended: false,
      glance: null,
      languages: SUPPORTED_LANGUAGES,
      settings: exposedSettings
    };
  }
  return {
    chatId: chat.id,
    country: chat.country,
    msgCount: chat.totalMsgCount || 0,
    saved: shouldPersistChat(chat, settings.saveMode),
    starred: Boolean(chat.starred),
    title: chat.title || "",
    notes: chat.notes || "",
    tags: chat.tags || [],
    ended: Boolean(chat.endedAt),
    glance: glance || null,
    languages: SUPPORTED_LANGUAGES,
    settings: exposedSettings
  };
}

// HUD state + live country glance (local time, capital, New!/Met N× badge).
async function buildHudState(chat, settings) {
  if (!chat) return toHudState(null, settings, null);
  let priorCount = 0;
  try {
    priorCount = await getCountryVisitCount(chat.country, chat.id);
  } catch {
    priorCount = 0;
  }
  return toHudState(chat, settings, {
    ...formatCountryGlance(chat.country, priorCount),
    lang: getDefaultLanguageForCountry(chat.country)
  });
}

async function loadOrCreateChat(chatId, fallbackMeta) {
  if (draftChats.has(chatId)) return draftChats.get(chatId);
  const existing = await getChat(chatId);
  if (existing) {
    draftChats.set(chatId, existing);
    return existing;
  }
  if (!fallbackMeta) return null;
  const created = createChatRecord({
    id: chatId,
    sessionKey: fallbackMeta.sessionKey,
    pairId: fallbackMeta.pairId,
    country: fallbackMeta.country,
    myCountry: fallbackMeta.myCountry,
    startedAt: fallbackMeta.startedAt
  });
  draftChats.set(chatId, created);
  return created;
}

async function persistIfEligible(chat, settings) {
  draftChats.set(chat.id, chat);
  // Always persist lightweight pairing/skip telemetry for pattern analysis
  const pairing = chatToPairing(chat);
  await putPairing(pairing);
  broadcast({ type: "PAIRING_UPDATED", pairing });

  if (shouldPersistChat(chat, settings.saveMode)) {
    await putChat(chat);
    broadcast({ type: "CHAT_UPDATED", chat });
    return true;
  }
  return false;
}

async function finalizeChat(chatId, reason, ts, settings) {
  if (!chatId) return null;
  return enqueue(chatId, async () => {
    const chat = await loadOrCreateChat(chatId, null);
    if (!chat) return null;
    if (!chat.endedAt) {
      const updated = {
        ...chat,
        endedAt: ts || Date.now(),
        endReason: reason,
        updatedAt: ts || Date.now()
      };
      await persistIfEligible(updated, settings);
      if (!shouldPersistChat(updated, settings.saveMode)) {
        draftChats.delete(chatId);
      }
      return updated;
    }
    return chat;
  });
}

async function handleWsEvent({ dir, ts, payload }, ctx) {
  const settings = await getSettings();
  if (!settings.enabled) {
    return { hud: await buildHudState(null, settings) };
  }

  const sessionKey = ctx?.sessionKey || ctx?.tabSession || "anon";
  const myCountry = normalizeCountryCode(ctx?.myCountry);

  // 1. Handshake 'hi' with active chat resume
  if (dir === "in" && payload.t === "hi") {
    if (payload.s === "chat" && payload.i) {
      const chatId = makeChatId(payload.k || sessionKey, payload.i);
      const chat = await enqueue(chatId, async () => {
        const c = await loadOrCreateChat(chatId, {
          sessionKey: payload.k || sessionKey,
          pairId: payload.i,
          country: payload.c || ctx?.activeCountry || "XX",
          myCountry: payload.me || myCountry,
          startedAt: ts
        });
        if (payload.c && c.country === "XX") {
          c.country = normalizeCountryCode(payload.c);
        }
        await persistIfEligible(c, settings);
        return c;
      });
      return { hud: await buildHudState(chat, settings) };
    }
    // Preserve HUD if user is viewing a just-ended chat while WS briefly reconnected
    if (ctx?.activeChatId) {
      const existing = await loadOrCreateChat(ctx.activeChatId, null);
      if (existing) return { hud: await buildHudState(existing, settings) };
    }
    return { hud: await buildHudState(null, settings) };
  }

  // 1b. Waiting queue, quick-skipper notice, or explicit pending-chat end
  if (dir === "in" && payload.t === "wait") {
    return { hud: await buildHudState(null, settings) };
  }
  if (dir === "in" && payload.t === "quick") {
    const existing = ctx?.activeChatId ? await loadOrCreateChat(ctx.activeChatId, null) : null;
    return { hud: await buildHudState(existing, settings) };
  }
  if (dir === "out" && payload.t === "end" && payload.k) {
    const all = await getAllChats();
    const pending = all.find((c) => c.sessionKey === payload.k && !c.endedAt);
    if (pending) {
      await finalizeChat(pending.id, "you_left", ts, settings);
    }
    return { hud: await buildHudState(null, settings) };
  }

  // 2. New pairing
  if (dir === "in" && payload.t === "pair" && payload.i) {
    if (ctx?.previousChatId) {
      await finalizeChat(ctx.previousChatId, "you_skipped", ts, settings);
    }
    const chatId = makeChatId(sessionKey, payload.i);
    const chat = await enqueue(chatId, async () => {
      const c = await loadOrCreateChat(chatId, {
        sessionKey,
        pairId: payload.i,
        country: payload.c || "XX",
        myCountry,
        startedAt: ts
      });
      if (typeof ctx?.nearMode === "boolean") c.nearMode = ctx.nearMode;
      if (ctx?.quickQueue) c.quickQueue = true;
      await persistIfEligible(c, settings);
      return c;
    });
    return { hud: await buildHudState(chat, settings) };
  }

  // 3. User skipped, stopped, reported, or closed chat
  if (dir === "out" && payload.t === "stop") {
    const targetId = ctx?.activeChatId;
    const ended = targetId ? await finalizeChat(targetId, "you_skipped", ts, settings) : null;
    return { hud: await buildHudState(ended, settings) };
  }
  if (dir === "out" && (payload.t === "next" || payload.t === "report" || payload.t === "bye")) {
    if (payload.t === "bye" && payload.soon) {
      // Tab closing with 2-minute pending resume — keep chat open for potential resume
      const existing = ctx?.activeChatId ? await loadOrCreateChat(ctx.activeChatId, null) : null;
      return { hud: await buildHudState(existing, settings) };
    }
    const targetId = payload.i
      ? makeChatId(sessionKey, payload.i)
      : ctx?.activeChatId;
    const reason =
      payload.t === "report"
        ? "you_reported"
        : payload.t === "bye"
          ? "you_left"
          : "you_skipped";
    if (targetId) {
      await finalizeChat(targetId, reason, ts, settings);
    }
    return { hud: await buildHudState(null, settings) };
  }

  // 4. Messages, reactions, icebreakers, games, partner left
  const pairId = payload.i || ctx?.activePairId;
  if (!pairId) {
    return { hud: await buildHudState(null, settings) };
  }

  const chatId = makeChatId(sessionKey, pairId);
  const chat = await enqueue(chatId, async () => {
    const existing = await loadOrCreateChat(chatId, {
      sessionKey,
      pairId,
      country: ctx?.activeCountry || "XX",
      myCountry,
      startedAt: ts
    });
    const { chat: updated, changed } = applyMessageEvent(existing, { dir, ts, payload });
    if (changed) {
      await persistIfEligible(updated, settings);
    }
    return updated;
  });

  // Avoid clobbering the HUD if a late async-decrypted message arrives right after skipping to another chat.
  if (ctx?.activeChatId && ctx.activeChatId !== chatId) {
    const active = await loadOrCreateChat(ctx.activeChatId, null);
    return { hud: await buildHudState(active, settings) };
  }
  if (!ctx?.activeChatId && payload.t === "m") {
    return { hud: await buildHudState(null, settings) };
  }

  return { hud: await buildHudState(chat, settings) };
}

async function handleUpdateChatMeta({ chatId, patch, fallbackMeta }) {
  const settings = await getSettings();
  return enqueue(chatId, async () => {
    const existing = await loadOrCreateChat(chatId, fallbackMeta);
    if (!existing) return { error: "Chat not found" };

    const updated = {
      ...existing,
      updatedAt: Date.now()
    };
    if (typeof patch.starred === "boolean") updated.starred = patch.starred;
    if (typeof patch.title === "string") updated.title = patch.title.slice(0, 140);
    if (typeof patch.notes === "string") updated.notes = patch.notes;
    if (Array.isArray(patch.tags)) {
      updated.tags = Array.from(
        new Set(
          patch.tags
            .map((t) => String(t).trim().toLowerCase().replace(/^#+/, ""))
            .filter(Boolean)
            .slice(0, 20)
        )
      );
    }

    draftChats.set(chatId, updated);
    await putChat(updated);
    broadcast({ type: "CHAT_UPDATED", chat: updated }, true);
    return { chat: updated, hud: await buildHudState(updated, settings) };
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      switch (msg?.type) {
        case "WS_EVENT": {
          const res = await handleWsEvent(msg.event, msg.ctx);
          sendResponse({ ok: true, ...res });
          break;
        }
        case "GET_HUD_STATE": {
          const settings = await getSettings();
          const chat = msg.chatId ? await loadOrCreateChat(msg.chatId, null) : null;
          sendResponse({ ok: true, hud: await buildHudState(chat, settings) });
          break;
        }
        case "UPDATE_CHAT_META": {
          const res = await handleUpdateChatMeta(msg);
          sendResponse({ ok: !res.error, ...res });
          break;
        }
        case "TOGGLE_HIGHLIGHT": {
          const { chatId, msgId } = msg;
          if (!chatId) {
            sendResponse({ ok: false, error: "Missing chatId" });
            break;
          }
          const updated = await enqueue(chatId, async () => {
            const existing = await loadOrCreateChat(chatId, null);
            if (!existing) return null;
            const { chat: next, highlighted, found } = toggleMessageHighlight(existing, msgId);
            if (!found) return { chat: existing, highlighted: false, found: false };
            draftChats.set(chatId, next);
            await putChat(next);
            broadcast({ type: "CHAT_UPDATED", chat: next }, true);
            return { chat: next, highlighted, found: true };
          });
          if (!updated) {
            sendResponse({ ok: false, error: "Chat not found" });
            break;
          }
          sendResponse({
            ok: true,
            chat: updated.chat,
            highlighted: updated.highlighted,
            found: updated.found
          });
          break;
        }
        case "MARK_BACKUP_DONE": {
          const settings = await saveSettings({ lastBackupAt: Date.now() });
          broadcast({ type: "SETTINGS_UPDATED", settings }, true);
          sendResponse({ ok: true, settings });
          break;
        }
        case "OPEN_JOURNAL": {
          const winId = sender?.tab?.windowId;
          if (msg.mode === "tab") {
            await chrome.tabs.create({ url: chrome.runtime.getURL("src/ui/journal.html") });
          } else if (winId !== undefined && chrome.sidePanel?.open) {
            try {
              await chrome.sidePanel.open({ windowId: winId });
            } catch {
              await chrome.tabs.create({ url: chrome.runtime.getURL("src/ui/journal.html") });
            }
          } else {
            await chrome.tabs.create({ url: chrome.runtime.getURL("src/ui/journal.html") });
          }
          sendResponse({ ok: true });
          break;
        }
        case "GET_ALL_DATA": {
          const settings = await getSettings();
          // Auto-clean stale 0-message chats saved before v1.0.1 (unless user explicitly chose "all")
          if (settings.saveMode !== "all") {
            await pruneEmptyChats("any");
          }
          // Auto-merge any duplicate chats/pairings caused by overtaken pre-v1.0.4 isolated worlds
          await dedupeArchive();
          // Auto-finalize stale "Live" chats left open after tab close (> 3 min idle)
          const now = Date.now();
          const STALE_MS = 3 * 60 * 1000;
          const [rawChats, countryNotes, rawPairings] = await Promise.all([
            getAllChats(),
            getAllCountryNotes(),
            getAllPairings()
          ]);
          for (const c of rawChats) {
            if (!c.endedAt && now - (c.updatedAt || c.startedAt || 0) > STALE_MS) {
              c.endedAt = c.updatedAt || c.startedAt || now;
              c.endReason = c.endReason || "you_left";
              await putChat(c);
            }
          }
          for (const p of rawPairings) {
            if (!p.endedAt && now - (p.updatedAt || p.startedAt || 0) > STALE_MS) {
              p.endedAt = p.updatedAt || p.startedAt || now;
              p.durationSec = Math.max(0, Math.round((p.endedAt - (p.startedAt || p.endedAt)) / 1000));
              p.endReason = p.endReason || "you_left";
              await putPairing(p);
            }
          }
          sendResponse({ ok: true, chats: rawChats, countryNotes, pairings: rawPairings, settings });
          break;
        }
        case "PRUNE_EMPTY": {
          const settings = await getSettings();
          const mode = msg.saveMode || settings.saveMode || "any";
          const removed = await pruneEmptyChats(mode === "all" ? "any" : mode);
          if (removed > 0) broadcast({ type: "DB_RELOAD" });
          sendResponse({ ok: true, removed });
          break;
        }
        case "DELETE_CHAT": {
          draftChats.delete(msg.chatId);
          await deleteChat(msg.chatId);
          broadcast({ type: "CHAT_DELETED", chatId: msg.chatId });
          sendResponse({ ok: true });
          break;
        }
        case "SAVE_COUNTRY_NOTE": {
          await saveCountryNote(msg.country, msg.notes);
          broadcast({ type: "COUNTRY_NOTE_UPDATED", country: msg.country, notes: msg.notes });
          sendResponse({ ok: true });
          break;
        }
        case "SAVE_SETTINGS": {
          const settings = await saveSettings(msg.settings || {});
          broadcast({ type: "SETTINGS_UPDATED", settings }, true);
          sendResponse({ ok: true, settings });
          break;
        }
        case "SET_TRANSLATOR_OUTGOING_MODE": {
          const mode = typeof msg.mode === "string" ? msg.mode.trim().toLowerCase() : "";
          if (!["off", "first", "all"].includes(mode)) {
            sendResponse({ ok: false, error: "Invalid autoTranslateOutgoing mode" });
            break;
          }
          const current = await getSettings();
          const settings = await saveSettings({
            translator: { ...current.translator, autoTranslateOutgoing: mode }
          });
          broadcast({ type: "SETTINGS_UPDATED", settings }, true);
          // Never return the API key to the requesting content script.
          sendResponse({ ok: true, mode, settings: sanitizeSettingsForContent(settings) });
          break;
        }
        case "IMPORT_BACKUP": {
          const result = await importBackup(msg.data);
          broadcast({ type: "DB_RELOAD" });
          sendResponse({ ok: true, ...result });
          break;
        }
        case "CLEAR_ALL": {
          draftChats.clear();
          await clearAllData();
          broadcast({ type: "DB_RELOAD" });
          sendResponse({ ok: true });
          break;
        }
        case "TRANSLATE_TEXT": {
          const { text, targetLang, sourceLang = "auto", context = [], replyToText = "" } = msg;
          const settings = await getSettings();
          const cfg = normalizeTranslatorConfig(settings.translator);

          if (cfg.provider === "chrome") {
            sendResponse({ ok: false, useChromeApi: true, error: "Chrome on-device translator runs in page" });
            break;
          }
          if (shouldSkipTranslation(text, targetLang)) {
            sendResponse({ ok: true, translated: text, skipped: true });
            break;
          }

          // Optional host permission: the model endpoint is only reachable once the
          // user grants it from Settings ("Save & Test").
          const origin = getOriginPattern(cfg.baseUrl);
          if (origin && chrome.permissions?.contains) {
            const hasPerm = await chrome.permissions.contains({ origins: [origin] });
            if (!hasPerm) {
              sendResponse({
                ok: false,
                needsPermission: true,
                origin,
                error: `Grant access to ${origin} in Journal Settings (Save & Test)`
              });
              break;
            }
          }

          const res = await translateViaOpenAI({ config: cfg, text, targetLang, sourceLang, context, replyToText });
          sendResponse({ ok: true, translated: res.translated, model: res.model });
          break;
        }
        case "TEST_TRANSLATOR": {
          const cfg = normalizeTranslatorConfig(msg.config);
          if (cfg.provider === "chrome") {
            sendResponse({ ok: true, sample: "Chrome on-device mode selected", model: "chrome-on-device" });
            break;
          }

          const origin = getOriginPattern(cfg.baseUrl);
          if (origin && chrome.permissions?.contains) {
            const hasPerm = await chrome.permissions.contains({ origins: [origin] });
            if (!hasPerm) {
              sendResponse({
                ok: false,
                needsPermission: true,
                origin,
                error: `Grant access to ${origin} in Journal Settings (Save & Test)`
              });
              break;
            }
          }

          const res = await translateViaOpenAI({
            config: cfg,
            text: "Hey! Nice to meet you, how is your day going?",
            targetLang: cfg.myLanguage === "es" ? "fr" : "es",
            sourceLang: "en"
          });
          sendResponse({ ok: true, sample: res.translated, model: res.model });
          break;
        }
        default:
          sendResponse({ ok: false, error: "Unknown message type" });
      }
    } catch (err) {
      console.error("[TwoStrangers Journal]", err);
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();

  return true; // keep async response channel open
});
