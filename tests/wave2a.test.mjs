import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { toggleMessageHighlight } from "../src/background/protocol.js";
import { chatToPairing, DEFAULT_SETTINGS, DEFAULT_OPENERS } from "../src/shared/db.js";
import { chatToMarkdown, chatsToJson } from "../src/shared/exporter.js";
import { DEFAULT_TRANSLATOR_SETTINGS } from "../src/shared/translator.js";

const MANIFEST_PATH = fileURLToPath(new URL("../manifest.json", import.meta.url));

const T0 = Date.UTC(2026, 0, 5, 12, 0, 0);

function makeChat(overrides = {}) {
  return {
    id: "pg-abc:42",
    sessionKey: "pg-abc",
    pairId: 42,
    country: "JP",
    myCountry: "IN",
    startedAt: T0,
    endedAt: T0 + 600000,
    endReason: "you_left",
    myMsgCount: 2,
    theirMsgCount: 1,
    totalMsgCount: 3,
    events: [
      { kind: "msg", msgId: 1, sender: "them", text: "hello from kyoto", ts: T0 + 5000 },
      { kind: "msg", msgId: -1, sender: "me", text: "  hey!   what's up  ", ts: T0 + 8000 },
      { kind: "msg", msgId: 2, sender: "them", text: "ramen rec: ippudo", ts: T0 + 12000 },
      { kind: "question", text: "What is your comfort food?", by: "system", ts: T0 + 12000 }
    ],
    ...overrides
  };
}

// ---------------------------------------------------------------- settings

test("DEFAULT_SETTINGS.openers ships the three seeded icebreakers", () => {
  const openers = DEFAULT_SETTINGS.openers;
  assert.ok(Array.isArray(openers), "openers must be an array");
  assert.equal(openers.length, 3);
  assert.equal(openers[0], "Hi!\n\nwhat's the craziest thing you've done?");
  assert.equal(openers[1], "Hey! What's a local dish everyone in your country loves?");
  assert.equal(
    openers[2],
    "What's something about daily life where you live that surprises outsiders?"
  );
  for (const opener of openers) assert.ok(opener.trim().length > 0);
});

test("DEFAULT_SETTINGS.openers is a private copy of DEFAULT_OPENERS", () => {
  assert.deepEqual(DEFAULT_SETTINGS.openers, DEFAULT_OPENERS);
  assert.notEqual(DEFAULT_SETTINGS.openers, DEFAULT_OPENERS, "must not share the array");
});

test("DEFAULT_SETTINGS defaults lastBackupAt to null", () => {
  assert.equal(DEFAULT_SETTINGS.lastBackupAt, null);
  assert.ok(Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, "lastBackupAt"));
});

test("DEFAULT_SETTINGS keeps the existing v1 keys untouched", () => {
  assert.equal(DEFAULT_SETTINGS.enabled, true);
  assert.equal(DEFAULT_SETTINGS.saveMode, "any");
  assert.equal(DEFAULT_SETTINGS.showHud, true);
});

// ---------------------------------------------------- translator settings (Wave 2A)

test("DEFAULT_SETTINGS.translator ships clean Ollama Cloud defaults", () => {
  const tr = DEFAULT_SETTINGS.translator;
  assert.ok(tr && typeof tr === "object", "translator must be an object");
  assert.equal(tr.provider, "ollama_cloud");
  assert.equal(tr.baseUrl, "https://ollama.com/v1");
  assert.equal(tr.apiKey, "");
  assert.equal(tr.myLanguage, "en");
  assert.equal(tr.autoTranslateOutgoing, "off");
});

test("DEFAULT_SETTINGS.translator is a private copy of DEFAULT_TRANSLATOR_SETTINGS", () => {
  assert.deepEqual(DEFAULT_SETTINGS.translator, DEFAULT_TRANSLATOR_SETTINGS);
  assert.notEqual(
    DEFAULT_SETTINGS.translator,
    DEFAULT_TRANSLATOR_SETTINGS,
    "must not share the object"
  );
});

// ------------------------------------------------------------------- backups

test("chatsToJson backup never carries settings or translator API keys", () => {
  const json = chatsToJson([makeChat()], {}, []);
  const parsed = JSON.parse(json);

  assert.deepEqual(Object.keys(parsed).sort(), [
    "app",
    "chatCount",
    "chats",
    "countryNotes",
    "exportedAt",
    "pairingCount",
    "pairings",
    "schemaVersion"
  ]);
  assert.equal("settings" in parsed, false, "settings must never be exported");
  assert.equal("translator" in parsed, false, "translator config must never be exported");
  assert.equal(/apiKey|"api_key"|sk-|Bearer/i.test(json), false, "no API key material");
});

