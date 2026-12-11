import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { webcrypto } from "node:crypto";

import { createChatRecord, applyMessageEvent, normalizeGif } from "../src/background/protocol.js";

const HOOK_SRC = fs.readFileSync(
  path.resolve("src/content/ws-hook.js"),
  "utf8"
);

// Exact replica of twostrangers.xyz's ECDH P-256 + HKDF-SHA256 + AES-256-GCM helpers
const ECDH_ALGO = { name: "ECDH", namedCurve: "P-256" };
const enc = new TextEncoder();
const dec = new TextDecoder();
const toB64 = (buf) => Buffer.from(new Uint8Array(buf)).toString("base64");
const fromB64 = (str) => new Uint8Array(Buffer.from(str, "base64"));
const aadFor = (pairId, n, pub) => enc.encode(`${pairId} ${n} ${pub}`);

async function makeKeyPair(subtle) {
  const kp = await subtle.generateKey(ECDH_ALGO, true, ["deriveBits"]);
  const rawPub = await subtle.exportKey("raw", kp.publicKey);
  return { priv: kp.privateKey, pub: toB64(rawPub) };
}

async function deriveSharedAes(subtle, mine, theirPubB64) {
  const theirPub = await subtle.importKey("raw", fromB64(theirPubB64), ECDH_ALGO, false, []);
  const bits = await subtle.deriveBits({ name: "ECDH", public: theirPub }, mine.priv, 256);
  const hkdfKey = await subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  const salt = enc.encode([mine.pub, theirPubB64].sort().join("."));
  return subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt, info: enc.encode("two strangers messages") },
    hkdfKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

function createHookSandbox() {
  const posted = [];
  const sentFrames = [];
  const sockets = [];

  class FakeWebSocket {
    constructor(url) {
      this.url = url;
      this._listeners = new Map();
      sockets.push(this);
    }
    addEventListener(type, fn) {
      const list = this._listeners.get(type) || [];
      list.push(fn);
      this._listeners.set(type, list);
    }
    send(data) {
      sentFrames.push(data);
    }
    _receive(data) {
      for (const fn of this._listeners.get("message") || []) {
        fn({ data });
      }
    }
  }
  FakeWebSocket.CONNECTING = 0;
  FakeWebSocket.OPEN = 1;
  FakeWebSocket.CLOSING = 2;
  FakeWebSocket.CLOSED = 3;

  // Wrap Node's real SubtleCrypto on a fresh prototype so hooks don't mutate global Node crypto
  function FakeSubtleCrypto() {}
  FakeSubtleCrypto.prototype.generateKey = (...args) => webcrypto.subtle.generateKey(...args);
  FakeSubtleCrypto.prototype.exportKey = (...args) => webcrypto.subtle.exportKey(...args);
  FakeSubtleCrypto.prototype.importKey = (...args) => webcrypto.subtle.importKey(...args);
  FakeSubtleCrypto.prototype.deriveBits = (...args) => webcrypto.subtle.deriveBits(...args);
  FakeSubtleCrypto.prototype.deriveKey = (...args) => webcrypto.subtle.deriveKey(...args);
  FakeSubtleCrypto.prototype.encrypt = (...args) => webcrypto.subtle.encrypt(...args);
  FakeSubtleCrypto.prototype.decrypt = (...args) => webcrypto.subtle.decrypt(...args);

  const subtle = new FakeSubtleCrypto();
  const win = {
    WebSocket: FakeWebSocket,
    SubtleCrypto: FakeSubtleCrypto,
    crypto: {
      subtle,
      getRandomValues: (arr) => webcrypto.getRandomValues(arr)
    },
    location: { href: "https://twostrangers.xyz/", origin: "https://twostrangers.xyz" },
    addEventListener: () => {},
    postMessage: (msg) => posted.push(msg),
    URL,
    TextDecoder,
    TextEncoder,
    btoa: (s) => Buffer.from(s, "binary").toString("base64"),
    atob: (s) => Buffer.from(s, "base64").toString("binary"),
    setTimeout,
    clearTimeout,
    Uint8Array,
    ArrayBuffer
  };
  win.window = win;

  vm.runInNewContext(HOOK_SRC, win);
  return { win, posted, sentFrames, sockets, subtle };
}

