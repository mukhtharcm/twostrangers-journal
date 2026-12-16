// Live Chat Translator: pure, dependency-free engine.
//
// Everything here is side-effect free and portable: no chrome.* APIs, no DOM, no
// Node-only imports (no `node:` / `fs` / `process`). The same module is imported by
// the MV3 service worker, the extension UI pages (settings + journal reader) and the
// Node test suite. Networking is injected (`fetchImpl`) so callers control the wire.
//
// Providers are plain OpenAI-compatible `/chat/completions` endpoints: Ollama Cloud,
// Local Ollama, OpenAI, OpenRouter, Groq, any custom base URL, plus Chrome's
// on-device translator (no HTTP at all — handled by the caller).

export const TRANSLATOR_PRESETS = {
  ollama_cloud: {
    id: "ollama_cloud",
    label: "Ollama Cloud",
    baseUrl: "https://ollama.com/v1",
    defaultModel: "deepseek-v3.2",
    requiresKey: true,
    keyPlaceholder: "Ollama Cloud API key"
  },
  local_ollama: {
    id: "local_ollama",
    label: "Local Ollama",
    baseUrl: "http://localhost:11434/v1",
    defaultModel: "qwen2.5:7b",
    requiresKey: false,
    keyPlaceholder: "Optional (not needed locally)"
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    requiresKey: true,
    keyPlaceholder: "sk-..."
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-4o-mini",
    requiresKey: true,
    keyPlaceholder: "sk-or-..."
  },
  groq: {
    id: "groq",
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile",
    requiresKey: true,
    keyPlaceholder: "gsk_..."
  },
  custom: {
    id: "custom",
    label: "Custom OpenAI-Compatible",
    baseUrl: "",
    defaultModel: "",
    requiresKey: false,
    keyPlaceholder: "API key (if required)"
  },
  chrome: {
    id: "chrome",
    label: "Chrome On-Device (Offline)",
    baseUrl: "",
    defaultModel: "",
    requiresKey: false,
    keyPlaceholder: "No API key needed"
  }
};

export const AUTO_TRANSLATE_OUTGOING_MODES = ["off", "first", "all"];

export const DEFAULT_TRANSLATOR_SETTINGS = {
  provider: "ollama_cloud",
  baseUrl: "https://ollama.com/v1",
  apiKey: "",
  model: "deepseek-v3.2",
  myLanguage: "en",
  autoTranslateOutgoing: "off"
};

export const SUPPORTED_LANGUAGES = [
  { code: "en", name: "English", nativeName: "English" },
  { code: "zh", name: "Chinese", nativeName: "中文" },
  { code: "es", name: "Spanish", nativeName: "Español" },
  { code: "pt", name: "Portuguese", nativeName: "Português" },
  { code: "ar", name: "Arabic", nativeName: "العربية" },
  { code: "hi", name: "Hindi", nativeName: "हिन्दी" },
  { code: "ml", name: "Malayalam", nativeName: "മലയാളം" },
  { code: "ur", name: "Urdu", nativeName: "اردو" },
  { code: "bn", name: "Bengali", nativeName: "বাংলা" },
  { code: "ja", name: "Japanese", nativeName: "日本語" },
  { code: "ko", name: "Korean", nativeName: "한국어" },
  { code: "fr", name: "French", nativeName: "Français" },
  { code: "de", name: "German", nativeName: "Deutsch" },
  { code: "it", name: "Italian", nativeName: "Italiano" },
  { code: "ru", name: "Russian", nativeName: "Русский" },
  { code: "tr", name: "Turkish", nativeName: "Türkçe" },
  { code: "id", name: "Indonesian", nativeName: "Bahasa Indonesia" },
  { code: "ms", name: "Malay", nativeName: "Bahasa Melayu" },
  { code: "vi", name: "Vietnamese", nativeName: "Tiếng Việt" },
  { code: "th", name: "Thai", nativeName: "ไทย" },
  { code: "tl", name: "Tagalog / Filipino", nativeName: "Tagalog" },
  { code: "nl", name: "Dutch", nativeName: "Nederlands" },
  { code: "pl", name: "Polish", nativeName: "Polski" },
  { code: "uk", name: "Ukrainian", nativeName: "Українська" },
  { code: "sv", name: "Swedish", nativeName: "Svenska" },
  { code: "ro", name: "Romanian", nativeName: "Română" },
  { code: "el", name: "Greek", nativeName: "Ελληνικά" },
  { code: "he", name: "Hebrew", nativeName: "עברית" },
  { code: "fa", name: "Persian", nativeName: "فارسی" },
  { code: "ne", name: "Nepali", nativeName: "नेपाली" },
  { code: "sw", name: "Swahili", nativeName: "Kiswahili" },
  { code: "ta", name: "Tamil", nativeName: "தமிழ்" }
];

