import test from "node:test";
import assert from "node:assert/strict";

import {
  chatToMarkdown,
  chatToHtml,
  chatToText,
  chatToSingleJson,
  chatsToJson,
  escapeHtml,
  formatDateTime
} from "../src/shared/exporter.js";

const T0 = new Date(2026, 11, 7, 14, 32, 0).getTime();
const MIN = 60 * 1000;

const msg = (msgId, sender, text, ts, extra = {}) => ({
  kind: "msg",
  msgId,
  sender,
  text,
  ts,
  ...extra
});

function makeChat(over = {}) {
  return {
    id: "chat_abc123",
    pairId: "pair_1",
    country: "MY",
    startedAt: T0,
    endedAt: T0 + 12 * MIN,
    totalMsgCount: 7,
    myMsgCount: 4,
    theirMsgCount: 3,
    title: "Street food in Penang",
    notes: "Penang laksa <b>is</b> the thing & worth the queue",
    tags: ["food", "culture"],
    starred: false,
    endReason: "left",
    events: [
      msg(1, "me", "Hi! Where are you from?", T0),
      msg(2, "them", "Penang, Malaysia. You?", T0 + 30 * 1000, { reactions: { them: "❤️" } }),
      msg(3, "me", "Kerala, India", T0 + 60 * 1000),
      msg(4, "me", "Nice to meet you", T0 + 70 * 1000),
      msg(5, "me", "What food should I try?", T0 + 80 * 1000),
      msg(6, "them", "Char kway teow, no question", T0 + 2 * MIN, {
        replyTo: 5,
        highlighted: true,
        reactions: { me: "😍", them: "🔥" }
      }),
      { kind: "question", text: "What is your comfort food?", ts: T0 + 3 * MIN },
      { kind: "game", gameType: "wyr", gameLabel: "Would You Rather", summary: "Tea or coffee", ts: T0 + 4 * MIN },
      msg(9, "them", "Gotta go, bye!", T0 + 10 * MIN)
    ],
    ...over
  };
}

/* ------------------------------------------------------------------ */
/* escapeHtml                                                          */
/* ------------------------------------------------------------------ */

test("escapeHtml escapes every HTML-significant character", () => {
  assert.equal(escapeHtml(`<a href="x">&'`), "&lt;a href=&quot;x&quot;&gt;&amp;&#39;");
  assert.equal(escapeHtml(null), "");
  assert.equal(escapeHtml(undefined), "");
  assert.equal(escapeHtml(42), "42");
});

/* ------------------------------------------------------------------ */
/* chatToHtml — shareable keepsake                                     */
/* ------------------------------------------------------------------ */

