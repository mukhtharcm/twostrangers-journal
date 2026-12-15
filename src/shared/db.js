// Shared IndexedDB persistence layer (lives in chrome-extension:// origin,
// shared seamlessly by the background service worker, side panel, and full-page journal).

const DB_NAME = "ts-country-journal-v1";
const DB_VERSION = 2;

import { DEFAULT_TRANSLATOR_SETTINGS, normalizeTranslatorConfig } from "./translator.js";

export const DEFAULT_OPENERS = [
  "Hi!\n\nwhat's the craziest thing you've done?",
  "Hey! What's a local dish everyone in your country loves?",
  "What's something about daily life where you live that surprises outsiders?"
];

export const DEFAULT_SETTINGS = {
  enabled: true,
  // "any" = >=1 message from anyone | "both" = both spoke | "min2" = >=2 total messages | "all" = include 0-msg pairings
  saveMode: "any",
  showHud: true,
  // 1-click icebreakers rendered in the floating HUD "Quick openers" popover
  openers: [...DEFAULT_OPENERS],
  // Live Chat Translator config (never sent to content scripts without sanitizing)
  translator: { ...DEFAULT_TRANSLATOR_SETTINGS },
  // Timestamp of the last local JSON backup (Settings shows "Last backup: …")
  lastBackupAt: null
};

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const tx = req.transaction;
      if (!db.objectStoreNames.contains("chats")) {
        const chats = db.createObjectStore("chats", { keyPath: "id" });
        chats.createIndex("country", "country", { unique: false });
        chats.createIndex("startedAt", "startedAt", { unique: false });
        chats.createIndex("updatedAt", "updatedAt", { unique: false });
        chats.createIndex("starred", "starred", { unique: false });
      }
      if (!db.objectStoreNames.contains("countryNotes")) {
        db.createObjectStore("countryNotes", { keyPath: "country" });
      }
      if (!db.objectStoreNames.contains("meta")) {
        db.createObjectStore("meta", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("pairings")) {
        const pairings = db.createObjectStore("pairings", { keyPath: "id" });
        pairings.createIndex("country", "country", { unique: false });
        pairings.createIndex("startedAt", "startedAt", { unique: false });
        pairings.createIndex("endReason", "endReason", { unique: false });

        // Non-destructively backfill existing saved chats into pairings on v1 -> v2 upgrade
        if (event.oldVersion > 0 && tx && db.objectStoreNames.contains("chats")) {
          const chatStore = tx.objectStore("chats");
          const getReq = chatStore.getAll();
          getReq.onsuccess = () => {
            for (const c of getReq.result || []) {
              if (c?.id) pairings.put(chatToPairing(c));
            }
          };
        }
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function txPromise(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Transaction aborted"));
  });
}

function reqPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getSettings() {
  const db = await openDB();
  const tx = db.transaction("meta", "readonly");
  const row = await reqPromise(tx.objectStore("meta").get("settings"));
  const merged = { ...DEFAULT_SETTINGS, ...(row?.value || {}) };
  // Old installs have no translator key at all — always hand back a clean, total config.
  return { ...merged, translator: normalizeTranslatorConfig(merged.translator) };
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...partial };
  // A translator patch is a partial patch: merge onto the stored config, then normalize.
  if (partial?.translator) {
    next.translator = normalizeTranslatorConfig({ ...current.translator, ...partial.translator });
  } else {
    next.translator = normalizeTranslatorConfig(current.translator);
  }
  const db = await openDB();
  const tx = db.transaction("meta", "readwrite");
  tx.objectStore("meta").put({ key: "settings", value: next });
  await txPromise(tx);
  return next;
}

export async function getChat(id) {
  const db = await openDB();
  const tx = db.transaction("chats", "readonly");
  return (await reqPromise(tx.objectStore("chats").get(id))) || null;
}

export async function putChat(chat) {
  const db = await openDB();
  const tx = db.transaction("chats", "readwrite");
  tx.objectStore("chats").put(chat);
  await txPromise(tx);
  return chat;
}

export async function deleteChat(id) {
  const db = await openDB();
  const tx = db.transaction("chats", "readwrite");
  tx.objectStore("chats").delete(id);
  await txPromise(tx);
}

export async function getAllChats() {
  const db = await openDB();
  const tx = db.transaction("chats", "readonly");
  const all = await reqPromise(tx.objectStore("chats").getAll());
  all.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
  return all;
}

