import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  TRANSLATOR_PRESETS,
  DEFAULT_TRANSLATOR_SETTINGS,
  SUPPORTED_LANGUAGES,
  COUNTRY_LANGUAGES,
  getLanguageInfo,
  getDefaultLanguageForCountry,
  normalizeTranslatorConfig,
  shouldAutoTranslateOutgoing,
  AUTO_TRANSLATE_OUTGOING_MODES,
  buildCompletionsUrl,
  getOriginPattern,
  stripReasoningTags,
  shouldSkipTranslation,
  buildTranslateMessages,
  translateViaOpenAI
} from "../src/shared/translator.js";

const SOURCE_PATH = fileURLToPath(new URL("../src/shared/translator.js", import.meta.url));

const ok = (payload, init = {}, extra = {}) => ({
  ok: true,
  status: init.status ?? 200,
  statusText: init.statusText ?? "OK",
  json: async () => payload,
  ...extra
});

const chatPayload = (content, model = "deepseek-v3.2") => ({
  id: "chatcmpl-1",
  object: "chat.completion",
  model,
  choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }]
});

/** fetch stand-in that records the call and resolves with a canned response. */
function recordingFetch(response) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return response;
  };
  fn.calls = calls;
  return fn;
}

// ---------------------------------------------------------------------------
// Module hygiene
// ---------------------------------------------------------------------------

