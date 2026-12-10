import test from "node:test";
import assert from "node:assert/strict";

import {
  normalizeOpener,
  computeOpenerStats,
  computeRegionStats,
  computeNearVsGlobal,
  computeDayOfWeekStats,
  computeFirstMoverStats,
  extractHighlights
} from "../src/shared/analytics.js";

const msg = (sender, text, ts, extra = {}) => ({
  kind: "msg",
  msgId: extra.msgId ?? ts,
  sender,
  text,
  ts,
  ...extra
});

const pairing = (over = {}) => ({
  id: "p1",
  country: "IN",
  myCountry: "IN",
  startedAt: 1_700_000_000_000,
  firstMsgAt: null,
  firstMsgBy: null,
  endedAt: null,
  durationSec: null,
  endReason: null,
  myMsgCount: 0,
  theirMsgCount: 0,
  totalMsgCount: 0,
  bothSpoke: false,
  nearMode: false,
  quickQueue: false,
  dayOfWeek: 1,
  ...over
});

// ---------------------------------------------------------------- normalizeOpener

test("normalizeOpener collapses whitespace and newlines", () => {
  assert.deepEqual(normalizeOpener("Hi!\n\nwhat's the craziest thing?"), {
    key: "hi! what's the craziest thing?",
    label: "Hi! what's the craziest thing?"
  });
});

test("normalizeOpener trims and collapses runs of spaces and tabs", () => {
  assert.deepEqual(normalizeOpener("  \t Hello \t\t  world   "), {
    key: "hello world",
    label: "Hello world"
  });
});

test("normalizeOpener lowercases the key but keeps label case", () => {
  const out = normalizeOpener("WHERE Are You From?");
  assert.equal(out.key, "where are you from?");
  assert.equal(out.label, "WHERE Are You From?");
});

test("normalizeOpener returns null for empty, blank and non-string input", () => {
  assert.equal(normalizeOpener(""), null);
  assert.equal(normalizeOpener("   \n\t  "), null);
  assert.equal(normalizeOpener(null), null);
  assert.equal(normalizeOpener(undefined), null);
  assert.equal(normalizeOpener(42), null);
});

test("normalizeOpener truncates to 140 characters", () => {
  const out = normalizeOpener(`  ${"a".repeat(200)}  `);
  assert.equal(out.label.length, 140);
  assert.equal(out.key.length, 140);
  assert.equal(out.label, "a".repeat(140));
});

// ------------------------------------------------------------- computeOpenerStats

test("computeOpenerStats returns an empty array without data", () => {
  assert.deepEqual(computeOpenerStats(), []);
  assert.deepEqual(computeOpenerStats([], []), []);
});

test("computeOpenerStats groups openers by normalised key", () => {
  const chats = [
    {
      id: "c3",
      country: "IN",
      events: [
        { kind: "sys", ts: 1 },
        msg("me", "What's the best food there?", 2),
        msg("them", "biryani obviously", 3)
      ]
    },
    {
      id: "c4",
      country: "IN",
      events: [msg("me", "what's the BEST food there?\n", 5), msg("them", "parotta", 6)]
    },
    { id: "c5", country: "IN", events: [msg("them", "hi", 7)] }
  ];

  const pairings = [
    pairing({
      id: "c1",
      firstMyMsg: "Hey! Where in India are you from?",
      myMsgCount: 3,
      theirMsgCount: 4,
      totalMsgCount: 7,
      durationSec: 120
    }),
    pairing({
      id: "c2",
      firstMyMsg: "hey!  where in india are you from?\n",
      myMsgCount: 1,
      theirMsgCount: 0,
      totalMsgCount: 1,
      durationSec: 30
    }),
    pairing({ id: "c3", myMsgCount: 1, theirMsgCount: 1, totalMsgCount: 2, durationSec: 60 }),
    pairing({ id: "c4", myMsgCount: 1, theirMsgCount: 1, totalMsgCount: 2, durationSec: 90 }),
    pairing({ id: "c5", myMsgCount: 0, theirMsgCount: 1, totalMsgCount: 1 })
  ];

  const stats = computeOpenerStats(chats, pairings);
  assert.equal(stats.length, 2);

  const food = stats[0];
  assert.equal(food.key, "what's the best food there?");
  assert.equal(food.label, "What's the best food there?");
  assert.equal(food.count, 2);
  assert.equal(food.replied, 2);
  assert.equal(food.replyRate, 1);
  assert.equal(food.bothSpoke, 2);
  assert.equal(food.talkRate, 1);
  assert.equal(food.avgMsgs, 2);
  assert.equal(food.avgDurSec, 75);

  const hey = stats[1];
  assert.equal(hey.key, "hey! where in india are you from?");
  assert.equal(hey.count, 2);
  assert.equal(hey.replied, 1);
  assert.equal(hey.replyRate, 0.5);
  assert.equal(hey.bothSpoke, 1);
  assert.equal(hey.talkRate, 0.5);
  assert.equal(hey.avgMsgs, 4);
  assert.equal(hey.avgDurSec, 75);
});

