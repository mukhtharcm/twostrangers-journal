// Interactive, fully offline world map for the Country Journal.
//
// The map is plain SVG built from ../shared/world-paths.js: subtle landmass
// silhouettes, a shaded silhouette for every country you have met, and a
// glowing marker at each country's centre so small countries (SG, HK, BE, ZW,
// QA ...) stay easy to spot and click. No tiles, no network, no dependencies.
//
// The same data also drives a 1200x675 share card drawn on a canvas, so a
// journal can be posted as one PNG in a click.

import {
  getCountryName,
  getFlagEmoji,
  getCountryRegion
} from "../shared/countries.js";
import {
  MAP_VIEWBOX,
  CONTINENT_PATHS,
  COUNTRY_CENTROIDS,
  COUNTRY_SHAPES,
  projectPoint
} from "../shared/world-paths.js";

const SVG_NS = "http://www.w3.org/2000/svg";

/** Shading metrics the map understands, in cycle order. */
export const MAP_METRICS = ["chats", "talkRate", "pairings"];

const METRIC_LABEL = {
  chats: "chats",
  talkRate: "talk rate",
  pairings: "pairings"
};

const RGB = {
  thread: [229, 38, 43],
  ok: [29, 138, 78],
  amber: [217, 130, 0],
  ink: [24, 24, 38],
  dim: [93, 95, 116],
  land: [223, 226, 236],
  card: [255, 255, 255],
  surface: [230, 232, 240]
};

const SYSTEM_FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const SUPPORTS_COLOR_MIX = (() => {
  try {
    return typeof CSS !== "undefined" && typeof CSS.supports === "function"
      ? CSS.supports("color", "color-mix(in srgb, red, blue)")
      : false;
  } catch {
    return false;
  }
})();

const normalizeMetric = (metric) =>
  MAP_METRICS.includes(metric) ? metric : "chats";

const RESERVED_CODES = new Set(["XX", "T1", "EU", "AP", "ZZ"]);

function countryCodeOf(record) {
  const raw = record && record.country;
  const code = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (!/^[A-Z]{2}$/.test(code) || RESERVED_CODES.has(code)) return "";
  return code;
}

/** True when both sides sent at least one message. */
function bothSpoke(record) {
  if (typeof record.bothSpoke === "boolean") return record.bothSpoke;
  const mine = Number(record.myMsgCount) || 0;
  const theirs = Number(record.theirMsgCount) || 0;
  if (mine || theirs) return mine >= 1 && theirs >= 1;
  const events = Array.isArray(record.events) ? record.events : [];
  let myMsg = false;
  let theirMsg = false;
  for (const event of events) {
    if (!event || event.kind !== "msg") continue;
    if (event.sender === "me") myMsg = true;
    else theirMsg = true;
  }
  return myMsg && theirMsg;
}

/** Total messages in a record, however the record happens to store them. */
function messageCount(record) {
  if (record.totalMsgCount != null && Number.isFinite(Number(record.totalMsgCount))) {
    return Number(record.totalMsgCount);
  }
  const counted = (Number(record.myMsgCount) || 0) + (Number(record.theirMsgCount) || 0);
  if (counted) return counted;
  const events = Array.isArray(record.events) ? record.events : [];
  let total = 0;
  for (const event of events) if (event && event.kind === "msg") total += 1;
  return total;
}

/**
 * Aggregate the journal into per-country map stats.
 *
 * Chats and pairings share ids in the journal, so records are merged by id and
 * a chat wins over its pairing twin - nothing is counted twice. Pairings that
 * were never saved as chats still count, which is what makes the map complete.
 *
 * @param {Array<object>} chats saved chats
 * @param {Array<object>} pairings every logged pairing
 * @returns {Map<string, {code: string, chats: number, pairings: number, talked: number, talkRate: number, msgs: number}>}
 */
