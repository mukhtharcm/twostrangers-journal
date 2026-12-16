<div align="center">

![Two Strangers — Country Journal](assets/social-preview.png)

# Two Strangers — Country Journal

**A local-only Chrome Extension for [twostrangers.xyz](https://twostrangers.xyz/) that logs your anonymous chats, organizes notes by country, and tracks skip & match patterns.**

[![Release](https://img.shields.io/github/v/release/mukhtharcm/twostrangers-journal?style=flat-square&color=e5262b)](https://github.com/mukhtharcm/twostrangers-journal/releases/latest)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-181826?style=flat-square)](manifest.json)
[![100% Local](https://img.shields.io/badge/Storage-100%25%20Local%20IndexedDB-1d8a4e?style=flat-square)](#privacy)
[![License: MIT](https://img.shields.io/badge/License-MIT-5d5f74?style=flat-square)](LICENSE)

[Download Latest Release](https://github.com/mukhtharcm/twostrangers-journal/releases/latest) · [Features](#features) · [Screenshots](#screenshots) · [Install](#install-chrome--brave--edge--arc)

</div>

---

## Why?

`twostrangers.xyz` pairs you with random people around the world — and wipes the chat the moment someone skips or closes the tab. If you enjoy learning about different countries, food, slang, and perspectives, **Country Journal** quietly keeps a private, searchable local archive in your browser without interrupting how the site works.

## Screenshots

### Country Journal & Full Chat Reader
Browse conversations by country, search across messages and notes, jump to quoted replies, preserve emoji reactions & mini-games, and keep running **Country Notes** per country.

![Country Journal 3-Pane View](assets/preview-journal.png)

### Pairing & Skip Patterns
Empty 0-message skips stay out of your readable Chat Journal, while every pairing & skip is tracked in a dedicated **Patterns** tab (talk rate vs. instant-skip rate by country, 24-hour time-of-day chart, and skip direction).

![Skip & Match Patterns View](assets/preview-patterns.png)

## Features

- **Automatic WebSocket Capture (E2EE + GIF Ready):** Passively mirrors `twostrangers.xyz/ws` frames in the `MAIN` world (`document_start`) — including messages encrypted in-browser once mid-chat E2EE activates (without ever touching or storing keys), Klipy GIFs, reply quotes in both directions, emoji reactions, icebreaker questions, and all 6 built-in mini-games (Would You Rather, Mind Meld, Connect 4, Tic-Tac-Toe, Rock Paper Scissors, Memory), never losing messages past the site's 300-bubble DOM limit.
- **Read Any Specific Chat & Highlight Quotes:** Filter by country, starred, noted, **✨ Highlights**, tag, or full-text search; star memorable lines inside any transcript to collect them in Highlights and jump right back to the exact bubble.
- **Interactive Offline World Map & Share Card:** Explore every country you've met in the **Map** tab (100% offline SVG, shaded by Chats, Talk %, or Pairings), click any country or chip to open its chats, and export a shareable 1200×675 **Map PNG**.
- **In-Page Companion HUD (Live Glance, Quick Openers & Live Translator):** Subtle Shadow DOM pill on `twostrangers.xyz` showing live recording status, message count, the stranger's **local time & `New!` / `Met N×` badge** (click for all regional timezones), 1-click **Quick Openers (`⚡`)**, **Live Translator (`文A`)** with auto-detected country language, inline auto-translation under incoming bubbles, and **`Alt+T`** draft translation with 1-click Undo (supports **Ollama Cloud**, **Local Ollama**, **OpenAI**, **OpenRouter**, **Groq**, **Custom OpenAI-compatible**, and **Chrome On-Device AI**). **Auto-Translate Outgoing Messages** can also translate on Enter / Send automatically — choose **Off** (manual shortcut only), **First message in each chat**, or **All outgoing messages** in Journal Settings → Live Translator or the HUD Translate popover (it skips when both sides share a language, for emoji/URL-only drafts, or when you already translated the draft manually). Plus **Star**, **Quick Note & Tags**, and Journal launch.
- **Deeper Patterns & Skip Analytics:** Compare **Opener Win-Rate**, **By Region**, **Near You vs. Global**, **Who Broke the Ice**, **24-Hour** and **Day-of-Week** charts, plus country talk/skip ratios and a live pairings feed.
- **Side Panel + Full-Page Tab:** Click the extension icon to open Chrome's native Side Panel right beside `twostrangers.xyz`, or click the expand button (`↗`) for the full 3-pane desktop view.
- **Export, Backup, AI Summary & Opt-In Update Check:**
  - Export any single chat via the reader's **Export** modal as a **Shareable HTML Keepsake (`.html`)** (self-contained offline chat replay with custom names & private notes stripped by default), **Copy Clean Text**, **Plain Text (`.txt`)**, **Markdown (`.md`)** with YAML frontmatter & `## ✨ Highlighted Quotes`, or a re-importable **Single-Chat JSON (`.json`)**.
  - Export/import lossless **JSON backups** (merges cleanly without duplicates, with last-backup tracking) or **CSV** (separate exports for chats and pairings/skip telemetry).
  - 1-click **Copy AI** copies a clean prompt + transcript ready to paste into any AI to summarize cultural takeaways.
  - Explicit-only **Check for updates** button in Settings to see if a newer release is available on GitHub.

## Install (Chrome / Brave / Edge / Arc)

1. Download the latest `.zip` from the **[Releases](https://github.com/mukhtharcm/twostrangers-journal/releases/latest)** page and unzip it (or `git clone https://github.com/mukhtharcm/twostrangers-journal.git`).
2. Open `chrome://extensions` in your browser.
3. Turn on **Developer mode** (toggle in the top-right corner).
4. Click **Load unpacked** and select the unzipped `twostrangers-journal` folder.
5. Pin **Two Strangers — Country Journal** to your toolbar for 1-click Side Panel access.
6. Open **[twostrangers.xyz](https://twostrangers.xyz/)** (refresh once if already open) and start chatting — conversations log automatically.

## Updating (Without Losing Your Data)

Because this is an unpacked extension, Chrome won’t auto-update it. To update to a newer release while keeping all your saved chats, notes, and patterns:

- **If you installed via `git clone`:** run `git pull` inside the folder, then click **Reload (↻)** on `chrome://extensions`.
- **If you installed via `.zip`:** download the new release `.zip`, unzip it **over the exact same folder** (replace files in-place), then click **Reload (↻)** on `chrome://extensions`.

> **Tip:** Click **Reload (↻)** — **not** Remove. Removing an unpacked extension wipes its local IndexedDB storage. You can also save a safety snapshot anytime via **Export → JSON Backup**.

## Permissions

- `storage` — Persist local extension settings.
- `sidePanel` — Show the Country Journal in Chrome's Side Panel.
- `scripting` — Automatically re-attach the bridge to open `twostrangers.xyz` tabs after extension updates/reloads.
- `downloads` — Save exported JSON backups, Markdown/HTML/TXT transcripts, CSVs, and World Map PNGs reliably from both the Side Panel and full-page tab.
- Host access (`https://twostrangers.xyz/*`) — Strictly scoped to `twostrangers.xyz` only; does not run on any other site.

## Privacy

- **100% local by default:** All chats, notes, tags, highlights, openers, and pairing patterns stay inside your browser's local IndexedDB (`ts-country-journal-v1`). Nothing is ever sent to any external server unless you explicitly press **Check now** in Settings (read-only GitHub releases check) or explicitly configure & trigger **Live Translator** (your API key stays local-only, is never exported in JSON backups, and is never exposed to `twostrangers.xyz` content scripts; optional host permission is requested only for the specific API host you choose).
- Please keep exported logs strictly personal and private — `twostrangers.xyz` is built for anonymous conversations.

## Project Structure

- `manifest.json` — Manifest V3 configuration (`world: "MAIN"` WebSocket hook + `world: "ISOLATED"` HUD + Side Panel + Service Worker)
- `src/content/ws-hook.js` — Non-invasive `WebSocket` mirror for `twostrangers.xyz/ws`
- `src/content/bridge.js` — Tab context bridge, recovery buffer, and Shadow DOM HUD
- `src/background/protocol.js` — Pure protocol reducer (messages, reply ID mapping, reactions, icebreakers, mini-games)
- `src/background/service-worker.js` — IndexedDB persistence, deduplication, settings, and live sync broadcaster
- `src/shared/db.js` — IndexedDB schema (`chats`, `countryNotes`, `pairings`, `meta`) & import/export helpers
- `src/shared/countries.js` — ISO-2 country names, flag emojis, and region grouping
- `src/shared/country-meta.js` — Offline primary IANA timezones, capitals, and HUD glance formatting
- `src/shared/translator.js` — BYO OpenAI-compatible / Ollama Cloud + Chrome On-Device translation engine and country-to-language map
- `src/shared/analytics.js` — Pure analytics helpers (opener win-rate, regions, Near vs. Global, day-of-week, first-mover, highlights)
- `src/shared/world-paths.js` — Offline equirectangular world silhouettes and country centroids
- `src/shared/exporter.js` — Markdown (with Highlighted Quotes), JSON, CSV, and Copy-for-AI formatters
- `src/ui/world-map.js` — Interactive offline SVG world map renderer and 1200×675 PNG share-card exporter
- `src/ui/journal.{html,css,js}` — Responsive Country Journal, World Map, Highlights & Patterns UI (Side Panel and full-page tab)

## License

[MIT](LICENSE)
