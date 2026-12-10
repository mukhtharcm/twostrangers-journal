// Export formatters: Obsidian/Notion-ready Markdown, JSON backup, CSV, and Copy-for-AI prompt.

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

function formatTranscriptLines(chat) {
  const events = chat.events || [];
  const lookup = buildMessageLookup(events);
  const countryName = getCountryName(chat.country);
  const lines = [];

  for (const ev of events) {
    const t = ev.ts ? `[${formatTime(ev.ts)}] ` : "";
    if (ev.kind === "msg") {
      const who = ev.sender === "me" ? "**You**" : `**Stranger (${countryName})**`;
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

export function chatToMarkdown(chat, includeFrontmatter = true) {
  const countryName = getCountryName(chat.country);
  const flag = getFlagEmoji(chat.country);
  const region = getCountryRegion(chat.country);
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
    if (chat.tags && chat.tags.length) {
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
  if (chat.tags?.length) {
    out.push(`- **Tags:** ${chat.tags.map((t) => `#${t}`).join(" ")}`);
  }
  out.push("");

  if (chat.notes && chat.notes.trim()) {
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
      out.push(`> "${text}" — ${ev.sender === "me" ? "You" : "Stranger"}`);
      out.push("");
    }
    out.push("");
  }

  out.push("## Transcript", "");
  const lines = formatTranscriptLines(chat);
  out.push(...(lines.length ? lines : ["_(No messages recorded)_"]));
  out.push("");

  return out.join("\n");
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
