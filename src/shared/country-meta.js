// Offline country metadata: primary IANA timezone + capital, local time and
// glance helpers for the floating Country HUD on twostrangers.xyz.
// 100% offline, zero external dependencies, zero network calls.

/**
 * ISO-2 code -> { tz: IANA timezone, capital }.
 * Timezones are the country's primary/most populous zone and are all valid
 * IANA names accepted by Intl.DateTimeFormat.
 */
export const COUNTRY_META = {
  // North America & Caribbean
  US: { tz: "America/New_York", capital: "Washington, D.C." },
  CA: { tz: "America/Toronto", capital: "Ottawa" },
  MX: { tz: "America/Mexico_City", capital: "Mexico City" },
  GL: { tz: "America/Nuuk", capital: "Nuuk" },
  BM: { tz: "Atlantic/Bermuda", capital: "Hamilton" },
  PM: { tz: "America/Miquelon", capital: "Saint-Pierre" },
  AG: { tz: "America/Antigua", capital: "Saint John's" },
  AI: { tz: "America/Anguilla", capital: "The Valley" },
  AW: { tz: "America/Aruba", capital: "Oranjestad" },
  BB: { tz: "America/Barbados", capital: "Bridgetown" },
  BL: { tz: "America/St_Barthelemy", capital: "Gustavia" },
  BS: { tz: "America/Nassau", capital: "Nassau" },
  BQ: { tz: "America/Kralendijk", capital: "Kralendijk" },
  CU: { tz: "America/Havana", capital: "Havana" },
  CW: { tz: "America/Curacao", capital: "Willemstad" },
  DM: { tz: "America/Dominica", capital: "Roseau" },
  DO: { tz: "America/Santo_Domingo", capital: "Santo Domingo" },
  GD: { tz: "America/Grenada", capital: "St. George's" },
  GP: { tz: "America/Guadeloupe", capital: "Basse-Terre" },
  HT: { tz: "America/Port-au-Prince", capital: "Port-au-Prince" },
  JM: { tz: "America/Jamaica", capital: "Kingston" },
  KN: { tz: "America/St_Kitts", capital: "Basseterre" },
  KY: { tz: "America/Cayman", capital: "George Town" },
  LC: { tz: "America/St_Lucia", capital: "Castries" },
  MF: { tz: "America/Marigot", capital: "Marigot" },
  MQ: { tz: "America/Martinique", capital: "Fort-de-France" },
  MS: { tz: "America/Montserrat", capital: "Brades Estate" },
  PR: { tz: "America/Puerto_Rico", capital: "San Juan" },
  SX: { tz: "America/Lower_Princes", capital: "Philipsburg" },
  TC: { tz: "America/Grand_Turk", capital: "Cockburn Town" },
  TT: { tz: "America/Port_of_Spain", capital: "Port of Spain" },
  VC: { tz: "America/St_Vincent", capital: "Kingstown" },
  VG: { tz: "America/Tortola", capital: "Road Town" },
  VI: { tz: "America/St_Thomas", capital: "Charlotte Amalie" },

  // South & Central America
  AR: { tz: "America/Argentina/Buenos_Aires", capital: "Buenos Aires" },
  BO: { tz: "America/La_Paz", capital: "Sucre" },
  BR: { tz: "America/Sao_Paulo", capital: "Brasília" },
  BZ: { tz: "America/Belize", capital: "Belmopan" },
  CL: { tz: "America/Santiago", capital: "Santiago" },
  CO: { tz: "America/Bogota", capital: "Bogotá" },
  CR: { tz: "America/Costa_Rica", capital: "San José" },
  EC: { tz: "America/Guayaquil", capital: "Quito" },
  FK: { tz: "Atlantic/Stanley", capital: "Stanley" },
  GF: { tz: "America/Cayenne", capital: "Cayenne" },
  GT: { tz: "America/Guatemala", capital: "Guatemala City" },
  GY: { tz: "America/Guyana", capital: "Georgetown" },
  HN: { tz: "America/Tegucigalpa", capital: "Tegucigalpa" },
  NI: { tz: "America/Managua", capital: "Managua" },
  PA: { tz: "America/Panama", capital: "Panama City" },
  PE: { tz: "America/Lima", capital: "Lima" },
  PY: { tz: "America/Asuncion", capital: "Asunción" },
  SR: { tz: "America/Paramaribo", capital: "Paramaribo" },
  SV: { tz: "America/El_Salvador", capital: "San Salvador" },
  UY: { tz: "America/Montevideo", capital: "Montevideo" },
  VE: { tz: "America/Caracas", capital: "Caracas" },

  // Europe
  AD: { tz: "Europe/Andorra", capital: "Andorra la Vella" },
  AL: { tz: "Europe/Tirane", capital: "Tirana" },
  AT: { tz: "Europe/Vienna", capital: "Vienna" },
  AX: { tz: "Europe/Mariehamn", capital: "Mariehamn" },
  BA: { tz: "Europe/Sarajevo", capital: "Sarajevo" },
  BE: { tz: "Europe/Brussels", capital: "Brussels" },
  BG: { tz: "Europe/Sofia", capital: "Sofia" },
  BY: { tz: "Europe/Minsk", capital: "Minsk" },
  CH: { tz: "Europe/Zurich", capital: "Bern" },
  CY: { tz: "Asia/Nicosia", capital: "Nicosia" },
  CZ: { tz: "Europe/Prague", capital: "Prague" },
  DE: { tz: "Europe/Berlin", capital: "Berlin" },
  DK: { tz: "Europe/Copenhagen", capital: "Copenhagen" },
  EE: { tz: "Europe/Tallinn", capital: "Tallinn" },
  ES: { tz: "Europe/Madrid", capital: "Madrid" },
  FI: { tz: "Europe/Helsinki", capital: "Helsinki" },
  FO: { tz: "Atlantic/Faroe", capital: "Tórshavn" },
  FR: { tz: "Europe/Paris", capital: "Paris" },
  GB: { tz: "Europe/London", capital: "London" },
  GG: { tz: "Europe/Guernsey", capital: "St. Helier" },
  GI: { tz: "Europe/Gibraltar", capital: "Gibraltar" },
  GR: { tz: "Europe/Athens", capital: "Athens" },
  HR: { tz: "Europe/Zagreb", capital: "Zagreb" },
  HU: { tz: "Europe/Budapest", capital: "Budapest" },
  IE: { tz: "Europe/Dublin", capital: "Dublin" },
  IM: { tz: "Europe/Isle_of_Man", capital: "Douglas" },
  IS: { tz: "Atlantic/Reykjavik", capital: "Reykjavík" },
  IT: { tz: "Europe/Rome", capital: "Rome" },
  JE: { tz: "Europe/Jersey", capital: "St. Helier" },
  LI: { tz: "Europe/Vaduz", capital: "Vaduz" },
  LT: { tz: "Europe/Vilnius", capital: "Vilnius" },
  LU: { tz: "Europe/Luxembourg", capital: "Luxembourg" },
  LV: { tz: "Europe/Riga", capital: "Riga" },
  MC: { tz: "Europe/Monaco", capital: "Monaco" },
  MD: { tz: "Europe/Chisinau", capital: "Chișinău" },
  ME: { tz: "Europe/Podgorica", capital: "Podgorica" },
  MK: { tz: "Europe/Skopje", capital: "Skopje" },
  MT: { tz: "Europe/Malta", capital: "Valletta" },
  NL: { tz: "Europe/Amsterdam", capital: "Amsterdam" },
  NO: { tz: "Europe/Oslo", capital: "Oslo" },
  PL: { tz: "Europe/Warsaw", capital: "Warsaw" },
  PT: { tz: "Europe/Lisbon", capital: "Lisbon" },
  RO: { tz: "Europe/Bucharest", capital: "Bucharest" },
  RS: { tz: "Europe/Belgrade", capital: "Belgrade" },
  RU: { tz: "Europe/Moscow", capital: "Moscow" },
  SE: { tz: "Europe/Stockholm", capital: "Stockholm" },
  SI: { tz: "Europe/Ljubljana", capital: "Ljubljana" },
  SJ: { tz: "Arctic/Longyearbyen", capital: "Longyearbyen" },
  SK: { tz: "Europe/Bratislava", capital: "Bratislava" },
  SM: { tz: "Europe/San_Marino", capital: "San Marino" },
  UA: { tz: "Europe/Kyiv", capital: "Kyiv" },
  VA: { tz: "Europe/Vatican", capital: "Vatican City" },
  XK: { tz: "Europe/Belgrade", capital: "Pristina" },

  // Middle East & North Africa
  AE: { tz: "Asia/Dubai", capital: "Abu Dhabi" },
  BH: { tz: "Asia/Bahrain", capital: "Manama" },
  DZ: { tz: "Africa/Algiers", capital: "Algiers" },
  EG: { tz: "Africa/Cairo", capital: "Cairo" },
  EH: { tz: "Africa/El_Aaiun", capital: "Laayoune" },
  IL: { tz: "Asia/Jerusalem", capital: "Jerusalem" },
  IQ: { tz: "Asia/Baghdad", capital: "Baghdad" },
  IR: { tz: "Asia/Tehran", capital: "Tehran" },
  JO: { tz: "Asia/Amman", capital: "Amman" },
  KW: { tz: "Asia/Kuwait", capital: "Kuwait City" },
  LB: { tz: "Asia/Beirut", capital: "Beirut" },
  LY: { tz: "Africa/Tripoli", capital: "Tripoli" },
  MA: { tz: "Africa/Casablanca", capital: "Rabat" },
  OM: { tz: "Asia/Muscat", capital: "Muscat" },
  PS: { tz: "Asia/Hebron", capital: "Ramallah" },
  QA: { tz: "Asia/Qatar", capital: "Doha" },
  SA: { tz: "Asia/Riyadh", capital: "Riyadh" },
  SD: { tz: "Africa/Khartoum", capital: "Khartoum" },
  SY: { tz: "Asia/Damascus", capital: "Damascus" },
  TN: { tz: "Africa/Tunis", capital: "Tunis" },
  TR: { tz: "Europe/Istanbul", capital: "Ankara" },
  YE: { tz: "Asia/Aden", capital: "Sanaa" },

  // Africa (sub-Saharan)
  AO: { tz: "Africa/Luanda", capital: "Luanda" },
  BF: { tz: "Africa/Ouagadougou", capital: "Ouagadougou" },
  BI: { tz: "Africa/Bujumbura", capital: "Gitega" },
  BJ: { tz: "Africa/Porto-Novo", capital: "Porto-Novo" },
  BW: { tz: "Africa/Gaborone", capital: "Gaborone" },
  CD: { tz: "Africa/Kinshasa", capital: "Kinshasa" },
  CF: { tz: "Africa/Bangui", capital: "Bangui" },
  CG: { tz: "Africa/Brazzaville", capital: "Brazzaville" },
  CI: { tz: "Africa/Abidjan", capital: "Yamoussoukro" },
  CM: { tz: "Africa/Douala", capital: "Yaoundé" },
  CV: { tz: "Atlantic/Cape_Verde", capital: "Praia" },
  DJ: { tz: "Africa/Djibouti", capital: "Djibouti" },
  ER: { tz: "Africa/Asmara", capital: "Asmara" },
  ET: { tz: "Africa/Addis_Ababa", capital: "Addis Ababa" },
  GA: { tz: "Africa/Libreville", capital: "Libreville" },
  GH: { tz: "Africa/Accra", capital: "Accra" },
  GM: { tz: "Africa/Banjul", capital: "Banjul" },
  GN: { tz: "Africa/Conakry", capital: "Conakry" },
  GQ: { tz: "Africa/Malabo", capital: "Malabo" },
  GW: { tz: "Africa/Bissau", capital: "Bissau" },
  KE: { tz: "Africa/Nairobi", capital: "Nairobi" },
  KM: { tz: "Indian/Comoro", capital: "Moroni" },
  LR: { tz: "Africa/Monrovia", capital: "Monrovia" },
  LS: { tz: "Africa/Maseru", capital: "Maseru" },
  MG: { tz: "Indian/Antananarivo", capital: "Antananarivo" },
  ML: { tz: "Africa/Bamako", capital: "Bamako" },
  MR: { tz: "Africa/Nouakchott", capital: "Nouakchott" },
  MU: { tz: "Indian/Mauritius", capital: "Port Louis" },
  MW: { tz: "Africa/Blantyre", capital: "Lilongwe" },
  MZ: { tz: "Africa/Maputo", capital: "Maputo" },
  NA: { tz: "Africa/Windhoek", capital: "Windhoek" },
  NE: { tz: "Africa/Niamey", capital: "Niamey" },
  NG: { tz: "Africa/Lagos", capital: "Abuja" },
  RE: { tz: "Indian/Reunion", capital: "Saint-Denis" },
  RW: { tz: "Africa/Kigali", capital: "Kigali" },
  SC: { tz: "Indian/Mahe", capital: "Victoria" },
  SH: { tz: "Atlantic/St_Helena", capital: "Jamestown" },
  SL: { tz: "Africa/Freetown", capital: "Freetown" },
  SN: { tz: "Africa/Dakar", capital: "Dakar" },
  SO: { tz: "Africa/Mogadishu", capital: "Mogadishu" },
  SS: { tz: "Africa/Juba", capital: "Juba" },
  ST: { tz: "Africa/Sao_Tome", capital: "São Tomé" },
  SZ: { tz: "Africa/Mbabane", capital: "Mbabane" },
  TD: { tz: "Africa/Ndjamena", capital: "N'Djamena" },
  TG: { tz: "Africa/Lome", capital: "Lomé" },
  TZ: { tz: "Africa/Dar_es_Salaam", capital: "Dodoma" },
  UG: { tz: "Africa/Kampala", capital: "Kampala" },
  YT: { tz: "Indian/Mayotte", capital: "Mamoudzou" },
  ZA: { tz: "Africa/Johannesburg", capital: "Pretoria" },
  ZM: { tz: "Africa/Lusaka", capital: "Lusaka" },
  ZW: { tz: "Africa/Harare", capital: "Harare" },

  // South Asia
  AF: { tz: "Asia/Kabul", capital: "Kabul" },
  BD: { tz: "Asia/Dhaka", capital: "Dhaka" },
  BT: { tz: "Asia/Thimphu", capital: "Thimphu" },
  IN: { tz: "Asia/Kolkata", capital: "New Delhi" },
  LK: { tz: "Asia/Colombo", capital: "Colombo" },
  MV: { tz: "Indian/Maldives", capital: "Malé" },
  NP: { tz: "Asia/Kathmandu", capital: "Kathmandu" },
  PK: { tz: "Asia/Karachi", capital: "Islamabad" },

  // East Asia
  CN: { tz: "Asia/Shanghai", capital: "Beijing" },
  HK: { tz: "Asia/Hong_Kong", capital: "Hong Kong" },
  JP: { tz: "Asia/Tokyo", capital: "Tokyo" },
  KP: { tz: "Asia/Pyongyang", capital: "Pyongyang" },
  KR: { tz: "Asia/Seoul", capital: "Seoul" },
  MN: { tz: "Asia/Ulaanbaatar", capital: "Ulaanbaatar" },
  MO: { tz: "Asia/Macau", capital: "Macao" },
  TW: { tz: "Asia/Taipei", capital: "Taipei" },

  // Southeast Asia
  BN: { tz: "Asia/Brunei", capital: "Bandar Seri Begawan" },
  ID: { tz: "Asia/Jakarta", capital: "Jakarta" },
  KH: { tz: "Asia/Phnom_Penh", capital: "Phnom Penh" },
  LA: { tz: "Asia/Vientiane", capital: "Vientiane" },
  MM: { tz: "Asia/Yangon", capital: "Naypyidaw" },
  MY: { tz: "Asia/Kuala_Lumpur", capital: "Kuala Lumpur" },
  PH: { tz: "Asia/Manila", capital: "Manila" },
  SG: { tz: "Asia/Singapore", capital: "Singapore" },
  TH: { tz: "Asia/Bangkok", capital: "Bangkok" },
  TL: { tz: "Asia/Dili", capital: "Dili" },
  VN: { tz: "Asia/Ho_Chi_Minh", capital: "Hanoi" },

  // Central Asia & Caucasus
  AM: { tz: "Asia/Yerevan", capital: "Yerevan" },
  AZ: { tz: "Asia/Baku", capital: "Baku" },
  GE: { tz: "Asia/Tbilisi", capital: "Tbilisi" },
  KG: { tz: "Asia/Bishkek", capital: "Bishkek" },
  KZ: { tz: "Asia/Almaty", capital: "Astana" },
  TJ: { tz: "Asia/Dushanbe", capital: "Dushanbe" },
  TM: { tz: "Asia/Ashgabat", capital: "Ashgabat" },
  UZ: { tz: "Asia/Tashkent", capital: "Tashkent" },

  // Oceania & Pacific
  AS: { tz: "Pacific/Pago_Pago", capital: "Pago Pago" },
  AU: { tz: "Australia/Sydney", capital: "Canberra" },
  CK: { tz: "Pacific/Rarotonga", capital: "Avarua" },
  FJ: { tz: "Pacific/Fiji", capital: "Suva" },
  FM: { tz: "Pacific/Pohnpei", capital: "Palikir" },
  GU: { tz: "Pacific/Guam", capital: "Hagåtña" },
  KI: { tz: "Pacific/Tarawa", capital: "Tarawa" },
  MH: { tz: "Pacific/Majuro", capital: "Majuro" },
  MP: { tz: "Pacific/Saipan", capital: "Saipan" },
  NC: { tz: "Pacific/Noumea", capital: "Nouméa" },
  NR: { tz: "Pacific/Nauru", capital: "Yaren" },
  NU: { tz: "Pacific/Niue", capital: "Alofi" },
  NZ: { tz: "Pacific/Auckland", capital: "Wellington" },
  PF: { tz: "Pacific/Tahiti", capital: "Papeete" },
  PG: { tz: "Pacific/Port_Moresby", capital: "Port Moresby" },
  PW: { tz: "Pacific/Palau", capital: "Ngerulmud" },
  SB: { tz: "Pacific/Guadalcanal", capital: "Honiara" },
  TO: { tz: "Pacific/Tongatapu", capital: "Nuku'alofa" },
  TV: { tz: "Pacific/Funafuti", capital: "Funafuti" },
  VU: { tz: "Pacific/Efate", capital: "Port Vila" },
  WF: { tz: "Pacific/Wallis", capital: "Mata-Utu" },
  WS: { tz: "Pacific/Apia", capital: "Apia" }
};

