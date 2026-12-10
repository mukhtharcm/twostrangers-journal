import test from "node:test";
import assert from "node:assert/strict";

import {
  COUNTRY_META,
  COUNTRY_TIMEZONES,
  getCountryMeta,
  getCountryLocalTime,
  getCountryTimezones,
  formatCountryGlance
} from "../src/shared/country-meta.js";

const FIXED_EPOCH = Date.UTC(2026, 0, 5, 21, 34); // 2026-01-05T21:34:00Z

test("COUNTRY_META covers at least 180 ISO-2 countries", () => {
  const codes = Object.keys(COUNTRY_META);
  assert.ok(codes.length >= 180, `expected >=180 countries, got ${codes.length}`);
  for (const code of codes) {
    assert.match(code, /^[A-Z]{2}$/, `${code} is not an ISO-2 code`);
  }
});

test("COUNTRY_META includes every continent and the common countries", () => {
  const required = [
    "US", "CA", "MX", "BR", "AR", "CO", "CL", "PE",
    "GB", "IE", "FR", "DE", "ES", "PT", "IT", "NL", "BE", "SE", "NO",
    "DK", "FI", "PL", "CZ", "AT", "CH", "GR", "TR", "RU", "UA", "RO",
    "HU", "HR", "RS", "BG",
    "IN", "PK", "BD", "LK", "NP",
    "JP", "KR", "CN", "TW", "HK", "SG", "MY", "ID", "TH", "VN", "PH",
    "AU", "NZ",
    "NG", "ZA", "KE", "EG", "MA", "DZ", "TN", "GH", "ET", "TZ", "UG", "ZW",
    "SA", "AE", "QA", "KW", "IL", "JO", "LB", "IQ", "IR", "KZ", "UZ"
  ];
  const missing = required.filter((code) => !COUNTRY_META[code]);
  assert.deepEqual(missing, [], `missing countries: ${missing.join(", ")}`);
});

test("every timezone is a valid IANA zone for Intl.DateTimeFormat", () => {
  const invalid = [];
  for (const [code, meta] of Object.entries(COUNTRY_META)) {
    assert.equal(typeof meta.tz, "string", `${code} has no tz string`);
    assert.ok(meta.tz.includes("/"), `${code} tz "${meta.tz}" is not a zone path`);
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: meta.tz });
    } catch {
      invalid.push(`${code}:${meta.tz}`);
    }
  }
  assert.deepEqual(invalid, [], `invalid timezones: ${invalid.join(", ")}`);
});

test("every country has a non-empty capital", () => {
  for (const [code, meta] of Object.entries(COUNTRY_META)) {
    assert.equal(typeof meta.capital, "string", `${code} has no capital`);
    assert.ok(meta.capital.trim().length > 0, `${code} has an empty capital`);
  }
});

test("getCountryMeta normalizes case and whitespace", () => {
  assert.deepEqual(getCountryMeta("jp"), {
    code: "JP",
    tz: "Asia/Tokyo",
    capital: "Tokyo"
  });
  assert.deepEqual(getCountryMeta("  de "), {
    code: "DE",
    tz: "Europe/Berlin",
    capital: "Berlin"
  });
  assert.equal(getCountryMeta("JP").code, "JP");
});

test("getCountryMeta returns null for unknown, XX and T1", () => {
  for (const bad of ["XX", "T1", "", "  ", "USA", "ZZ", 42, null, undefined, {}, "J"]) {
    assert.equal(getCountryMeta(bad), null, `expected null for ${JSON.stringify(bad)}`);
  }
});

