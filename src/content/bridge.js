// ISOLATED-world content script on https://twostrangers.xyz/
// Bridges mirrored WebSocket frames to the background service worker and renders a minimal Shadow DOM HUD.

(() => {
  const INSTANCE_ID = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const RECOVERY_KEY = "__tsJournalRecoveryQueue_v1";

  // Claim ownership of this tab across ALL isolated worlds (via shared DOM + postMessage)
  if (typeof window.__tsJournalBridgeTeardown === "function") {
    try { window.__tsJournalBridgeTeardown(); } catch {}
  }
  try {
    document.documentElement.dataset.tsJournalBridge = INSTANCE_ID;
    window.postMessage({ __tsJournalBridgeTakeover: INSTANCE_ID }, window.location.origin);
  } catch {}

  function isOwner() {
    return alive && document.documentElement.dataset.tsJournalBridge === INSTANCE_ID;
  }

  const SUGGESTED_TAGS = ["culture", "food", "travel", "language", "history", "music", "daily life", "recs"];

  const ctx = {
    tabSession: `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    sessionKey: "",
    myCountry: "XX",
    activePairId: null,
    activeCountry: "XX",
    activeChatId: null,
    previousChatId: null,
    nearMode: false,
    quickQueue: false
  };

  let hudState = {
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
    disconnected: false,
    settings: { enabled: true, saveMode: "any", showHud: true, openers: [] }
  };

  const IS_MAC = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || "");
  const TR_SHORTCUT_LABEL = IS_MAC ? "⌥T" : "Alt+T";

  // Fallback openers so the popover still works before settings load / on old installs.
  const FALLBACK_OPENERS = [
    "Hi!\n\nwhat's the craziest thing you've done?",
    "Hey! What's a local dish everyone in your country loves?",
    "What's something about daily life where you live that surprises outsiders?"
  ];

  // Fallback language table (used only when the background has not sent `languages`).
  const FALLBACK_LANGUAGES = [
    { code: "zh", name: "Chinese" },
    { code: "es", name: "Spanish" },
    { code: "pt", name: "Portuguese" },
    { code: "ja", name: "Japanese" },
    { code: "ko", name: "Korean" },
    { code: "ar", name: "Arabic" },
    { code: "tr", name: "Turkish" },
    { code: "fr", name: "French" },
    { code: "de", name: "German" },
    { code: "ru", name: "Russian" },
    { code: "hi", name: "Hindi" },
    { code: "id", name: "Indonesian" },
    { code: "en", name: "English" }
  ];

  let popoverOpen = false;
  let openersOpen = false;
  let glanceOpen = false;
  // Live Chat Translator state
  let translateOpen = false;
  let autoTranslate = false;
  let selectedPeerLang = "en";
  let lastOriginalDraft = null;
  let draftTranslating = false;
  let autoSendInFlight = false;
  let bypassAutoTranslateSend = false;
  let firstOutgoingSent = false;
  let autoTranslateFailure = null;
  const translatedNodes = new WeakSet();
  const onDeviceTranslators = new Map();
  const pendingOutgoingOriginals = new Map();
  let lastTranslatedPair = null;
  const OUTGOING_ECHO_KEY = "__tsJournalOutgoingEcho_v1";

  function loadOutgoingEchoCache() {
    try {
      const obj = JSON.parse(sessionStorage.getItem(OUTGOING_ECHO_KEY) || "{}");
      return obj && typeof obj === "object" ? obj : {};
    } catch {
      return {};
    }
  }

  function rememberOutgoingOriginal(translated, original) {
    const trKey = String(translated || "").trim();
    const origText = String(original || "").trim();
    if (!trKey || !origText || trKey.toLowerCase() === origText.toLowerCase()) return;
    pendingOutgoingOriginals.set(trKey, { original: origText, ts: Date.now() });
    if (pendingOutgoingOriginals.size > 30) {
      const oldest = pendingOutgoingOriginals.keys().next().value;
      if (oldest !== undefined) pendingOutgoingOriginals.delete(oldest);
    }
    lastTranslatedPair = { translated: trKey, original: origText, ts: Date.now() };
    if (ctx.activePairId) {
      try {
        const cache = loadOutgoingEchoCache();
        cache[`${ctx.activePairId}:${trKey}`] = origText;
        const keys = Object.keys(cache);
        if (keys.length > 120) {
          for (const k of keys.slice(0, keys.length - 120)) delete cache[k];
        }
        sessionStorage.setItem(OUTGOING_ECHO_KEY, JSON.stringify(cache));
      } catch {}
    }
  }

  function echoOutgoingOriginal(node) {
    if (!alive || !node || node.nodeType !== 1 || !node.classList?.contains("msg")) return;
    if (!node.classList.contains("me") || node.classList.contains("gif")) return;
    if (node.querySelector(":scope > .ts-tr-line")) return;

    const parsed = extractMsgFromDomNode(node);
    const sent = String(parsed?.x || "").trim();
    if (!sent) return;

    let original = pendingOutgoingOriginals.get(sent)?.original || "";
    if (!original && ctx.activePairId) {
      const cache = loadOutgoingEchoCache();
      original = cache[`${ctx.activePairId}:${sent}`] || "";
    }
    if (
      !original &&
      lastTranslatedPair &&
      Date.now() - lastTranslatedPair.ts < 120000 &&
      sent.length >= 2 &&
      (sent.includes(lastTranslatedPair.translated.slice(0, 6)) ||
        lastTranslatedPair.translated.includes(sent.slice(0, 6)))
    ) {
      original = lastTranslatedPair.original;
      lastTranslatedPair = null;
    }

    if (original && original.trim().toLowerCase() !== sent.toLowerCase()) {
      appendTranslatedLine(node, original.trim());
    }
  }
  let saveDebounce = null;
  let pendingMetaFlush = null;
  let eventQueue = Promise.resolve();
  let shadow = null;
  let hostEl = null;
  let els = null;
  let alive = true;
  let headerMq = null;
  let logObserver = null;
  let domScanTimer = null;
  let seenChatId = null;
  const seenMsgIds = new Set();

  function syncSeenChat(chatId) {
    if (chatId !== seenChatId) {
      seenChatId = chatId || null;
      seenMsgIds.clear();
    }
  }

  function markMsgSeen(chatId, msgId) {
    if (!chatId || !Number.isFinite(msgId) || msgId === 0) return;
    syncSeenChat(chatId);
    seenMsgIds.add(msgId);
  }

  // Fallback DOM capture for #log: guarantees E2EE messages are never missed even if
  // the tab wasn't refreshed after an extension update or SubtleCrypto isn't mirrored.
  function extractMsgFromDomNode(node) {
    if (!node || node.nodeType !== 1 || !node.classList?.contains("msg")) return null;
    const rawId = node.dataset?.id;
    if (rawId === undefined || rawId === "") return null;
    const msgId = Number(rawId);
    if (!Number.isFinite(msgId) || msgId === 0) return null;

    const isMe = msgId < 0;
    const dir = isMe ? "out" : "in";
    const n = Math.abs(msgId);

    let r;
    const quoteBtn = node.querySelector(":scope > button.quote[data-to]");
    if (quoteBtn) {
      const rawTo = Number(quoteBtn.dataset.to);
      if (Number.isFinite(rawTo) && rawTo !== 0) {
        r = isMe ? rawTo : -rawTo;
      }
    }

    const bubbleDiv = bubbleElementOf(node);
    if (!bubbleDiv) return null;

    let x = "";
    let f = null;
    if (node.classList.contains("gif")) {
      const img = bubbleDiv.querySelector("img");
      if (img && /^https:\/\/([a-z0-9-]+\.)*klipy\.com\/[\w\-./%~+=&?:]+$/i.test(img.src || "")) {
        const w = Number(img.getAttribute("width")) || img.naturalWidth || 200;
        const h = Number(img.getAttribute("height")) || img.naturalHeight || 200;
        f = { u: img.src, w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
        const alt = String(img.alt || "").trim();
        x = alt && alt !== "GIF" ? alt : "";
      }
    } else {
      // Our injected `.ts-tr-line` translation lives as a sibling of the bubble, but strip
      // it defensively here too so a translation can never leak into the logged transcript.
      let text = "";
      for (const child of bubbleDiv.childNodes) {
        if (child.nodeType === 1 && child.classList?.contains("ts-tr-line")) continue;
        text += child.textContent ?? "";
      }
      x = String(text);
      if (x === "This message can't be read on this page.") return null;
    }

    if (!x && !f) return null;
    return { msgId, dir, n, x, r, f };
  }

  // The chat bubble element of a `.msg` row (never our injected translation line).
  function bubbleElementOf(node) {
    if (!node) return null;
    for (const child of node.children) {
      if (child.tagName !== "DIV") continue;
      if (
        child.classList.contains("tools") ||
        child.classList.contains("reacts") ||
        child.classList.contains("ts-tr-line")
      ) {
        continue;
      }
      return child;
    }
    return null;
  }

  function captureDomNode(node, immediate = false) {
    if (!alive || !isOwner() || !ctx.activeChatId || !ctx.activePairId) return;
    const parsed = extractMsgFromDomNode(node);
    if (!parsed) return;

    const chatId = ctx.activeChatId;
    const pairId = ctx.activePairId;
    syncSeenChat(chatId);
    if (seenMsgIds.has(parsed.msgId)) return;

    const ts = Date.now();
    const snapCtx = { ...ctx };
    const dispatch = () => {
      if (!alive || !isOwner()) return;
      if (ctx.activeChatId !== chatId || ctx.activePairId !== pairId) return;
      syncSeenChat(chatId);
      if (seenMsgIds.has(parsed.msgId)) return;
      seenMsgIds.add(parsed.msgId);

      const locked = Boolean(
        document.querySelector("#log .note.locked") ||
          (document.getElementById("lock") && !document.getElementById("lock").hidden)
      );
      const payload = {
        t: "m",
        i: pairId,
        n: parsed.n,
        x: parsed.x,
        ...(parsed.r !== undefined ? { r: parsed.r } : {}),
        ...(parsed.f ? { f: parsed.f } : {}),
        ...(locked ? { e2e: true } : {})
      };
      dispatchWsEvent({ dir: parsed.dir, ts, payload }, snapCtx);
    };

    if (immediate) {
      dispatch();
    } else {
      // Give primary ws-hook + SubtleCrypto mirror 60ms to deliver first with exact WS metadata.
      setTimeout(dispatch, 60);
    }
  }

  function scanLogDom() {
    if (!alive || !isOwner() || !ctx.activeChatId || !ctx.activePairId) return;
    const log = document.getElementById("log");
    if (!log) return;
    for (const node of log.querySelectorAll(":scope > .msg[data-id]")) {
      captureDomNode(node, true);
      if (node.classList.contains("me")) echoOutgoingOriginal(node);
    }
  }

  function mountLogObserver() {
    if (logObserver || !alive) return;
    const log = document.getElementById("log");
    if (!log) return;
    logObserver = new MutationObserver((mutations) => {
      if (!alive || !isOwner()) return;
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType === 1 && node.classList?.contains("msg")) {
            captureDomNode(node, false);
            if (node.classList.contains("me")) echoOutgoingOriginal(node);
            else translateIncomingNode(node);
          }
        }
      }
    });
    logObserver.observe(log, { childList: true });
  }

  // Keep the pill compact when the page crosses the 1120px header breakpoint.
  function onHeaderResize() {
    if (alive) renderHud(false);
  }

  function bufferForRecovery(entry) {
    try {
      const arr = JSON.parse(localStorage.getItem(RECOVERY_KEY) || "[]");
      arr.push(entry);
      // Cap at 500 events to stay well within localStorage quota
      if (arr.length > 500) arr.splice(0, arr.length - 500);
      localStorage.setItem(RECOVERY_KEY, JSON.stringify(arr));
    } catch {
      // Ignore storage quota errors
    }
  }

  async function drainRecoveryBuffer() {
    let arr = [];
    try {
      arr = JSON.parse(localStorage.getItem(RECOVERY_KEY) || "[]");
    } catch {
      return;
    }
    if (!Array.isArray(arr) || arr.length === 0) return;
    try {
      localStorage.removeItem(RECOVERY_KEY);
    } catch {}
    for (const item of arr) {
      const res = await sendBg(item);
      if (!res) {
        // Still disconnected — put remaining item back
        bufferForRecovery(item);
        return;
      }
      if (res.hud) applyHudState({ ...res.hud, disconnected: false });
    }
  }

  function flushPendingMeta() {
    if (pendingMetaFlush) {
      clearTimeout(saveDebounce);
      saveDebounce = null;
      const fn = pendingMetaFlush;
      pendingMetaFlush = null;
      fn();
    }
  }

  function safeCountryName(code) {
    if (!code || code === "XX" || code === "T1") return "Somewhere";
    try {
      return new Intl.DisplayNames(["en"], { type: "region" }).of(code) || code;
    } catch {
      return code;
    }
  }

  function flagEmoji(code) {
    if (!code || !/^[A-Z]{2}$/.test(code) || ["XX", "T1", "EU", "AP", "ZZ"].includes(code)) return "🌐";
    const base = 0x1F1E6;
    return String.fromCodePoint(base + code.charCodeAt(0) - 65, base + code.charCodeAt(1) - 65);
  }

  function makeChatId(sessionKey, pairId) {
    return `${sessionKey || ctx.tabSession}:${pairId}`;
  }

  function markDisconnected() {
    if (!hudState.disconnected) {
      hudState.disconnected = true;
      renderHud(false);
    }
  }

  function sendBg(msg) {
    return new Promise((resolve) => {
      if (!alive || !chrome?.runtime?.id) {
        markDisconnected();
        resolve(null);
        return;
      }
      try {
        chrome.runtime.sendMessage(msg, (resp) => {
          if (chrome.runtime.lastError) {
            const errMsg = chrome.runtime.lastError.message || "";
            if (errMsg.includes("invalidated") || errMsg.includes("Receiving end does not exist")) {
              markDisconnected();
            }
            resolve(null);
            return;
          }
          if (hudState.disconnected) {
            hudState.disconnected = false;
            renderHud(false);
          }
          resolve(resp || null);
        });
      } catch {
        markDisconnected();
        resolve(null);
      }
    });
  }

  function dispatchWsEvent(eventObj, snapCtx) {
    if (!isOwner()) {
      teardown();
      return;
    }
    const msg = { type: "WS_EVENT", event: eventObj, ctx: snapCtx };
    eventQueue = eventQueue.then(async () => {
      if (!isOwner()) {
        teardown();
        return;
      }
      const res = await sendBg(msg);
      if (!res) {
        // Only buffer if we are STILL the sole active bridge on this tab (never from an old overtaken world!)
        if (isOwner()) bufferForRecovery(msg);
        return;
      }
      if (res.hud) applyHudState({ ...res.hud, disconnected: false });
    });
  }

  // Listen to MAIN-world WebSocket hook messages
  function onWindowMessage(event) {
    if (!alive || event.source !== window) return;
    const data = event.data;
    if (!data) return;

    // Another fresher bridge instance took over this tab -> immediately shut down this old isolated world!
    if (data.__tsJournalBridgeTakeover && data.__tsJournalBridgeTakeover !== INSTANCE_ID) {
      teardown();
      return;
    }
    if (!isOwner()) {
      teardown();
      return;
    }

    if (data.__tsJournalCtxSync === true && data.latestCtx) {
      const lc = data.latestCtx;
      if (lc.sessionKey) ctx.sessionKey = lc.sessionKey;
      else if (lc.pageSession && !ctx.sessionKey) ctx.sessionKey = lc.pageSession;
      if (lc.myCountry) ctx.myCountry = lc.myCountry;
      if (typeof lc.nearMode === "boolean") ctx.nearMode = lc.nearMode;
      if (typeof lc.quickQueue === "boolean") ctx.quickQueue = lc.quickQueue;
      if (lc.activePairId) {
        ctx.activePairId = lc.activePairId;
        ctx.activeCountry = lc.activeCountry || "XX";
        ctx.activeChatId = makeChatId(ctx.sessionKey, lc.activePairId);
        syncSeenChat(ctx.activeChatId);
        sendBg({ type: "GET_HUD_STATE", chatId: ctx.activeChatId }).then((res) => {
          if (res?.hud) applyHudState(res.hud);
        });
        // Rescue any E2EE messages already visible in #log (e.g. mid-chat extension reload)
        clearTimeout(domScanTimer);
        domScanTimer = setTimeout(scanLogDom, 80);
      }
      return;
    }

    if (data.__tsJournal !== true || !data.payload) return;

    // Prefer deterministic sessionKey directly from MAIN-world ws-hook so chat IDs can never diverge
    if (data.sessionKey && (!ctx.sessionKey || !data.sessionKey.startsWith("pg-"))) {
      ctx.sessionKey = data.sessionKey;
    }

    const { dir, ts, payload } = data;
    let previousChatId = null;

    if (dir === "in" && payload.t === "hi") {
      if (payload.k) ctx.sessionKey = payload.k;
      if (payload.me) ctx.myCountry = payload.me;
      if (payload.s === "chat" && payload.i) {
        ctx.activePairId = payload.i;
        if (payload.c) ctx.activeCountry = payload.c;
        ctx.activeChatId = makeChatId(ctx.sessionKey, payload.i);
        syncSeenChat(ctx.activeChatId);
      }
    } else if (dir === "in" && payload.t === "quick") {
      ctx.quickQueue = true;
    } else if (dir === "out" && payload.t === "near") {
      if (typeof payload.on === "boolean") ctx.nearMode = payload.on;
      return;
    } else if (dir === "out" && payload.t === "stop") {
      // User skipped in-place (stays on chat screen until pressing Next)
      flushPendingMeta();
      const snapCtx = { ...ctx };
      dispatchWsEvent({ dir, ts, payload }, snapCtx);
      return;
    } else if (dir === "in" && payload.t === "pair" && payload.i) {
      flushPendingMeta();
      previousChatId = ctx.activeChatId;
      ctx.activePairId = payload.i;
      ctx.activeCountry = payload.c || "XX";
      ctx.activeChatId = makeChatId(ctx.sessionKey, payload.i);
      syncSeenChat(ctx.activeChatId);
      popoverOpen = false;
      openersOpen = false;
      glanceOpen = false;
      translateOpen = false;
      autoTranslate = false;
      lastOriginalDraft = null;
      firstOutgoingSent = false;
      autoTranslateFailure = null;
    } else if (dir === "out" && (payload.t === "next" || payload.t === "report")) {
      flushPendingMeta();
      if (typeof payload.near === "boolean") ctx.nearMode = payload.near;
      previousChatId = ctx.activeChatId;
      // Keep activeChatId in ctx snapshot for this event so background can finalize it, then clear locally
      const snapCtx = { ...ctx, previousChatId };
      ctx.activePairId = null;
      ctx.activeChatId = null;
      syncSeenChat(null);
      popoverOpen = false;
      openersOpen = false;
      glanceOpen = false;
      translateOpen = false;
      autoTranslate = false;
      lastOriginalDraft = null;
      firstOutgoingSent = false;
      autoTranslateFailure = null;
      dispatchWsEvent({ dir, ts, payload }, snapCtx);
      return;
    } else if (dir === "out" && payload.t === "m") {
      const outChatId = payload.i ? makeChatId(ctx.sessionKey, payload.i) : ctx.activeChatId;
      if (outChatId && outChatId === ctx.activeChatId) firstOutgoingSent = true;
    }
    if (payload.t === "m" && Number.isFinite(Number(payload.n)) && (payload.x || payload.f)) {
      const isMe = dir === "out" || Boolean(payload.me);
      const n = Number(payload.n);
      const chatId = payload.i ? makeChatId(ctx.sessionKey, payload.i) : ctx.activeChatId;
      if (chatId === ctx.activeChatId) {
        markMsgSeen(chatId, isMe ? -n : n);
      }
    }

    const snapCtx = { ...ctx, previousChatId };
    dispatchWsEvent({ dir, ts, payload }, snapCtx);
  }
  window.addEventListener("message", onWindowMessage);

  window.addEventListener("pagehide", flushPendingMeta);

  function onRuntimeMessage(msg) {
    if (!alive) return;
    if (msg?.type === "SETTINGS_UPDATED" && msg.settings) {
      hudState.settings = msg.settings;
      renderOpeners();
      renderHud(false);
    } else if (msg?.type === "CHAT_UPDATED" && msg.chat && msg.chat.id === hudState.chatId) {
      const focused =
        shadow?.activeElement === els?.titleInput || shadow?.activeElement === els?.notesInput;
      hudState.starred = Boolean(msg.chat.starred);
      hudState.title = msg.chat.title || "";
      hudState.notes = msg.chat.notes || "";
      hudState.tags = msg.chat.tags || [];
      hudState.msgCount = msg.chat.totalMsgCount || 0;
      hudState.saved = true;
      renderHud(!focused);
    }
  }
  chrome.runtime.onMessage.addListener(onRuntimeMessage);

  function teardown() {
    if (!alive) return;
    alive = false;
    clearTimeout(saveDebounce);
    clearTimeout(domScanTimer);
    try { logObserver?.disconnect(); } catch {}
    logObserver = null;
    window.removeEventListener("message", onWindowMessage);
    window.removeEventListener("pagehide", flushPendingMeta);
    document.removeEventListener("keydown", onTranslateHotkey, true);
    document.removeEventListener("keydown", onOutgoingKeydown, true);
    document.removeEventListener("beforeinput", onOutgoingBeforeInput, true);
    document.removeEventListener("click", onOutgoingSendClick, true);
    try { headerMq?.removeEventListener?.("change", onHeaderResize); } catch {}
    try { chrome.runtime.onMessage.removeListener(onRuntimeMessage); } catch {}
    if (hostEl) {
      hostEl.remove();
      hostEl = null;
    }
    shadow = null;
    els = null;
  }

  window.__tsJournalBridgeTeardown = teardown;

  function applyHudState(next) {
    const chatChanged = next.chatId !== hudState.chatId;
    hudState = { ...hudState, ...next };
    if (chatChanged) {
      translateOpen = false;
      firstOutgoingSent = false;
      autoTranslateFailure = null;
      // Never carry an auto-translate session into the next stranger's chat.
      autoTranslate = false;
      lastOriginalDraft = null;
      selectedPeerLang = hudState.glance?.lang?.code || "en";
    }
    renderOpeners();
    renderHud(chatChanged);
  }

  function persistMetaPatch(patch, targetChatId = hudState.chatId) {
    if (!targetChatId) return;
    sendBg({
      type: "UPDATE_CHAT_META",
      chatId: targetChatId,
      patch,
      fallbackMeta: {
        sessionKey: ctx.sessionKey || ctx.tabSession,
        pairId: ctx.activePairId,
        country: ctx.activeCountry,
        myCountry: ctx.myCountry
      }
    }).then((res) => {
      if (res?.hud && res.hud.chatId === hudState.chatId) applyHudState(res.hud);
    });
  }

  function mountHud() {
    if (shadow || !document.body) return;
    // Remove any orphaned HUD left behind by a previous reloaded extension instance
    document.getElementById("ts-country-journal-hud")?.remove();
    const host = document.createElement("div");
    host.id = "ts-country-journal-hud";
    host.dataset.instance = INSTANCE_ID;
    host.style.cssText = "position:fixed;top:0;left:0;width:0;height:0;z-index:2147483640;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;";
    hostEl = host;
    shadow = host.attachShadow({ mode: "open" });

    shadow.innerHTML = `
      <style>
        :host {
          --bg: rgba(255, 255, 255, 0.92);
          --card: #ffffff;
          --ink: #181826;
          --dim: #5d5f74;
          --line: #cdd0de;
          --accent: #e5262b;
          --ok: #1d8a4e;
          --star: #d98200;
          --shadow: 0 8px 28px rgba(24, 24, 38, 0.12);
          color-scheme: light dark;
        }
        @media (prefers-color-scheme: dark) {
          :host {
            --bg: rgba(38, 38, 53, 0.92);
            --card: #262635;
            --ink: #f0f0f6;
            --dim: #a0a1b6;
            --line: #3b3b50;
            --accent: #ff4a4d;
            --ok: #4cc884;
            --star: #f5b335;
            --shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
          }
        }
        * { box-sizing: border-box; }
        .wrap {
          position: fixed;
          top: 10px;
          right: 12px;
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          gap: 8px;
        }
        @media (max-width: 1120px) {
          .wrap {
            top: 8px;
            right: auto;
            left: 50%;
            transform: translateX(-50%);
            align-items: center;
          }
          .btn.journal span { display: none; }
        }
        .wrap[hidden] { display: none !important; }
        .pill {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 4px 6px 4px 10px;
          border-radius: 999px;
          background: var(--bg);
          backdrop-filter: blur(10px);
          border: 1px solid var(--line);
          box-shadow: var(--shadow);
          color: var(--ink);
          font-size: 12.5px;
          line-height: 1;
          user-select: none;
        }
        .status {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 3px 6px 3px 4px;
          border-radius: 999px;
          color: var(--dim);
          font-weight: 500;
          white-space: nowrap;
          transition: background 0.14s ease, color 0.14s ease;
        }
        .status.clickable { cursor: pointer; }
        .status.clickable:hover,
        .status.clickable.active {
          background: color-mix(in srgb, var(--ink) 7%, transparent);
          color: var(--ink);
        }
        .dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: var(--dim);
          flex: none;
        }
        .dot.live {
          background: var(--ok);
          box-shadow: 0 0 0 3px color-mix(in srgb, var(--ok) 25%, transparent);
        }
        .dot.paused { background: var(--accent); opacity: 0.7; }
        .pill.warn {
          border-color: var(--accent);
          background: color-mix(in srgb, var(--accent) 12%, var(--card));
        }
        .pill.warn .status { color: var(--accent); font-weight: 700; cursor: pointer; }
        .sep { width: 1px; height: 16px; background: var(--line); margin: 0 2px; }
        .btn {
          border: 0;
          background: transparent;
          color: var(--ink);
          cursor: pointer;
          height: 28px;
          min-width: 28px;
          padding: 0 7px;
          border-radius: 999px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 5px;
          font: 600 12px/1 system-ui, -apple-system, sans-serif;
          transition: background 0.14s ease, color 0.14s ease;
        }
        .btn:hover:not(:disabled) { background: color-mix(in srgb, var(--ink) 8%, transparent); }
        .btn:disabled { opacity: 0.35; cursor: default; }
        .btn.starred { color: var(--star); }
        .btn.active { background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent); }
        .btn.working { opacity: 1; background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); }
        .btn.failed { opacity: 1; color: var(--star); }
        .btn.journal { color: var(--ink); padding: 0 10px; }
        .btn svg { width: 15px; height: 15px; stroke: currentColor; fill: none; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
        .btn.starred svg { fill: currentColor; }

        .pop {
          width: 300px;
          max-width: calc(100vw - 24px);
          background: var(--card);
          border: 1px solid var(--line);
          border-radius: 16px;
          box-shadow: var(--shadow);
          padding: 12px;
          color: var(--ink);
          display: flex;
          flex-direction: column;
          gap: 9px;
        }
        .pop[hidden] { display: none !important; }
        .pop.openers { width: 320px; }
        .pop.glance { width: 300px; }
        .pop.translate { width: 300px; }
        .tr-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          font: 500 12px/1.2 system-ui, -apple-system, sans-serif;
          color: var(--ink);
        }
        .tr-row select {
          flex: 1 1 auto;
          min-width: 0;
          max-width: 62%;
          border: 1px solid var(--line);
          border-radius: 9px;
          background: var(--card);
          color: var(--ink);
          font: 500 12px/1.3 system-ui, -apple-system, sans-serif;
          padding: 5px 7px;
          outline: none;
        }
        .tr-row select:focus { border-color: var(--accent); }
        .tr-check {
          display: flex;
          align-items: flex-start;
          gap: 7px;
          font: 500 12px/1.35 system-ui, -apple-system, sans-serif;
          color: var(--ink);
          cursor: pointer;
        }
        .tr-check input {
          width: auto;
          margin: 1px 0 0;
          padding: 0;
          accent-color: var(--accent);
        }
        .tr-actions {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }
        .tr-action-btn {
          border: 1px solid var(--line);
          background: transparent;
          color: var(--ink);
          border-radius: 10px;
          padding: 7px 10px;
          font: 600 12px/1.2 system-ui, -apple-system, sans-serif;
          cursor: pointer;
        }
        .tr-action-btn:hover:not(:disabled) {
          border-color: var(--accent);
          background: color-mix(in srgb, var(--accent) 8%, transparent);
        }
        .tr-action-btn:disabled { opacity: 0.5; cursor: default; }
        .tz-list {
          display: flex;
          flex-direction: column;
          gap: 4px;
          max-height: 240px;
          overflow-y: auto;
        }
        .tz-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 6px 8px;
          border-radius: 9px;
          border: 1px solid transparent;
          font-size: 12px;
        }
        .tz-row.primary {
          background: color-mix(in srgb, var(--ink) 5%, transparent);
          border-color: var(--line);
        }
        .tz-left {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          min-width: 0;
        }
        .tz-icon { font-size: 12px; flex: none; }
        .tz-label {
          color: var(--ink);
          font-weight: 500;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .tz-row.primary .tz-label { font-weight: 700; }
        .tz-time {
          font-weight: 700;
          font-variant-numeric: tabular-nums;
          color: var(--ink);
          white-space: nowrap;
          flex: none;
        }

        /* Live country glance badge (local time · New!/Met N×) */
        .glance-badge {
          font: 700 10.5px/1 system-ui, -apple-system, sans-serif;
          padding: 3px 6px;
          border-radius: 999px;
          letter-spacing: 0.2px;
          white-space: nowrap;
        }
        .glance-badge[hidden] { display: none !important; }
        .glance-badge.new {
          color: var(--ok);
          background: color-mix(in srgb, var(--ok) 16%, transparent);
        }
        .glance-badge.met {
          color: var(--dim);
          background: color-mix(in srgb, var(--ink) 7%, transparent);
          font-weight: 600;
        }
        /* Narrow header gap is only ~501px: drop the badge, keep the count + dot */
        @media (max-width: 1120px) {
          .glance-badge { display: none !important; }
        }

        .openers-list { display: flex; flex-direction: column; gap: 6px; }
        .opener-btn {
          text-align: left;
          white-space: pre-wrap;
          border: 1px solid var(--line);
          background: transparent;
          color: var(--ink);
          border-radius: 10px;
          padding: 7px 10px;
          font: 500 12px/1.35 system-ui, -apple-system, sans-serif;
          cursor: pointer;
          max-height: 74px;
          overflow: hidden;
          display: -webkit-box;
          -webkit-line-clamp: 3;
          -webkit-box-orient: vertical;
        }
        .opener-btn:hover {
          background: color-mix(in srgb, var(--ink) 7%, transparent);
          border-color: var(--accent);
        }
        .openers-foot {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 2px;
        }
        .openers-foot .pop-sub { font-size: 11px; }
        .pop-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          font-size: 13px;
          font-weight: 700;
        }
        .pop-sub { font-size: 11.5px; color: var(--dim); font-weight: 500; }
        input, textarea {
          width: 100%;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: transparent;
          color: var(--ink);
          font: 13px/1.4 system-ui, -apple-system, sans-serif;
          padding: 7px 10px;
          outline: none;
        }
        input:focus, textarea:focus { border-color: var(--accent); }
        textarea { resize: vertical; min-height: 76px; max-height: 200px; }
        .chips { display: flex; flex-wrap: wrap; gap: 5px; }
        .chip {
          border: 1px solid var(--line);
          background: transparent;
          color: var(--dim);
          border-radius: 999px;
          padding: 4px 8px;
          font: 500 11.5px/1 system-ui, sans-serif;
          cursor: pointer;
        }
        .chip.on {
          background: var(--accent);
          border-color: var(--accent);
          color: #fff;
        }
        .pop-foot {
          display: flex;
          align-items: center;
          justify-content: space-between;
          font-size: 11.5px;
          color: var(--dim);
        }
        .link-btn {
          border: 0;
          background: transparent;
          color: var(--accent);
          font: 600 12px/1 system-ui, sans-serif;
          cursor: pointer;
          padding: 4px 2px;
        }
      </style>

      <div class="wrap" id="wrap">
        <div class="pill">
          <span class="status" id="status" title="Two Strangers Country Journal">
            <i class="dot" id="dot"></i>
            <span id="status-text">Journal ready</span>
            <span class="glance-badge" id="glance-badge" hidden></span>
          </span>
          <span class="sep"></span>
          <button class="btn" id="tr-btn" title="Live translate (${TR_SHORTCUT_LABEL} for draft)" disabled>
            <svg viewBox="0 0 24 24"><path d="M4 5h9M8.5 5v1.6c0 3.4-2 6.4-4.5 8M6 8.4c.9 2.6 2.8 4.7 5 5.6"/><path d="M12.5 20l4-10 4 10M13.9 16.6h5.2"/></svg>
          </button>
          <button class="btn" id="openers-btn" title="Quick openers" disabled>
            <svg viewBox="0 0 24 24"><path d="M13 2 4.4 13.6H11l-1 8.4L19.6 10H13z"/></svg>
          </button>
          <button class="btn" id="star-btn" title="Star this chat" disabled>
            <svg viewBox="0 0 24 24"><path d="M12 2.8l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.6 6.2 20.7l1.1-6.5L2.6 9.6l6.5-.9z"/></svg>
          </button>
          <button class="btn" id="note-btn" title="Quick note & tags for this chat" disabled>
            <svg viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
          </button>
          <button class="btn journal" id="open-btn" title="Open Country Journal">
            <svg viewBox="0 0 24 24"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>
            <span>Journal</span>
          </button>
        </div>

        <div class="pop glance" id="glance-pop" hidden>
          <div class="pop-head">
            <span id="glance-title">Local times</span>
            <span class="pop-sub" id="glance-sub"></span>
          </div>
          <div class="tz-list" id="glance-tz-list"></div>
          <div class="pop-foot">
            <span id="glance-foot">Live local time</span>
          </div>
        </div>

        <div class="pop openers" id="openers-pop" hidden>
          <div class="pop-head">
            <span>Quick openers</span>
            <span class="pop-sub" id="openers-sub">1 click · fills the chat box</span>
          </div>
          <div class="openers-list" id="openers-list"></div>
          <div class="openers-foot">
            <button class="link-btn" id="openers-edit-btn" type="button">Edit openers in Journal ↗</button>
            <span class="pop-sub">Only sent when you press send</span>
          </div>
        </div>

        <div class="pop translate" id="tr-pop" hidden>
          <div class="pop-head">
            <span>Live translate</span>
            <span class="pop-sub" id="tr-provider-badge"></span>
          </div>
          <label class="tr-row">
            <span>Their language</span>
            <select id="tr-lang"></select>
          </label>
          <label class="tr-row">
            <span>Auto-send translated</span>
            <select id="tr-outgoing-mode">
              <option value="off">Off</option>
              <option value="first">1st msg</option>
              <option value="all">All msgs</option>
            </select>
          </label>
          <label class="tr-check">
            <input type="checkbox" id="tr-auto" />
            <span>Auto-translate incoming messages</span>
          </label>
          <div class="tr-actions">
            <button type="button" class="tr-action-btn" id="tr-draft-btn">Translate my draft (${TR_SHORTCUT_LABEL})</button>
            <button type="button" class="link-btn" id="tr-undo-btn" hidden>Undo</button>
          </div>
          <div class="pop-sub" id="tr-status"></div>
          <div class="pop-foot">
            <button type="button" class="link-btn" id="tr-settings-btn">Translator settings ↗</button>
          </div>
        </div>

        <div class="pop" id="pop" hidden>
          <div class="pop-head">
            <span id="pop-country">Current chat</span>
            <span class="pop-sub" id="pop-saved">Auto-saved</span>
          </div>
          <input type="text" id="title-input" placeholder="Short title (e.g. Kyoto ramen & uni life)" maxlength="140" />
          <textarea id="notes-input" placeholder="What did you learn about their country, culture, slang, or recommendations?"></textarea>
          <div class="chips" id="chips"></div>
          <input type="text" id="custom-tag" placeholder="Add custom tag + Enter" maxlength="32" />
          <div class="pop-foot">
            <span id="foot-hint">Stored locally in your browser</span>
            <button class="link-btn" id="open-tab-btn" type="button">Full view ↗</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(host);

    els = {
      wrap: shadow.getElementById("wrap"),
      pill: shadow.querySelector(".pill"),
      status: shadow.getElementById("status"),
      dot: shadow.getElementById("dot"),
      statusText: shadow.getElementById("status-text"),
      glanceBadge: shadow.getElementById("glance-badge"),
      glancePop: shadow.getElementById("glance-pop"),
      glanceTitle: shadow.getElementById("glance-title"),
      glanceSub: shadow.getElementById("glance-sub"),
      glanceTzList: shadow.getElementById("glance-tz-list"),
      glanceFoot: shadow.getElementById("glance-foot"),
      openersBtn: shadow.getElementById("openers-btn"),
      openersPop: shadow.getElementById("openers-pop"),
      openersList: shadow.getElementById("openers-list"),
      openersEditBtn: shadow.getElementById("openers-edit-btn"),
      trBtn: shadow.getElementById("tr-btn"),
      trPop: shadow.getElementById("tr-pop"),
      trProviderBadge: shadow.getElementById("tr-provider-badge"),
      trLang: shadow.getElementById("tr-lang"),
      trOutgoingMode: shadow.getElementById("tr-outgoing-mode"),
      trAuto: shadow.getElementById("tr-auto"),
      trDraftBtn: shadow.getElementById("tr-draft-btn"),
      trUndoBtn: shadow.getElementById("tr-undo-btn"),
      trStatus: shadow.getElementById("tr-status"),
      trSettingsBtn: shadow.getElementById("tr-settings-btn"),
      starBtn: shadow.getElementById("star-btn"),
      noteBtn: shadow.getElementById("note-btn"),
      openBtn: shadow.getElementById("open-btn"),
      pop: shadow.getElementById("pop"),
      popCountry: shadow.getElementById("pop-country"),
      popSaved: shadow.getElementById("pop-saved"),
      titleInput: shadow.getElementById("title-input"),
      notesInput: shadow.getElementById("notes-input"),
      chips: shadow.getElementById("chips"),
      customTag: shadow.getElementById("custom-tag"),
      openTabBtn: shadow.getElementById("open-tab-btn")
    };

    els.starBtn.addEventListener("click", () => {
      if (!hudState.chatId) return;
      hudState.starred = !hudState.starred;
      renderHud(false);
      persistMetaPatch({ starred: hudState.starred });
    });

    els.openersBtn.addEventListener("click", () => {
      if (!hudState.chatId) return;
      openersOpen = !openersOpen;
      if (openersOpen) {
        popoverOpen = false;
        glanceOpen = false;
        translateOpen = false;
      }
      renderOpeners();
      renderHud(false);
    });

    els.openersEditBtn.addEventListener("click", () => {
      sendBg({ type: "OPEN_JOURNAL", mode: "sidepanel" });
    });

    els.noteBtn.addEventListener("click", () => {
      if (!hudState.chatId) return;
      popoverOpen = !popoverOpen;
      if (popoverOpen) {
        openersOpen = false;
        glanceOpen = false;
        translateOpen = false;
      }
      renderHud(false);
      if (popoverOpen) els.notesInput.focus();
    });

    els.openBtn.addEventListener("click", () => {
      if (hudState.disconnected) {
        window.location.reload();
        return;
      }
      sendBg({ type: "OPEN_JOURNAL", mode: "sidepanel" });
    });

    els.status.addEventListener("click", () => {
      if (hudState.disconnected) {
        window.location.reload();
        return;
      }
      if (!hudState.chatId || !hudState.glance?.zones?.length) return;
      glanceOpen = !glanceOpen;
      if (glanceOpen) {
        popoverOpen = false;
        openersOpen = false;
        translateOpen = false;
        renderGlancePopover();
      }
      renderHud(false);
    });

    els.openTabBtn.addEventListener("click", () => {
      sendBg({ type: "OPEN_JOURNAL", mode: "tab" });
    });

    // ---- Live translate popover
    els.trBtn.addEventListener("click", () => {
      if (!hudState.chatId) return;
      translateOpen = !translateOpen;
      if (translateOpen) {
        popoverOpen = false;
        openersOpen = false;
        glanceOpen = false;
        renderTranslatePopover();
      }
      renderHud(false);
    });

    els.trLang.addEventListener("change", () => {
      const code = els.trLang.value;
      selectedPeerLang = code || "en";
      renderHud(false);
    });

    els.trOutgoingMode.addEventListener("change", () => {
      const raw = els.trOutgoingMode.value;
      const mode = raw === "first" || raw === "all" ? raw : "off";
      if (hudState.settings?.translator) {
        hudState.settings = {
          ...hudState.settings,
          translator: { ...hudState.settings.translator, autoTranslateOutgoing: mode }
        };
      }
      autoTranslateFailure = null;
      if (els.trBtn) els.trBtn.classList.remove("failed");
      renderHud(false);
      setTranslateStatus(
        mode === "off"
          ? "Outgoing auto-translate off"
          : mode === "first"
            ? "Auto-translating first message in each chat"
            : "Auto-translating all outgoing messages"
      );
      sendBg({ type: "SET_TRANSLATOR_OUTGOING_MODE", mode }).then((res) => {
        if (!alive) return;
        if (res?.ok && res.settings) {
          hudState.settings = res.settings;
          renderHud(false);
        } else if (res && !res.ok) {
          setTranslateStatus(res.error || "Could not save outgoing mode");
        }
      });
    });

    els.trAuto.addEventListener("change", () => {
      autoTranslate = Boolean(els.trAuto.checked);
      renderHud(false);
      if (!autoTranslate) {
        setTranslateStatus("");
        return;
      }
      // Catch the messages already on screen when the toggle was switched on.
      const log = document.getElementById("log");
      const nodes = log ? Array.from(log.querySelectorAll(":scope > .msg:not(.me)")) : [];
      for (const node of nodes.slice(-12)) translateIncomingNode(node);
    });

    els.trDraftBtn.addEventListener("click", translateDraft);
    els.trUndoBtn.addEventListener("click", undoDraft);
    els.trSettingsBtn.addEventListener("click", () => {
      sendBg({ type: "OPEN_JOURNAL", mode: "sidepanel" });
    });

    const scheduleMetaSave = () => {
      const targetChatId = hudState.chatId;
      if (!targetChatId) return;
      const title = els.titleInput.value;
      const notes = els.notesInput.value;
      els.popSaved.textContent = "Saving…";
      clearTimeout(saveDebounce);
      const run = () => {
        pendingMetaFlush = null;
        if (hudState.chatId === targetChatId) {
          hudState.title = title;
          hudState.notes = notes;
        }
        persistMetaPatch({ title, notes }, targetChatId);
        if (els && hudState.chatId === targetChatId) els.popSaved.textContent = "Saved ✓";
      };
      pendingMetaFlush = run;
      saveDebounce = setTimeout(run, 320);
    };

    els.titleInput.addEventListener("input", scheduleMetaSave);
    els.notesInput.addEventListener("input", scheduleMetaSave);

    els.customTag.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      const tag = els.customTag.value.trim().toLowerCase().replace(/^#+/, "");
      els.customTag.value = "";
      if (!tag) return;
      if (!hudState.tags.includes(tag)) {
        hudState.tags = [...hudState.tags, tag];
        renderTagChips();
        persistMetaPatch({ tags: hudState.tags });
      }
    });

    // Prevent twostrangers global keyboard shortcuts from hijacking typing inside our popovers
    els.pop.addEventListener("keydown", (e) => e.stopPropagation());
    els.openersPop.addEventListener("keydown", (e) => e.stopPropagation());
    els.glancePop.addEventListener("keydown", (e) => e.stopPropagation());
    els.trPop.addEventListener("keydown", (e) => e.stopPropagation());

    document.addEventListener("keydown", onTranslateHotkey, true);
    document.addEventListener("keydown", onOutgoingKeydown, true);
    document.addEventListener("beforeinput", onOutgoingBeforeInput, true);
    document.addEventListener("click", onOutgoingSendClick, true);

    if (!headerMq) {
      try {
        headerMq = window.matchMedia("(max-width: 1120px)");
        headerMq.addEventListener?.("change", onHeaderResize);
      } catch {
        headerMq = null;
      }
    }

    renderOpeners();
    renderHud(true);
  }

  function openerList() {
    const list = hudState.settings?.openers;
    if (Array.isArray(list) && list.some((o) => typeof o === "string" && o.trim())) {
      return list.map((o) => String(o || "")).filter((o) => o.trim());
    }
    return FALLBACK_OPENERS;
  }

  // Drops an opener into twostrangers.xyz's own composer (never sends it).
  function insertOpener(text) {
    const box = document.getElementById("text");
    if (!box) return false;
    box.value = text;
    box.dispatchEvent(new Event("input", { bubbles: true }));
    box.focus();
    try {
      box.setSelectionRange(text.length, text.length);
    } catch {}
    return true;
  }

  function renderOpeners() {
    if (!els) return;
    const list = openerList();
    els.openersList.innerHTML = "";
    list.forEach((text) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "opener-btn";
      btn.textContent = text;
      btn.addEventListener("click", () => {
        if (!insertOpener(text)) return;
        openersOpen = false;
        renderHud(false);
      });
      els.openersList.appendChild(btn);
    });
  }

  // ------------------------------------------------------------------ translate

  function translatorSettings() {
    return hudState.settings?.translator || {};
  }

  function myLanguageCode() {
    return translatorSettings().myLanguage || "en";
  }

  function peerLanguage() {
    return selectedPeerLang || "en";
  }

  function outgoingMode() {
    const raw = translatorSettings().autoTranslateOutgoing;
    return raw === "first" || raw === "all" ? raw : "off";
  }

  function normalizeLangCode(raw) {
    const code = String(raw ?? "").trim();
    if (!code) return "";
    return code.toLowerCase().replace(/_/g, "-").split("-")[0] || "";
  }

  const OUTGOING_URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;
  const OUTGOING_UNIVERSAL_TOKENS = new Set([
    "ok", "okay", "lol", "lmao", "haha", "hehe", "hmm", "bruh", "bro", "hi", "hey",
    "bye", "yo", "ty", "thx", "np", "idk", "wtf", "omg", "fr", "tbh", "gn", "gm",
    "yup", "yep", "nah", "no", "yes"
  ]);

  /** Mirrors shouldSkipTranslation() in translator.js for synchronous send gating. */
  function shouldSkipOutgoingTranslation(text, targetLangCode) {
    const raw = String(text ?? "").trim();
    if (!raw) return true;
    const withoutUrls = raw.replace(OUTGOING_URL_PATTERN, " ").trim();
    const letters = withoutUrls.match(/\p{L}/gu) || [];
    if (letters.length <= 1) return true;
    if (normalizeLangCode(targetLangCode) === "en") {
      const token = withoutUrls.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
      if (OUTGOING_UNIVERSAL_TOKENS.has(token)) return true;
      if (/^h(ah)+a?$/.test(token)) return true;
    }
    return false;
  }

  /** Mirrors shouldAutoTranslateOutgoing() in translator.js. */
  function shouldAutoTranslateOutgoingLocal({
    mode,
    hasSentFirst = false,
    configured = false,
    myLanguage = "en",
    peerLanguage = "",
    text = "",
    alreadyTranslated = false
  } = {}) {
    if (!configured) return false;
    if (alreadyTranslated) return false;
    const normalizedMode = String(mode ?? "").trim().toLowerCase();
    if (normalizedMode === "first") {
      if (hasSentFirst) return false;
    } else if (normalizedMode !== "all") {
      return false;
    }
    const peerRaw = String(peerLanguage ?? "").trim();
    if (!peerRaw) return false;
    const mine = normalizeLangCode(myLanguage) || "en";
    const peer = normalizeLangCode(peerRaw) || "en";
    if (peer === mine) return false;
    if (shouldSkipOutgoingTranslation(text, peer)) return false;
    return true;
  }

  function draftAlreadyTranslated(text) {
    const draft = String(text ?? "").trim();
    if (!draft) return false;
    return Boolean(
      lastTranslatedPair &&
        Date.now() - lastTranslatedPair.ts < 120000 &&
        draft === lastTranslatedPair.translated
    );
  }

  function setAutoTranslateBusy(on) {
    if (!els?.trBtn) return;
    els.trBtn.classList.toggle("working", Boolean(on));
    if (on) els.trBtn.setAttribute("aria-busy", "true");
    else els.trBtn.removeAttribute("aria-busy");
  }

  function triggerSiteSend(box) {
    const prevBypass = bypassAutoTranslateSend;
    bypassAutoTranslateSend = true;
    try {
      const sendBtn = document.getElementById("send");
      const form = box?.closest?.("form") || document.getElementById("say");
      if (sendBtn && sendBtn.isConnected !== false) {
        sendBtn.click();
        return;
      }
      if (form && typeof form.requestSubmit === "function") {
        form.requestSubmit();
        return;
      }
      box.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          code: "Enter",
          keyCode: 13,
          which: 13,
          bubbles: true,
          cancelable: true
        })
      );
    } finally {
      bypassAutoTranslateSend = prevBypass;
    }
  }

  function autoTranslateAndSend(box, triggerSource) {
    if (!alive || !box) return;
    if (autoSendInFlight || draftTranslating) return;
    const chatIdAtStart = hudState.chatId;
    const pairIdAtStart = ctx.activePairId;
    if (!chatIdAtStart || hudState.ended) return;
    const original = box.value;

    autoSendInFlight = true;
    draftTranslating = true;
    autoTranslateFailure = null;
    if (els?.trBtn) els.trBtn.classList.remove("failed");
    setAutoTranslateBusy(true);
    if (els?.trDraftBtn) {
      els.trDraftBtn.disabled = true;
      els.trDraftBtn.textContent = "Translating…";
    }
    setTranslateStatus("Translating…");

    requestTranslation(
      original,
      peerLanguage(),
      myLanguageCode(),
      getRecentContext(10),
      getActiveDraftReplyQuote()
    )
      .then((res) => {
        if (!alive) return;
        const aborted =
          hudState.chatId !== chatIdAtStart ||
          hudState.ended ||
          ctx.activePairId !== pairIdAtStart ||
          (ctx.activeChatId && ctx.activeChatId !== chatIdAtStart);
        if (aborted) {
          setTranslateStatus("");
          return;
        }
        const currentBox = document.getElementById("text") || box;
        if (!currentBox || currentBox.value !== original) {
          setTranslateStatus("Draft changed — not auto-translated");
          return;
        }
        if (!res?.ok || !res.translated) {
          autoTranslateFailure = { chatId: chatIdAtStart, original };
          if (els?.trBtn) els.trBtn.classList.add("failed");
          setTranslateStatus("Auto-translate failed — press Enter again to send original");
          return;
        }
        const translated = String(res.translated);
        rememberOutgoingOriginal(translated, original);
        currentBox.value = translated;
        currentBox.dispatchEvent(new Event("input", { bubbles: true }));
        currentBox.focus();
        try {
          currentBox.setSelectionRange(currentBox.value.length, currentBox.value.length);
        } catch {}
        setTranslateStatus("Translated ✓ — sending…");
        triggerSiteSend(currentBox, triggerSource);
        if (!currentBox.value.trim()) firstOutgoingSent = true;
        setTranslateStatus("Sent translated ✓");
      })
      .catch(() => {
        if (!alive) return;
        autoTranslateFailure = { chatId: chatIdAtStart, original };
        if (els?.trBtn) els.trBtn.classList.add("failed");
        setTranslateStatus("Auto-translate failed — press Enter again to send original");
      })
      .finally(() => {
        autoSendInFlight = false;
        draftTranslating = false;
        setAutoTranslateBusy(false);
        if (els?.trDraftBtn) {
          els.trDraftBtn.disabled = !hudState.chatId;
          els.trDraftBtn.textContent = `Translate my draft (${TR_SHORTCUT_LABEL})`;
        }
      });
  }

  function handleOutgoingIntent(e, box, source) {
    if (!alive || bypassAutoTranslateSend || !box) return false;
    if (!hudState.chatId || hudState.ended) return false;
    const original = String(box.value ?? "");
    if (!original.trim()) return false;

    if (autoSendInFlight) {
      e.preventDefault();
      if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
      return true;
    }

    const mode = outgoingMode();
    if (mode === "off") return false;

    if (draftTranslating) {
      e.preventDefault();
      if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
      return true;
    }

    if (
      autoTranslateFailure &&
      autoTranslateFailure.chatId === hudState.chatId &&
      autoTranslateFailure.original === original
    ) {
      autoTranslateFailure = null;
      if (els?.trBtn) els.trBtn.classList.remove("failed");
      setTranslateStatus("");
      return false;
    }

    const should = shouldAutoTranslateOutgoingLocal({
      mode,
      hasSentFirst: firstOutgoingSent,
      configured: Boolean(translatorSettings().configured),
      myLanguage: myLanguageCode(),
      peerLanguage: peerLanguage(),
      text: original,
      alreadyTranslated: draftAlreadyTranslated(original)
    });
    if (!should) return false;

    e.preventDefault();
    if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
    autoTranslateAndSend(box, source);
    return true;
  }

  function onOutgoingKeydown(e) {
    if (!alive || !e) return;
    const box = e.target;
    if (!box || box.id !== "text") return;
    if (e.key !== "Enter" || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.isComposing || e.keyCode === 229) return;
    handleOutgoingIntent(e, box, "keydown");
  }

  function onOutgoingBeforeInput(e) {
    if (!alive || !e) return;
    if (e.inputType !== "insertLineBreak" && e.inputType !== "insertParagraph") return;
    const box = e.target;
    if (!box || box.id !== "text") return;
    handleOutgoingIntent(e, box, "beforeinput");
  }

  function onOutgoingSendClick(e) {
    if (!alive || !e || bypassAutoTranslateSend) return;
    const target = e.target;
    if (!target || typeof target.closest !== "function") return;
    const box = document.getElementById("text");
    if (!box) return;
    let isSend = Boolean(target.closest("#send"));
    if (!isSend) {
      const form = box.closest?.("form") || document.getElementById("say");
      if (form) {
        const btn = target.closest("button");
        if (btn && btn.type === "submit" && form.contains(btn)) isSend = true;
      }
    }
    if (!isSend) return;
    handleOutgoingIntent(e, box, "click");
  }

  function languageList() {
    const list = Array.isArray(hudState.languages) ? hudState.languages : null;
    if (list && list.length) {
      const clean = list
        .filter((l) => l && typeof l.code === "string")
        .map((l) => ({ code: l.code, name: l.name || l.code }));
      if (clean.length) return clean;
    }
    return FALLBACK_LANGUAGES;
  }

  function setTranslateStatus(text) {
    if (!els?.trStatus) return;
    els.trStatus.textContent = text || "";
  }

  // One-time stylesheet for the inline translation line inside #log bubbles.
  function ensureInlineStyle() {
    if (document.getElementById("ts-tr-inline-style")) return;
    const style = document.createElement("style");
    style.id = "ts-tr-inline-style";
    style.textContent = [
      ".ts-tr-line { font-size: 12.5px; line-height: 1.35; opacity: 0.78;",
      "margin-top: 3px; padding: 2px 6px; border-left: 2px solid #e5262b;",
      "color: inherit; max-width: 100%; overflow-wrap: anywhere;",
      "white-space: pre-wrap; }"
    ].join(" ");
    (document.head || document.documentElement).appendChild(style);
  }

  /** { sender: "me" | "them", text } for the last N messages before excludeNode, used as pronoun/topic context. */
  function getRecentContext(limit = 10, excludeNode = null) {
    const log = document.getElementById("log");
    if (!log) return [];
    const max = Math.max(1, Number(limit) || 10);
    const allNodes = Array.from(log.querySelectorAll(":scope > .msg[data-id]"));
    const filtered = excludeNode ? allNodes.filter((n) => n !== excludeNode) : allNodes;
    const nodes = filtered.slice(-max);
    const out = [];
    for (const node of nodes) {
      const parsed = extractMsgFromDomNode(node);
      if (!parsed) continue;
      const text = String(parsed.x || "").trim();
      if (!text) continue;
      out.push({ sender: parsed.msgId < 0 ? "me" : "them", text });
    }
    return out;
  }

  function getActiveDraftReplyQuote() {
    const bar = document.getElementById("reply");
    if (!bar || bar.hidden) return "";
    const span = bar.querySelector("span");
    return String(span?.textContent || "").trim().slice(0, 240);
  }

  function getNodeReplyQuote(node) {
    const q = node?.querySelector?.(":scope > button.quote");
    return String(q?.textContent || "").trim().slice(0, 240);
  }

  // Chrome on-device Translator: cache the create() promise per language pair.
  function getOnDeviceTranslator(src, target) {
    const api = window.Translator;
    if (typeof api === "undefined" || typeof api.create !== "function") return null;
    const key = `${src}->${target}`;
    let cached = onDeviceTranslators.get(key);
    if (!cached) {
      try {
        cached = Promise.resolve(api.create({ sourceLanguage: src, targetLanguage: target }));
      } catch {
        return null;
      }
      cached.catch?.(() => onDeviceTranslators.delete(key));
      onDeviceTranslators.set(key, cached);
    }
    return cached;
  }

  async function requestTranslation(text, targetLang, sourceLang = "auto", context = [], replyToText = "") {
    const provider = translatorSettings().provider;
    if (provider === "chrome") {
      const target = targetLang || "en";
      const src = sourceLang && sourceLang !== "auto" ? sourceLang : peerLanguage();
      if (src === target) return { ok: true, translated: text, skipped: true };
      const pending = getOnDeviceTranslator(src, target);
      if (!pending) return { ok: false, error: "Chrome on-device Translator unavailable for this pair" };
      try {
        const translator = await pending;
        if (!translator || typeof translator.translate !== "function") {
          return { ok: false, error: "Chrome on-device Translator unavailable for this pair" };
        }
        const translated = await translator.translate(String(text ?? ""));
        return { ok: true, translated: String(translated ?? "") };
      } catch (err) {
        onDeviceTranslators.delete(`${src}->${target}`);
        return { ok: false, error: err?.message || String(err) };
      }
    }

    const res = await sendBg({
      type: "TRANSLATE_TEXT",
      text,
      targetLang,
      sourceLang,
      context: Array.isArray(context) ? context : [],
      replyToText: String(replyToText || "")
    });
    return res || { ok: false, error: "Extension connection lost — reload the page" };
  }

  function appendTranslatedLine(node, text) {
    if (!alive || !node) return;
    if (node.querySelector(":scope > .ts-tr-line")) return;
    ensureInlineStyle();
    const line = document.createElement("div");
    line.className = "ts-tr-line";
    line.setAttribute("dir", "auto");
    line.textContent = String(text || "");
    const bubble = bubbleElementOf(node);
    if (bubble && bubble.parentNode === node && bubble.nextSibling) {
      node.insertBefore(line, bubble.nextSibling);
    } else {
      node.appendChild(line);
    }
  }

  function translateIncomingNode(node) {
    if (!autoTranslate) return;
    if (!node || node.nodeType !== 1 || !node.classList?.contains("msg")) return;
    if (node.classList.contains("me") || node.classList.contains("gif")) return;
    if (translatedNodes.has(node)) return;

    const parsed = extractMsgFromDomNode(node);
    if (!parsed) return;
    const original = String(parsed.x || "").trim();
    if (!original) return;

    translatedNodes.add(node);
    requestTranslation(
      parsed.x,
      myLanguageCode(),
      peerLanguage() || "auto",
      getRecentContext(10, node),
      getNodeReplyQuote(node)
    )
      .then((res) => {
        if (!alive) return;
        if (res?.ok && !res.skipped && res.translated) {
          if (String(res.translated).trim().toLowerCase() !== original.toLowerCase()) {
            appendTranslatedLine(node, res.translated);
          }
        } else if (!res?.ok) {
          translatedNodes.delete(node);
          setTranslateStatus(res?.error || "Translation failed");
        }
      })
      .catch((err) => {
        translatedNodes.delete(node);
        setTranslateStatus(err?.message || "Translation failed");
      });
  }

  function translateDraft() {
    const box = document.getElementById("text");
    if (!box || !String(box.value || "").trim()) {
      setTranslateStatus("Type a message in the chat box first");
      return;
    }
    if (!translatorSettings().configured) {
      setTranslateStatus("Configure an API in Journal Settings first");
      return;
    }
    if (draftTranslating) return;

    const original = box.value;
    draftTranslating = true;
    if (els?.trDraftBtn) {
      els.trDraftBtn.disabled = true;
      els.trDraftBtn.textContent = "Translating…";
    }
    setTranslateStatus("Translating…");

    requestTranslation(
      original,
      peerLanguage(),
      myLanguageCode(),
      getRecentContext(10),
      getActiveDraftReplyQuote()
    )
      .then((res) => {
        if (!alive) return;
        if (res?.ok && res.translated) {
          lastOriginalDraft = original;
          rememberOutgoingOriginal(res.translated, original);
          box.value = res.translated;
          box.dispatchEvent(new Event("input", { bubbles: true }));
          box.focus();
          try {
            box.setSelectionRange(box.value.length, box.value.length);
          } catch {}
          if (els?.trUndoBtn) els.trUndoBtn.hidden = false;
          setTranslateStatus("Translated ✓ — press Enter to send");
        } else {
          setTranslateStatus(res?.error || "Translation failed");
        }
      })
      .catch((err) => setTranslateStatus(err?.message || "Translation failed"))
      .finally(() => {
        draftTranslating = false;
        if (els?.trDraftBtn) {
          els.trDraftBtn.disabled = !hudState.chatId;
          els.trDraftBtn.textContent = `Translate my draft (${TR_SHORTCUT_LABEL})`;
        }
      });
  }

  function undoDraft() {
    const box = document.getElementById("text");
    if (!box || lastOriginalDraft === null) return;
    box.value = lastOriginalDraft;
    lastOriginalDraft = null;
    lastTranslatedPair = null;
    box.dispatchEvent(new Event("input", { bubbles: true }));
    box.focus();
    try {
      box.setSelectionRange(box.value.length, box.value.length);
    } catch {}
    if (els?.trUndoBtn) els.trUndoBtn.hidden = true;
    setTranslateStatus("Reverted ✓");
  }

  function renderTranslatePopover() {
    if (!els) return;
    const tr = translatorSettings();
    const provider = tr.provider || "ollama_cloud";
    let badge = "Not configured";
    if (provider === "chrome") {
      badge = "Chrome AI";
    } else if (tr.configured) {
      badge = `${tr.providerLabel || provider}${tr.model ? ` · ${tr.model}` : ""}`;
    } else if (tr.providerLabel) {
      badge = `${tr.providerLabel} · not configured`;
    }
    els.trProviderBadge.textContent = badge;

    const list = languageList();
    const signature = list.map((l) => l.code).join(",");
    if (els.trLang.dataset.sig !== signature) {
      els.trLang.textContent = "";
      for (const lang of list) {
        const opt = document.createElement("option");
        opt.value = lang.code;
        opt.textContent = lang.name;
        els.trLang.appendChild(opt);
      }
      els.trLang.dataset.sig = signature;
    }
    const available = new Set(list.map((l) => l.code));
    if (!available.has(selectedPeerLang)) selectedPeerLang = "en";
    els.trLang.value = selectedPeerLang;

    els.trAuto.checked = autoTranslate;
    els.trOutgoingMode.value = outgoingMode();
    els.trDraftBtn.disabled = draftTranslating || !hudState.chatId;
  }

  // Option+T (macOS) / Alt+T (Win/Linux) in the chat composer translates the draft in place (never sends it).
  function onTranslateHotkey(e) {
    if (!alive || !e || !e.altKey) return;
    if (e.ctrlKey || e.metaKey) return;
    // On macOS, Option+T produces e.key === "†" while e.code is always "KeyT".
    if (e.code !== "KeyT" && String(e.key || "").toLowerCase() !== "t") return;
    if (!hudState.chatId) return;
    if (document.activeElement?.id !== "text") return;
    e.preventDefault();
    translateDraft();
  }

  function renderTagChips() {
    if (!els) return;
    const allTags = Array.from(new Set([...SUGGESTED_TAGS, ...(hudState.tags || [])]));
    els.chips.innerHTML = "";
    for (const tag of allTags) {
      const btn = document.createElement("button");
      btn.type = "button";
      const on = (hudState.tags || []).includes(tag);
      btn.className = `chip${on ? " on" : ""}`;
      btn.textContent = `#${tag}`;
      btn.addEventListener("click", () => {
        const next = on
          ? hudState.tags.filter((t) => t !== tag)
          : [...(hudState.tags || []), tag];
        hudState.tags = next;
        renderTagChips();
        persistMetaPatch({ tags: next });
      });
      els.chips.appendChild(btn);
    }
  }

  function formatLiveZone(tz, fallbackTime, fallbackDaytime) {
    if (!tz) return { time: fallbackTime || "", isDaytime: Boolean(fallbackDaytime) };
    try {
      const now = new Date();
      const time = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        hour: "numeric",
        minute: "2-digit",
        hour12: true
      }).format(now);
      const hour = Number(
        new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hour12: false }).format(now)
      ) % 24;
      return { time, isDaytime: Number.isFinite(hour) ? hour >= 6 && hour < 19 : Boolean(fallbackDaytime) };
    } catch {
      return { time: fallbackTime || "", isDaytime: Boolean(fallbackDaytime) };
    }
  }

  function renderGlancePopover() {
    if (!els) return;
    const glance = hudState.glance;
    const zones = Array.isArray(glance?.zones) ? glance.zones : [];
    els.glanceTitle.textContent = `${flagEmoji(hudState.country)} ${safeCountryName(hudState.country)}`;
    els.glanceSub.textContent = zones.length > 1
      ? `${zones.length} timezones`
      : glance?.badgeText || "Local time";

    els.glanceTzList.innerHTML = "";
    for (const z of zones) {
      const live = formatLiveZone(z.tz, z.time, z.isDaytime);
      const row = document.createElement("div");
      row.className = `tz-row${z.isPrimary ? " primary" : ""}`;

      const left = document.createElement("span");
      left.className = "tz-left";
      const icon = document.createElement("span");
      icon.className = "tz-icon";
      icon.textContent = live.isDaytime ? "☀️" : "🌙";
      const label = document.createElement("span");
      label.className = "tz-label";
      label.textContent = z.label || z.tz;
      left.append(icon, label);

      const time = document.createElement("span");
      time.className = "tz-time";
      time.textContent = live.time;

      row.append(left, time);
      els.glanceTzList.appendChild(row);
    }

    els.glanceFoot.textContent = zones.length > 1
      ? `Site shares country only · ${glance?.badgeText || "live local times"}`
      : `Capital: ${glance?.capital || safeCountryName(hudState.country)} · live local time`;
  }

  function isWideHeader() {
    try {
      return !window.matchMedia("(max-width: 1120px)").matches;
    } catch {
      return true;
    }
  }

  function renderHud(syncInputs = false) {
    if (!els) return;
    const enabled = hudState.settings?.enabled !== false;
    const showHud = hudState.settings?.showHud !== false;
    els.wrap.hidden = !showHud;

    const hasChat = Boolean(hudState.chatId);
    els.starBtn.disabled = !hasChat;
    els.noteBtn.disabled = !hasChat;
    els.openersBtn.disabled = !hasChat;
    els.trBtn.disabled = !hasChat;
    els.starBtn.classList.toggle("starred", Boolean(hudState.starred));
    els.noteBtn.classList.toggle("active", popoverOpen || Boolean(hudState.notes?.trim()));
    els.openersBtn.classList.toggle("active", openersOpen);

    els.dot.className = "dot";
    els.pill.classList.toggle("warn", Boolean(hudState.disconnected));
    els.glanceBadge.hidden = true;
    els.glanceBadge.textContent = "";
    els.glanceBadge.className = "glance-badge";
    els.status.title = "Two Strangers Country Journal";
    const canShowGlance = Boolean(hasChat && !hudState.disconnected && hudState.glance?.zones?.length);
    els.status.classList.toggle("clickable", canShowGlance || Boolean(hudState.disconnected));
    els.status.classList.toggle("active", glanceOpen && canShowGlance);

    if (hudState.disconnected) {
      els.dot.classList.add("paused");
      els.statusText.textContent = "Reloaded — click to sync";
    } else if (!enabled) {
      els.dot.classList.add("paused");
      els.statusText.textContent = "Logging paused";
    } else if (hasChat) {
      if (!hudState.ended) els.dot.classList.add("live");
      const flag = flagEmoji(hudState.country);
      const count = hudState.msgCount || 0;
      const glance = hudState.glance;
      let label = hudState.ended
        ? `${flag} Saved · ${count}`
        : `${flag} ${count} msg${count === 1 ? "" : "s"}`;
      if (glance) {
        // Wide header has room for local time; narrow keeps the compact count only.
        // Clicking the status pill opens all local times on any viewport.
        let pillTime = glance.timeStr;
        const primaryZone = Array.isArray(glance.zones)
          ? glance.zones.find((z) => z.isPrimary) || glance.zones[0]
          : null;
        if (primaryZone?.tz) {
          const live = formatLiveZone(primaryZone.tz, primaryZone.time, primaryZone.isDaytime);
          if (live.time) pillTime = glance.isMultiTz ? `~${live.time}` : live.time;
        }
        if (isWideHeader() && pillTime) label += ` · ${pillTime}`;
        els.status.title = glance.tooltip || "";
        if (glance.badgeText) {
          els.glanceBadge.textContent = glance.badgeText;
          els.glanceBadge.className = `glance-badge ${glance.isNew ? "new" : "met"}`;
          els.glanceBadge.hidden = false;
        }
      }
      els.statusText.textContent = label;
    } else {
      els.statusText.textContent = "Journal ready";
    }

    if (!hasChat) {
      popoverOpen = false;
      openersOpen = false;
      glanceOpen = false;
      translateOpen = false;
      autoTranslate = false;
    }
    if (glanceOpen && canShowGlance) renderGlancePopover();
    els.pop.hidden = !popoverOpen;
    els.openersPop.hidden = !openersOpen;
    els.glancePop.hidden = !(glanceOpen && canShowGlance);
    els.trBtn.classList.toggle("active", translateOpen || autoTranslate || outgoingMode() !== "off");
    els.trPop.hidden = !(translateOpen && hasChat);
    if (translateOpen && hasChat) renderTranslatePopover();

    if (hasChat) {
      els.popCountry.textContent = `${flagEmoji(hudState.country)} ${safeCountryName(hudState.country)}`;
      els.popSaved.textContent = hudState.saved ? "Saved ✓" : "Will save on msg";
      if (syncInputs) {
        els.titleInput.value = hudState.title || "";
        els.notesInput.value = hudState.notes || "";
      }
      renderTagChips();
    }
  }

  function init() {
    mountHud();
    mountLogObserver();
    // Ask already-running MAIN-world ws-hook for live session context (if re-injected after reload)
    try {
      window.postMessage({ __tsJournalRequestCtx: true }, window.location.origin);
    } catch {}
    // Recover any buffered events captured while extension was reloading
    drainRecoveryBuffer();
    sendBg({ type: "GET_HUD_STATE", chatId: ctx.activeChatId }).then((res) => {
      if (res?.hud) applyHudState(res.hud);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