const UNKNOWN_CODES = new Set(["XX", "T1"]);
const META_KEYS = new Set(Object.keys(COUNTRY_META));

/**
 * Populated regional timezones for countries that span more than one timezone.
 * Ordered in a natural geographic progression; the primary zone in COUNTRY_META
 * is always included so callers can highlight it.
 */
export const COUNTRY_TIMEZONES = {
  US: [
    { label: "New York (Eastern)", tz: "America/New_York" },
    { label: "Chicago (Central)", tz: "America/Chicago" },
    { label: "Denver (Mountain)", tz: "America/Denver" },
    { label: "Los Angeles (Pacific)", tz: "America/Los_Angeles" },
    { label: "Anchorage (Alaska)", tz: "America/Anchorage" },
    { label: "Honolulu (Hawaii)", tz: "Pacific/Honolulu" }
  ],
  CA: [
    { label: "St. John's (Newfoundland)", tz: "America/St_Johns" },
    { label: "Halifax (Atlantic)", tz: "America/Halifax" },
    { label: "Toronto (Eastern)", tz: "America/Toronto" },
    { label: "Winnipeg (Central)", tz: "America/Winnipeg" },
    { label: "Edmonton (Mountain)", tz: "America/Edmonton" },
    { label: "Vancouver (Pacific)", tz: "America/Vancouver" }
  ],
  MX: [
    { label: "Cancún (Eastern)", tz: "America/Cancun" },
    { label: "Mexico City (Central)", tz: "America/Mexico_City" },
    { label: "Hermosillo (Mountain)", tz: "America/Hermosillo" },
    { label: "Tijuana (Pacific)", tz: "America/Tijuana" }
  ],
  BR: [
    { label: "Fernando de Noronha", tz: "America/Noronha" },
    { label: "São Paulo (Brasília)", tz: "America/Sao_Paulo" },
    { label: "Manaus (Amazon)", tz: "America/Manaus" },
    { label: "Rio Branco (Acre)", tz: "America/Rio_Branco" }
  ],
  RU: [
    { label: "Kaliningrad", tz: "Europe/Kaliningrad" },
    { label: "Moscow", tz: "Europe/Moscow" },
    { label: "Samara", tz: "Europe/Samara" },
    { label: "Yekaterinburg", tz: "Asia/Yekaterinburg" },
    { label: "Omsk", tz: "Asia/Omsk" },
    { label: "Krasnoyarsk", tz: "Asia/Krasnoyarsk" },
    { label: "Irkutsk", tz: "Asia/Irkutsk" },
    { label: "Yakutsk", tz: "Asia/Yakutsk" },
    { label: "Vladivostok", tz: "Asia/Vladivostok" },
    { label: "Kamchatka", tz: "Asia/Kamchatka" }
  ],
  AU: [
    { label: "Sydney / Melbourne", tz: "Australia/Sydney" },
    { label: "Brisbane", tz: "Australia/Brisbane" },
    { label: "Adelaide", tz: "Australia/Adelaide" },
    { label: "Darwin", tz: "Australia/Darwin" },
    { label: "Perth", tz: "Australia/Perth" }
  ],
  ID: [
    { label: "Jakarta (WIB)", tz: "Asia/Jakarta" },
    { label: "Bali / Makassar (WITA)", tz: "Asia/Makassar" },
    { label: "Jayapura (WIT)", tz: "Asia/Jayapura" }
  ],
  CD: [
    { label: "Kinshasa (West)", tz: "Africa/Kinshasa" },
    { label: "Lubumbashi (East)", tz: "Africa/Lubumbashi" }
  ],
  ES: [
    { label: "Madrid (Mainland)", tz: "Europe/Madrid" },
    { label: "Canary Islands", tz: "Atlantic/Canary" }
  ],
  PT: [
    { label: "Lisbon (Mainland)", tz: "Europe/Lisbon" },
    { label: "Azores", tz: "Atlantic/Azores" }
  ],
  CL: [
    { label: "Santiago (Mainland)", tz: "America/Santiago" },
    { label: "Easter Island", tz: "Pacific/Easter" }
  ],
  EC: [
    { label: "Quito (Mainland)", tz: "America/Guayaquil" },
    { label: "Galápagos", tz: "Pacific/Galapagos" }
  ],
  MN: [
    { label: "Ulaanbaatar (East)", tz: "Asia/Ulaanbaatar" },
    { label: "Hovd (West)", tz: "Asia/Hovd" }
  ],
  NZ: [
    { label: "Auckland (Mainland)", tz: "Pacific/Auckland" },
    { label: "Chatham Islands", tz: "Pacific/Chatham" }
  ],
  GL: [
    { label: "Nuuk (West)", tz: "America/Nuuk" },
    { label: "Ittoqqortoormiit (East)", tz: "America/Scoresbysund" },
    { label: "Thule (North)", tz: "America/Thule" }
  ],
  PG: [
    { label: "Port Moresby", tz: "Pacific/Port_Moresby" },
    { label: "Bougainville", tz: "Pacific/Bougainville" }
  ],
  FM: [
    { label: "Pohnpei", tz: "Pacific/Pohnpei" },
    { label: "Chuuk", tz: "Pacific/Chuuk" }
  ],
  KI: [
    { label: "Tarawa (Gilbert)", tz: "Pacific/Tarawa" },
    { label: "Kanton (Phoenix)", tz: "Pacific/Kanton" },
    { label: "Kiritimati (Line)", tz: "Pacific/Kiritimati" }
  ],
  PF: [
    { label: "Tahiti", tz: "Pacific/Tahiti" },
    { label: "Marquesas", tz: "Pacific/Marquesas" },
    { label: "Gambier", tz: "Pacific/Gambier" }
  ]
};