test("computeOpenerStats sorts by count desc then replyRate desc", () => {
  const pairings = [
    pairing({ id: "a", firstMyMsg: "one", myMsgCount: 1, theirMsgCount: 0, totalMsgCount: 1 }),
    pairing({ id: "b", firstMyMsg: "one", myMsgCount: 1, theirMsgCount: 0, totalMsgCount: 1 }),
    pairing({ id: "c", firstMyMsg: "two", myMsgCount: 1, theirMsgCount: 1, totalMsgCount: 2 }),
    pairing({ id: "d", firstMyMsg: "two", myMsgCount: 1, theirMsgCount: 1, totalMsgCount: 2 })
  ];
  const stats = computeOpenerStats([], pairings);
  assert.deepEqual(stats.map((s) => s.key), ["two", "one"]);
  assert.deepEqual(stats.map((s) => s.count), [2, 2]);
  assert.deepEqual(stats.map((s) => s.replyRate), [1, 0]);
});

test("computeOpenerStats falls back to the first 'me' message and skips chats with no opener", () => {
  const chats = [
    { id: "x1", events: [msg("them", "hey", 1), msg("me", "yo, which city?", 2)] },
    { id: "x2", events: [msg("them", "hello", 1)] }
  ];
  const pairings = [
    pairing({ id: "x1", myMsgCount: 1, theirMsgCount: 1, totalMsgCount: 2 }),
    pairing({ id: "x2", myMsgCount: 0, theirMsgCount: 1, totalMsgCount: 1 }),
    pairing({ id: "x3", firstMyMsg: "   " })
  ];
  const stats = computeOpenerStats(chats, pairings);
  assert.equal(stats.length, 1);
  assert.equal(stats[0].key, "yo, which city?");
  assert.equal(stats[0].count, 1);
});

test("computeOpenerStats reports null avgDurSec when no durations are known", () => {
  const stats = computeOpenerStats([], [pairing({ id: "n1", firstMyMsg: "salam!", myMsgCount: 1, theirMsgCount: 1, totalMsgCount: 2 })]);
  assert.equal(stats[0].avgDurSec, null);
  assert.equal(stats[0].avgMsgs, 2);
});

// -------------------------------------------------------------- computeRegionStats

test("computeRegionStats rolls pairings up by region", () => {
  const pairings = [
    pairing({ id: "r1", country: "IN", myMsgCount: 2, theirMsgCount: 3, totalMsgCount: 5, durationSec: 100 }),
    pairing({ id: "r2", country: "PK", myMsgCount: 0, theirMsgCount: 0, totalMsgCount: 0, durationSec: 5 }),
    pairing({ id: "r3", country: "US", myMsgCount: 1, theirMsgCount: 2, totalMsgCount: 3, durationSec: 40 }),
    pairing({ id: "r4", country: "JP", myMsgCount: 1, theirMsgCount: 1, totalMsgCount: 2, durationSec: 10 })
  ];

  const stats = computeRegionStats(pairings);
  assert.deepEqual(stats.map((s) => s.region), ["South Asia", "East Asia", "North America"]);

  const sa = stats[0];
  assert.equal(sa.paired, 2);
  assert.equal(sa.talked, 1);
  assert.equal(sa.talkRate, 0.5);
  assert.equal(sa.zeroSkips, 1);
  assert.equal(sa.skipRate, 0.5);
  assert.equal(sa.avgMsgs, 2.5);
  assert.equal(sa.avgDurSec, 53); // (100 + 5) / 2 = 52.5 -> 53

  assert.deepEqual(stats[1], {
    region: "East Asia",
    paired: 1,
    talked: 1,
    talkRate: 1,
    zeroSkips: 0,
    skipRate: 0,
    avgMsgs: 2,
    avgDurSec: 10
  });
});