export async function getAllCountryNotes() {
  const db = await openDB();
  const tx = db.transaction("countryNotes", "readonly");
  const rows = await reqPromise(tx.objectStore("countryNotes").getAll());
  const map = {};
  for (const row of rows) {
    if (row?.country) map[row.country] = row;
  }
  return map;
}

export async function saveCountryNote(country, notes) {
  const db = await openDB();
  const tx = db.transaction("countryNotes", "readwrite");
  const trimmed = String(notes || "");
  if (!trimmed.trim()) {
    tx.objectStore("countryNotes").delete(country);
  } else {
    tx.objectStore("countryNotes").put({
      country,
      notes: trimmed,
      updatedAt: Date.now()
    });
  }
  await txPromise(tx);
}

export function chatToPairing(chat) {
  const startedAt = chat.startedAt || Date.now();
  const endedAt = chat.endedAt || null;
  const myMsgCount = chat.myMsgCount || 0;
  const theirMsgCount = chat.theirMsgCount || 0;
  const totalMsgCount = chat.totalMsgCount ?? (myMsgCount + theirMsgCount);
  const d = new Date(startedAt);
  let firstMsgAt = chat.firstMsgAt || null;
  let firstMsgBy = chat.firstMsgBy || null;
  if (!firstMsgAt && Array.isArray(chat.events)) {
    const first = chat.events.find((e) => e.kind === "msg");
    if (first) {
      firstMsgAt = first.ts || startedAt;
      firstMsgBy = first.sender || null;
    }
  }

  // First thing *I* said — used by opener win-rate analytics (which opener actually landed).
  let firstMyMsg = chat.firstMyMsg || null;
  if (!firstMyMsg && Array.isArray(chat.events)) {
    const mine = chat.events.find(
      (e) => e.kind === "msg" && e.sender === "me" && typeof e.text === "string"
    );
    if (mine) firstMyMsg = mine.text.trim().slice(0, 140) || null;
  }

  return {
    id: chat.id,
    country: chat.country || "XX",
    myCountry: chat.myCountry || "XX",
    startedAt,
    firstMsgAt,
    firstMsgBy,
    firstMyMsg,
    endedAt,
    durationSec: endedAt ? Math.max(0, Math.round((endedAt - startedAt) / 1000)) : null,
    endReason: chat.endReason || null,
    myMsgCount,
    theirMsgCount,
    totalMsgCount,
    bothSpoke: myMsgCount >= 1 && theirMsgCount >= 1,
    nearMode: Boolean(chat.nearMode),
    quickQueue: Boolean(chat.quickQueue),
    hourOfDay: d.getHours(),
    dayOfWeek: d.getDay(),
    updatedAt: chat.updatedAt || Date.now()
  };
}

/**
 * How many saved chats already exist for a country (optionally ignoring one chat id).
 * Drives the HUD "New!" vs "Met 3×" glance badge. Uses the `country` index so a
 * live HUD refresh never has to read every chat's events.
 * @param {string} country ISO-2 country code
 * @param {string|null} excludeChatId chat currently open, so it does not count itself
 * @returns {Promise<number>}
 */
export async function getCountryVisitCount(country, excludeChatId = null) {
  if (!country) return 0;
  const db = await openDB();
  try {
    return await new Promise((resolve) => {
      let count = 0;
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve(count);
        }
      };
      const tx = db.transaction("chats", "readonly");
      const req = tx.objectStore("chats").index("country").openKeyCursor(IDBKeyRange.only(country));
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          finish();
          return;
        }
        if (cursor.primaryKey !== excludeChatId) count++;
        cursor.continue();
      };
      req.onerror = finish;
      tx.onabort = finish;
    });
  } catch {
    const all = await getAllChats();
    return all.filter((c) => c.country === country && c.id !== excludeChatId).length;
  }
}

export async function putPairing(pairing) {
  const db = await openDB();
  const tx = db.transaction("pairings", "readwrite");
  tx.objectStore("pairings").put(pairing);
  await txPromise(tx);
  return pairing;
}

export async function getAllPairings() {
  const db = await openDB();
  const tx = db.transaction("pairings", "readonly");
  const all = await reqPromise(tx.objectStore("pairings").getAll());
  all.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
  return all;
}