test("ws-hook mirrors outgoing and incoming AES-GCM E2EE messages with plaintext", async () => {
  const { win, posted, sentFrames, sockets, subtle } = createHookSandbox();
  const ws = new win.WebSocket("wss://twostrangers.xyz/ws");

  // Session hi + pair
  ws._receive(JSON.stringify({ t: "hi", k: "sess-1", me: "IN" }));
  ws._receive(JSON.stringify({ t: "pair", i: "pair42", c: "JP" }));

  // Plaintext pre-open message still works
  ws.send(JSON.stringify({ t: "m", i: "pair42", n: 1, x: "Hey from Kerala!" }));
  assert.equal(posted.at(-1).payload.x, "Hey from Kerala!");
  assert.equal(posted.at(-1).payload.e2e, undefined);

  // Establish ECDH P-256 + HKDF + AES-256-GCM shared key (identical to twostrangers.xyz)
  const me = await makeKeyPair(subtle);
  const peer = await makeKeyPair(webcrypto.subtle);
  const myAes = await deriveSharedAes(subtle, me, peer.pub);
  const peerAes = await deriveSharedAes(webcrypto.subtle, peer, me.pub);

  // 1. Outgoing encrypted message (UTF-8 + emoji)
  const outText = "Let's swap Instagrams! 😊 നമസ്കാരം";
  const ivOut = webcrypto.getRandomValues(new Uint8Array(12));
  const ctOut = await subtle.encrypt(
    { name: "AES-GCM", iv: ivOut, additionalData: aadFor("pair42", 2, me.pub) },
    myAes,
    enc.encode(outText)
  );
  const outCombined = new Uint8Array(12 + ctOut.byteLength);
  outCombined.set(ivOut);
  outCombined.set(new Uint8Array(ctOut), 12);
  const outE = toB64(outCombined);

  ws.send(JSON.stringify({ t: "m", i: "pair42", n: 2, e: outE, r: 1 }));
  // Real WS frame sent over wire stays untouched ciphertext
  assert.equal(JSON.parse(sentFrames.at(-1)).e, outE);
  assert.equal(JSON.parse(sentFrames.at(-1)).x, undefined);

  // Mirrored journal event carries plaintext + e2e: true and strips ciphertext
  const outMirrored = posted.at(-1);
  assert.equal(outMirrored.dir, "out");
  assert.equal(outMirrored.payload.t, "m");
  assert.equal(outMirrored.payload.n, 2);
  assert.equal(outMirrored.payload.r, 1);
  assert.equal(outMirrored.payload.x, outText);
  assert.equal(outMirrored.payload.e2e, true);
  assert.equal(outMirrored.payload.e, undefined);

  // 2. Incoming encrypted message from stranger (WS arrives BEFORE subtle.decrypt runs)
  const inText = "Sure! It's @tokyo_ramen 🍜 مرحبا";
  const ivIn = webcrypto.getRandomValues(new Uint8Array(12));
  const ctIn = await webcrypto.subtle.encrypt(
    { name: "AES-GCM", iv: ivIn, additionalData: aadFor("pair42", 1, peer.pub) },
    peerAes,
    enc.encode(inText)
  );
  const inCombined = new Uint8Array(12 + ctIn.byteLength);
  inCombined.set(ivIn);
  inCombined.set(new Uint8Array(ctIn), 12);
  const inE = toB64(inCombined);

  const countBeforeIn = posted.length;
  ws._receive(JSON.stringify({ t: "m", i: "pair42", n: 1, e: inE, r: -2 }));
  // Held briefly until page calls crypto.subtle.decrypt
  assert.equal(posted.length, countBeforeIn);

  const rawIn = fromB64(inE);
  const decryptedBuf = await subtle.decrypt(
    { name: "AES-GCM", iv: rawIn.slice(0, 12), additionalData: aadFor("pair42", 1, peer.pub) },
    myAes,
    rawIn.slice(12)
  );
  assert.equal(dec.decode(decryptedBuf), inText);
  // Allow microtask flush
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(posted.length, countBeforeIn + 1);
  const inMirrored = posted.at(-1);
  assert.equal(inMirrored.dir, "in");
  assert.equal(inMirrored.sessionKey, "sess-1");
  assert.equal(inMirrored.payload.n, 1);
  assert.equal(inMirrored.payload.r, -2);
  assert.equal(inMirrored.payload.x, inText);
  assert.equal(inMirrored.payload.e2e, true);
  assert.equal(inMirrored.payload.e, undefined);
});