test("computeRegionStats handles unknown countries and empty input", () => {
  assert.deepEqual(computeRegionStats(), []);
  assert.deepEqual(computeRegionStats([]), []);

  const stats = computeRegionStats([pairing({ id: "z1", country: "ZZ", myMsgCount: 0, theirMsgCount: 0, totalMsgCount: 0 })]);
  assert.equal(stats.length, 1);
  assert.equal(stats[0].region, "Other");
  assert.equal(stats[0].skipRate, 1);
  assert.equal(stats[0].avgDurSec, null);
});

test("computeRegionStats ignores malformed entries instead of throwing", () => {
  const stats = computeRegionStats([null, undefined, pairing({ id: "ok", country: "IN", myMsgCount: 1, theirMsgCount: 1, totalMsgCount: 2 })]);
  assert.equal(stats.length, 1);
  assert.equal(stats[0].paired, 1);
});

// ------------------------------------------------------------ computeNearVsGlobal

test("computeNearVsGlobal splits near from global and counts the quick queue", () => {
  const pairings = [
    pairing({ id: "n1", nearMode: true, myMsgCount: 1, theirMsgCount: 1, totalMsgCount: 2 }),
    pairing({ id: "n2", nearMode: true, myMsgCount: 0, theirMsgCount: 0, totalMsgCount: 0 }),
    pairing({ id: "g1", nearMode: false, myMsgCount: 1, theirMsgCount: 0, totalMsgCount: 1 }),
    pairing({ id: "g2", myMsgCount: 1, theirMsgCount: 1, totalMsgCount: 2, quickQueue: true }),
    pairing({ id: "g3", myMsgCount: 2, theirMsgCount: 2, totalMsgCount: 4 })
  ];

  const out = computeNearVsGlobal(pairings);
  assert.deepEqual(out.near, { paired: 2, talked: 1, talkRate: 0.5, zeroSkips: 1, skipRate: 0.5, avgMsgs: 1 });
  assert.deepEqual(out.global, { paired: 3, talked: 2, talkRate: 0.6667, zeroSkips: 0, skipRate: 0, avgMsgs: 2.33 });
  assert.equal(out.quickQueueCount, 1);
});

test("computeNearVsGlobal returns zeroed buckets when empty", () => {
  const out = computeNearVsGlobal();
  assert.deepEqual(out, {
    near: { paired: 0, talked: 0, talkRate: 0, zeroSkips: 0, skipRate: 0, avgMsgs: 0 },
    global: { paired: 0, talked: 0, talkRate: 0, zeroSkips: 0, skipRate: 0, avgMsgs: 0 },
    quickQueueCount: 0
  });
});

// --------------------------------------------------------- computeDayOfWeekStats