// ISO-3166 alpha-2 -> most likely chat language. Only codes present in
// SUPPORTED_LANGUAGES are used, so every lookup resolves to a real language entry;
// countries whose main language we do not ship fall back to a sensible neighbour.
export const COUNTRY_LANGUAGES = {
  // English
  US: "en", GB: "en", CA: "en", AU: "en", NZ: "en", IE: "en", ZA: "en", NG: "en",
  GH: "en", ZW: "en", SG: "en", JM: "en", TT: "en", BS: "en", BB: "en", BZ: "en",
  GY: "en", FJ: "en", PG: "en", MT: "en", LR: "en", SL: "en", GM: "en", BW: "en",
  MW: "en", ZM: "en", LS: "en", SZ: "en", MU: "en", SC: "en", NA: "en", SS: "en",
  AG: "en", DM: "en", GD: "en", KN: "en", LC: "en", VC: "en", AI: "en", VG: "en",
  KY: "en", TC: "en", MS: "en", BM: "en", GI: "en", PR: "en", GU: "en", VI: "en",
  // Chinese
  CN: "zh", TW: "zh", HK: "zh", MO: "zh",
  // Japanese / Korean
  JP: "ja", KR: "ko", KP: "ko",
  // Portuguese
  BR: "pt", PT: "pt", AO: "pt", MZ: "pt", CV: "pt", GW: "pt", ST: "pt", TL: "pt",
  // Spanish
  ES: "es", MX: "es", AR: "es", CO: "es", CL: "es", PE: "es", VE: "es", EC: "es",
  BO: "es", PY: "es", UY: "es", CR: "es", PA: "es", DO: "es", GT: "es", HN: "es",
  SV: "es", NI: "es", CU: "es", GQ: "es", AD: "es",
  // Arabic
  SA: "ar", AE: "ar", EG: "ar", MA: "ar", DZ: "ar", TN: "ar", LY: "ar", IQ: "ar",
  JO: "ar", KW: "ar", QA: "ar", BH: "ar", OM: "ar", YE: "ar", LB: "ar", SY: "ar",
  SD: "ar", PS: "ar", MR: "ar",
  // French
  FR: "fr", MC: "fr", LU: "fr", SN: "fr", CI: "fr", CM: "fr", BF: "fr", ML: "fr",
  NE: "fr", TD: "fr", GA: "fr", CG: "fr", CD: "fr", MG: "fr", DJ: "fr", KM: "fr",
  HT: "fr", VU: "fr", GN: "fr", TG: "fr", BJ: "fr", CF: "fr", BI: "fr",
  // German
  DE: "de", AT: "de", CH: "de", LI: "de",
  // Italian
  IT: "it", SM: "it", VA: "it",
  // Dutch
  NL: "nl", BE: "nl", SR: "nl", AW: "nl", CW: "nl", SX: "nl",
  // Nordic / Eastern Europe
  SE: "sv", PL: "pl", RO: "ro", MD: "ro", GR: "el", CY: "el", UA: "uk", RU: "ru",
  BY: "ru", KZ: "ru", KG: "ru", TM: "ru",
  // Middle East / Central Asia
  IL: "he", IR: "fa", AF: "fa", TJ: "fa",
  // South Asia
  PK: "ur", BD: "bn", NP: "ne", IN: "hi", LK: "ta", BT: "ne", MV: "en",
  // Southeast Asia
  ID: "id", MY: "ms", BN: "ms", VN: "vi", TH: "th", PH: "tl", KH: "en", LA: "th",
  MM: "en",
  // Africa (Swahili belt)
  KE: "sw", TZ: "sw", UG: "sw", RW: "sw", SO: "sw", ET: "sw", ER: "sw",
  // Turkey
  TR: "tr"
};

const LANGUAGE_BY_CODE = new Map(
  SUPPORTED_LANGUAGES.map((entry) => [entry.code.toLowerCase(), entry])
);

const ENGLISH = Object.freeze({ code: "en", name: "English", nativeName: "English" });

/** Short universal chat tokens that are not worth a round trip when reading English. */
const UNIVERSAL_TOKENS = new Set([
  "ok", "okay", "lol", "lmao", "haha", "hehe", "hmm", "bruh", "bro", "hi", "hey",
  "bye", "yo", "ty", "thx", "np", "idk", "wtf", "omg", "fr", "tbh", "gn", "gm",
  "yup", "yep", "nah", "no", "yes"
]);