test("translator module stays portable: no node-only or chrome-only imports", () => {
  const source = readFileSync(SOURCE_PATH, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
  assert.equal(/from\s+["']node:/.test(source), false, "must not import node: modules");
  assert.equal(/\brequire\s*\(/.test(source), false, "must not use require()");
  assert.equal(/from\s+["'](?:fs|path|os|http|https|crypto)["']/.test(source), false);
  assert.equal(/\bchrome\s*\./.test(source), false, "must not call chrome.* APIs");
  assert.equal(/\bdocument\s*\./.test(source), false, "must not touch the DOM");
  assert.equal(/\bprocess\s*\./.test(source), false, "must not read process");
});

// ---------------------------------------------------------------------------
// Presets and defaults
// ---------------------------------------------------------------------------

test("TRANSLATOR_PRESETS covers every shipped provider with a matching id", () => {
  const expected = ["ollama_cloud", "local_ollama", "openai", "openrouter", "groq", "custom", "chrome"];
  assert.deepEqual(Object.keys(TRANSLATOR_PRESETS).sort(), [...expected].sort());
  for (const key of expected) {
    const preset = TRANSLATOR_PRESETS[key];
    assert.equal(preset.id, key, `${key}.id must match its key`);
    assert.equal(typeof preset.label, "string");
    assert.equal(typeof preset.baseUrl, "string");
    assert.equal(typeof preset.defaultModel, "string");
    assert.equal(typeof preset.requiresKey, "boolean");
    assert.equal(typeof preset.keyPlaceholder, "string");
    for (const field of Object.keys(preset)) {
      assert.ok(TRANSLATOR_PRESETS[key][field] !== undefined);
    }
  }
});

test("presets keep their documented endpoints, models and key requirements", () => {
  assert.equal(TRANSLATOR_PRESETS.ollama_cloud.baseUrl, "https://ollama.com/v1");
  assert.equal(TRANSLATOR_PRESETS.ollama_cloud.defaultModel, "deepseek-v3.2");
  assert.equal(TRANSLATOR_PRESETS.ollama_cloud.requiresKey, true);

  assert.equal(TRANSLATOR_PRESETS.local_ollama.baseUrl, "http://localhost:11434/v1");
  assert.equal(TRANSLATOR_PRESETS.local_ollama.requiresKey, false);

  assert.equal(TRANSLATOR_PRESETS.openai.baseUrl, "https://api.openai.com/v1");
  assert.equal(TRANSLATOR_PRESETS.openai.defaultModel, "gpt-4o-mini");

  assert.equal(TRANSLATOR_PRESETS.openrouter.baseUrl, "https://openrouter.ai/api/v1");
  assert.equal(TRANSLATOR_PRESETS.groq.baseUrl, "https://api.groq.com/openai/v1");

  assert.equal(TRANSLATOR_PRESETS.custom.baseUrl, "");
  assert.equal(TRANSLATOR_PRESETS.custom.requiresKey, false);

  assert.equal(TRANSLATOR_PRESETS.chrome.baseUrl, "");
  assert.equal(TRANSLATOR_PRESETS.chrome.requiresKey, false);
});

test("DEFAULT_TRANSLATOR_SETTINGS points at Ollama Cloud and English", () => {
  assert.deepEqual(DEFAULT_TRANSLATOR_SETTINGS, {
    provider: "ollama_cloud",
    baseUrl: "https://ollama.com/v1",
    apiKey: "",
    model: "deepseek-v3.2",
    myLanguage: "en",
    autoTranslateOutgoing: "off"
  });
  // Mutating the export must not be possible to rely on elsewhere: copies are what matter.
  const copy = { ...DEFAULT_TRANSLATOR_SETTINGS };
  copy.myLanguage = "es";
  assert.equal(DEFAULT_TRANSLATOR_SETTINGS.myLanguage, "en");
});

// ---------------------------------------------------------------------------
// Languages
// ---------------------------------------------------------------------------

test("SUPPORTED_LANGUAGES ships at least 30 unique, complete entries", () => {
  assert.ok(SUPPORTED_LANGUAGES.length >= 30, `expected >= 30 languages, got ${SUPPORTED_LANGUAGES.length}`);
  const codes = SUPPORTED_LANGUAGES.map((l) => l.code);
  assert.equal(new Set(codes).size, codes.length, "language codes must be unique");
  for (const lang of SUPPORTED_LANGUAGES) {
    assert.equal(typeof lang.code, "string");
    assert.ok(lang.code.length >= 2);
    assert.ok(lang.name.trim().length > 0);
    assert.ok(lang.nativeName.trim().length > 0);
  }
  const required = [
    "en", "zh", "es", "pt", "ar", "hi", "ml", "ur", "bn", "ja", "ko", "fr", "de",
    "it", "ru", "tr", "id", "ms", "vi", "th", "tl", "nl", "pl", "uk", "sv", "ro",
    "el", "he", "fa", "ne", "sw", "ta"
  ];
  for (const code of required) assert.ok(codes.includes(code), `missing language ${code}`);
});

test("SUPPORTED_LANGUAGES carries the right display names", () => {
  assert.deepEqual(getLanguageInfo("ml"), { code: "ml", name: "Malayalam", nativeName: "മലയാളം" });
  assert.deepEqual(getLanguageInfo("ja"), { code: "ja", name: "Japanese", nativeName: "日本語" });
  assert.equal(getLanguageInfo("tl").name, "Tagalog / Filipino");
  assert.equal(getLanguageInfo("en").name, "English");
});

test("COUNTRY_LANGUAGES maps at least 120 countries to supported languages", () => {
  const keys = Object.keys(COUNTRY_LANGUAGES);
  assert.ok(keys.length >= 120, `expected >= 120 countries, got ${keys.length}`);
  const supported = new Set(SUPPORTED_LANGUAGES.map((l) => l.code));
  for (const key of keys) {
    assert.match(key, /^[A-Z]{2}$/, `country key ${key} must be ISO-2 uppercase`);
    assert.ok(supported.has(COUNTRY_LANGUAGES[key]), `${key} maps to unsupported language ${COUNTRY_LANGUAGES[key]}`);
  }
});

test("COUNTRY_LANGUAGES covers the documented examples", () => {
  const expected = {
    CN: "zh", TW: "zh", HK: "zh", JP: "ja", KR: "ko", BR: "pt", PT: "pt", AR: "es",
    MX: "es", ES: "es", CO: "es", CL: "es", PE: "es", TR: "tr", RU: "ru", UA: "uk",
    SA: "ar", AE: "ar", EG: "ar", MA: "ar", DZ: "ar", IQ: "ar", JO: "ar", KW: "ar",
    QA: "ar", LB: "ar", FR: "fr", DE: "de", AT: "de", CH: "de", IT: "it", NL: "nl",
    BE: "nl", PL: "pl", SE: "sv", RO: "ro", GR: "el", IL: "he", IR: "fa", AF: "fa",
    PK: "ur", BD: "bn", NP: "ne", IN: "hi", ID: "id", MY: "ms", VN: "vi", TH: "th",
    PH: "tl", US: "en", GB: "en", CA: "en", AU: "en", NZ: "en", IE: "en", NG: "en",
    ZA: "en", ZW: "en", KE: "sw", SG: "en"
  };
  for (const [country, lang] of Object.entries(expected)) {
    assert.equal(COUNTRY_LANGUAGES[country], lang, `${country} should map to ${lang}`);
  }
});

test("getLanguageInfo is case-insensitive and falls back to the prefix", () => {
  assert.equal(getLanguageInfo("en").name, "English");
  assert.equal(getLanguageInfo("EN").code, "en");
  assert.equal(getLanguageInfo("En").name, "English");
  assert.equal(getLanguageInfo("zh-CN").code, "zh");
  assert.equal(getLanguageInfo("zh-Hant-TW").code, "zh");
  assert.equal(getLanguageInfo("pt_BR").code, "pt");
  assert.equal(getLanguageInfo("es-419").code, "es");
});

test("getLanguageInfo echoes unknown codes and defaults to English", () => {
  assert.deepEqual(getLanguageInfo(undefined), { code: "en", name: "English", nativeName: "English" });
  assert.deepEqual(getLanguageInfo(""), { code: "en", name: "English", nativeName: "English" });
  assert.deepEqual(getLanguageInfo(null), { code: "en", name: "English", nativeName: "English" });
  assert.deepEqual(getLanguageInfo("xx"), { code: "xx", name: "xx", nativeName: "xx" });
  assert.deepEqual(getLanguageInfo("Klingon"), { code: "Klingon", name: "Klingon", nativeName: "Klingon" });
});

test("getLanguageInfo returns fresh objects, not the shared table entries", () => {
  const a = getLanguageInfo("en");
  a.name = "Mutated";
  assert.equal(getLanguageInfo("en").name, "English");
  assert.equal(SUPPORTED_LANGUAGES.find((l) => l.code === "en").name, "English");
});

test("getDefaultLanguageForCountry resolves the documented countries", () => {
  assert.equal(getDefaultLanguageForCountry("CN").code, "zh");
  assert.equal(getDefaultLanguageForCountry("BR").code, "pt");
  assert.equal(getDefaultLanguageForCountry("JP").code, "ja");
  assert.equal(getDefaultLanguageForCountry("AR").code, "es");
  assert.equal(getDefaultLanguageForCountry("TR").code, "tr");
  assert.equal(getDefaultLanguageForCountry("SA").code, "ar");
  assert.equal(getDefaultLanguageForCountry("US").code, "en");
  assert.equal(getDefaultLanguageForCountry("IN").code, "hi");
  assert.equal(getDefaultLanguageForCountry("KE").code, "sw");
});

test("getDefaultLanguageForCountry is tolerant and defaults to English", () => {
  assert.deepEqual(getDefaultLanguageForCountry("ZZ"), { code: "en", name: "English", nativeName: "English" });
  assert.deepEqual(getDefaultLanguageForCountry(undefined), { code: "en", name: "English", nativeName: "English" });
  assert.deepEqual(getDefaultLanguageForCountry(""), { code: "en", name: "English", nativeName: "English" });
  assert.equal(getDefaultLanguageForCountry("br").code, "pt");
  assert.equal(getDefaultLanguageForCountry(" jp ").code, "ja");
  // Returns a full language entry, not a bare code.
  assert.equal(getDefaultLanguageForCountry("MX").name, "Spanish");
});

// ---------------------------------------------------------------------------
// Config normalization
// ---------------------------------------------------------------------------

test("normalizeTranslatorConfig fills the defaults from nothing", () => {
  assert.deepEqual(normalizeTranslatorConfig(), { ...DEFAULT_TRANSLATOR_SETTINGS });
  assert.deepEqual(normalizeTranslatorConfig(null), { ...DEFAULT_TRANSLATOR_SETTINGS });
  assert.deepEqual(normalizeTranslatorConfig("garbage"), { ...DEFAULT_TRANSLATOR_SETTINGS });
  assert.deepEqual(normalizeTranslatorConfig({}), { ...DEFAULT_TRANSLATOR_SETTINGS });
});

test("normalizeTranslatorConfig rejects unknown providers", () => {
  assert.equal(normalizeTranslatorConfig({ provider: "anthropic" }).provider, "ollama_cloud");
  assert.equal(normalizeTranslatorConfig({ provider: "" }).provider, "ollama_cloud");
  assert.equal(normalizeTranslatorConfig({ provider: 42 }).provider, "ollama_cloud");
  assert.equal(normalizeTranslatorConfig({ provider: " groq " }).provider, "groq");
});

test("normalizeTranslatorConfig trims values and strips trailing slashes", () => {
  const cfg = normalizeTranslatorConfig({
    provider: "openai",
    baseUrl: "  https://api.openai.com/v1///  ",
    apiKey: "  sk-abc  ",
    model: "  gpt-4o-mini  ",
    myLanguage: "  es  "
  });
  assert.equal(cfg.baseUrl, "https://api.openai.com/v1");
  assert.equal(cfg.apiKey, "sk-abc");
  assert.equal(cfg.model, "gpt-4o-mini");
  assert.equal(cfg.myLanguage, "es");
});

test("normalizeTranslatorConfig inherits the preset URL/model when they are missing", () => {
  const local = normalizeTranslatorConfig({ provider: "local_ollama", baseUrl: "", model: "" });
  assert.equal(local.baseUrl, "http://localhost:11434/v1");
  assert.equal(local.model, "qwen2.5:7b");

  const openai = normalizeTranslatorConfig({ provider: "openai", baseUrl: "", model: "" });
  assert.equal(openai.baseUrl, "https://api.openai.com/v1");
  assert.equal(openai.model, "gpt-4o-mini");

  // A stale copy of the Ollama endpoint after switching provider is replaced.
  const switched = normalizeTranslatorConfig({ provider: "groq" });
  assert.equal(switched.baseUrl, "https://api.groq.com/openai/v1");
  assert.equal(switched.model, "deepseek-v3.2", "an explicitly stored model is never overwritten");
});

test("normalizeTranslatorConfig keeps custom URLs and allows a blank local key", () => {
  const custom = normalizeTranslatorConfig({
    provider: "custom",
    baseUrl: "http://192.168.1.9:8080/v1",
    model: "my-model",
    apiKey: ""
  });
  assert.equal(custom.provider, "custom");
  assert.equal(custom.baseUrl, "http://192.168.1.9:8080/v1");
  assert.equal(custom.model, "my-model");
  assert.equal(custom.apiKey, "");

  const local = normalizeTranslatorConfig({ provider: "local_ollama" });
  assert.equal(local.apiKey, "");
});

test("normalizeTranslatorConfig normalizes myLanguage", () => {
  assert.equal(normalizeTranslatorConfig({ myLanguage: "EN-us" }).myLanguage, "en");
  assert.equal(normalizeTranslatorConfig({ myLanguage: "pt_BR" }).myLanguage, "pt");
  assert.equal(normalizeTranslatorConfig({ myLanguage: "" }).myLanguage, "en");
  assert.equal(normalizeTranslatorConfig({ myLanguage: null }).myLanguage, "en");
});

test("normalizeTranslatorConfig validates autoTranslateOutgoing", () => {
  assert.deepEqual(AUTO_TRANSLATE_OUTGOING_MODES, ["off", "first", "all"]);
  assert.equal(normalizeTranslatorConfig().autoTranslateOutgoing, "off");
  assert.equal(normalizeTranslatorConfig({ autoTranslateOutgoing: "off" }).autoTranslateOutgoing, "off");
  assert.equal(normalizeTranslatorConfig({ autoTranslateOutgoing: "first" }).autoTranslateOutgoing, "first");
  assert.equal(normalizeTranslatorConfig({ autoTranslateOutgoing: "all" }).autoTranslateOutgoing, "all");
  assert.equal(normalizeTranslatorConfig({ autoTranslateOutgoing: " ALL " }).autoTranslateOutgoing, "all");
  assert.equal(normalizeTranslatorConfig({ autoTranslateOutgoing: "FIRST" }).autoTranslateOutgoing, "first");
});

test("normalizeTranslatorConfig falls back to off for invalid autoTranslateOutgoing", () => {
  for (const bad of ["", "yes", "on", "true", "sometimes", 42, null, undefined, {}]) {
    assert.equal(
      normalizeTranslatorConfig({ autoTranslateOutgoing: bad }).autoTranslateOutgoing,
      "off",
      `expected ${JSON.stringify(bad)} to fall back to off`
    );
  }
});

// ---------------------------------------------------------------------------
// Outgoing auto-translate gate
// ---------------------------------------------------------------------------

const autoBase = {
  mode: "all",
  hasSentFirst: false,
  configured: true,
  myLanguage: "en",
  peerLanguage: "es",
  text: "Hello, how are you?",
  alreadyTranslated: false
};

test("shouldAutoTranslateOutgoing allows mode all for configured, differing languages", () => {
  assert.equal(shouldAutoTranslateOutgoing(autoBase), true);
  assert.equal(shouldAutoTranslateOutgoing({ ...autoBase, hasSentFirst: true }), true);
});

test("shouldAutoTranslateOutgoing handles mode first", () => {
  assert.equal(shouldAutoTranslateOutgoing({ ...autoBase, mode: "first" }), true);
  assert.equal(
    shouldAutoTranslateOutgoing({ ...autoBase, mode: "first", hasSentFirst: true }),
    false
  );
});

test("shouldAutoTranslateOutgoing is off when mode is off or invalid", () => {
  assert.equal(shouldAutoTranslateOutgoing({ ...autoBase, mode: "off" }), false);
  assert.equal(shouldAutoTranslateOutgoing({ ...autoBase, mode: "" }), false);
  assert.equal(shouldAutoTranslateOutgoing({ ...autoBase, mode: "bogus" }), false);
  assert.equal(shouldAutoTranslateOutgoing(), false);
});

test("shouldAutoTranslateOutgoing requires a configured translator", () => {
  assert.equal(shouldAutoTranslateOutgoing({ ...autoBase, configured: false }), false);
});

test("shouldAutoTranslateOutgoing skips when peer and my language match", () => {
  assert.equal(shouldAutoTranslateOutgoing({ ...autoBase, myLanguage: "en", peerLanguage: "en" }), false);
  assert.equal(shouldAutoTranslateOutgoing({ ...autoBase, myLanguage: "EN-us", peerLanguage: "en" }), false);
  assert.equal(shouldAutoTranslateOutgoing({ ...autoBase, myLanguage: "pt_BR", peerLanguage: "pt-PT" }), false);
  assert.equal(shouldAutoTranslateOutgoing({ ...autoBase, peerLanguage: "" }), false);
  assert.equal(shouldAutoTranslateOutgoing({ ...autoBase, myLanguage: "es", peerLanguage: "en" }), true);
});

test("shouldAutoTranslateOutgoing skips already translated drafts", () => {
  assert.equal(shouldAutoTranslateOutgoing({ ...autoBase, alreadyTranslated: true }), false);
});

test("shouldAutoTranslateOutgoing skips empty, emoji, URL and number-only drafts", () => {
  for (const text of ["", "   ", "😀😀", "🔥", "https://example.com", "123456", "+1 (555) 010-9999"]) {
    assert.equal(
      shouldAutoTranslateOutgoing({ ...autoBase, text }),
      false,
      `expected ${JSON.stringify(text)} to be skipped`
    );
  }
});

test("shouldAutoTranslateOutgoing skips universal English tokens when target is English", () => {
  assert.equal(
    shouldAutoTranslateOutgoing({
      ...autoBase,
      myLanguage: "es",
      peerLanguage: "en",
      text: "ok"
    }),
    false
  );
  assert.equal(
    shouldAutoTranslateOutgoing({
      ...autoBase,
      myLanguage: "es",
      peerLanguage: "en",
      text: "Are we still meeting today?"
    }),
    true
  );
});

// ---------------------------------------------------------------------------
// URL helpers
// ---------------------------------------------------------------------------

test("buildCompletionsUrl appends the completions path", () => {
  assert.equal(buildCompletionsUrl("https://ollama.com/v1"), "https://ollama.com/v1/chat/completions");
  assert.equal(buildCompletionsUrl("https://api.openai.com/v1"), "https://api.openai.com/v1/chat/completions");
  assert.equal(buildCompletionsUrl("https://openrouter.ai/api/v1"), "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(buildCompletionsUrl("https://ollama.com"), "https://ollama.com/chat/completions");
});

test("buildCompletionsUrl handles trailing slashes and existing paths", () => {
  assert.equal(buildCompletionsUrl("https://ollama.com/v1/"), "https://ollama.com/v1/chat/completions");
  assert.equal(buildCompletionsUrl("https://ollama.com/v1///"), "https://ollama.com/v1/chat/completions");
  assert.equal(
    buildCompletionsUrl("https://ollama.com/v1/chat/completions"),
    "https://ollama.com/v1/chat/completions"
  );
  assert.equal(
    buildCompletionsUrl("https://ollama.com/v1/chat/completions/"),
    "https://ollama.com/v1/chat/completions"
  );
  // Idempotent: running it twice never doubles the path.
  const once = buildCompletionsUrl("https://api.groq.com/openai/v1");
  assert.equal(buildCompletionsUrl(once), once);
});

test("buildCompletionsUrl keeps the port used by local Ollama", () => {
  assert.equal(
    buildCompletionsUrl("http://localhost:11434/v1"),
    "http://localhost:11434/v1/chat/completions"
  );
  assert.equal(
    buildCompletionsUrl("http://127.0.0.1:11434"),
    "http://127.0.0.1:11434/chat/completions"
  );
});

test("buildCompletionsUrl returns an empty string for invalid input", () => {
  assert.equal(buildCompletionsUrl(""), "");
  assert.equal(buildCompletionsUrl("   "), "");
  assert.equal(buildCompletionsUrl(undefined), "");
  assert.equal(buildCompletionsUrl(null), "");
  assert.equal(buildCompletionsUrl(42), "");
  assert.equal(buildCompletionsUrl("not a url"), "");
  assert.equal(buildCompletionsUrl("/v1"), "");
  assert.equal(buildCompletionsUrl("ftp://example.com/v1"), "");
  assert.equal(buildCompletionsUrl("file:///etc/passwd"), "");
  assert.equal(buildCompletionsUrl("javascript:alert(1)"), "");
});

test("getOriginPattern returns the Chrome match pattern for the origin", () => {
  assert.equal(getOriginPattern("https://ollama.com/v1"), "https://ollama.com/*");
  assert.equal(getOriginPattern("https://api.openai.com/v1/"), "https://api.openai.com/*");
  assert.equal(getOriginPattern("http://localhost:11434/v1"), "http://localhost:11434/*");
  assert.equal(getOriginPattern("https://openrouter.ai/api/v1"), "https://openrouter.ai/*");
});

test("getOriginPattern returns an empty string for invalid input", () => {
  assert.equal(getOriginPattern(""), "");
  assert.equal(getOriginPattern(undefined), "");
  assert.equal(getOriginPattern("localhost:11434"), "");
  assert.equal(getOriginPattern("ftp://example.com"), "");
  assert.equal(getOriginPattern("chrome://settings"), "");
});

// ---------------------------------------------------------------------------
// Output clean-up
// ---------------------------------------------------------------------------

test("stripReasoningTags leaves plain text alone and tidies spacing", () => {
  assert.equal(stripReasoningTags("hola amigo"), "hola amigo");
  assert.equal(stripReasoningTags("hola  amigo"), "hola amigo");
  assert.equal(stripReasoningTags("  hola amigo  "), "hola amigo");
  assert.equal(stripReasoningTags("hola, ¿qué tal?\n\nsee you"), "hola, ¿qué tal?\n\nsee you");
  assert.equal(stripReasoningTags("好的，谢谢"), "好的，谢谢");
});

test("stripReasoningTags removes inline think blocks", () => {
  assert.equal(
    stripReasoningTags("<think time=\"2s\">The user says hello, so greet back.</think> Hola, ¿qué tal?"),
    "Hola, ¿qué tal?"
  );
  assert.equal(stripReasoningTags("Hola<THINK>internal noise</THINK> amigo"), "Hola amigo");
});

test("stripReasoningTags removes multiline think blocks from reasoning models", () => {
  const raw = [
    "<think>",
    "1. Detect the source language: English.",
    "2. Translate casually, keep the slang.",
    "3. 输出中文",
    "</think>",
    "",
    "好的，谢谢"
  ].join("\n");
  assert.equal(stripReasoningTags(raw), "好的，谢谢");
});

test("stripReasoningTags drops unclosed trailing think blocks", () => {
  assert.equal(stripReasoningTags("Hola amigo\n<think>hmm, should I add a comma"), "Hola amigo");
  assert.equal(stripReasoningTags("<think>only reasoning, never answered"), "");
  assert.equal(stripReasoningTags("Hola<think>"), "Hola");
});

test("stripReasoningTags strips model-added wrapping quotes but keeps internal ones", () => {
  assert.equal(stripReasoningTags('"hola amigo"'), "hola amigo");
  assert.equal(stripReasoningTags('“hola amigo”'), "hola amigo");
  assert.equal(stripReasoningTags('He said "hi" loudly'), 'He said "hi" loudly');
  assert.equal(stripReasoningTags('"He said "hi" loudly"'), 'He said "hi" loudly');
  // Nothing to strip.
  assert.equal(stripReasoningTags(""), "");
  assert.equal(stripReasoningTags(null), "");
  assert.equal(stripReasoningTags(undefined), "");
  assert.equal(stripReasoningTags('"'), '"');
});

test("stripReasoningTags keeps quotes the sender typed themselves", () => {
  assert.equal(stripReasoningTags('"ok sure"', '"ok sure"'), '"ok sure"');
  assert.equal(stripReasoningTags('"ok sure"', "ok sure"), "ok sure");
  assert.equal(stripReasoningTags('"ok sure"', "   "), "ok sure");
});

// ---------------------------------------------------------------------------
// Skip heuristics
// ---------------------------------------------------------------------------

test("shouldSkipTranslation skips empty and non-linguistic messages", () => {
  assert.equal(shouldSkipTranslation("", "es"), true);
  assert.equal(shouldSkipTranslation("   \n\t ", "es"), true);
  assert.equal(shouldSkipTranslation(null, "es"), true);
  assert.equal(shouldSkipTranslation(undefined, "es"), true);
  assert.equal(shouldSkipTranslation("😀😀😀", "es"), true);
  assert.equal(shouldSkipTranslation("🔥", "en"), true);
  assert.equal(shouldSkipTranslation("1234567890", "es"), true);
  assert.equal(shouldSkipTranslation("!!!???...", "es"), true);
  assert.equal(shouldSkipTranslation("+1 (555) 010-9999", "es"), true);
  assert.equal(shouldSkipTranslation("https://example.com/some/long/path", "es"), true);
  assert.equal(shouldSkipTranslation("www.example.com", "es"), true);
  assert.equal(shouldSkipTranslation("k", "es"), true);
});

test("shouldSkipTranslation skips universal short tokens for English readers", () => {
  const tokens = [
    "ok", "okay", "lol", "lmao", "haha", "hahaha", "hmm", "bruh", "bro", "hi",
    "hey", "bye", "yo", "ty", "thx", "np", "idk", "wtf", "omg", "fr", "tbh", "gn",
    "gm", "yup", "yep", "nah", "no", "yes"
  ];
  for (const token of tokens) {
    assert.equal(shouldSkipTranslation(token, "en"), true, `${token} should be skipped for en`);
    assert.equal(shouldSkipTranslation(token.toUpperCase(), "en"), true, `${token} uppercase`);
    assert.equal(shouldSkipTranslation(`${token}!!`, "en"), true, `${token} with punctuation`);
  }
  assert.equal(shouldSkipTranslation("hahahahaha", "en"), true);
});

test("shouldSkipTranslation never skips kkk", () => {
  assert.equal(shouldSkipTranslation("kkk", "en"), false);
  assert.equal(shouldSkipTranslation("kkkk", "en"), false);
  assert.equal(shouldSkipTranslation("KKK", "en"), false);
});

test("shouldSkipTranslation keeps short tokens when the reader is not English", () => {
  assert.equal(shouldSkipTranslation("ok", "es"), false);
  assert.equal(shouldSkipTranslation("haha", "es"), false);
  assert.equal(shouldSkipTranslation("no", "es"), false);
});

test("shouldSkipTranslation lets real sentences through", () => {
  assert.equal(shouldSkipTranslation("I'll be there in ten minutes", "es"), false);
  assert.equal(shouldSkipTranslation("bhai kal milte hai", "en"), false);
  assert.equal(shouldSkipTranslation("¿Dónde estás?", "en"), false);
  assert.equal(shouldSkipTranslation("好的，谢谢", "en"), false);
  assert.equal(shouldSkipTranslation("see you tomorrow https://example.com", "es"), false);
  assert.equal(shouldSkipTranslation("ok but why", "en"), false);
});

// ---------------------------------------------------------------------------
// Message building
// ---------------------------------------------------------------------------

test("buildTranslateMessages returns a system + user pair", () => {
  const messages = buildTranslateMessages({ text: "bhai kal milte hai", targetLang: "en" });
  assert.equal(messages.length, 2);
  assert.equal(messages[0].role, "system");
  assert.equal(messages[1].role, "user");
  assert.match(messages[0].content, /English/);
  assert.match(messages[0].content, /ONLY the translation/i);
  assert.match(messages[1].content, /bhai kal milte hai$/);
});

test("buildTranslateMessages names the requested target language", () => {
  const es = buildTranslateMessages({ text: "hello there", targetLang: "es" });
  assert.match(es[0].content, /Spanish/);
  assert.match(es[1].content, /Spanish/);

  const ml = buildTranslateMessages({ text: "hello there", targetLang: "ml-MY" });
  assert.match(ml[0].content, /Malayalam/);

  // Unknown target still produces a usable prompt.
  const unknown = buildTranslateMessages({ text: "hello", targetLang: "" });
  assert.match(unknown[0].content, /English/);
});

test("buildTranslateMessages without context has no context block", () => {
  const [, user] = buildTranslateMessages({ text: "hola", targetLang: "en", context: [] });
  assert.equal(user.content.includes("Recent context"), false);
  assert.equal(user.content.includes("Translate ONLY this message"), false);
  assert.ok(user.content.endsWith("hola"));
});

test("buildTranslateMessages includes a clearly separated context block", () => {
  const ctx = [
    { sender: "them", text: "yo what's up" },
    { sender: "me", text: "nothing much, you?" }
  ];
  const messages = buildTranslateMessages({ text: "same here lol", targetLang: "es", context: ctx });
  const user = messages[1].content;

  assert.match(user, /Recent context/);
  assert.match(user, /them: yo what's up/);
  assert.match(user, /me: nothing much, you\?/);
  assert.match(user, /Translate ONLY this message:/);
  assert.ok(user.endsWith("same here lol"));

  const contextAt = user.indexOf("Recent context");
  const translateAt = user.indexOf("Translate ONLY this message:");
  assert.ok(contextAt < translateAt, "context must come before the message to translate");
  assert.ok(user.slice(contextAt, translateAt).includes("nothing much"));
});

test("buildTranslateMessages keeps only the last ten context messages", () => {
  const ctx = Array.from({ length: 13 }, (_, idx) => ({
    sender: idx % 2 === 0 ? "them" : "me",
    text: `line-${idx + 1}`
  }));
  const user = buildTranslateMessages({ text: "latest", targetLang: "en", context: ctx })[1].content;
  assert.equal(user.includes("line-1\n"), false);
  assert.equal(user.includes("line-3\n"), false);
  assert.ok(user.includes("line-4"));
  assert.ok(user.includes("line-13"));
  const listed = user.split("\n").filter((line) => /^(me|them): /.test(line));
  assert.equal(listed.length, 10);
});

test("buildTranslateMessages includes replyToText as reference above the target message", () => {
  const [, msg] = buildTranslateMessages({
    text: "是的",
    targetLang: "en",
    context: [{ sender: "them", text: "recent line" }],
    replyToText: "哇塞，你弟弟还在上大学吗"
  });
  const replyAt = msg.content.indexOf("Replying directly to this earlier message");
  const targetAt = msg.content.indexOf("Translate ONLY this message:");
  assert.ok(replyAt !== -1, "expected reply reference block");
  assert.ok(replyAt < targetAt, "reply reference must precede target message");
  assert.ok(msg.content.includes("哇塞，你弟弟还在上大学吗"));
});

test("buildTranslateMessages ignores junk context entries", () => {
  const ctx = [null, undefined, "nope", { text: "   " }, { sender: "them" }, { sender: "them", text: "real line" }];
  const user = buildTranslateMessages({ text: "ok", targetLang: "en", context: ctx })[1].content;
  const listed = user.split("\n").filter((line) => /^(me|them): /.test(line));
  assert.deepEqual(listed, ["them: real line"]);
});

test("buildTranslateMessages mentions the source language only when it is explicit", () => {
  const auto = buildTranslateMessages({ text: "hola", targetLang: "en", sourceLang: "auto" })[0].content;
  assert.equal(/written in/.test(auto), false);

  const explicit = buildTranslateMessages({ text: "hola", targetLang: "en", sourceLang: "es" })[0].content;
  assert.match(explicit, /written in Spanish/);
});

test("buildTranslateMessages is tolerant of missing input", () => {
  const messages = buildTranslateMessages();
  assert.equal(messages.length, 2);
  assert.equal(messages[1].content.includes("undefined"), false);
});

// ---------------------------------------------------------------------------
// translateViaOpenAI
// ---------------------------------------------------------------------------

test("translateViaOpenAI posts the expected request and returns the translation", async () => {
  const fetchImpl = recordingFetch(ok(chatPayload("  Hola, ¿qué tal?  ")));
  const result = await translateViaOpenAI({
    config: { provider: "ollama_cloud", apiKey: "key-123" },
    text: "hey what's up",
    targetLang: "es",
    fetchImpl
  });

  assert.deepEqual(result, { translated: "Hola, ¿qué tal?", model: "deepseek-v3.2" });

  const [call] = fetchImpl.calls;
  assert.equal(call.url, "https://ollama.com/v1/chat/completions");
  assert.equal(call.init.method, "POST");
  assert.equal(call.init.headers["Content-Type"], "application/json");
  assert.equal(call.init.headers.Authorization, "Bearer key-123");
  assert.equal(call.body.model, "deepseek-v3.2");
  assert.equal(call.body.temperature, 0.2);
  assert.equal(call.body.max_tokens, 400);
  assert.equal(call.body.messages.length, 2);
  assert.equal(call.body.messages[0].role, "system");
  assert.equal(call.body.messages[1].role, "user");
  assert.ok(call.body.messages[1].content.includes("hey what's up"));
});

test("translateViaOpenAI strips think blocks from the answer", async () => {
  const content = [
    "<think>",
    "Source is casual English slang; keep it casual in Spanish.",
    "</think>",
    "",
    "¿Qué pasa, tío?"
  ].join("\n");
  const fetchImpl = recordingFetch(ok(chatPayload(content)));
  const result = await translateViaOpenAI({
    config: { provider: "local_ollama" },
    text: "what's up dude",
    targetLang: "es",
    fetchImpl
  });
  assert.equal(result.translated, "¿Qué pasa, tío?");
  assert.equal(result.translated.includes("think"), false);
});

test("translateViaOpenAI removes a wrapped-in-quotes answer", async () => {
  const fetchImpl = recordingFetch(ok(chatPayload('"Hola amigo"')));
  const result = await translateViaOpenAI({
    config: { provider: "local_ollama" },
    text: "hello friend",
    targetLang: "es",
    fetchImpl
  });
  assert.equal(result.translated, "Hola amigo");
});

test("translateViaOpenAI falls back to the native Ollama message shape", async () => {
  const fetchImpl = recordingFetch(ok({ model: "llama3", message: { role: "assistant", content: "Hola" } }));
  const result = await translateViaOpenAI({
    config: { provider: "custom", baseUrl: "http://192.168.1.9:11434/v1", model: "llama3" },
    text: "hello",
    targetLang: "es",
    fetchImpl
  });
  assert.deepEqual(result, { translated: "Hola", model: "llama3" });
});

test("translateViaOpenAI reports the model returned by the server", async () => {
  const fetchImpl = recordingFetch(ok(chatPayload("Hallo", "deepseek-v3.2:latest")));
  const result = await translateViaOpenAI({
    config: { provider: "ollama_cloud", apiKey: "k" },
    text: "hello",
    targetLang: "de",
    fetchImpl
  });
  assert.equal(result.model, "deepseek-v3.2:latest");
});

test("translateViaOpenAI requires an API key for keyed providers", async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    return ok(chatPayload("nope"));
  };

  await assert.rejects(
    translateViaOpenAI({ config: { provider: "ollama_cloud" }, text: "hello", targetLang: "es", fetchImpl }),
    /API key is required for Ollama Cloud/
  );
  await assert.rejects(
    translateViaOpenAI({ config: { provider: "openai", apiKey: "   " }, text: "hello", targetLang: "es", fetchImpl }),
    /API key is required for OpenAI/
  );
  await assert.rejects(
    translateViaOpenAI({ config: {}, text: "hello", targetLang: "es", fetchImpl }),
    /API key is required/
  );
  assert.equal(called, false, "must not hit the network without a key");
});

test("translateViaOpenAI allows an empty key for local Ollama and omits Authorization", async () => {
  const fetchImpl = recordingFetch(ok(chatPayload("Hola")));
  const result = await translateViaOpenAI({
    config: { provider: "local_ollama", apiKey: "" },
    text: "hello",
    targetLang: "es",
    fetchImpl
  });
  assert.equal(result.translated, "Hola");
  assert.equal(fetchImpl.calls[0].url, "http://localhost:11434/v1/chat/completions");
  assert.equal("Authorization" in fetchImpl.calls[0].init.headers, false);
});

test("translateViaOpenAI normalizes a sloppy config before sending", async () => {
  const fetchImpl = recordingFetch(ok(chatPayload("Hola")));
  await translateViaOpenAI({
    config: {
      provider: "openrouter",
      baseUrl: "  https://openrouter.ai/api/v1/  ",
      apiKey: "  sk-or-1  ",
      model: "  openai/gpt-4o-mini  "
    },
    text: "hello",
    targetLang: "es",
    fetchImpl
  });
  const [call] = fetchImpl.calls;
  assert.equal(call.url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(call.init.headers.Authorization, "Bearer sk-or-1");
  assert.equal(call.body.model, "openai/gpt-4o-mini");
});

test("translateViaOpenAI refuses to make an HTTP call for the Chrome provider", async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    return ok(chatPayload("x"));
  };
  await assert.rejects(
    translateViaOpenAI({
      config: { provider: "chrome" },
      text: "hello",
      targetLang: "es",
      fetchImpl
    }),
    /does not use HTTP/
  );
  assert.equal(called, false);
});

test("translateViaOpenAI extracts a readable HTTP error message", async () => {
  const failing = async () => ({
    ok: false,
    status: 401,
    statusText: "Unauthorized",
    json: async () => ({ error: { message: "Invalid API key" } })
  });

  await assert.rejects(
    translateViaOpenAI({
      config: { provider: "ollama_cloud", apiKey: "bad" },
      text: "hello",
      targetLang: "es",
      fetchImpl: failing
    }),
    (err) => {
      assert.equal(err.message, "HTTP 401: Invalid API key");
      return true;
    }
  );
});

test("translateViaOpenAI falls back to statusText when the error body is empty", async () => {
  const failing = async () => ({
    ok: false,
    status: 429,
    statusText: "Too Many Requests",
    json: async () => {
      throw new Error("not json");
    }
  });
  await assert.rejects(
    translateViaOpenAI({
      config: { provider: "groq", apiKey: "gsk" },
      text: "hello",
      targetLang: "es",
      fetchImpl: failing
    }),
    (err) => {
      assert.equal(err.message, "HTTP 429: Too Many Requests");
      return true;
    }
  );
});

test("translateViaOpenAI uses data.message for a top-level error payload", async () => {
  const failing = async () => ({
    ok: false,
    status: 400,
    statusText: "Bad Request",
    json: async () => ({ message: "model not found" })
  });
  await assert.rejects(
    translateViaOpenAI({
      config: { provider: "ollama_cloud", apiKey: "k", model: "nope" },
      text: "hello",
      targetLang: "es",
      fetchImpl: failing
    }),
    /HTTP 400: model not found/
  );
});

test("translateViaOpenAI aborts on timeout", async () => {
  const hangingFetch = (url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => {
        const err = new Error("The operation was aborted.");
        err.name = "AbortError";
        reject(err);
      });
    });

  const started = Date.now();
  await assert.rejects(
    translateViaOpenAI({
      config: { provider: "ollama_cloud", apiKey: "k" },
      text: "hello",
      targetLang: "es",
      fetchImpl: hangingFetch,
      timeoutMs: 25
    }),
    /timed out after 25ms/
  );
  assert.ok(Date.now() - started < 2000, "must abort quickly, not wait for the default timeout");
});

test("translateViaOpenAI reports a network failure in plain words", async () => {
  const brokenFetch = async () => {
    throw new TypeError("fetch failed");
  };
  await assert.rejects(
    translateViaOpenAI({
      config: { provider: "ollama_cloud", apiKey: "k" },
      text: "hello",
      targetLang: "es",
      fetchImpl: brokenFetch
    }),
    /Translation request failed: fetch failed/
  );
});

test("translateViaOpenAI rejects an empty reply", async () => {
  const fetchImpl = recordingFetch(ok(chatPayload("   ")));
  await assert.rejects(
    translateViaOpenAI({
      config: { provider: "local_ollama" },
      text: "hello",
      targetLang: "es",
      fetchImpl
    }),
    /returned an empty reply/
  );
});

test("translateViaOpenAI validates the base URL and the model", async () => {
  await assert.rejects(
    translateViaOpenAI({
      config: { provider: "custom", baseUrl: "not-a-url", model: "m" },
      text: "hello",
      targetLang: "es",
      fetchImpl: async () => ok(chatPayload("x"))
    }),
    /base URL is invalid/
  );

  await assert.rejects(
    translateViaOpenAI({
      config: { provider: "custom", baseUrl: "https://example.test/v1", model: "" },
      text: "hello",
      targetLang: "es",
      fetchImpl: async () => ok(chatPayload("x"))
    }),
    /model name is required/
  );
});

test("translateViaOpenAI sends context through to the prompt", async () => {
  const fetchImpl = recordingFetch(ok(chatPayload("même ici")));
  await translateViaOpenAI({
    config: { provider: "local_ollama" },
    text: "same here",
    targetLang: "fr",
    context: [{ sender: "them", text: "what's up" }],
    fetchImpl
  });
  const user = fetchImpl.calls[0].body.messages[1].content;
  assert.match(user, /Recent context/);
  assert.match(user, /Translate ONLY this message:/);
});

test("translateViaOpenAI tolerates a response with no JSON body", async () => {
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    statusText: "OK",
    json: async () => {
      throw new Error("Unexpected end of JSON input");
    }
  });
  await assert.rejects(
    translateViaOpenAI({
      config: { provider: "local_ollama" },
      text: "hello",
      targetLang: "es",
      fetchImpl
    }),
    /returned an empty reply/
  );
});