test("computeDayOfWeekStats always returns seven labelled days", () => {
  const stats = computeDayOfWeekStats();
  assert.equal(stats.length, 7);
  assert.deepEqual(stats.map((s) => s.label), ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
  assert.deepEqual(stats.map((s) => s.dayIndex), [0, 1, 2, 3, 4, 5, 6]);
  assert.ok(stats.every((s) => s.paired === 0 && s.talked === 0 && s.skipped === 0 && s.talkRate === 0));
});

test("computeDayOfWeekStats buckets by day and counts skips", () => {
  const pairings = [
    pairing({ id: "d1", dayOfWeek: 1, myMsgCount: 1, theirMsgCount: 1, totalMsgCount: 2 }),
    pairing({ id: "d2", dayOfWeek: 1, myMsgCount: 0, theirMsgCount: 0, totalMsgCount: 0 }),
    pairing({ id: "d3", dayOfWeek: 6, myMsgCount: 2, theirMsgCount: 0, totalMsgCount: 2 })
  ];
  const stats = computeDayOfWeekStats(pairings);
  assert.deepEqual(stats[1], { dayIndex: 1, label: "Mon", paired: 2, talked: 1, skipped: 1, talkRate: 0.5 });
  assert.deepEqual(stats[6], { dayIndex: 6, label: "Sat", paired: 1, talked: 0, skipped: 0, talkRate: 0 });
  assert.equal(stats[0].paired, 0);
});

test("computeDayOfWeekStats derives the day from startedAt when dayOfWeek is missing", () => {
  const startedAt = new Date(2026, 11, 10, 12, 0, 0).getTime(); // Thursday
  const stats = computeDayOfWeekStats([{ id: "t1", startedAt, myMsgCount: 1, theirMsgCount: 1, totalMsgCount: 2 }]);
  assert.equal(stats[4].paired, 1);
  assert.equal(stats[4].talkRate, 1);
});

// --------------------------------------------------------- computeFirstMoverStats

test("computeFirstMoverStats splits by firstMsgBy and averages delay", () => {
  const base = 1_700_000_000_000;
  const pairings = [
    pairing({ id: "f1", firstMsgBy: "me", startedAt: base, firstMsgAt: base + 3000, myMsgCount: 1, theirMsgCount: 1, totalMsgCount: 2 }),
    pairing({ id: "f2", firstMsgBy: "me", startedAt: base, firstMsgAt: base + 9000, myMsgCount: 1, theirMsgCount: 0, totalMsgCount: 1 }),
    pairing({ id: "f3", firstMsgBy: "them", startedAt: base, firstMsgAt: base + 2000, myMsgCount: 2, theirMsgCount: 1, totalMsgCount: 3 }),
    pairing({ id: "f4", firstMsgBy: null, startedAt: base, myMsgCount: 0, theirMsgCount: 0, totalMsgCount: 0 })
  ];

  const out = computeFirstMoverStats(pairings);
  assert.deepEqual(out.youOpened, { count: 2, talked: 1, talkRate: 0.5, avgDelaySec: 6 });
  assert.deepEqual(out.themOpened, { count: 1, talked: 1, talkRate: 1, avgDelaySec: 2 });
  assert.deepEqual(out.nobodyOpened, { count: 1 });
});

test("computeFirstMoverStats handles empty input and missing timestamps", () => {
  assert.deepEqual(computeFirstMoverStats(), {
    youOpened: { count: 0, talked: 0, talkRate: 0, avgDelaySec: null },
    themOpened: { count: 0, talked: 0, talkRate: 0, avgDelaySec: null },
    nobodyOpened: { count: 0 }
  });

  const out = computeFirstMoverStats([pairing({ id: "f5", firstMsgBy: "me", startedAt: null, firstMsgAt: null })]);
  assert.equal(out.youOpened.count, 1);
  assert.equal(out.youOpened.avgDelaySec, null);
});

test("computeFirstMoverStats treats unknown firstMsgBy values as nobody", () => {
  const out = computeFirstMoverStats([pairing({ id: "f6", firstMsgBy: "system" })]);
  assert.equal(out.nobodyOpened.count, 1);
  assert.equal(out.youOpened.count, 0);
  assert.equal(out.themOpened.count, 0);
});

// --------------------------------------------------------------- extractHighlights

const highlightChat = (over = {}) => ({
  id: "h1",
  country: "IN",
  title: "Mumbai street food",
  tags: ["food"],
  events: [
    msg("them", "try the vada pav near Dadar", 1000, { highlighted: true }),
    msg("them", "not highlighted at all", 1100),
    msg("me", "saving that!", 1200, { highlighted: true })
  ],
  ...over
});

test("extractHighlights collects only highlighted messages", () => {
  const out = extractHighlights([highlightChat()]);
  assert.equal(out.length, 2);
  const [newest, older] = out;
  assert.deepEqual(newest, {
    chatId: "h1",
    msgId: 1200,
    country: "IN",
    countryName: "India",
    flag: "🇮🇳",
    chatTitle: "Mumbai street food",
    sender: "me",
    text: "saving that!",
    ts: 1200,
    tags: ["food"]
  });
  assert.equal(older.text, "try the vada pav near Dadar");
  assert.equal(older.sender, "them");
});

test("extractHighlights sorts all chats newest first", () => {
  const a = highlightChat({ id: "a", events: [msg("them", "old", 500, { highlighted: true })] });
  const b = highlightChat({ id: "b", events: [msg("them", "new", 9000, { highlighted: true })] });
  const out = extractHighlights([a, b]);
  assert.deepEqual(out.map((h) => h.text), ["new", "old"]);
});

test("extractHighlights filters by country code", () => {
  const ind = highlightChat({ id: "in", country: "IN" });
  const japan = highlightChat({ id: "jp", country: "JP", title: "Tokyo", events: [msg("them", "konbini run", 2000, { highlighted: true })] });

  const out = extractHighlights([ind, japan], { country: "jp" });
  assert.equal(out.length, 1);
  assert.equal(out[0].chatId, "jp");
  assert.equal(out[0].countryName, "Japan");

  assert.equal(extractHighlights([ind, japan], { country: "" }).length, 3);
  assert.equal(extractHighlights([ind, japan], { country: "ZZ" }).length, 0);
});

test("extractHighlights matches the query against text, title, country name and tags", () => {
  const chats = [
    highlightChat({ id: "t1" }),
    highlightChat({ id: "t2", country: "JP", title: "Tokyo nights", tags: ["nightlife"], events: [msg("them", "shibuya crossing", 3000, { highlighted: true })] })
  ];

  const byText = extractHighlights(chats, { query: "DADAR" });
  assert.equal(byText.length, 2);
  assert.ok(byText.every((h) => h.chatId === "t1"));

  const byTitle = extractHighlights(chats, { query: "tokyo" });
  assert.deepEqual(byTitle.map((h) => h.chatId), ["t2"]);

  const byTag = extractHighlights(chats, { query: "food" });
  assert.equal(byTag.length, 2);
  assert.ok(byTag.every((h) => h.chatId === "t1"));

  const byCountryName = extractHighlights(chats, { query: "india" });
  assert.equal(byCountryName.length, 2);
  assert.ok(byCountryName.every((h) => h.chatId === "t1"));

  assert.deepEqual(extractHighlights(chats, { query: "nothing here" }), []);
});

test("extractHighlights combines country and query filters", () => {
  const chats = [
    highlightChat({ id: "x1", country: "IN" }),
    highlightChat({ id: "x2", country: "JP", title: "Tokyo", events: [msg("them", "ramen at 2am", 4000, { highlighted: true })] })
  ];
  const out = extractHighlights(chats, { country: "JP", query: "ramen" });
  assert.equal(out.length, 1);
  assert.equal(out[0].chatId, "x2");
});

test("extractHighlights is empty for empty input and copies tags", () => {
  assert.deepEqual(extractHighlights(), []);
  assert.deepEqual(extractHighlights([]), []);
  assert.deepEqual(extractHighlights([{ id: "none", country: "IN", events: [] }]), []);

  const chat = highlightChat({ id: "tagcopy" });
  const out = extractHighlights([chat]);
  out[0].tags.push("mutated");
  assert.deepEqual(chat.tags, ["food"]);
});

test("extractHighlights tolerates chats without events, title, tags or country", () => {
  const out = extractHighlights([
    { id: "bare", events: undefined },
    { id: "nocc", events: [msg("me", "hello from nowhere", 10, { highlighted: true })] }
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].country, "XX");
  assert.equal(out[0].countryName, "Somewhere");
  assert.equal(out[0].flag, "🌐");
  assert.deepEqual(out[0].tags, []);
  assert.equal(out[0].chatTitle, "");
});