// Deliberately NOT in the list: "kkk". It reads as laughter in Brazil but as
// something else entirely in English, so it must always go through translation.

const MAX_CONTEXT_MESSAGES = 10;
const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;

function asString(value) {
  if (typeof value === "string") return value;
  if (value == null) return "";
  return String(value);
}

function trimTrailingSlashes(value) {
  return asString(value).trim().replace(/\/+$/, "");
}

function normalizeLanguageCode(raw, fallback = "en") {
  const code = asString(raw).trim();
  if (!code) return fallback;
  return code.toLowerCase().replace(/_/g, "-").split("-")[0] || fallback;
}

/** Parses an http(s) URL, returning null for anything else (empty, file:, chrome:, garbage). */
function parseHttpUrl(value) {
  const raw = asString(value).trim();
  if (!raw) return null;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (!parsed.hostname) return null;
  return parsed;
}

/** Language entry for a code; accepts "zh-CN", "pt_BR", "EN", falls back to the raw code. */
export function getLanguageInfo(code) {
  const raw = asString(code).trim();
  if (!raw) return { ...ENGLISH };
  const normalized = raw.toLowerCase().replace(/_/g, "-");
  const direct = LANGUAGE_BY_CODE.get(normalized);
  if (direct) return { ...direct };
  const prefix = normalized.split("-")[0];
  const byPrefix = LANGUAGE_BY_CODE.get(prefix);
  if (byPrefix) return { ...byPrefix };
  return { code: raw, name: raw, nativeName: raw };
}

/** Best-guess chat language for an ISO-2 country code; English when unknown. */
export function getDefaultLanguageForCountry(countryCode) {
  const raw = asString(countryCode).trim().toUpperCase();
  if (!raw) return { ...ENGLISH };
  const iso2 = raw.slice(0, 2);
  const langCode = COUNTRY_LANGUAGES[iso2];
  return getLanguageInfo(langCode || "en");
}

/**
 * Fills gaps in a stored settings object and returns a clean, total config.
 * Unknown providers fall back to Ollama Cloud; empty base URL / model inherit the
 * preset's defaults so switching provider never leaves a stale endpoint behind.
 */
export function normalizeTranslatorConfig(raw) {
  const input = raw && typeof raw === "object" ? raw : {};
  const merged = { ...DEFAULT_TRANSLATOR_SETTINGS, ...input };

  const providerId = asString(merged.provider).trim();
  const provider = TRANSLATOR_PRESETS[providerId] ? providerId : "ollama_cloud";
  const preset = TRANSLATOR_PRESETS[provider];

  let baseUrl = trimTrailingSlashes(merged.baseUrl);
  // A stale copy of the default Ollama endpoint means the provider was switched
  // but the URL was never refreshed (settings migrate older payloads this way).
  if (!baseUrl || (provider !== "ollama_cloud" && baseUrl === DEFAULT_TRANSLATOR_SETTINGS.baseUrl)) {
    baseUrl = trimTrailingSlashes(preset.baseUrl);
  }

  const model = asString(merged.model).trim() || asString(preset.defaultModel).trim();

  const rawOutgoing = asString(merged.autoTranslateOutgoing).trim().toLowerCase();
  const autoTranslateOutgoing = AUTO_TRANSLATE_OUTGOING_MODES.includes(rawOutgoing)
    ? rawOutgoing
    : DEFAULT_TRANSLATOR_SETTINGS.autoTranslateOutgoing;

  return {
    provider,
    baseUrl,
    apiKey: asString(merged.apiKey).trim(),
    model,
    myLanguage: normalizeLanguageCode(merged.myLanguage, DEFAULT_TRANSLATOR_SETTINGS.myLanguage),
    autoTranslateOutgoing
  };
}

/**
 * Pure gate for auto-translating an outgoing draft before it is sent.
 * Returns true only when translation should run: configured, mode allows it, the
 * peer's language differs from mine, the draft has translatable text, and the
 * draft was not already translated manually (Option+T / Alt+T).
 */
export function shouldAutoTranslateOutgoing({
  mode,
  hasSentFirst = false,
  configured = false,
  myLanguage = "en",
  peerLanguage = "",
  text = "",
  alreadyTranslated = false
} = {}) {
  if (!configured) return false;
  if (alreadyTranslated) return false;

  const normalizedMode = asString(mode).trim().toLowerCase();
  if (normalizedMode === "first") {
    if (hasSentFirst) return false;
  } else if (normalizedMode !== "all") {
    return false;
  }

  const peerRaw = asString(peerLanguage).trim();
  if (!peerRaw) return false;
  const mine = normalizeLanguageCode(myLanguage, "en");
  const peer = normalizeLanguageCode(peerRaw, "en");
  if (peer === mine) return false;

  if (shouldSkipTranslation(text, peer)) return false;
  return true;
}