test("getCountryLocalTime returns a valid glance for JP at a fixed epoch", () => {
  const local = getCountryLocalTime("JP", FIXED_EPOCH);
  assert.ok(local, "expected a result for JP");
  assert.equal(local.capital, "Tokyo");
  assert.equal(local.tz, "Asia/Tokyo");
  assert.equal(typeof local.time, "string");
  assert.match(local.time, /^\d{1,2}:\d{2}\s?(AM|PM)$/);
  assert.equal(typeof local.hour, "number");
  assert.ok(Number.isInteger(local.hour), "hour must be an integer");
  assert.ok(local.hour >= 0 && local.hour <= 23, `hour out of range: ${local.hour}`);
  assert.equal(typeof local.isDaytime, "boolean");
  // 21:34 UTC is 06:34 next morning in Tokyo.
  assert.equal(local.time, "6:34 AM");
  assert.equal(local.hour, 6);
  assert.equal(local.isDaytime, true);
});

test("getCountryLocalTime treats midnight and night as non-daytime", () => {
  // 15:00 UTC = 00:00 in Tokyo. Guards against the ICU "24" hour bug.
  const midnight = getCountryLocalTime("JP", Date.UTC(2026, 0, 5, 15, 0));
  assert.ok(midnight);
  assert.equal(midnight.hour, 0);
  assert.equal(midnight.isDaytime, false);
  assert.match(midnight.time, /^12:00\sAM$/);

  // 23:00 local in Tokyo.
  const night = getCountryLocalTime("JP", Date.UTC(2026, 0, 5, 14, 0));
  assert.ok(night);
  assert.equal(night.hour, 23);
  assert.equal(night.isDaytime, false);

  // 18:59 local is still day, 19:00 local is already night.
  assert.equal(getCountryLocalTime("JP", Date.UTC(2026, 0, 5, 9, 59)).isDaytime, true);
  assert.equal(getCountryLocalTime("JP", Date.UTC(2026, 0, 5, 10, 0)).isDaytime, false);
});

test("getCountryLocalTime returns null for unknown codes without throwing", () => {
  for (const bad of ["XX", "T1", "", null, undefined, "zz", 7, {}]) {
    assert.doesNotThrow(() => getCountryLocalTime(bad, FIXED_EPOCH));
    assert.equal(getCountryLocalTime(bad, FIXED_EPOCH), null);
  }
});

test("getCountryLocalTime never throws on a bad timestamp", () => {
  assert.doesNotThrow(() => getCountryLocalTime("JP", NaN));
  assert.equal(getCountryLocalTime("JP", NaN), null);
  assert.ok(getCountryLocalTime("JP"));
});

test("getCountryLocalTime resolves every country to a numeric hour", () => {
  for (const code of Object.keys(COUNTRY_META)) {
    const local = getCountryLocalTime(code, FIXED_EPOCH);
    assert.ok(local, `${code} returned null`);
    assert.ok(
      Number.isInteger(local.hour) && local.hour >= 0 && local.hour <= 23,
      `${code} hour invalid: ${local.hour}`
    );
    assert.equal(
      local.isDaytime,
      local.hour >= 6 && local.hour < 19,
      `${code} isDaytime mismatch`
    );
  }
});

test("formatCountryGlance marks a new country with New!", () => {
  const glance = formatCountryGlance("ZW", 0, Date.UTC(2026, 0, 5, 4, 34));
  assert.equal(glance.badgeText, "New!");
  assert.equal(glance.isNew, true);
  assert.equal(glance.capital, "Harare");
  assert.equal(glance.timeStr, "6:34 AM");
  assert.equal(glance.isDaytime, true);
  assert.ok(glance.tooltip.includes("Harare"));
  assert.ok(glance.tooltip.includes("6:34 AM local"));
  assert.ok(glance.tooltip.includes("New country!"));
});

test("formatCountryGlance shows Met 3× for three prior chats", () => {
  const glance = formatCountryGlance("ZW", 3, Date.UTC(2026, 0, 5, 4, 34));
  assert.equal(glance.badgeText, "Met 3×");
  assert.equal(glance.isNew, false);
  assert.equal(glance.isMultiTz, false);
  assert.equal(glance.timeRange, "");
  assert.equal(glance.zones.length, 1);
  assert.equal(glance.tooltip, "Harare · 6:34 AM local · Met 3×");
});

