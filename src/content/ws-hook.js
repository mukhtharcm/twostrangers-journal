// Runs in MAIN world at document_start (CSP-safe via manifest.json).
// Passively mirrors twostrangers.xyz WebSocket JSON frames to the ISOLATED content script,
// including messages encrypted in-browser once twostrangers.xyz activates mid-chat E2EE
// (ECDH P-256 + HKDF-SHA256 + AES-256-GCM) without ever touching or storing keys.

(() => {
  const NativeWebSocket = window.WebSocket;
  if (!NativeWebSocket) return;

  const HOOK_VERSION = 2;
  const existingHook = window.__tsJournalHook;
  if (existingHook && existingHook.version >= HOOK_VERSION) return;

  const IN_TYPES = new Set(["hi", "pair", "m", "r", "q", "g", "left", "away", "wait", "banned", "quick"]);
  const OUT_TYPES = new Set(["m", "r", "next", "stop", "report", "bye", "end", "near"]);

  const PAGE_SESSION =
    existingHook?.latestCtx?.pageSession ||
    `pg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const MAX_CRYPTO_CACHE = 400;
  const PENDING_TTL_MS = 4000;
  const textDecoder = new TextDecoder();

  let nextWsId = existingHook?.nextWsId || 1;
  const latestCtx = existingHook?.latestCtx || {
    sessionKey: "",
    pageSession: PAGE_SESSION,
    myCountry: "XX",
    activePairId: null,
    activeCountry: "XX",
    nearMode: false,
    quickQueue: false
  };

  // Bounded map of base64(iv||ciphertext) -> { text, ts } for E2EE messages mirrored
  // from SubtleCrypto.prototype.encrypt / decrypt. Never holds any key material.
  const decryptedByCipher = new Map();
  // Ciphertexts received on WS whose decrypt() promise is still in flight (~1ms).
  const pendingByCipher = new Map();

  function toBytes(src) {
    if (!src) return null;
    if (src instanceof Uint8Array) return new Uint8Array(src.buffer, src.byteOffset, src.byteLength).slice();
    if (ArrayBuffer.isView(src)) return new Uint8Array(src.buffer, src.byteOffset, src.byteLength).slice();
    if (
      src instanceof ArrayBuffer ||
      Object.prototype.toString.call(src) === "[object ArrayBuffer]"
    ) {
      return new Uint8Array(src).slice();
    }
    return null;
  }

  function concatBytes(a, b) {
    const out = new Uint8Array(a.length + b.length);
    out.set(a, 0);
    out.set(b, a.length);
    return out;
  }

  function toBase64(bytes) {
    let bin = "";
    const chunk = 0x2000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function isTwostrangersAad(aadBytes) {
    if (!aadBytes || aadBytes.length < 5 || aadBytes.length > 512) return false;
    try {
      const str = textDecoder.decode(aadBytes);
      // twostrangers.xyz binds AAD as `${pairId} ${msgNum} ${senderPubKey}`
      return /^.+\s+\d+\s+\S{8,}$/.test(str);
    } catch {
      return false;
    }
  }

  function rememberPlaintext(cipherB64, text) {
    if (!cipherB64 || typeof text !== "string") return;
    decryptedByCipher.set(cipherB64, { text, ts: Date.now() });
    if (decryptedByCipher.size > MAX_CRYPTO_CACHE) {
      const oldestKey = decryptedByCipher.keys().next().value;
      if (oldestKey !== undefined) decryptedByCipher.delete(oldestKey);
    }

    const waiting = pendingByCipher.get(cipherB64);
    if (waiting && waiting.length) {
      pendingByCipher.delete(cipherB64);
      for (const item of waiting) {
        clearTimeout(item.timer);
        const { e: _cipher, ...rest } = item.payload;
        emit(item.dir, item.wsId, { ...rest, x: text, e2e: true }, item.ts, item.sessionKey);
      }
    }
  }

  function installSubtleMirror() {
    if (window.__tsJournalCryptoHookVersion >= HOOK_VERSION) return;
    const proto =
      (typeof window.SubtleCrypto === "function" && window.SubtleCrypto.prototype) ||
      (window.crypto && window.crypto.subtle && Object.getPrototypeOf(window.crypto.subtle));
    if (!proto || typeof proto.encrypt !== "function" || typeof proto.decrypt !== "function") return;

    const origEncrypt = proto.encrypt;
    const origDecrypt = proto.decrypt;

    try {
      proto.encrypt = function hookedEncrypt(algorithm, key, data) {
        let ivBytes = null;
        let plaintext = null;
        try {
          if (
            algorithm &&
            typeof algorithm === "object" &&
            String(algorithm.name || "").toUpperCase() === "AES-GCM"
          ) {
            const aadBytes = toBytes(algorithm.additionalData);
            if (isTwostrangersAad(aadBytes)) {
              ivBytes = toBytes(algorithm.iv);
              const plainBytes = toBytes(data);
              if (ivBytes && plainBytes) {
                plaintext = textDecoder.decode(plainBytes);
              }
            }
          }
        } catch {
          ivBytes = null;
          plaintext = null;
        }

        const promise = origEncrypt.apply(this, arguments);
        if (ivBytes && plaintext !== null && promise && typeof promise.then === "function") {
          promise.then(
            (cipherBuf) => {
              try {
                const ctBytes = toBytes(cipherBuf);
                if (!ctBytes) return;
                const cipherB64 = toBase64(concatBytes(ivBytes, ctBytes));
                rememberPlaintext(cipherB64, plaintext);
              } catch {}
            },
            () => {}
          );
        }
        return promise;
      };

      proto.decrypt = function hookedDecrypt(algorithm, key, data) {
        let cipherB64 = null;
        try {
          if (
            algorithm &&
            typeof algorithm === "object" &&
            String(algorithm.name || "").toUpperCase() === "AES-GCM"
          ) {
            const aadBytes = toBytes(algorithm.additionalData);
            if (isTwostrangersAad(aadBytes)) {
              const ivBytes = toBytes(algorithm.iv);
              const ctBytes = toBytes(data);
              if (ivBytes && ctBytes) {
                cipherB64 = toBase64(concatBytes(ivBytes, ctBytes));
              }
            }
          }
        } catch {
          cipherB64 = null;
        }

        const promise = origDecrypt.apply(this, arguments);
        if (cipherB64 && promise && typeof promise.then === "function") {
          promise.then(
            (plainBuf) => {
              try {
                const plainBytes = toBytes(plainBuf);
                if (!plainBytes) return;
                const text = textDecoder.decode(plainBytes).slice(0, 1000);
                rememberPlaintext(cipherB64, text);
              } catch {}
            },
            () => {}
          );
        }
        return promise;
      };
      window.__tsJournalCryptoHookVersion = HOOK_VERSION;
    } catch {
      // Never disrupt page crypto if properties are non-writable
    }
  }

  installSubtleMirror();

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
  if (!window.__tsJournalCtxListenerInstalled && !window.__tsJournalHookInstalled) {
    window.__tsJournalCtxListenerInstalled = true;
    window.addEventListener("message", (event) => {
      if (event.source !== window) return;
      if (event.data && event.data.__tsJournalRequestCtx === true) {
        try {
          window.postMessage(
            { __tsJournalCtxSync: true, latestCtx: { ...(window.__tsJournalHook?.latestCtx || latestCtx) } },
            window.location.origin
          );
        } catch {}
      }
    });
  }

  function isTargetSocket(url) {
    try {
      const parsed = new URL(String(url), window.location.href);
      return parsed.pathname === "/ws" || parsed.pathname.startsWith("/ws?");
    } catch {
      return false;
    }
  }

  function emit(dir, wsId, payload, ts = Date.now(), sessionKey = null) {
    trackCtx(dir, payload);
    try {
      window.postMessage(
        {
          __tsJournal: true,
          dir,
          wsId,
          ts,
          sessionKey: sessionKey || latestCtx.sessionKey || PAGE_SESSION,
          payload
        },
        window.location.origin
      );
    } catch {
      // Never disrupt page execution
    }
  }

  function emitFrame(dir, wsId, payload) {
    // E2EE text frame: resolve plaintext from SubtleCrypto mirror before forwarding.
    if (payload.t === "m" && typeof payload.e === "string" && !payload.x) {
      const cipherB64 = payload.e;
      const ts = Date.now();
      const sessionKey = latestCtx.sessionKey || PAGE_SESSION;
      const hit = decryptedByCipher.get(cipherB64);
      if (hit) {
        const { e: _cipher, ...rest } = payload;
        emit(dir, wsId, { ...rest, x: hit.text, e2e: true }, ts, sessionKey);
        return;
      }

      const list = pendingByCipher.get(cipherB64) || [];
      const entry = { dir, wsId, ts, sessionKey, payload, timer: null };
      entry.timer = setTimeout(() => {
        const cur = pendingByCipher.get(cipherB64);
        if (!cur) return;
        const next = cur.filter((x) => x !== entry);
        if (next.length) pendingByCipher.set(cipherB64, next);
        else pendingByCipher.delete(cipherB64);
      }, PENDING_TTL_MS);
      list.push(entry);
      pendingByCipher.set(cipherB64, list);
      return;
    }

    emit(dir, wsId, payload);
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

  const hookState = {
    version: HOOK_VERSION,
    latestCtx,
    nextWsId,
    emitFrame
  };
  window.__tsJournalHook = hookState;

  if (window.__tsJournalHookInstalled) return;
  window.__tsJournalHookInstalled = true;

  function HookedWebSocket(url, protocols) {
    const ws =
      protocols !== undefined
        ? new NativeWebSocket(url, protocols)
        : new NativeWebSocket(url);

    if (isTargetSocket(url)) {
      const wsId = hookState.nextWsId++;

      try {
        ws.addEventListener("message", (event) => {
          const payload = safeParse(event.data);
          if (payload && IN_TYPES.has(payload.t)) {
            window.__tsJournalHook.emitFrame("in", wsId, payload);
          }
        });

        const origSend = ws.send.bind(ws);
        ws.send = function send(data) {
          try {
            const payload = safeParse(data);
            if (payload && OUT_TYPES.has(payload.t)) {
              window.__tsJournalHook.emitFrame("out", wsId, payload);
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
