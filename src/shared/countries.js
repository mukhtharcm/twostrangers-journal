// Country name, flag emoji, and region utilities matching twostrangers.xyz conventions.

const REGION_GROUPS = {
  "North America": "US CA GL BM PM",
  "Latin America": "MX GT BZ SV HN NI CR PA CU DO HT JM PR TT BS BB LC VC GD AG DM KN AW CW SX BQ KY TC VG VI AI MS MF BL GP MQ CO VE EC PE BO CL AR UY PY BR GY SR GF FK",
  "Europe": "GB IE FR BE NL LU DE AT CH LI IT SM VA MT ES PT AD MC GI DK NO SE FI IS FO AX EE LV LT PL CZ SK HU SI HR BA RS ME MK AL XK GR CY BG RO MD UA BY RU GG JE IM SJ",
  "Middle East & North Africa": "TR SA AE QA KW BH OM YE IQ IR JO LB SY IL PS EG LY TN DZ MA EH SD",
  "Africa": "NG GH KE ZA ET TZ UG RW BI CD CG CM GA GQ CF TD NE ML BF SN GM GN GW SL LR CI TG BJ MR CV ST AO ZM ZW MW MZ MG MU SC KM NA BW LS SZ SO DJ ER SS RE YT SH",
  "South Asia": "IN PK BD LK NP BT MV AF",
  "East Asia": "CN JP KR KP TW HK MO MN",
  "Southeast Asia": "ID MY SG TH VN PH KH LA MM BN TL",
  "Central Asia": "KZ UZ TM KG TJ AM AZ GE",
  "Oceania": "AU NZ PG FJ SB VU NC PF WS TO KI FM MH PW NR TV CK NU GU MP AS"
};

const REGION_BY_CODE = new Map();
for (const [region, codes] of Object.entries(REGION_GROUPS)) {
  for (const code of codes.split(" ")) {
    REGION_BY_CODE.set(code, region);
  }
}

const NAME_OVERRIDES = {
  XX: "Somewhere",
  T1: "Somewhere",
  EU: "Somewhere",
  AP: "Somewhere",
  ZZ: "Somewhere",
  HK: "Hong Kong",
  MO: "Macao",
  PS: "Palestine",
  MM: "Myanmar"
};

let displayNames = null;
try {
  displayNames = new Intl.DisplayNames(["en"], { type: "region" });
} catch {
  displayNames = null;
}

export function normalizeCountryCode(code) {
  if (!code || typeof code !== "string") return "XX";
  const upper = code.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(upper) ? upper : "XX";
}

export function isKnownCountry(code) {
  const norm = normalizeCountryCode(code);
  return !["XX", "T1", "EU", "AP", "ZZ"].includes(norm);
}

export function getCountryName(code) {
  const norm = normalizeCountryCode(code);
  if (NAME_OVERRIDES[norm]) return NAME_OVERRIDES[norm];
  try {
    return displayNames?.of(norm) || norm;
  } catch {
    return "Somewhere";
  }
}

export function getFlagEmoji(code) {
  const norm = normalizeCountryCode(code);
  if (!isKnownCountry(norm)) return "🌐";
  const base = 0x1F1E6;
  return String.fromCodePoint(
    base + (norm.charCodeAt(0) - 65),
    base + (norm.charCodeAt(1) - 65)
  );
}

export function getCountryRegion(code) {
  const norm = normalizeCountryCode(code);
  return REGION_BY_CODE.get(norm) || "Other";
}

export function formatEndReason(reason) {
  switch (reason) {
    case "skip": return "They skipped";
    case "gone": return "They left";
    case "lost": return "Connection lost";
    case "me": return "Timed out (away)";
    case "you_skipped": return "You skipped";
    case "you_reported": return "You reported";
    case "you_left": return "You closed the chat";
    default: return reason ? String(reason) : "Active";
  }
}