/**
 * Normalize any input to a 2-letter uppercase country code, or "".
 * @param {unknown} code
 * @returns {string}
 */
export function normalizeMetaCode(code) {
  if (typeof code !== "string") return "";
  const upper = code.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(upper) ? upper : "";
}

/**
 * Look up offline metadata for an ISO-2 country code.
 * @param {unknown} code
 * @returns {{ code: string, tz: string, capital: string } | null}
 */
export function getCountryMeta(code) {
  const norm = normalizeMetaCode(code);
  if (!norm || UNKNOWN_CODES.has(norm) || !META_KEYS.has(norm)) return null;
  const meta = COUNTRY_META[norm];
  if (!meta || !meta.tz || !meta.capital) return null;
  return { code: norm, tz: meta.tz, capital: meta.capital };
}

function formatZoneAt(tz, date) {
  const twelveHour = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  });
  const time = twelveHour.format(date);

  const twentyFourHour = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "numeric",
    hour12: false
  });
  // Some ICU builds emit "24" for midnight even with hour12: false.
  const hour = Number(twentyFourHour.format(date)) % 24;
  if (!Number.isFinite(hour)) return null;

  return {
    time,
    hour,
    isDaytime: hour >= 6 && hour < 19
  };
}

/**
 * Signed UTC offset in minutes for an IANA timezone at a given Date.
 * Used only to sort earliest -> latest local time for multi-tz ranges.
 */