export function computeMapStats(chats = [], pairings = []) {
  const records = new Map();
  const anonymous = [];

  const stage = (list, kind) => {
    if (!Array.isArray(list)) return;
    for (const record of list) {
      if (!record || typeof record !== "object") continue;
      const id = record.id == null ? "" : String(record.id);
      if (!id) {
        anonymous.push({ record, kind });
        continue;
      }
      const previous = records.get(id);
      if (previous && previous.kind === "chat" && kind !== "chat") continue;
      records.set(id, { record, kind });
    }
  };

  stage(pairings, "pairing");
  stage(chats, "chat");

  const stats = new Map();
  for (const { record, kind } of [...records.values(), ...anonymous]) {
    const code = countryCodeOf(record);
    if (!code) continue;
    let entry = stats.get(code);
    if (!entry) {
      entry = { code, chats: 0, pairings: 0, talked: 0, talkRate: 0, msgs: 0 };
      stats.set(code, entry);
    }
    if (kind === "chat") entry.chats += 1;
    else entry.pairings += 1;
    if (bothSpoke(record)) entry.talked += 1;
    entry.msgs += messageCount(record);
  }

  for (const entry of stats.values()) {
    const total = entry.chats + entry.pairings;
    entry.talkRate = total ? entry.talked / total : 0;
  }

  return stats;
}

/** The number a metric shades by. "chats" means every logged conversation. */
function metricValue(entry, metric) {
  if (metric === "talkRate") return entry.talkRate;
  if (metric === "pairings") return entry.pairings;
  return entry.chats + entry.pairings;
}

const mixRgb = (a, b, t) => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t)
];

const rgba = (color, alpha) =>
  `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;

/** Theme-aware fill for the SVG, so light and dark mode both look right. */
function svgFill(metric, t) {
  if (metric === "talkRate") return "var(--ok)";
  if (metric === "pairings") {
    if (!SUPPORTS_COLOR_MIX) return "var(--thread)";
    const threadShare = Math.round(100 - 72 * t);
    return `color-mix(in srgb, var(--thread) ${threadShare}%, #d98200)`;
  }
  return "var(--thread)";
}

/** Flat colour for canvas drawing (canvas cannot read CSS variables). */
function canvasColor(metric, t) {
  if (metric === "talkRate") return RGB.ok;
  if (metric === "pairings") return mixRgb(RGB.thread, RGB.amber, t);
  return RGB.thread;
}

function svgNode(name, attrs = {}) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) {
    if (value != null) node.setAttribute(key, String(value));
  }
  return node;
}

function describeCountry(entry) {
  const total = entry.chats + entry.pairings;
  const pct = Math.round(entry.talkRate * 100);
  const chats = `${total} ${total === 1 ? "chat" : "chats"}`;
  const msgs = `${entry.msgs} ${entry.msgs === 1 ? "msg" : "msgs"}`;
  return `${chats} · ${pct}% talked · ${msgs}`;
}

function tooltipLine(entry) {
  return `${getFlagEmoji(entry.code)} ${getCountryName(entry.code)} · ${describeCountry(entry)}`;
}

/**
 * Draw an interactive country map into `containerEl`.
 *
 * @param {HTMLElement} containerEl element to render into (its children are replaced)
 * @param {object} [options]
 * @param {Array<object>} [options.chats] saved chats
 * @param {Array<object>} [options.pairings] every logged pairing
 * @param {"chats"|"talkRate"|"pairings"} [options.metric] shading metric
 * @param {string} [options.selectedCountry] ISO-2 code to ring
 * @param {(code: string) => void} [options.onSelectCountry] called on click / Enter
 * @returns {{stats: Map<string, object>, countryCount: number}}
 */
