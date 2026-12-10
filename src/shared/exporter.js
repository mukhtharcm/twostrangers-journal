// Export formatters: Obsidian/Notion-ready Markdown, JSON backup, CSV, Copy-for-AI prompt,
// plus the single-chat keepsake (self-contained HTML), plain text and single-chat JSON.

import { getCountryName, getFlagEmoji, getCountryRegion, formatEndReason } from "./countries.js";

function pad2(n) {
  return String(n).padStart(2, "0");
}

export function formatIsoDate(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function formatDateTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  return `${formatIsoDate(ts)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatDuration(startedAt, endedAt) {
  if (!startedAt) return "";
  const end = endedAt || startedAt;
  const sec = Math.max(0, Math.round((end - startedAt) / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  if (min < 60) return rem ? `${min}m ${rem}s` : `${min}m`;
  const hr = Math.floor(min / 60);
  return `${hr}h ${min % 60}m`;
}

function buildMessageLookup(events) {
  const map = new Map();
  for (const ev of events || []) {
    if (ev.kind === "msg" && typeof ev.msgId === "number") {
      map.set(ev.msgId, ev);
    }
  }
  return map;
}

/** Escape every user-controlled string before it lands in the keepsake HTML. */
export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Display names for a shared chat: the owner's and the stranger's.
 * Empty/whitespace options fall back to the neutral defaults.
 */
function chatLabels(chat, opts = {}) {
  const countryName = getCountryName(chat.country);
  return {
    myLabel: String(opts.myName || "").trim() || "You",
    theirLabel: String(opts.theirName || "").trim() || `Stranger (${countryName})`
  };
}

function formatTranscriptLines(chat, labels = {}) {
  const events = chat.events || [];
  const lookup = buildMessageLookup(events);
  const countryName = getCountryName(chat.country);
  const myLabel = labels.myLabel || "You";
  const theirLabel = labels.theirLabel || `Stranger (${countryName})`;
  const lines = [];

  for (const ev of events) {
    const t = ev.ts ? `[${formatTime(ev.ts)}] ` : "";
    if (ev.kind === "msg") {
      const who = ev.sender === "me" ? `**${myLabel}**` : `**${theirLabel}**`;
      if (ev.replyTo !== undefined && ev.replyTo !== null) {
        const quoted = lookup.get(ev.replyTo);
        const qText = quoted ? quoted.text.replace(/\s+/g, " ").slice(0, 120) : "Earlier message";
        lines.push(`> ↩ ${qText}`);
      }
      const reacts = [];
      if (ev.reactions?.me) reacts.push(`You: ${ev.reactions.me}`);
      if (ev.reactions?.them) reacts.push(`Them: ${ev.reactions.them}`);
      const reactSuffix = reacts.length ? `  _(${reacts.join(", ")})_` : "";
      const starSuffix = ev.highlighted ? " ⭐" : "";
      lines.push(`${t}${who}: ${ev.text}${reactSuffix}${starSuffix}`);
    } else if (ev.kind === "question") {
      lines.push(`${t}> ❓ **Question:** ${ev.text}`);
    } else if (ev.kind === "game") {
      lines.push(`${t}> 🎲 **${ev.gameLabel || ev.gameType}:** ${ev.summary}`);
    }
  }
  return lines;
}

export function chatToMarkdown(chat, includeFrontmatter = true, opts = {}) {
  const countryName = getCountryName(chat.country);
  const flag = getFlagEmoji(chat.country);
  const region = getCountryRegion(chat.country);
  const labels = chatLabels(chat, opts);
  // Notes + tags are personal: strip them whenever the caller says not to share them.
  const includePersonal = opts.includeNotes !== false;
  const myAttrib = String(opts.myName || "").trim() || "You";
  const theirAttrib = String(opts.theirName || "").trim() || "Stranger";
  const heading = chat.title?.trim()
    ? `${flag} ${chat.title.trim()} (${countryName})`
    : `${flag} Chat with stranger from ${countryName}`;

  const out = [];
  if (includeFrontmatter) {
    out.push("---");
    out.push(`source: twostrangers.xyz`);
    out.push(`chat_id: "${chat.id}"`);
    out.push(`country_code: "${chat.country}"`);
    out.push(`country: "${countryName}"`);
    out.push(`region: "${region}"`);
    out.push(`date: "${formatDateTime(chat.startedAt)}"`);
    out.push(`duration: "${formatDuration(chat.startedAt, chat.endedAt)}"`);
    out.push(`messages: ${chat.totalMsgCount || 0}`);
    out.push(`starred: ${Boolean(chat.starred)}`);
    out.push(`end_reason: "${formatEndReason(chat.endReason)}"`);
    if (!includePersonal) {
      /* tags are private metadata — leave the key out entirely when not sharing */
    } else if (chat.tags && chat.tags.length) {
      out.push(`tags: [${chat.tags.map((t) => `"${t.replace(/"/g, '\\"')}"`).join(", ")}]`);
    } else {
      out.push("tags: []");
    }
    out.push("---", "");
  }

  out.push(`# ${heading}`, "");
  out.push(`- **Date:** ${formatDateTime(chat.startedAt)}`);
  out.push(`- **Country:** ${flag} ${countryName} (${region})`);
  out.push(`- **Messages:** ${chat.totalMsgCount || 0} (You: ${chat.myMsgCount || 0}, Them: ${chat.theirMsgCount || 0})`);
  if (chat.endedAt) {
    out.push(`- **Duration:** ${formatDuration(chat.startedAt, chat.endedAt)} · ${formatEndReason(chat.endReason)}`);
  }
  if (includePersonal && chat.tags?.length) {
    out.push(`- **Tags:** ${chat.tags.map((t) => `#${t}`).join(" ")}`);
  }
  out.push("");

  if (includePersonal && chat.notes && chat.notes.trim()) {
    out.push("## Notes & Takeaways", "", chat.notes.trim(), "");
  }

  // Pulled straight into the top of the note so the best lines survive any export trimming.
  const highlighted = (chat.events || []).filter((ev) => ev.kind === "msg" && ev.highlighted);
  if (highlighted.length) {
    out.push("## ✨ Highlighted Quotes", "");
    for (const ev of highlighted) {
      const text = String(ev.text || "")
        .replace(/\s+/g, " ")
        .trim();
      out.push(`> "${text}" — ${ev.sender === "me" ? myAttrib : theirAttrib}`);
      out.push("");
    }
    out.push("");
  }

  out.push("## Transcript", "");
  const lines = formatTranscriptLines(chat, labels);
  out.push(...(lines.length ? lines : ["_(No messages recorded)_"]));
  out.push("");

  return out.join("\n");
}

/* ------------------------------------------------------------------ */
/* Single-chat plain text — clean enough to paste into any DM.         */
/* ------------------------------------------------------------------ */

export function chatToText(chat, opts = {}) {
  const countryName = getCountryName(chat.country);
  const flag = getFlagEmoji(chat.country);
  const { myLabel, theirLabel } = chatLabels(chat, opts);
  const includeNotes = opts.includeNotes === true;
  const includeTimestamps = opts.includeTimestamps !== false;
  const events = chat.events || [];
  const lookup = buildMessageLookup(events);
  const heading = chat.title?.trim()
    ? `${chat.title.trim()} (${countryName})`
    : `Chat with ${theirLabel}`;

  const out = [];
  out.push(`${flag} ${heading} — ${formatDateTime(chat.startedAt)}`);

  const bits = [];
  if (chat.endedAt) bits.push(formatDuration(chat.startedAt, chat.endedAt));
  bits.push(`${chat.totalMsgCount || 0} messages (${myLabel}: ${chat.myMsgCount || 0}, ${theirLabel}: ${chat.theirMsgCount || 0})`);
  out.push(bits.join(" · "));
  out.push("");

  if (includeNotes && chat.notes && chat.notes.trim()) {
    out.push("Notes:", chat.notes.trim(), "");
  }

  out.push("Transcript:", "");
  if (!events.length) {
    out.push("(No messages recorded)");
  }

  let any = false;
  for (const ev of events) {
    const t = includeTimestamps && ev.ts ? `[${formatTime(ev.ts)}] ` : "";
    if (ev.kind === "msg") {
      const who = ev.sender === "me" ? myLabel : theirLabel;
      if (ev.replyTo !== undefined && ev.replyTo !== null) {
        const quoted = lookup.get(ev.replyTo);
        const qText = quoted
          ? String(quoted.text || "").replace(/\s+/g, " ").trim().slice(0, 120)
          : "Earlier message";
        out.push(`  ↪ ${qText}`);
      }
      const reacts = [];
      if (ev.reactions?.me) reacts.push(ev.reactions.me);
      if (ev.reactions?.them) reacts.push(ev.reactions.them);
      const reactSuffix = reacts.length ? ` [${reacts.join(", ")}]` : "";
      const starSuffix = ev.highlighted === true ? " ⭐" : "";
      out.push(`${t}${who}: ${String(ev.text ?? "")}${reactSuffix}${starSuffix}`);
      any = true;
    } else if (ev.kind === "question") {
      out.push(`${t}❓ Question: ${String(ev.text ?? "")}`);
      any = true;
    } else if (ev.kind === "game") {
      out.push(`${t}🎲 ${ev.gameLabel || ev.gameType || "Game"}: ${String(ev.summary ?? "")}`);
      any = true;
    }
  }
  if (!any && events.length) out.push("(No messages recorded)");

  if (chat.endedAt) {
    out.push("", `Chat ended (${formatEndReason(chat.endReason)})`);
  } else {
    out.push("");
  }

  return out.join("\n");
}

/* ------------------------------------------------------------------ */
/* Single-chat keepsake — one self-contained, offline HTML file.       */
/* ------------------------------------------------------------------ */

const KEEPSAKE_CSS = `
  :root{
    --bg:#e6e8f0;--card:#ffffff;--ink:#181826;--dim:#5d5f74;--line:#d8dae6;
    --thread:#e5262b;--star:#d98200;--hl:#fff3d1;--bubble:#f2f3f8;--me:#181826;--me-ink:#ffffff;
    --body:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
    --emoji:"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif;
    color-scheme:light dark;
  }
  @media (prefers-color-scheme: dark){
    :root{
      --bg:#15151f;--card:#1f1f2b;--ink:#f0f0f6;--dim:#a0a1b6;--line:#38384b;
      --thread:#ff4a4d;--star:#f5b335;--hl:#3a2f18;--bubble:#262635;--me:#f0f0f6;--me-ink:#181826;
    }
  }
  *{box-sizing:border-box;margin:0;padding:0}
  body{
    background:var(--bg);color:var(--ink);font:15px/1.5 var(--body);
    padding:24px 12px 40px;-webkit-text-size-adjust:100%;
  }
  .card{
    max-width:680px;margin:0 auto;background:var(--card);border:1px solid var(--line);
    border-radius:18px;padding:26px 24px 22px;box-shadow:0 10px 30px rgba(12,12,20,.08);
  }
  .head{border-bottom:1px solid var(--line);padding-bottom:16px;margin-bottom:16px}
  .flag{font-family:var(--emoji);font-size:30px;line-height:1}
  h1{font-size:21px;line-height:1.3;margin:8px 0 6px;overflow-wrap:anywhere}
  .sub{font-size:13px;color:var(--dim);overflow-wrap:anywhere}
  .who{font-size:12.5px;color:var(--dim);margin-top:6px}
  .who b{color:var(--ink);font-weight:650}
  h2{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--dim);margin-bottom:8px}
  section{margin-bottom:18px}
  .hl-block{background:var(--hl);border-left:3px solid var(--star);border-radius:0 12px 12px 0;padding:12px 14px}
  .hl-block blockquote{font-size:14px;line-height:1.45;overflow-wrap:anywhere}
  .hl-block cite{display:block;font-size:11.5px;font-style:normal;color:var(--dim);margin-top:4px}
  .hl-block li+li{margin-top:10px}
  .hl-block ul{list-style:none}
  .notes{background:var(--bubble);border:1px solid var(--line);border-radius:12px;padding:12px 14px}
  .notes .text{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13.5px}
  .chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
  .chip{font-size:11.5px;color:var(--dim);border:1px solid var(--line);border-radius:999px;padding:2px 9px;overflow-wrap:anywhere}
  .transcript{display:flex;flex-direction:column;gap:10px}
  .msg{display:flex;flex-direction:column;max-width:86%;overflow-wrap:anywhere}
  .msg-me{align-self:flex-end;align-items:flex-end}
  .msg-them{align-self:flex-start;align-items:flex-start}
  .msg+.msg.grp-start,.msg+.msg.grp-solo{margin-top:2px}
  .bubble{
    background:var(--bubble);border:1px solid var(--line);border-radius:16px;
    padding:9px 13px;font-size:14.5px;position:relative;
  }
  .msg-me .bubble{background:var(--me);color:var(--me-ink);border-color:var(--me)}
  .msg-me .bubble a{color:inherit}
  .bubble .body{white-space:pre-wrap;overflow-wrap:anywhere}
  .bubble.hl{border-color:var(--star);box-shadow:0 0 0 2px rgba(217,130,0,.22)}
  .star-mark{position:absolute;top:-8px;right:-6px;font-family:var(--emoji);font-size:12px;color:var(--star);background:var(--card);border-radius:999px;padding:1px 4px;border:1px solid var(--star);line-height:1}
  .quote{
    display:block;border-left:3px solid var(--thread);border-radius:0 8px 8px 0;
    padding:3px 9px;margin-bottom:6px;font-size:12.5px;opacity:.82;
    background:rgba(127,127,150,.12);overflow-wrap:anywhere;
  }
  .stamp-row{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--dim);margin-top:3px;padding:0 4px}
  .pill{font-family:var(--emoji);background:var(--card);border:1px solid var(--line);border-radius:999px;padding:0 6px;font-size:11.5px;color:var(--ink)}
  .sys{border:1px dashed var(--line);border-radius:12px;padding:9px 12px;background:var(--bubble);font-size:13px}
  .sys b{display:block;font-size:12px;margin-bottom:3px;color:var(--dim)}
  .sys .body{white-space:pre-wrap;overflow-wrap:anywhere}
  .msg-me .sys{background:var(--bubble)}
  .end{text-align:center;font-size:12px;color:var(--dim);margin-top:6px;padding-top:12px;border-top:1px dashed var(--line)}
  .foot{text-align:center;font-size:11px;color:var(--dim);margin-top:14px}
  @media (max-width:420px){
    body{padding:14px 8px 28px;font-size:14.5px}
    .card{padding:18px 14px 16px;border-radius:14px}
    h1{font-size:18px}
    .msg{max-width:92%}
  }
  @media print{
    body{background:#fff;color:#000;padding:0}
    .card{max-width:100%;border:0;border-radius:0;box-shadow:none;padding:0}
    .msg{break-inside:avoid;page-break-inside:avoid}
    .bubble{border-color:#bbb}
    .msg-me .bubble{background:#eee;color:#000;border-color:#bbb}
    h2{color:#444}
  }
`;

function keepsakeEventHtml(ev, ctx) {
  if (ev.kind === "question") {
    return `<div class="sys"><b>❓ Icebreaker Question</b><div class="body" dir="auto">${escapeHtml(ev.text)}</div></div>`;
  }
  if (ev.kind === "game") {
    const label = escapeHtml(ev.gameLabel || ev.gameType || "Game");
    return `<div class="sys"><b>🎲 ${label}</b><div class="body" dir="auto">${escapeHtml(ev.summary)}</div></div>`;
  }
  if (ev.kind !== "msg") return "";

  const { index, events, lookup, myLabel, theirLabel } = ctx;
  const prev = events[index - 1];
  const next = events[index + 1];
  const closeInTime = (a, b) =>
    !a?.ts || !b?.ts || Math.abs(b.ts - a.ts) <= 120000;
  const samePrev = prev?.kind === "msg" && prev.sender === ev.sender && closeInTime(prev, ev);
  const sameNext = next?.kind === "msg" && next.sender === ev.sender && closeInTime(ev, next);
  const grp = samePrev && sameNext ? "grp-mid" : samePrev ? "grp-end" : sameNext ? "grp-start" : "grp-solo";
  // One timestamp closes each burst; a burst that starts after a >2 min pause gets its own.
  const gapFromPrev = prev?.ts && ev.ts ? ev.ts - prev.ts : 0;
  const showStamp = Boolean(ev.ts) && (!sameNext || gapFromPrev > 120000);

  const quote = (() => {
    if (ev.replyTo === undefined || ev.replyTo === null) return "";
    const target = lookup.get(ev.replyTo);
    const qText = target
      ? String(target.text || "").replace(/\s+/g, " ").trim().slice(0, 140)
      : "Earlier message";
    return `<span class="quote">↩ ${escapeHtml(qText)}</span>`;
  })();

  const highlighted = ev.highlighted === true;
  const star = highlighted ? `<span class="star-mark" aria-hidden="true">★</span>` : "";

  const pills = [];
  if (ev.reactions?.me || ev.reactions?.them) {
    if (ev.reactions?.me && ev.reactions.me === ev.reactions.them) {
      pills.push(`<span class="pill">${escapeHtml(ev.reactions.me)} 2</span>`);
    } else {
      if (ev.reactions?.me) pills.push(`<span class="pill">${escapeHtml(ev.reactions.me)}</span>`);
      if (ev.reactions?.them) pills.push(`<span class="pill">${escapeHtml(ev.reactions.them)}</span>`);
    }
  }

  const stamp = showStamp ? `<span>${escapeHtml(formatTime(ev.ts))}</span>` : "";
  const meta = stamp || pills.length ? `<div class="stamp-row">${stamp}${pills.join("")}</div>` : "";

  return `<div class="msg ${ev.sender === "me" ? "msg-me" : "msg-them"} ${grp}">` +
    `<div class="bubble${highlighted ? " hl" : ""}">${quote}${star}` +
    `<div class="body" dir="auto">${escapeHtml(ev.text)}</div></div>${meta}</div>`;
}

export function chatToHtml(chat, opts = {}) {
  const countryName = getCountryName(chat.country);
  const flag = getFlagEmoji(chat.country);
  const { myLabel, theirLabel } = chatLabels(chat, opts);
  const includeNotes = opts.includeNotes === true;
  const includeHighlights = opts.includeHighlights !== false;
  const events = chat.events || [];
  const lookup = buildMessageLookup(events);
  const title = chat.title?.trim() ? chat.title.trim() : `Chat with ${theirLabel}`;

  const headBits = [formatDateTime(chat.startedAt)];
  if (chat.endedAt) headBits.push(formatDuration(chat.startedAt, chat.endedAt));
  headBits.push(`${chat.totalMsgCount || 0} messages`);

  const head =
    `<header class="head">` +
    `<div class="flag" aria-hidden="true">${escapeHtml(flag)}</div>` +
    `<h1>${escapeHtml(title)}</h1>` +
    `<p class="sub">${escapeHtml(headBits.join(" · "))}</p>` +
    `<p class="who"><b>${escapeHtml(myLabel)}</b> (${chat.myMsgCount || 0}) &amp; ` +
    `<b>${escapeHtml(theirLabel)}</b> (${chat.theirMsgCount || 0}) · ${escapeHtml(countryName)}</p>` +
    `</header>`;

  const highlighted = events.filter((ev) => ev.kind === "msg" && ev.highlighted === true);
  const highlightsBlock = includeHighlights && highlighted.length
    ? `<section class="hl-block"><h2>✨ Highlighted Quotes</h2><ul>` +
      highlighted
        .map((ev) => {
          const text = String(ev.text || "").replace(/\s+/g, " ").trim();
          return `<li><blockquote>${escapeHtml(text)}</blockquote>` +
            `<cite>— ${escapeHtml(ev.sender === "me" ? myLabel : theirLabel)}</cite></li>`;
        })
        .join("") +
      `</ul></section>`
    : "";

  const notesBlock = includeNotes && chat.notes && chat.notes.trim()
    ? `<section class="notes"><h2>Notes &amp; Takeaways</h2><div class="text">${escapeHtml(chat.notes.trim())}</div>` +
      (chat.tags?.length
        ? `<div class="chips">${chat.tags.map((t) => `<span class="chip">#${escapeHtml(t)}</span>`).join("")}</div>`
        : "") +
      `</section>`
    : includeNotes && chat.tags?.length
      ? `<section class="notes"><h2>Tags</h2><div class="chips">${chat.tags
          .map((t) => `<span class="chip">#${escapeHtml(t)}</span>`)
          .join("")}</div></section>`
      : "";

  const transcript = events.length
    ? events
        .map((ev, index) => keepsakeEventHtml(ev, { index, events, lookup, myLabel, theirLabel }))
        .join("")
    : `<div class="sys">No messages in this conversation.</div>`;

  const end = chat.endedAt
    ? `<p class="end">Chat ended (${escapeHtml(formatEndReason(chat.endReason))})</p>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>${escapeHtml(title)}</title>
<style>${KEEPSAKE_CSS}</style>
</head>
<body>
<main class="card">
${head}
${highlightsBlock}
${notesBlock}
<section><h2>Transcript</h2><div class="transcript">${transcript}</div>${end}</section>
<p class="foot">Two Strangers · Country Journal</p>
</main>
</body>
</html>
`;
}

export function chatsToMarkdownBundle(chats, countryNotesMap = {}) {
  const out = [
    "# Two Strangers — Country Journal",
    "",
    `Exported on ${formatDateTime(Date.now())} · ${chats.length} conversation(s).`,
    ""
  ];

  // Include Country Dossier notes if any match exported countries
  const countriesPresent = Array.from(new Set(chats.map((c) => c.country)));
  const relevantNotes = countriesPresent
    .map((code) => ({ code, note: countryNotesMap[code]?.notes?.trim() }))
    .filter((x) => x.note);

  if (relevantNotes.length) {
    out.push("## Country Dossier Notes", "");
    for (const { code, note } of relevantNotes) {
      out.push(`### ${getFlagEmoji(code)} ${getCountryName(code)}`, "", note, "");
    }
    out.push("---", "");
  }

  for (const chat of chats) {
    out.push(chatToMarkdown(chat, false));
    out.push("---", "");
  }

  return out.join("\n");
}