test("COUNTRY_TIMEZONES entries all have valid IANA zones and include the country's primary tz", () => {
  for (const [code, defs] of Object.entries(COUNTRY_TIMEZONES)) {
    assert.ok(COUNTRY_META[code], `${code} missing from COUNTRY_META`);
    assert.ok(defs.length >= 2, `${code} should have >=2 zones`);
    assert.ok(
      defs.some((d) => d.tz === COUNTRY_META[code].tz),
      `${code} primary tz ${COUNTRY_META[code].tz} must be listed in COUNTRY_TIMEZONES`
    );
    for (const d of defs) {
      assert.ok(d.label && d.label.trim().length > 0, `${code} zone missing label`);
      assert.doesNotThrow(() => new Intl.DateTimeFormat("en-US", { timeZone: d.tz }), `${code}:${d.tz}`);
    }
  }
});

test("getCountryTimezones returns all zones for multi-tz US and 1 zone for JP", () => {
  const us = getCountryTimezones("US", FIXED_EPOCH);
  assert.equal(us.length, 6);
  const ny = us.find((z) => z.tz === "America/New_York");
  const la = us.find((z) => z.tz === "America/Los_Angeles");
  const hi = us.find((z) => z.tz === "Pacific/Honolulu");
  assert.ok(ny && ny.isPrimary && ny.time === "4:34 PM");
  assert.ok(la && !la.isPrimary && la.time === "1:34 PM");
  assert.ok(hi && !hi.isPrimary && hi.time === "11:34 AM");

  const jp = getCountryTimezones("JP", FIXED_EPOCH);
  assert.equal(jp.length, 1);
  assert.equal(jp[0].label, "Tokyo");
  assert.equal(jp[0].isPrimary, true);
  assert.equal(jp[0].time, "6:34 AM");

  assert.deepEqual(getCountryTimezones("XX", FIXED_EPOCH), []);
});

test("formatCountryGlance prefixes ~ and exposes timeRange + all zones for multi-tz countries", () => {
  const us = formatCountryGlance("US", 2, FIXED_EPOCH);
  assert.equal(us.isMultiTz, true);
  assert.equal(us.timeStr, "~4:34 PM");
  assert.equal(us.timeRange, "11:34 AM–4:34 PM");
  assert.equal(us.zones.length, 6);
  assert.ok(us.tooltip.includes("6 zones: 11:34 AM–4:34 PM"));
  assert.ok(us.tooltip.includes("Click for all times"));
});

test("formatCountryGlance defaults priorChatCount to 0", () => {
  const glance = formatCountryGlance("JP", undefined, FIXED_EPOCH);
  assert.equal(glance.badgeText, "New!");
  assert.equal(glance.isNew, true);
  assert.equal(glance.tooltip, "Tokyo · 6:34 AM local · New country!");
});

test("formatCountryGlance handles unknown countries without throwing", () => {
  for (const bad of ["XX", "T1", "", null]) {
    const glance = formatCountryGlance(bad, 2, FIXED_EPOCH);
    assert.equal(glance.timeStr, "");
    assert.equal(glance.capital, "");
    assert.equal(glance.isDaytime, false);
    assert.equal(glance.isNew, false);
    assert.equal(glance.badgeText, "Met 2×");
    assert.equal(typeof glance.tooltip, "string");
  }
});

test("formatCountryGlance returns the full documented shape", () => {
  const glance = formatCountryGlance("IN", 1, FIXED_EPOCH);
  assert.deepEqual(Object.keys(glance).sort(), [
    "badgeText",
    "capital",
    "isDaytime",
    "isMultiTz",
    "isNew",
    "timeRange",
    "timeStr",
    "tooltip",
    "zones"
  ]);
  assert.equal(glance.capital, "New Delhi");
  assert.equal(glance.badgeText, "Met 1×");
});