export async function importBackup(data) {
  if (!data || typeof data !== "object") {
    throw new Error("Invalid backup file format.");
  }
  const incomingChats = Array.isArray(data.chats) ? data.chats : [];
  const incomingNotes = data.countryNotes && typeof data.countryNotes === "object"
    ? data.countryNotes
    : {};
  const incomingPairings = Array.isArray(data.pairings) ? data.pairings : [];

  // Read current records first so the write transaction performs zero awaits (immune to TransactionInactiveError)
  const [existingChatsArr, existingNotesMap, existingPairingsArr] = await Promise.all([
    getAllChats(),
    getAllCountryNotes(),
    getAllPairings()
  ]);
  const existingById = new Map(existingChatsArr.map((c) => [c.id, c]));
  const existingPairingsById = new Map(existingPairingsArr.map((p) => [p.id, p]));

  const chatsToPut = [];
  const notesToPut = [];
  const pairingsToPut = [];

  for (const chat of incomingChats) {
    if (!chat || typeof chat.id !== "string" || !Array.isArray(chat.events)) continue;
    const existing = existingById.get(chat.id);
    if (!existing) {
      chatsToPut.push(chat);
      existingById.set(chat.id, chat);
      if (!existingPairingsById.has(chat.id)) {
        const p = chatToPairing(chat);
        pairingsToPut.push(p);
        existingPairingsById.set(p.id, p);
      }
    } else if ((chat.updatedAt || 0) > (existing.updatedAt || 0) || chat.events.length > existing.events.length) {
      const mergedTags = Array.from(new Set([...(existing.tags || []), ...(chat.tags || [])]));
      const merged = {
        ...existing,
        ...chat,
        starred: Boolean(existing.starred || chat.starred),
        tags: mergedTags,
        title: chat.title || existing.title || "",
        notes: chat.notes || existing.notes || ""
      };
      chatsToPut.push(merged);
      existingById.set(chat.id, merged);
    }
  }

  for (const p of incomingPairings) {
    if (!p || typeof p.id !== "string") continue;
    const existing = existingPairingsById.get(p.id);
    if (!existing || (p.updatedAt || 0) > (existing.updatedAt || 0)) {
      pairingsToPut.push(p);
      existingPairingsById.set(p.id, p);
    }
  }

  for (const [country, entry] of Object.entries(incomingNotes)) {
    const text = typeof entry === "string" ? entry : entry?.notes;
    if (!country || !text || !text.trim()) continue;
    const existing = existingNotesMap[country];
    if (!existing || (entry?.updatedAt || 0) > (existing.updatedAt || 0)) {
      notesToPut.push({
        country,
        notes: text,
        updatedAt: entry?.updatedAt || Date.now()
      });
    }
  }

  if (chatsToPut.length || notesToPut.length || pairingsToPut.length) {
    const db = await openDB();
    const tx = db.transaction(["chats", "countryNotes", "pairings"], "readwrite");
    const chatStore = tx.objectStore("chats");
    const noteStore = tx.objectStore("countryNotes");
    const pairingStore = tx.objectStore("pairings");
    for (const c of chatsToPut) chatStore.put(c);
    for (const n of notesToPut) noteStore.put(n);
    for (const p of pairingsToPut) pairingStore.put(p);
    await txPromise(tx);
  }

  return { importedChats: chatsToPut.length, mergedNotes: notesToPut.length, importedPairings: pairingsToPut.length };
}

export async function clearAllData() {
  const db = await openDB();
  const tx = db.transaction(["chats", "countryNotes", "pairings"], "readwrite");
  tx.objectStore("chats").clear();
  tx.objectStore("countryNotes").clear();
  tx.objectStore("pairings").clear();
  await txPromise(tx);
}

export async function pruneEmptyChats(saveMode = "any") {
  if (saveMode === "all") return 0;
  const all = await getAllChats();
  const toDelete = all
    .filter((c) => !shouldPersistChat(c, saveMode))
    .map((c) => c.id);
  if (!toDelete.length) return 0;

  const db = await openDB();
  const tx = db.transaction("chats", "readwrite");
  const store = tx.objectStore("chats");
  for (const id of toDelete) store.delete(id);
  await txPromise(tx);
  return toDelete.length;
}