export function renderWorldMap(containerEl, options = {}) {
  const {
    chats = [],
    pairings = [],
    metric = "chats",
    selectedCountry = "",
    onSelectCountry = () => {}
  } = options || {};

  if (!containerEl || typeof containerEl.appendChild !== "function") {
    throw new TypeError("renderWorldMap needs a container element");
  }

  const stats = computeMapStats(chats, pairings);
  const metricKey = normalizeMetric(metric);
  const selected = typeof selectedCountry === "string"
    ? selectedCountry.trim().toUpperCase()
    : "";

  const met = [];
  for (const entry of stats.values()) {
    const centre = COUNTRY_CENTROIDS[entry.code];
    if (!centre) continue;
    met.push({
      entry,
      point: projectPoint(centre[0], centre[1]),
      value: metricValue(entry, metricKey),
      encounters: entry.chats + entry.pairings
    });
  }
  met.sort((a, b) =>
    b.value - a.value ||
    b.encounters - a.encounters ||
    a.entry.code.localeCompare(b.entry.code)
  );

  const maxValue = met.reduce((max, item) => Math.max(max, item.value), 0) || 1;
  const maxEncounters = met.reduce((max, item) => Math.max(max, item.encounters), 0) || 1;

  const wrap = document.createElement("div");
  wrap.className = "world-map";
  wrap.style.position = "relative";
  wrap.style.width = "100%";

  const svg = svgNode("svg", {
    class: "world-map__svg",
    viewBox: `0 0 ${MAP_VIEWBOX.width} ${MAP_VIEWBOX.height}`,
    preserveAspectRatio: "xMidYMid meet",
    role: "img",
    "aria-label": `World map: ${met.length} ${met.length === 1 ? "country" : "countries"} met, shaded by ${METRIC_LABEL[metricKey]}`
  });
  svg.style.display = "block";
  svg.style.width = "100%";
  svg.style.height = "auto";
  svg.style.overflow = "visible";
  svg.style.touchAction = "manipulation";

  // --- ocean + landmass silhouette -------------------------------------
  const landLayer = svgNode("g", { class: "world-map__land" });
  for (const d of Object.values(CONTINENT_PATHS)) {
    const path = svgNode("path", { d });
    path.style.fill = "var(--line)";
    path.style.fillOpacity = "0.5";
    path.style.stroke = "none";
    landLayer.appendChild(path);
  }
  svg.appendChild(landLayer);

  // --- floating tooltip -------------------------------------------------
  const tip = document.createElement("div");
  tip.className = "world-map__tip";
  tip.setAttribute("role", "status");
  tip.style.cssText = [
    "position:absolute",
    "display:none",
    "pointer-events:none",
    "z-index:5",
    "padding:6px 9px",
    "border-radius:7px",
    "background:var(--card)",
    "border:1px solid var(--line)",
    "box-shadow:0 6px 18px rgba(0,0,0,0.16)",
    "color:var(--ink)",
    `font:600 12px/1.35 ${SYSTEM_FONT}`,
    "white-space:nowrap",
    "transform:translate(-50%,-100%)",
    "margin-top:-10px"
  ].join(";");

  const showTip = (entry, target) => {
    tip.textContent = tooltipLine(entry);
    tip.style.display = "block";
    const wrapRect = wrap.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const width = tip.offsetWidth || 0;
    const centreX = targetRect.left - wrapRect.left + targetRect.width / 2;
    const clampedX = Math.min(
      Math.max(centreX, width / 2 + 4),
      Math.max(width / 2 + 4, wrapRect.width - width / 2 - 4)
    );
    tip.style.left = `${clampedX}px`;
    tip.style.top = `${targetRect.top - wrapRect.top}px`;
  };

  const hideTip = () => {
    tip.style.display = "none";
  };

  const select = (code) => {
    if (typeof onSelectCountry === "function") onSelectCountry(code);
  };

  // --- country silhouettes ---------------------------------------------
  const countryLayer = svgNode("g", { class: "world-map__countries" });
  for (const item of met) {
    const d = COUNTRY_SHAPES[item.entry.code];
    if (!d) continue;
    const t = Math.min(1, item.value / maxValue);
    const path = svgNode("path", {
      d,
      class: "world-map__country",
      "data-country": item.entry.code
    });
    path.style.fill = svgFill(metricKey, t);
    path.style.fillOpacity = String(0.16 + 0.74 * t);
    path.style.stroke = "var(--card)";
    path.style.strokeWidth = "0.6";
    path.style.strokeLinejoin = "round";
    path.style.cursor = "pointer";
    if (item.entry.code === selected) {
      path.style.stroke = "var(--ink)";
      path.style.strokeWidth = "1.1";
    }
    path.addEventListener("pointerenter", () => showTip(item.entry, path));
    path.addEventListener("pointerleave", hideTip);
    path.addEventListener("click", () => select(item.entry.code));
    countryLayer.appendChild(path);
  }
  svg.appendChild(countryLayer);

  // --- markers ----------------------------------------------------------
  const markerLayer = svgNode("g", { class: "world-map__markers" });
  for (const item of met) {
    const { entry, point } = item;
    const t = Math.min(1, item.value / maxValue);
    const size = 4 + 4.5 * Math.sqrt(item.encounters / maxEncounters);
    const fill = svgFill(metricKey, t);

    const group = svgNode("g", {
      class: "world-map__marker",
      "data-country": entry.code,
      tabindex: "0",
      role: "button",
      "aria-label": `${getCountryName(entry.code)} (${getCountryRegion(entry.code)}): ${describeCountry(entry)}`
    });
    group.style.cursor = "pointer";
    group.style.outline = "none";

    // Generous invisible hit target so a 1-pixel country is still easy to hover
    // and tap when the map is squeezed into the side panel.
    const hit = svgNode("circle", { cx: point.x, cy: point.y, r: Math.max(11, size * 1.9) });
    hit.style.fill = "transparent";

    const halo = svgNode("circle", { cx: point.x, cy: point.y, r: size * 2.35 });
    halo.style.fill = fill;
    halo.style.fillOpacity = "0.16";
    halo.style.pointerEvents = "none";

    const dot = svgNode("circle", { cx: point.x, cy: point.y, r: size });
    dot.style.fill = fill;
    dot.style.fillOpacity = "0.95";
    dot.style.stroke = "var(--card)";
    dot.style.strokeWidth = "1.1";

    group.append(hit, halo, dot);

    if (entry.code === selected) {
      const seat = svgNode("circle", { cx: point.x, cy: point.y, r: size + 3 });
      seat.style.fill = "none";
      seat.style.stroke = "var(--card)";
      seat.style.strokeWidth = "3.4";
      seat.style.pointerEvents = "none";
      const ring = svgNode("circle", { cx: point.x, cy: point.y, r: size + 3 });
      ring.style.fill = "none";
      ring.style.stroke = "var(--ink)";
      ring.style.strokeWidth = "1.5";
      ring.style.pointerEvents = "none";
      group.append(seat, ring);
    }

    group.addEventListener("pointerenter", () => showTip(entry, group));
    group.addEventListener("pointerleave", hideTip);
    group.addEventListener("click", () => select(entry.code));
    group.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        select(entry.code);
      }
    });
    markerLayer.appendChild(group);
  }
  svg.appendChild(markerLayer);

  wrap.append(svg, tip);
  containerEl.replaceChildren(wrap);

  return { stats, countryCount: met.length };
}

