// Runs in MAIN world at document_start (CSP-safe via manifest.json).
// Passively mirrors twostrangers.xyz WebSocket JSON frames to the ISOLATED content script.

(() => {
  if (window.__tsJournalHookInstalled) return;
  window.__tsJournalHookInstalled = true;

  const NativeWebSocket = window.WebSocket;
  if (!NativeWebSocket) return;

  const IN_TYPES = new Set(["hi", "pair", "m", "r", "q", "g", "left", "away", "wait", "banned", "quick"]);
  const OUT_TYPES = new Set(["m", "r", "next", "stop", "report", "bye", "end", "near"]);

  const PAGE_SESSION = `pg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  let nextWsId = 1;
  const latestCtx = {
    sessionKey: "",
    pageSession: PAGE_SESSION,
    myCountry: "XX",
    activePairId: null,
    activeCountry: "XX",
    nearMode: false,
    quickQueue: false
  };

  function trackCtx(dir, payload) {
    if (dir === "in" && payload.t === "hi") {
      if (payload.k) latestCtx.sessionKey = payload.k;
      if (payload.me) latestCtx.myCountry = payload.me;
      if (payload.s === "chat" && payload.i) {
        latestCtx.activePairId = payload.i;
        if (payload.c) latestCtx.activeCountry = payload.c;
      }
    } else if (dir === "in" && payload.t === "pair" && payload.i) {
      latestCtx.activePairId = payload.i;
      latestCtx.activeCountry = payload.c || "XX";
    } else if (dir === "in" && payload.t === "quick") {
      latestCtx.quickQueue = true;
    } else if (dir === "out" && payload.t === "next") {
      latestCtx.activePairId = null;
      if (typeof payload.near === "boolean") latestCtx.nearMode = payload.near;
    } else if (dir === "out" && payload.t === "near") {
      if (typeof payload.on === "boolean") latestCtx.nearMode = payload.on;
    } else if (dir === "out" && payload.t === "report") {
      latestCtx.activePairId = null;
    }
  }

  // Allow freshly re-injected bridge.js (after an extension reload) to sync live WS session context
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data && event.data.__tsJournalRequestCtx === true) {
      try {
        window.postMessage(
          { __tsJournalCtxSync: true, latestCtx: { ...latestCtx } },
          window.location.origin
        );
      } catch {}
    }
  });

  function isTargetSocket(url) {
    try {
      const parsed = new URL(String(url), window.location.href);
      return parsed.pathname === "/ws" || parsed.pathname.startsWith("/ws?");
    } catch {
      return false;
    }
  }

  function emit(dir, wsId, payload) {
    trackCtx(dir, payload);
    try {
      window.postMessage(
        {
          __tsJournal: true,
          dir,
          wsId,
          ts: Date.now(),
          sessionKey: latestCtx.sessionKey || PAGE_SESSION,
          payload
        },
        window.location.origin
      );
    } catch {
      // Never disrupt page execution
    }
  }

  function safeParse(data) {
    if (typeof data !== "string" || data.length === 0 || data[0] !== "{") return null;
    try {
      const obj = JSON.parse(data);
      return obj && typeof obj === "object" && typeof obj.t === "string" ? obj : null;
    } catch {
      return null;
    }
  }

  function HookedWebSocket(url, protocols) {
    const ws =
      protocols !== undefined
        ? new NativeWebSocket(url, protocols)
        : new NativeWebSocket(url);

    if (isTargetSocket(url)) {
      const wsId = nextWsId++;

      try {
        ws.addEventListener("message", (event) => {
          const payload = safeParse(event.data);
          if (payload && IN_TYPES.has(payload.t)) {
            emit("in", wsId, payload);
          }
        });

        const origSend = ws.send.bind(ws);
        ws.send = function send(data) {
          try {
            const payload = safeParse(data);
            if (payload && OUT_TYPES.has(payload.t)) {
              emit("out", wsId, payload);
            }
          } catch {
            // Ignore hook errors
          }
          return origSend(data);
        };
      } catch {
        // Fallback to unmodified WebSocket behavior
      }
    }

    return ws;
  }

  HookedWebSocket.prototype = NativeWebSocket.prototype;
  Object.setPrototypeOf(HookedWebSocket, NativeWebSocket);

  for (const prop of ["CONNECTING", "OPEN", "CLOSING", "CLOSED"]) {
    try {
      Object.defineProperty(HookedWebSocket, prop, {
        value: NativeWebSocket[prop],
        enumerable: true
      });
    } catch {
      // Ignore if non-configurable
    }
  }

  window.WebSocket = HookedWebSocket;
})();