// Merge & remove exact duplicate chats/pairings (e.g. if an old overtaken isolated world replayed events)
export function findDuplicateGroups(items, getSig) {
  const sorted = [...items].sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
  const groups = [];
  for (const item of sorted) {
    const sig = getSig(item);
    let matched = null;
    for (let i = groups.length - 1; i >= 0; i--) {
      const g = groups[i];
      if ((item.startedAt || 0) - (g.startedAt || 0) > 15000) break;
      if (g.sig === sig) {
        matched = g;
        break;
      }
    }
    if (matched) matched.items.push(item);
    else groups.push({ sig, startedAt: item.startedAt || 0, items: [item] });
  }
  return groups.filter((g) => g.items.length > 1);
}

export async function dedupeArchive() {
  const [chats, pairings] = await Promise.all([getAllChats(), getAllPairings()]);
  const chatDupGroups = findDuplicateGroups(
    chats,
    (c) => `${c.country}|${c.pairId ?? ""}|${c.totalMsgCount || 0}|${(c.preview || "").trim()}`
  );
  const pairingDupGroups = findDuplicateGroups(
    pairings,
    (p) => `${p.country}|${p.totalMsgCount || 0}|${p.endReason || ""}|${p.myMsgCount || 0}|${p.theirMsgCount || 0}`
  );

  if (!chatDupGroups.length && !pairingDupGroups.length) {
    return { removedChats: 0, removedPairings: 0 };
  }

  const chatsToPut = [];
  const chatIdsToDelete = new Set();
  const pairingIdsToDelete = new Set();

  for (const g of chatDupGroups) {
    // Prefer canonical UUID-keyed record (not "tab-") and richest metadata/events
    const ranked = [...g.items].sort((a, b) => {
      const aTab = String(a.id).startsWith("tab-") ? 1 : 0;
      const bTab = String(b.id).startsWith("tab-") ? 1 : 0;
      if (aTab !== bTab) return aTab - bTab;
      return (b.events?.length || 0) - (a.events?.length || 0);
    });
    const keeper = { ...ranked[0] };
    const mergedTags = new Set(keeper.tags || []);
    for (const dup of ranked.slice(1)) {
      if (dup.starred) keeper.starred = true;
      if (!keeper.title && dup.title) keeper.title = dup.title;
      if (!keeper.notes && dup.notes) keeper.notes = dup.notes;
      for (const t of dup.tags || []) mergedTags.add(t);
      chatIdsToDelete.add(dup.id);
      pairingIdsToDelete.add(dup.id);
    }
    keeper.tags = Array.from(mergedTags);
    chatsToPut.push(keeper);
  }

  for (const g of pairingDupGroups) {
    const ranked = [...g.items].sort((a, b) => {
      const aTab = String(a.id).startsWith("tab-") ? 1 : 0;
      const bTab = String(b.id).startsWith("tab-") ? 1 : 0;
      if (aTab !== bTab) return aTab - bTab;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
    for (const dup of ranked.slice(1)) {
      pairingIdsToDelete.add(dup.id);
    }
  }

  const db = await openDB();
  const tx = db.transaction(["chats", "pairings"], "readwrite");
  const chatStore = tx.objectStore("chats");
  const pairingStore = tx.objectStore("pairings");
  for (const c of chatsToPut) chatStore.put(c);
  for (const id of chatIdsToDelete) chatStore.delete(id);
  for (const id of pairingIdsToDelete) pairingStore.delete(id);
  await txPromise(tx);

  return { removedChats: chatIdsToDelete.size, removedPairings: pairingIdsToDelete.size };
}

export function shouldPersistChat(chat, saveMode) {
  if (!chat) return false;
  // Always persist if user explicitly starred, titled, tagged, or added notes
  if (chat.starred || (chat.title && chat.title.trim()) || (chat.notes && chat.notes.trim()) || (chat.tags && chat.tags.length > 0)) {
    return true;
  }
  const myCount = chat.myMsgCount || 0;
  const theirCount = chat.theirMsgCount || 0;
  const total = chat.totalMsgCount || (myCount + theirCount);
  const hasPlayedGame = (chat.events || []).some((e) => e.kind === "game");

  // Note: twostrangers.xyz automatically sends a starter icebreaker question (t:"q")
  // on every pairing, so questions alone must NOT save an empty 0-message chat.
  // Games (kind:"game") only happen when someone actively starts one.
  switch (saveMode) {
    case "all":
      return true;
    case "both":
      return (myCount >= 1 && theirCount >= 1) || hasPlayedGame;
    case "min2":
      return total >= 2 || hasPlayedGame;
    case "any":
    default:
      return total >= 1 || hasPlayedGame;
  }
}