test("ws-hook ignores unrelated SubtleCrypto operations cleanly", async () => {
  const { subtle } = createHookSandbox();
  const key = await webcrypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt"
  ]);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode("unrelated"));
  const pt = await subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  assert.equal(dec.decode(pt), "unrelated");
});

test("protocol records e2e flag and Klipy GIF messages while rejecting untrusted GIF URLs", () => {
  let chat = createChatRecord({
    id: "sess:p1",
    sessionKey: "sess",
    pairId: "p1",
    country: "JP",
    myCountry: "IN",
    startedAt: 1000
  });

  // E2EE message
  let res = applyMessageEvent(chat, {
    dir: "in",
    ts: 2000,
    payload: { t: "m", i: "p1", n: 1, x: "Encrypted hello!", e2e: true }
  });
  assert.equal(res.changed, true);
  assert.equal(res.chat.e2e, true);
  assert.equal(res.chat.events[0].e2e, true);
  chat = res.chat;

  // Valid Klipy GIF with empty x
  res = applyMessageEvent(chat, {
    dir: "out",
    ts: 3000,
    payload: {
      t: "m",
      i: "p1",
      n: 1,
      x: "",
      f: { u: "https://static.klipy.com/ii/abc123/wave.gif", w: 320, h: 240 }
    }
  });
  assert.equal(res.changed, true);
  assert.equal(res.chat.events[1].text, "[GIF]");
  assert.deepEqual(res.chat.events[1].gif, {
    u: "https://static.klipy.com/ii/abc123/wave.gif",
    w: 320,
    h: 240
  });

  // Untrusted GIF URL is rejected
  assert.equal(normalizeGif({ u: "https://evil.example/x.gif", w: 100, h: 100 }), null);
  assert.equal(normalizeGif({ u: "javascript:alert(1)", w: 100, h: 100 }), null);
});

test("ws-hook upgrades cleanly when re-injected onto an already-hooked page", async () => {
  const { win, posted, subtle } = createHookSandbox();
  const ws = new win.WebSocket("wss://twostrangers.xyz/ws");
  ws._receive(JSON.stringify({ t: "hi", k: "sess-upgrade", me: "IN" }));
  ws._receive(JSON.stringify({ t: "pair", i: "pair99", c: "ID" }));

  // Simulate an older v1 hook state on the page, then re-inject v2 ws-hook.js
  win.__tsJournalHook.version = 1;
  win.__tsJournalCryptoHookVersion = 0;
  vm.runInNewContext(HOOK_SRC, win);
  assert.equal(win.__tsJournalHook.version, 2);

  // Existing WebSocket still delegates to the upgraded emitFrame & SubtleCrypto mirror
  const me = await makeKeyPair(subtle);
  const peer = await makeKeyPair(webcrypto.subtle);
  const myAes = await deriveSharedAes(subtle, me, peer.pub);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aadFor("pair99", 4, me.pub) },
    myAes,
    enc.encode("sorry")
  );
  const combined = new Uint8Array(12 + ct.byteLength);
  combined.set(iv);
  combined.set(new Uint8Array(ct), 12);
  ws.send(JSON.stringify({ t: "m", i: "pair99", n: 4, e: toB64(combined), r: 1 }));

  const last = posted.at(-1);
  assert.equal(last.payload.x, "sorry");
  assert.equal(last.payload.e2e, true);
  assert.equal(last.payload.r, 1);
  assert.equal(last.sessionKey, "sess-upgrade");
});