// ------------------------------------------------------------------ manifest

test("manifest.json is valid JSON and requests optional host permissions", () => {
  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.optional_host_permissions, [
    "https://*/*",
    "http://localhost/*",
    "http://127.0.0.1/*"
  ]);
  assert.deepEqual(manifest.host_permissions, ["https://twostrangers.xyz/*"]);
  assert.ok(
    manifest.permissions.includes("storage"),
    "storage permission stays (settings live in IndexedDB)"
  );
});

test("service worker exposes autoTranslateOutgoing to content scripts without the API key", () => {
  const source = readFileSync(
    fileURLToPath(new URL("../src/background/service-worker.js", import.meta.url)),
    "utf8"
  );
  const fnStart = source.indexOf("function sanitizeSettingsForContent(");
  assert.ok(fnStart >= 0, "sanitizeSettingsForContent must exist");
  const fnEnd = source.indexOf("\nfunction ", fnStart + 10);
  const body = source.slice(fnStart, fnEnd > fnStart ? fnEnd : undefined);
  const retStart = body.indexOf("translator: {");
  assert.ok(retStart >= 0, "sanitized translator object must exist");
  const retBody = body.slice(retStart, body.indexOf("}", retStart) + 1);
  assert.ok(retBody.includes("autoTranslateOutgoing: cfg.autoTranslateOutgoing"));
  assert.equal(/\bapiKey\b/.test(retBody), false, "sanitized translator must never include apiKey");
  assert.ok(
    source.includes('case "SET_TRANSLATOR_OUTGOING_MODE"'),
    "dedicated outgoing-mode handler must exist"
  );
});

// ------------------------------------------------- toggleMessageHighlight

test("toggleMessageHighlight highlights a message and bumps updatedAt", () => {
  const chat = makeChat({ updatedAt: T0 });
  const res = toggleMessageHighlight(chat, 2);

  assert.equal(res.found, true);
  assert.equal(res.highlighted, true);
  assert.notEqual(res.chat, chat, "returns a shallow clone");
  assert.notEqual(res.chat.events, chat.events, "events array is replaced, not mutated");
  assert.equal(res.chat.events.length, chat.events.length);

  const starred = res.chat.events.find((e) => e.msgId === 2);
  assert.equal(starred.highlighted, true);
  assert.ok(res.chat.updatedAt > T0);
  assert.equal(res.chat.id, chat.id);
  assert.equal(res.chat.country, "JP");
});

test("toggleMessageHighlight never mutates the input chat or its events", () => {
  const chat = makeChat();
  const before = JSON.stringify(chat);
  const res = toggleMessageHighlight(chat, 2);

  assert.equal(JSON.stringify(chat), before, "input chat must be untouched");
  assert.equal(chat.events[2].highlighted, undefined);
  assert.equal(res.chat.events[2].highlighted, true);
  assert.notEqual(res.chat.events, chat.events, "events array is replaced");
  // untouched events keep identity (shallow clone of each entry, not a deep rewrite)
  assert.equal(res.chat.events[0], chat.events[0]);
});

test("toggleMessageHighlight removes the flag when toggled back off", () => {
  const highlighted = makeChat();
  highlighted.events[2] = { ...highlighted.events[2], highlighted: true };

  const res = toggleMessageHighlight(highlighted, 2);
  assert.equal(res.found, true);
  assert.equal(res.highlighted, false);
  assert.equal("highlighted" in res.chat.events[2], false, "key is deleted, not set to false");
  assert.equal(res.chat.events[2].text, "ramen rec: ippudo");
});

test("toggleMessageHighlight works for my own (negative) message ids", () => {
  const res = toggleMessageHighlight(makeChat(), -1);
  assert.equal(res.found, true);
  assert.equal(res.highlighted, true);
  assert.equal(res.chat.events[1].highlighted, true);
});

test("toggleMessageHighlight reports not-found without touching the chat", () => {
  const chat = makeChat();
  const res = toggleMessageHighlight(chat, 999);
  assert.equal(res.found, false);
  assert.equal(res.highlighted, false);
  assert.equal(res.chat, chat, "returns the original chat when nothing matched");
});

test("toggleMessageHighlight ignores non-message events", () => {
  const chat = makeChat();
  const res = toggleMessageHighlight(chat, "abc");
  assert.equal(res.found, false);

  const noEvents = { id: "x", events: [] };
  assert.deepEqual(toggleMessageHighlight(noEvents, 1), {
    chat: noEvents,
    highlighted: false,
    found: false
  });
});

// ------------------------------------------------------ chatToPairing (firstMyMsg)