// ---------------------------------------------------------------------------
// Share card
// ---------------------------------------------------------------------------

function roundRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.arcTo(x + width, y, x + width, y + r, r);
  ctx.lineTo(x + width, y + height - r);
  ctx.arcTo(x + width, y + height, x + width - r, y + height, r);
  ctx.lineTo(x + r, y + height);
  ctx.arcTo(x, y + height, x, y + height - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

/**
 * Render a 1200x675 share card and return it as a PNG data URL.
 *
 * The card is drawn off-screen on a canvas, so it never touches the page:
 * paper background, an editorial heading with the country count, the shaded
 * world map, red arcs linking the countries met most, and a small footer.
 *
 * @param {object} [options]
 * @param {Array<object>} [options.chats] saved chats
 * @param {Array<object>} [options.pairings] every logged pairing
 * @param {"chats"|"talkRate"|"pairings"} [options.metric] shading metric
 * @returns {Promise<string>} `canvas.toDataURL("image/png")`
 */
export async function exportWorldMapPng({ chats = [], pairings = [], metric = "chats" } = {}) {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    throw new Error("exportWorldMapPng needs a DOM");
  }

  const stats = computeMapStats(chats, pairings);
  const metricKey = normalizeMetric(metric);

  const met = [];
  for (const entry of stats.values()) {
    const centre = COUNTRY_CENTROIDS[entry.code];
    if (!centre) continue;
    met.push({
      entry,
      point: projectPoint(centre[0], centre[1]),
      value: metricValue(entry, metricKey),
      encounters: entry.chats + entry.pairings
    });
  }
  met.sort((a, b) =>
    b.value - a.value ||
    b.encounters - a.encounters ||
    a.entry.code.localeCompare(b.entry.code)
  );

  const maxValue = met.reduce((max, item) => Math.max(max, item.value), 0) || 1;
  const maxEncounters = met.reduce((max, item) => Math.max(max, item.encounters), 0) || 1;

  const WIDTH = 1200;
  const HEIGHT = 675;

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D is unavailable");

  if (document.fonts && document.fonts.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // A font hiccup must never block the share card.
    }
  }

  // Paper, then the white journal panel.
  ctx.fillStyle = "#e6e8f0";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  ctx.save();
  ctx.shadowColor = "rgba(24,24,38,0.10)";
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 8;
  roundRect(ctx, 24, 24, WIDTH - 48, HEIGHT - 48, 28);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.restore();

  // Kicker.
  ctx.save();
  ctx.fillStyle = "#5d5f74";
  ctx.font = `600 12px ${SYSTEM_FONT}`;
  if ("letterSpacing" in ctx) ctx.letterSpacing = "2.4px";
  ctx.fillText("COUNTRY JOURNAL", 72, 88);
  ctx.restore();

  // Heading: "I've met strangers across N countries", number in thread red.
  const count = met.length;
  const totalChats = met.reduce((sum, item) => sum + item.encounters, 0);
  const totalMsgs = met.reduce((sum, item) => sum + item.entry.msgs, 0);
  const totalTalked = met.reduce((sum, item) => sum + item.entry.talked, 0);
  const talkPct = totalChats ? Math.round((totalTalked / totalChats) * 100) : 0;

  ctx.font = `700 42px ${SYSTEM_FONT}`;
  ctx.textBaseline = "alphabetic";
  const lead = "I've met strangers across ";
  const figure = String(count);
  const tail = count === 1 ? " country" : " countries";
  let cursor = 72;
  const y = 146;
  for (const [text, color] of [[lead, "#181826"], [figure, "#e5262b"], [tail, "#181826"]]) {
    ctx.fillStyle = color;
    ctx.fillText(text, cursor, y);
    cursor += ctx.measureText(text).width;
  }

  ctx.fillStyle = "#5d5f74";
  ctx.font = `400 17px ${SYSTEM_FONT}`;
  ctx.fillText(
    `${totalChats} ${totalChats === 1 ? "chat" : "chats"} · ${talkPct}% real conversations · ${totalMsgs} messages`,
    72,
    182
  );

  // Map, scaled to sit inside the panel.
  const scale = 0.86;
  const mapWidth = MAP_VIEWBOX.width * scale;
  const mapHeight = MAP_VIEWBOX.height * scale;
  const offsetX = (WIDTH - mapWidth) / 2;
  const offsetY = 186;
  const toCanvas = (point) => ({ x: offsetX + point.x * scale, y: offsetY + point.y * scale });

  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  for (const d of Object.values(CONTINENT_PATHS)) {
    ctx.fillStyle = "#dfe2ec";
    ctx.fill(new Path2D(d));
  }
  for (const item of met) {
    const d = COUNTRY_SHAPES[item.entry.code];
    if (!d) continue;
    const t = Math.min(1, item.value / maxValue);
    ctx.fillStyle = rgba(canvasColor(metricKey, t), 0.2 + 0.66 * t);
    ctx.fill(new Path2D(d));
  }
  ctx.restore();

  // Red arcs from the top country out to the runners-up.
  if (met.length > 1) {
    const origin = toCanvas(met[0].point);
    const reach = Math.min(met.length, 6);
    ctx.save();
    ctx.strokeStyle = "rgba(229,38,43,0.22)";
    ctx.lineWidth = 1.8;
    for (let i = 1; i < reach; i += 1) {
      const target = toCanvas(met[i].point);
      const midX = (origin.x + target.x) / 2;
      const midY = (origin.y + target.y) / 2;
      const lift = 26 + Math.hypot(target.x - origin.x, target.y - origin.y) * 0.12;
      ctx.beginPath();
      ctx.moveTo(origin.x, origin.y);
      ctx.quadraticCurveTo(midX, midY - lift, target.x, target.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Dots on top of the map, with a halo and a paper ring.
  for (const item of met) {
    const { x, y: cy } = toCanvas(item.point);
    const t = Math.min(1, item.value / maxValue);
    const radius = 4.5 + 6.5 * Math.sqrt(item.encounters / maxEncounters);
    const color = canvasColor(metricKey, t);

    ctx.beginPath();
    ctx.fillStyle = rgba(color, 0.18);
    ctx.arc(x, cy, radius * 2.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.fillStyle = rgba(color, 0.95);
    ctx.arc(x, cy, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
  }

  // Footer.
  ctx.fillStyle = "#5d5f74";
  ctx.font = `500 15px ${SYSTEM_FONT}`;
  ctx.fillText("twostrangers.xyz · Country Journal", 72, HEIGHT - 44);
  ctx.textAlign = "right";
  ctx.fillStyle = "#8a8ca3";
  ctx.fillText(
    `${count} ${count === 1 ? "country" : "countries"} · shaded by ${METRIC_LABEL[metricKey]}`,
    WIDTH - 72,
    HEIGHT - 44
  );
  ctx.textAlign = "left";

  return canvas.toDataURL("image/png");
}