/** `https://ollama.com/v1` -> `https://ollama.com/v1/chat/completions` (idempotent). */
export function buildCompletionsUrl(baseUrl) {
  const parsed = parseHttpUrl(baseUrl);
  if (!parsed) return "";
  const path = parsed.pathname.replace(/\/+$/, "");
  parsed.pathname = /\/chat\/completions$/i.test(path) ? path : `${path}/chat/completions`;
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString();
}

/** `https://ollama.com/v1` -> `https://ollama.com/*` for chrome.permissions.request. */
export function getOriginPattern(baseUrl) {
  const parsed = parseHttpUrl(baseUrl);
  if (!parsed) return "";
  return `${parsed.origin}/*`;
}

/**
 * Removes reasoning-model chatter: closed and unclosed `think` blocks, then a pair of
 * wrapping straight/curly double quotes that the model added around its whole answer.
 * Quotes inside the text are always kept, and `sourceText` (the message that was sent)
 * protects a message the sender had deliberately wrapped in quotes themselves.
 */
export function stripReasoningTags(text, sourceText = "") {
  let out = asString(text);
  out = out.replace(/<think\b[^>]*>[\s\S]*?<\/think\s*>/gi, "");
  out = out.replace(/<think\b[^>]*>[\s\S]*$/i, "");
  out = out.replace(/[ \t]{2,}/g, " ").trim();

  const wrappedStraight = out.length >= 2 && out.startsWith('"') && out.endsWith('"');
  const wrappedCurly = out.length >= 2 && out.startsWith("“") && out.endsWith("”");
  const source = asString(sourceText).trim();
  const sourceWasWrapped =
    (source.length >= 2 && source.startsWith('"') && source.endsWith('"')) ||
    (source.length >= 2 && source.startsWith("“") && source.endsWith("”"));

  if (!sourceWasWrapped && (wrappedStraight || wrappedCurly)) {
    out = out.slice(1, -1).trim();
  }
  return out;
}

/** True when a message carries nothing worth sending to a model. */
export function shouldSkipTranslation(text, targetLangCode) {
  const raw = asString(text).trim();
  if (!raw) return true;

  const withoutUrls = raw.replace(URL_PATTERN, " ").trim();
  const letters = withoutUrls.match(/\p{L}/gu) || [];
  if (letters.length <= 1) return true; // numbers, punctuation, emoji, bare links, "?"

  // Only for English readers: a handful of tokens everyone in a chat already knows.
  if (normalizeLanguageCode(targetLangCode, "") === "en") {
    const token = withoutUrls.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    if (UNIVERSAL_TOKENS.has(token)) return true;
    if (/^h(ah)+a?$/.test(token)) return true; // haha, hahaha, hahahaha...
  }
  return false;
}

/**
 * Chat-completion payload for one message.
 * `context` is reference material only: the prompt keeps it in its own block so the
 * model resolves pronouns and slang without re-translating (or echoing) earlier lines.
 */
export function buildTranslateMessages({ text, targetLang, sourceLang = "auto", context = [], replyToText = "" } = {}) {
  const target = getLanguageInfo(targetLang || "en");
  const message = asString(text);
  const source = normalizeLanguageCode(sourceLang, "auto");
  const hasExplicitSource = source !== "auto" && Boolean(sourceLang);

  const rules = [
    `You translate chat messages into ${target.name} (${target.code}).`,
    "",
    "Rules:",
    "- Translate casual, online chat messages the way a native speaker would text a friend. Never formalize or sanitize them.",
    "- Preserve tone, register, internet slang, and emojis exactly as they feel in the target language.",
    "- Keep it concise. Never add commentary, alternatives, romanization, or notes.",
    "- Keep names, @handles, links, numbers, and code unchanged.",
    "- If the message is already in the target language, return it unchanged."
  ];
  if (hasExplicitSource) {
    rules.push(`- The message is written in ${getLanguageInfo(source).name}.`);
  }
  rules.push(
    "",
    "Output ONLY the translation: no quotes, no prefixes like \"Translation:\", no explanations."
  );

  const system = rules.join("\n");

  const contextLines = [];
  if (Array.isArray(context)) {
    for (const item of context) {
      if (!item || typeof item !== "object") continue;
      const line = asString(item.text).trim();
      if (!line) continue;
      const who = item.sender === "me" ? "me" : "them";
      contextLines.push(`${who}: ${line}`);
    }
  }
  const recent = contextLines.slice(-MAX_CONTEXT_MESSAGES);
  const replyQuote = asString(replyToText).replace(/\s+/g, " ").trim().slice(0, 240);

  let user;
  if (recent.length || replyQuote) {
    const parts = [];
    if (recent.length) {
      parts.push(
        "Recent context (for reference only — do NOT translate or repeat these):",
        ...recent,
        ""
      );
    }
    if (replyQuote) {
      parts.push(
        `Replying directly to this earlier message (reference only — do NOT translate): "${replyQuote}"`,
        ""
      );
    }
    parts.push("Translate ONLY this message:", message);
    user = parts.join("\n");
  } else {
    user = [`Translate this message into ${target.name}:`, "", message].join("\n");
  }

  return [
    { role: "system", content: system },
    { role: "user", content: user }
  ];
}

