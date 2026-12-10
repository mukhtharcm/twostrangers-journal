# Two Strangers — Country Journal

A privacy-first, local-only Chrome Extension (Manifest V3) for **[twostrangers.xyz](https://twostrangers.xyz/)** that automatically logs your anonymous conversations, organizes them by country like a travel & culture journal, tracks pairing & skip patterns, and exports cleanly to Markdown, JSON, or CSV.

> **100% Local & Private:** Everything is stored locally in your browser's IndexedDB (`ts-country-journal-v1`). Zero external servers, zero analytics, zero tracking.

## Features

- **Automatic WebSocket Capture:** Passively mirrors `twostrangers.xyz/ws` frames in the `MAIN` world (`document_start`) — never loses messages past the site's 300-bubble DOM limit, accurately maps reply quotes in both directions, preserves emoji reactions, icebreaker questions, and all 6 built-in mini-games (Would You Rather, Mind Meld, Connect 4, Tic-Tac-Toe, Rock Paper Scissors, Memory), and auto-reattaches across reloads.
- **Read Any Specific Chat:** Browse all conversations or filter by country, starred, noted, tag, or full-text search across messages and notes. Click any chat to read the full bubble transcript, jump to quoted replies, and edit titles, tags, or notes.
- **Country Journal & Dossier Notes:** Every country you've talked with gets its own entry with flag, chat count, and a running **Country Notes** dossier so you can gather everything you learn about each country across chats.
- **Skip & Match Patterns Tab:** Keeps empty 0-message skips out of your readable Chat Journal while recording lightweight telemetry for every pairing in a separate **Patterns** view — including talk rate vs. instant-skip rate by country, 24-hour time-of-day chart, skip direction (`They skipped` vs `You skipped`), and median skip duration.
- **In-Page Companion HUD:** Unobtrusive Shadow DOM pill on `twostrangers.xyz` showing live recording status, message count, 1-click **Star**, **Quick Note & Tags** popover, and a button to open the Journal Side Panel.
- **Side Panel + Full-Page Tab:** Click the extension icon to open Chrome's Side Panel beside `twostrangers.xyz`, or click the expand button (`↗`) for a full 3-pane desktop journal.
- **Export, Backup & AI Summary Helper:**
  - Export any single chat or filtered archive as Obsidian/Notion-ready **Markdown (`.md`)** with YAML frontmatter.
  - Export/import lossless **JSON backups** (merges cleanly without duplicates) or **CSV** (separate exports for chats and pairings/skip telemetry).
  - 1-click **Copy AI** copies a clean prompt + transcript ready to paste into any AI to summarize cultural takeaways.

## Install (Chrome / Brave / Edge / Arc)

1. Download the latest release ZIP from the **[Releases](https://github.com/mukhtharcm/twostrangers-journal/releases)** page and unzip it (or clone this repo).
2. Open `chrome://extensions` in your browser.
3. Enable **Developer mode** (toggle in the top-right corner).
4. Click **Load unpacked** and select the unzipped `twostrangers-journal` folder.
5. Pin **Two Strangers — Country Journal** to your toolbar for quick access to the Side Panel.
6. Open **[twostrangers.xyz](https://twostrangers.xyz/)** (refresh if already open) and start chatting — your conversations will be logged automatically.

## Permissions

- `storage` — Persist local extension preferences.
- `sidePanel` — Display the Country Journal inside Chrome's native Side Panel.
- `scripting` — Automatically re-attach the HUD bridge to open `twostrangers.xyz` tabs after extension updates/reloads.
- Host access (`https://twostrangers.xyz/*`) — Strictly scoped to `twostrangers.xyz` only; does not run on any other website.

## Project Structure

- `manifest.json` — Manifest V3 configuration (`world: "MAIN"` WebSocket hook + `world: "ISOLATED"` HUD + Side Panel + Service Worker)
- `src/content/ws-hook.js` — Non-invasive `WebSocket` mirror for `twostrangers.xyz/ws`
- `src/content/bridge.js` — Tab context bridge, recovery buffer, and Shadow DOM HUD
- `src/background/protocol.js` — Pure protocol reducer (messages, reply ID mapping, reactions, icebreakers, mini-games)
- `src/background/service-worker.js` — IndexedDB persistence, deduplication, settings, and live sync broadcaster
- `src/shared/db.js` — IndexedDB schema (`chats`, `countryNotes`, `pairings`, `meta`) & import/export helpers
- `src/shared/countries.js` — ISO-2 country names, flag emojis, and region grouping
- `src/shared/exporter.js` — Markdown, JSON, CSV, and Copy-for-AI formatters
- `src/ui/journal.{html,css,js}` — Responsive Country Journal & Patterns UI (Side Panel and full-page tab)

## Privacy Note

Please keep exported chat logs personal and private. `twostrangers.xyz` is designed for anonymous conversations — this extension is intended strictly as a personal learning journal and never transmits or shares your logs anywhere.

## License

[MIT](LICENSE)