function zoneOffsetMinutes(tz, date) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).formatToParts(date);
    const get = (type) => Number(parts.find((p) => p.type === type)?.value || 0);
    const wallUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"));
    const baseUtc = Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
      date.getUTCHours(),
      date.getUTCMinutes()
    );
    return Math.round((wallUtc - baseUtc) / 60000);
  } catch {
    return 0;
  }
}

/**
 * Local time in a country's primary timezone. Never throws.
 * @param {unknown} code
 * @param {number} [now]
 * @returns {{ time: string, hour: number, isDaytime: boolean, tz: string, capital: string } | null}
 */
export function getCountryLocalTime(code, now = Date.now()) {
  const meta = getCountryMeta(code);
  if (!meta) return null;
  try {
    const date = new Date(now);
    if (Number.isNaN(date.getTime())) return null;

    const formatted = formatZoneAt(meta.tz, date);
    if (!formatted) return null;

    return {
      time: formatted.time,
      hour: formatted.hour,
      isDaytime: formatted.isDaytime,
      tz: meta.tz,
      capital: meta.capital
    };
  } catch {
    return null;
  }
}

/**
 * All populated local times for a country (1 entry for single-zone countries,
 * multiple entries for multi-timezone countries). Never throws.
 * @param {unknown} code
 * @param {number} [now]
 * @returns {Array<{ label: string, tz: string, time: string, hour: number, isDaytime: boolean, isPrimary: boolean }>}
 */