function extractContent(data) {
  if (!data || typeof data !== "object") return "";
  const choiceContent = data?.choices?.[0]?.message?.content;
  if (typeof choiceContent === "string") return choiceContent;
  if (Array.isArray(choiceContent)) {
    return choiceContent
      .map((part) => (typeof part === "string" ? part : asString(part?.text)))
      .join(" ");
  }
  // Native Ollama `/api/chat` shape, in case a custom base URL points there.
  const fallback = data?.message?.content;
  if (typeof fallback === "string") return fallback;
  if (Array.isArray(fallback)) {
    return fallback.map((part) => asString(part?.text)).join(" ");
  }
  return "";
}

function errorMessageFrom(data, response) {
  const detail =
    asString(data?.error?.message) ||
    asString(data?.error) ||
    asString(data?.message) ||
    asString(response?.statusText) ||
    "Request failed";
  return detail.trim();
}

/**
 * One translation round trip against an OpenAI-compatible `/chat/completions` endpoint.
 * Resolves `{ translated, model }`; throws readable Errors for config, HTTP, network
 * and timeout failures. `fetchImpl` and `timeoutMs` are injectable for tests.
 */
export async function translateViaOpenAI({
  config,
  text,
  targetLang,
  sourceLang = "auto",
  context = [],
  replyToText = "",
  fetchImpl = globalThis.fetch,
  timeoutMs = 15000
} = {}) {
  const cfg = normalizeTranslatorConfig(config);
  const preset = TRANSLATOR_PRESETS[cfg.provider];

  if (cfg.provider === "chrome") {
    throw new Error("The Chrome on-device provider does not use HTTP requests.");
  }

  const url = buildCompletionsUrl(cfg.baseUrl);
  if (!url) {
    throw new Error(
      `Translator base URL is invalid for ${preset.label}. Use an http(s) URL such as https://ollama.com/v1.`
    );
  }
  if (!cfg.model) {
    throw new Error(`A model name is required for ${preset.label}.`);
  }
  if (preset.requiresKey && !cfg.apiKey) {
    throw new Error(`API key is required for ${preset.label}. Add it in Settings → Translator.`);
  }

  const doFetch = typeof fetchImpl === "function" ? fetchImpl : globalThis.fetch;
  if (typeof doFetch !== "function") {
    throw new Error("fetch is not available in this environment.");
  }

  const headers = { "Content-Type": "application/json" };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

  const body = JSON.stringify({
    model: cfg.model,
    messages: buildTranslateMessages({ text, targetLang, sourceLang, context, replyToText }),
    temperature: 0.2,
    max_tokens: 400
  });

  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const limit = Number(timeoutMs) > 0 ? Number(timeoutMs) : 15000;
  let timer = null;
  if (controller && typeof setTimeout === "function") {
    timer = setTimeout(() => controller.abort(), limit);
  }

  let response;
  try {
    response = await doFetch(url, {
      method: "POST",
      headers,
      body,
      signal: controller ? controller.signal : undefined
    });
  } catch (err) {
    const aborted = controller?.signal?.aborted || err?.name === "AbortError";
    if (aborted) throw new Error(`Translation timed out after ${limit}ms. Try again or pick a faster model.`);
    const reason = asString(err?.message) || asString(err) || "unknown error";
    throw new Error(`Translation request failed: ${reason}`);
  } finally {
    if (timer) clearTimeout(timer);
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${errorMessageFrom(data, response)}`);
  }

  const translated = stripReasoningTags(extractContent(data), asString(text).trim());
  if (!translated) {
    throw new Error("The translator returned an empty reply. Try again or pick another model.");
  }
  return { translated, model: asString(data?.model) || cfg.model };
}