export function chatsToJson(chats, countryNotesMap = {}, pairings = []) {
  return JSON.stringify(
    {
      schemaVersion: 2,
      app: "twostrangers-country-journal",
      exportedAt: new Date().toISOString(),
      chatCount: chats.length,
      pairingCount: pairings.length,
      countryNotes: countryNotesMap,
      chats,
      pairings
    },
    null,
    2
  );
}

/**
 * A single chat in the exact `chatsToJson` backup shape, so the file can be
 * fed straight back through IMPORT_BACKUP without any conversion.
 */
export function chatToSingleJson(chat, countryNote = null) {
  const notes = countryNote ? { [chat.country]: countryNote } : {};
  return chatsToJson([chat], notes, []);
}

export function pairingsToCsv(pairings) {
  const headers = [
    "id",
    "date",
    "hour_of_day",
    "day_of_week",
    "country_code",
    "country",
    "region",
    "my_country",
    "duration_sec",
    "end_reason",
    "my_messages",
    "their_messages",
    "total_messages",
    "both_spoke",
    "first_msg_by",
    "first_msg_delay_sec"
  ];
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const rows = [headers.map(csvCell).join(",")];
  for (const p of pairings || []) {
    const delaySec =
      p.firstMsgAt && p.startedAt
        ? Math.max(0, Math.round((p.firstMsgAt - p.startedAt) / 1000))
        : "";
    rows.push(
      [
        p.id,
        formatDateTime(p.startedAt),
        p.hourOfDay ?? "",
        typeof p.dayOfWeek === "number" ? days[p.dayOfWeek] : "",
        p.country,
        getCountryName(p.country),
        getCountryRegion(p.country),
        p.myCountry || "",
        p.durationSec ?? "",
        formatEndReason(p.endReason),
        p.myMsgCount || 0,
        p.theirMsgCount || 0,
        p.totalMsgCount || 0,
        p.bothSpoke ? "true" : "false",
        p.firstMsgBy || "",
        delaySec
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return rows.join("\n");
}

function csvCell(v) {
  const s = String(v ?? "");
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function chatsToCsv(chats) {
  const headers = [
    "id",
    "date",
    "country_code",
    "country",
    "region",
    "title",
    "starred",
    "tags",
    "my_messages",
    "their_messages",
    "duration",
    "end_reason",
    "notes",
    "transcript"
  ];
  const rows = [headers.map(csvCell).join(",")];
  for (const chat of chats) {
    const transcript = (chat.events || [])
      .map((ev) => {
        if (ev.kind === "msg") return `${ev.sender === "me" ? "You" : "Them"}: ${ev.text}`;
        if (ev.kind === "question") return `[Question] ${ev.text}`;
        if (ev.kind === "game") return `[${ev.gameLabel || ev.gameType}] ${ev.summary}`;
        return "";
      })
      .filter(Boolean)
      .join("\n");

    rows.push(
      [
        chat.id,
        formatDateTime(chat.startedAt),
        chat.country,
        getCountryName(chat.country),
        getCountryRegion(chat.country),
        chat.title || "",
        chat.starred ? "true" : "false",
        (chat.tags || []).join("; "),
        chat.myMsgCount || 0,
        chat.theirMsgCount || 0,
        formatDuration(chat.startedAt, chat.endedAt),
        formatEndReason(chat.endReason),
        chat.notes || "",
        transcript
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return rows.join("\n");
}

export function chatToAiPrompt(chat) {
  const countryName = getCountryName(chat.country);
  const flag = getFlagEmoji(chat.country);
  const transcript = formatTranscriptLines(chat).join("\n");
  return [
    `I just had an anonymous chat on twostrangers.xyz with someone from ${flag} ${countryName}.`,
    `Please extract the most interesting things I learned about their country, culture, daily life, language, recommendations, or perspective as concise bullet points for my personal Country Journal:`,
    "",
    transcript
  ].join("\n");
}

export function makeSafeFilename(prefix, ext) {
  const clean = String(prefix || "twostrangers")
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "chat";
  return `${clean}.${ext}`;
}