export function getCountryTimezones(code, now = Date.now()) {
  const meta = getCountryMeta(code);
  if (!meta) return [];
  try {
    const date = new Date(now);
    if (Number.isNaN(date.getTime())) return [];

    const defs = COUNTRY_TIMEZONES[meta.code] || [{ label: meta.capital, tz: meta.tz }];
    const out = [];
    for (const def of defs) {
      try {
        const formatted = formatZoneAt(def.tz, date);
        if (!formatted) continue;
        out.push({
          label: def.label,
          tz: def.tz,
          time: formatted.time,
          hour: formatted.hour,
          isDaytime: formatted.isDaytime,
          isPrimary: def.tz === meta.tz
        });
      } catch {
        // Skip any zone unsupported by an unusual runtime ICU build.
      }
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Compact glance model for the floating HUD pill. Never throws.
 * @param {unknown} code
 * @param {number} [priorChatCount]
 * @param {number} [now]
 * @returns {{ timeStr: string, isDaytime: boolean, capital: string, badgeText: string, isNew: boolean, isMultiTz: boolean, timeRange: string, zones: Array<object>, tooltip: string }}
 */
export function formatCountryGlance(code, priorChatCount = 0, now = Date.now()) {
  const count = Number(priorChatCount);
  const visits = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  const isNew = visits === 0;
  const badgeText = isNew ? "New!" : `Met ${visits}×`;

  const local = getCountryLocalTime(code, now);
  if (!local) {
    return {
      timeStr: "",
      isDaytime: false,
      capital: "",
      badgeText,
      isNew,
      isMultiTz: false,
      timeRange: "",
      zones: [],
      tooltip: "Unknown country"
    };
  }

  const zones = getCountryTimezones(code, now);
  const isMultiTz = zones.length > 1;
  let timeRange = "";
  if (isMultiTz) {
    const date = new Date(now);
    const sorted = [...zones].sort((a, b) => zoneOffsetMinutes(a.tz, date) - zoneOffsetMinutes(b.tz, date));
    const earliest = sorted[0]?.time;
    const latest = sorted[sorted.length - 1]?.time;
    if (earliest && latest && earliest !== latest) {
      timeRange = `${earliest}–${latest}`;
    }
  }

  const visitLabel = isNew ? "New country!" : `Met ${visits}×`;
  const tooltip = isMultiTz
    ? `${local.capital} · ${local.time}${timeRange ? ` (${zones.length} zones: ${timeRange})` : ` (${zones.length} zones)`} · ${visitLabel} · Click for all times`
    : `${local.capital} · ${local.time} local · ${visitLabel}`;

  return {
    timeStr: isMultiTz ? `~${local.time}` : local.time,
    isDaytime: local.isDaytime,
    capital: local.capital,
    badgeText,
    isNew,
    isMultiTz,
    timeRange,
    zones,
    tooltip
  };
}