test("chatToHtml returns one complete, offline, self-contained page", () => {
  const html = chatToHtml(makeChat());
  assert.ok(html.startsWith("<!DOCTYPE html>"), "starts with a doctype");
  assert.ok(html.includes("<html"), "has <html>");
  assert.ok(html.trimEnd().endsWith("</html>"), "closes </html>");
  assert.ok(html.includes('<meta charset="utf-8"'));
  assert.ok(html.includes('name="viewport"'), "responsive viewport");
  assert.ok(html.includes("<style>"), "inline styles");
  // Zero network: no scripts, no remote fonts/CDNs, no absolute URLs.
  assert.ok(!html.includes("<script"), "no <script> tags");
  assert.ok(!/https?:\/\//i.test(html), "no external URLs");
  assert.ok(!/cdn|googleapis|unpkg|jsdelivr/i.test(html), "no CDN references");
  assert.ok(html.includes("system-ui"), "system font stack");
});

test("chatToHtml escapes user text — zero XSS", () => {
  const chat = makeChat({
    title: `Tom & Jerry's "Guide"`,
    notes: `<script>alert("note")</script>`,
    tags: [`<img src=x onerror=alert(1)>`],
    events: [
      msg(1, "me", `<script>alert("xss")</script> & "quoted" & 'single'`, T0),
      msg(2, "them", `<b>bold</b>`, T0 + 1000, { replyTo: 1 })
    ],
    totalMsgCount: 2,
    myMsgCount: 1,
    theirMsgCount: 1
  });
  const html = chatToHtml(chat, { myName: `<i>Me</i>`, theirName: `<u>Them</u>`, includeNotes: true });

  assert.ok(!html.includes("<script"), "no live script tag");
  assert.ok(html.includes("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;"));
  assert.ok(html.includes("&amp; &quot;quoted&quot; &amp; &#39;single&#39;"));
  assert.ok(html.includes("Tom &amp; Jerry&#39;s"));
  assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
  assert.ok(html.includes("&lt;i&gt;Me&lt;/i&gt;"), "custom name escaped");
  assert.ok(html.includes("&lt;u&gt;Them&lt;/u&gt;"), "custom name escaped");
  assert.ok(html.includes("&lt;b&gt;bold&lt;/b&gt;"), "reply quote escaped");
});

test("chatToHtml uses title, names, flag, date and message counts in the header", () => {
  const html = chatToHtml(makeChat(), { myName: "Muq", theirName: "Aisha" });
  assert.ok(html.includes("<h1>Street food in Penang</h1>"));
  assert.ok(html.includes("🇲🇾"), "country flag");
  assert.ok(html.includes(formatDateTime(T0)), "start date/time");
  assert.ok(html.includes(`<b>Muq</b> (4)`), "my name + count");
  assert.ok(html.includes(`<b>Aisha</b> (3)`), "their name + count");
  assert.ok(html.includes("7 messages"), "total message count");
  assert.ok(html.includes("12m"), "duration");
});

test("chatToHtml falls back to 'Chat with Stranger (Country)' when untitled", () => {
  const html = chatToHtml(makeChat({ title: "" }));
  assert.ok(html.includes("<h1>Chat with Stranger (Malaysia)</h1>"));
  const custom = chatToHtml(makeChat({ title: "   " }), { theirName: "Aisha" });
  assert.ok(custom.includes("<h1>Chat with Aisha</h1>"));
});

test("chatToHtml never leaks the raw chat id or YAML frontmatter", () => {
  const html = chatToHtml(makeChat());
  assert.ok(!html.includes("chat_abc123"), "no chat id");
  assert.ok(!html.includes("pair_1"), "no pair id");
  assert.ok(!html.includes("source: twostrangers.xyz"), "no frontmatter");
  assert.ok(!html.includes("---"), "no frontmatter fences");
});

test("chatToHtml keeps private notes and tags out by default, includes them only with includeNotes", () => {
  const chat = makeChat();
  const priv = chatToHtml(chat);
  assert.ok(!priv.includes("Penang laksa"), "notes hidden by default");
  assert.ok(!priv.includes("#food"), "tags hidden by default");
  assert.ok(!priv.includes("Notes &amp; Takeaways"));
  assert.ok(!priv.includes("Notes & Takeaways"));

  const shared = chatToHtml(chat, { includeNotes: true });
  assert.ok(shared.includes("Penang laksa &lt;b&gt;is&lt;/b&gt;"));
  assert.ok(shared.includes("Notes &amp; Takeaways"));
  assert.ok(shared.includes('<span class="chip">#food</span>'));
  assert.ok(shared.includes('<span class="chip">#culture</span>'));
});

test("chatToHtml renders highlights, replies, reactions, questions and games", () => {
  const html = chatToHtml(makeChat(), { myName: "Muq", theirName: "Aisha" });

  // Highlights callout with attribution
  assert.ok(html.includes("Highlighted Quotes"));
  assert.ok(html.includes("<blockquote>Char kway teow, no question</blockquote>"));
  assert.ok(html.includes("— Aisha"));
  assert.ok(html.includes('class="star-mark"'), "★ mark on the highlighted bubble");
  assert.ok(html.includes("★"));

  // Reply quote resolved through the message lookup
  assert.ok(html.includes('class="quote"'));
  assert.ok(html.includes("↩ What food should I try?"));

  // Reaction pills
  assert.ok(html.includes('class="pill">😍</span>'));
  assert.ok(html.includes('class="pill">🔥</span>'));
  assert.ok(html.includes('class="pill">❤️</span>'));

  // Icebreaker + game cards
  assert.ok(html.includes("❓ Icebreaker Question"));
  assert.ok(html.includes("What is your comfort food?"));
  assert.ok(html.includes("🎲 Would You Rather"));
  assert.ok(html.includes("Tea or coffee"));

  // dir="auto" on every bubble body
  assert.ok(html.includes('class="body" dir="auto"'));
});

test("chatToHtml groups consecutive messages from the same sender", () => {
  const html = chatToHtml(makeChat());
  assert.ok(html.includes('class="msg msg-me grp-start"'), "burst start");
  assert.ok(html.includes('class="msg msg-me grp-mid"'), "burst middle");
  assert.ok(html.includes('class="msg msg-me grp-end"'), "burst end");
  // A lone message after a >2 min gap gets no burst class.
  assert.ok(html.includes('class="msg msg-them grp-solo"'));
});

test("chatToHtml shows one timestamp per burst", () => {
  const html = chatToHtml(makeChat());
  const stamps = html.match(/<div class="stamp-row"><span>/g) || [];
  // Five bursts — [1], [2], [3,4,5], [6], [9] — so five closing timestamps.
  assert.equal(stamps.length, 5);
  // The middle of a three-message burst carries no timestamp of its own.
  const mid = html.split('class="msg msg-me grp-mid"')[1].split('class="msg')[0];
  assert.ok(!mid.includes("stamp-row"), "no stamp inside a burst");
});

test("chatToHtml includes light/dark and print styles", () => {
  const html = chatToHtml(makeChat());
  assert.ok(html.includes("@media (prefers-color-scheme: dark)"));
  assert.ok(html.includes("@media print"));
  assert.ok(html.includes("#e5262b"), "thread accent colour");
  assert.ok(html.includes("max-width:680px"), "responsive card");
});

test("chatToHtml can hide the highlights block", () => {
  const html = chatToHtml(makeChat(), { includeHighlights: false });
  assert.ok(!html.includes("Highlighted Quotes"));
  assert.ok(html.includes('class="star-mark"'), "the message keeps its mark");
});

test("chatToHtml closes with the end reason when the chat ended", () => {
  const html = chatToHtml(makeChat());
  assert.ok(html.includes('class="end"'));
  assert.ok(html.includes("Chat ended ("));
  const live = chatToHtml(makeChat({ endedAt: null }));
  assert.ok(!live.includes('class="end"'));
});

test("chatToHtml handles an empty chat", () => {
  const html = chatToHtml(makeChat({ events: [], totalMsgCount: 0, myMsgCount: 0, theirMsgCount: 0 }));
  assert.ok(html.startsWith("<!DOCTYPE html>"));
  assert.ok(html.includes("No messages in this conversation."));
});

/* ------------------------------------------------------------------ */
/* chatToText — paste-ready plain text                                 */
/* ------------------------------------------------------------------ */

test("chatToText is clean text: no markdown bold, no YAML frontmatter", () => {
  const text = chatToText(makeChat());
  assert.ok(!text.includes("**"), "no bold markers");
  assert.ok(!text.includes("source: twostrangers.xyz"));
  assert.ok(!text.includes("chat_id"));
  assert.ok(!/^---$/m.test(text), "no frontmatter fence");
  assert.ok(!text.includes("<"), "no HTML");
  assert.ok(text.includes("Street food in Penang (Malaysia)"));
  assert.ok(text.includes("🇲🇾"));
  assert.ok(text.includes(formatDateTime(T0)));
});

test("chatToText uses custom names and counts", () => {
  const text = chatToText(makeChat(), { myName: "Muq", theirName: "Aisha" });
  assert.ok(text.includes("Muq: Hi! Where are you from?"));
  assert.ok(text.includes("Aisha: Penang, Malaysia. You?"));
  assert.ok(text.includes("Muq: 4"));
  assert.ok(text.includes("Aisha: 3"));
});

test("chatToText hides notes by default and includes them on request", () => {
  const chat = makeChat();
  const plain = chatToText(chat);
  assert.ok(!plain.includes("Notes:"));
  assert.ok(!plain.includes("Penang laksa"));

  const withNotes = chatToText(chat, { includeNotes: true });
  assert.ok(withNotes.includes("Notes:"));
  assert.ok(withNotes.includes("Penang laksa <b>is</b> the thing & worth the queue"));
});

test("chatToText honours includeTimestamps", () => {
  const stamped = chatToText(makeChat());
  assert.ok(/\[\d\d:\d\d\] You: Hi! Where are you from\?/.test(stamped));

  const bare = chatToText(makeChat(), { includeTimestamps: false });
  assert.ok(!/\[\d\d:\d\d\]/.test(bare), "no timestamps at all");
  assert.ok(bare.includes("You: Hi! Where are you from?"));
});

test("chatToText formats replies, reactions, highlights, questions, games", () => {
  const text = chatToText(makeChat());
  assert.ok(text.includes("  ↪ What food should I try?"), "indented reply quote");
  assert.ok(text.includes("[😍, 🔥]"), "reactions suffix");
  assert.ok(text.includes("[❤️]"));
  assert.ok(text.includes("Char kway teow, no question [😍, 🔥] ⭐"), "highlight mark after reactions");
  assert.ok(text.includes("❓ Question: What is your comfort food?"));
  assert.ok(text.includes("🎲 Would You Rather: Tea or coffee"));
  assert.ok(text.includes("Chat ended ("));
});

test("chatToText handles an empty transcript", () => {
  const text = chatToText(makeChat({ events: [], totalMsgCount: 0 }));
  assert.ok(text.includes("(No messages recorded)"));
});

/* ------------------------------------------------------------------ */
/* chatToSingleJson — re-importable single-chat backup                 */
/* ------------------------------------------------------------------ */

test("chatToSingleJson matches the chatsToJson backup schema exactly", () => {
  const chat = makeChat();
  const parsed = JSON.parse(chatToSingleJson(chat));
  const reference = JSON.parse(chatsToJson([chat]));

  assert.deepEqual(Object.keys(parsed), Object.keys(reference), "same top-level keys, same order");
  assert.equal(parsed.schemaVersion, 2);
  assert.equal(parsed.app, "twostrangers-country-journal");
  assert.equal(typeof parsed.exportedAt, "string");
  assert.ok(!Number.isNaN(Date.parse(parsed.exportedAt)));
  assert.equal(parsed.chats.length, 1);
  assert.equal(parsed.chats[0].id, chat.id);
  assert.deepEqual(parsed.chats[0].events, chat.events);
  assert.equal(parsed.chatCount, 1);
  assert.equal(parsed.pairingCount, 0);
  assert.deepEqual(parsed.pairings, []);
  assert.deepEqual(parsed.countryNotes, {});
  assert.ok(JSON.stringify(parsed.chats[0]).includes("chat_abc123"));
});

test("chatToSingleJson carries an optional country note", () => {
  const chat = makeChat();
  const note = { country: "MY", notes: "Laksa, nasi lemak", updatedAt: T0 };
  const parsed = JSON.parse(chatToSingleJson(chat, note));
  assert.deepEqual(parsed.countryNotes, { MY: note });
  assert.equal(parsed.countryNotes.MY.notes, "Laksa, nasi lemak");
});

test("chatToSingleJson output satisfies importBackup's requirements", () => {
  for (const chat of [makeChat(), makeChat({ events: [] })]) {
    const data = JSON.parse(chatToSingleJson(chat));
    assert.ok(Array.isArray(data.chats));
    for (const c of data.chats) {
      assert.equal(typeof c.id, "string");
      assert.ok(Array.isArray(c.events));
    }
    assert.ok(data.countryNotes && typeof data.countryNotes === "object");
    assert.ok(Array.isArray(data.pairings));
  }
});

/* ------------------------------------------------------------------ */
/* chatToMarkdown — backwards compatibility + share options            */
/* ------------------------------------------------------------------ */

test("chatToMarkdown 1-arg and 2-arg output is unchanged", () => {
  const chat = makeChat();

  const one = chatToMarkdown(chat);
  assert.ok(one.startsWith("---\n"), "frontmatter by default");
  assert.ok(one.includes('chat_id: "chat_abc123"'));
  assert.ok(one.includes('tags: ["food", "culture"]'));
  assert.ok(one.includes("## Notes & Takeaways"));
  assert.ok(one.includes("- **Tags:** #food #culture"));
  assert.ok(one.includes("**You**: Hi! Where are you from?"));
  assert.ok(one.includes("**Stranger (Malaysia)**: Penang, Malaysia. You?"));

  const two = chatToMarkdown(chat, false);
  assert.ok(!two.includes("source: twostrangers.xyz"), "no frontmatter");
  assert.ok(two.startsWith(`# 🇲🇾 Street food in Penang (Malaysia)`));

  // Same call, same string: no hidden state.
  assert.equal(chatToMarkdown(chat), one);
  assert.equal(chatToMarkdown(chat, false), two);

  const emptyOpts = chatToMarkdown(chat, true, {});
  assert.equal(emptyOpts, one, "an empty opts object is a no-op");
});

test("chatToMarkdown drops notes and personal tags when includeNotes is false", () => {
  const md = chatToMarkdown(makeChat(), true, { includeNotes: false });
  assert.ok(!md.includes("## Notes & Takeaways"));
  assert.ok(!md.includes("Penang laksa"));
  assert.ok(!md.includes("tags:"), "no tags key in frontmatter");
  assert.ok(!md.includes("- **Tags:**"));
  assert.ok(md.includes("## Transcript"), "transcript still there");
  assert.ok(md.includes("## ✨ Highlighted Quotes"));
});

test("chatToMarkdown uses custom names in transcript and highlights", () => {
  const md = chatToMarkdown(makeChat(), true, {
    myName: "Muq",
    theirName: "Aisha",
    includeNotes: true
  });
  assert.ok(md.includes("**Muq**: Hi! Where are you from?"));
  assert.ok(md.includes("**Aisha**: Penang, Malaysia. You?"));
  assert.ok(!md.includes("**Stranger (Malaysia)**:"));
  assert.ok(md.includes('> "Char kway teow, no question" — Aisha'));
  assert.ok(md.includes("## Notes & Takeaways"), "notes still shared when asked");
});

test("chatToMarkdown keeps the full stranger label when only myName is given", () => {
  const md = chatToMarkdown(makeChat(), false, { myName: "Muq" });
  assert.ok(md.includes("**Muq**:"));
  assert.ok(md.includes("**Stranger (Malaysia)**:"));
});