test("chatToPairing records the first message I sent", () => {
  const pairing = chatToPairing(makeChat());
  assert.equal(pairing.firstMyMsg, "hey!   what's up");
  assert.equal(pairing.firstMsgBy, "them");
  assert.equal(pairing.firstMsgAt, T0 + 5000);
});

test("chatToPairing truncates firstMyMsg to 140 characters", () => {
  const long = "a".repeat(300);
  const pairing = chatToPairing(
    makeChat({ events: [{ kind: "msg", msgId: -5, sender: "me", text: long, ts: T0 }] })
  );
  assert.equal(pairing.firstMyMsg.length, 140);
});

test("chatToPairing falls back to a stored firstMyMsg, else null", () => {
  const stored = chatToPairing({ id: "a", country: "FR", events: [], firstMyMsg: "bonjour" });
  assert.equal(stored.firstMyMsg, "bonjour");

  const none = chatToPairing({
    id: "b",
    country: "FR",
    events: [{ kind: "msg", msgId: 3, sender: "them", text: "hi", ts: T0 }]
  });
  assert.equal(none.firstMyMsg, null);
});

test("chatToPairing keeps its existing shape", () => {
  const pairing = chatToPairing(makeChat());
  for (const key of [
    "id",
    "country",
    "myCountry",
    "startedAt",
    "firstMsgAt",
    "firstMsgBy",
    "firstMyMsg",
    "endedAt",
    "durationSec",
    "endReason",
    "myMsgCount",
    "theirMsgCount",
    "totalMsgCount",
    "bothSpoke",
    "nearMode",
    "quickQueue",
    "hourOfDay",
    "dayOfWeek",
    "updatedAt"
  ]) {
    assert.ok(key in pairing, `pairing is missing ${key}`);
  }
  assert.equal(pairing.bothSpoke, true);
  assert.equal(pairing.durationSec, 600);
});

// ------------------------------------------------ chatToMarkdown (highlights)

test("chatToMarkdown lists highlighted quotes before the transcript", () => {
  const chat = makeChat();
  chat.events[2] = { ...chat.events[2], highlighted: true };
  const md = chatToMarkdown(chat);

  assert.ok(md.includes("## ✨ Highlighted Quotes"), "highlighted section present");
  assert.ok(
    md.includes('> "ramen rec: ippudo" — Stranger'),
    "quoted line uses speaker label"
  );

  const quoteAt = md.indexOf("## ✨ Highlighted Quotes");
  const transcriptAt = md.indexOf("## Transcript");
  assert.ok(quoteAt > -1 && transcriptAt > quoteAt, "quotes come right before Transcript");
  assert.ok(quoteAt < transcriptAt);
});

test("chatToMarkdown marks highlighted messages with a star in the transcript", () => {
  const chat = makeChat();
  chat.events[2] = { ...chat.events[2], highlighted: true };
  const md = chatToMarkdown(chat);

  const transcript = md.slice(md.indexOf("## Transcript"));
  const line = transcript
    .split("\n")
    .find((l) => l.includes("ramen rec: ippudo") && l.includes("Stranger"));
  assert.ok(line, "transcript line found");
  assert.ok(line.endsWith(" ⭐"), `expected a trailing star, got: ${JSON.stringify(line)}`);

  // Non-highlighted lines stay clean
  const plain = transcript.split("\n").find((l) => l.includes("hello from kyoto"));
  assert.ok(plain && !plain.includes("⭐"));
});

test("chatToMarkdown labels my own highlighted quotes as You", () => {
  const chat = makeChat();
  chat.events[1] = { ...chat.events[1], highlighted: true };
  const md = chatToMarkdown(chat);
  assert.ok(md.includes('> "hey! what\'s up" — You'), md);
});

test("chatToMarkdown omits the highlight section when nothing is starred", () => {
  const md = chatToMarkdown(makeChat());
  assert.equal(md.includes("## ✨ Highlighted Quotes"), false);
  assert.equal(md.includes("⭐"), false);
});

test("chatToMarkdown collapses newlines inside a highlighted quote", () => {
  const chat = makeChat({
    events: [{ kind: "msg", msgId: 7, sender: "them", text: "line one\n\nline two", ts: T0 }]
  });
  chat.events[0] = { ...chat.events[0], highlighted: true };
  const md = chatToMarkdown(chat);
  assert.ok(md.includes('> "line one line two" — Stranger'), md);
});

test("chatToMarkdown without frontmatter still carries highlights (bundle export)", () => {
  const chat = makeChat();
  chat.events[2] = { ...chat.events[2], highlighted: true };
  const md = chatToMarkdown(chat, false);
  assert.equal(md.startsWith("---"), false);
  assert.ok(md.includes("## ✨ Highlighted Quotes"));
});
