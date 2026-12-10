// Tests for the offline world map data, stats aggregation and exports.
// Run with: node --test tests/world-map.test.mjs

import test from "node:test";
import assert from "node:assert/strict";

import {
  MAP_VIEWBOX,
  LAT_RANGE,
  CONTINENT_PATHS,
  COUNTRY_CENTROIDS,
  COUNTRY_SHAPES,
  projectPoint
} from "../src/shared/world-paths.js";

import {
  MAP_METRICS,
  computeMapStats,
  renderWorldMap,
  exportWorldMapPng
} from "../src/ui/world-map.js";

const RING = /M(-?\d+),(-?\d+)((?:L-?\d+,-?\d+)+)Z/y;

/** Parse one path string into rings of [x, y] points; throws if malformed. */
function parseRings(d) {
  const rings = [];
  RING.lastIndex = 0;
  let match;
  let consumed = 0;
  while ((match = RING.exec(d))) {
    const points = [[Number(match[1]), Number(match[2])]];
    for (const pair of match[3].matchAll(/L(-?\d+),(-?\d+)/g)) {
      points.push([Number(pair[1]), Number(pair[2])]);
    }
    rings.push(points);
    consumed = RING.lastIndex;
  }
  assert.equal(consumed, d.length, `path has unparsed tail near ${JSON.stringify(d.slice(consumed, consumed + 24))}`);
  return rings;
}

test("MAP_VIEWBOX is the 2:1 map canvas", () => {
  assert.deepEqual(MAP_VIEWBOX, { width: 1000, height: 500 });
});

test("COUNTRY_CENTROIDS covers 175+ countries with valid coordinates", () => {
  const codes = Object.keys(COUNTRY_CENTROIDS);
  assert.ok(codes.length >= 175, `expected 175+ codes, got ${codes.length}`);

  for (const code of codes) {
    assert.match(code, /^[A-Z]{2}$/, `bad ISO code: ${code}`);
    const entry = COUNTRY_CENTROIDS[code];
    assert.ok(Array.isArray(entry) && entry.length === 2, `${code} is not a [lon, lat] pair`);
    const [lon, lat] = entry;
    assert.equal(typeof lon, "number", `${code} lon is not a number`);
    assert.equal(typeof lat, "number", `${code} lat is not a number`);
    assert.ok(lon >= -180 && lon <= 180, `${code} lon out of range: ${lon}`);
    assert.ok(lat >= LAT_RANGE.min && lat <= 85, `${code} lat out of range: ${lat}`);
  }

  for (const code of ["US", "CA", "MX", "BR", "GB", "FR", "DE", "IN", "CN", "JP", "AU", "ZA", "SG", "HK", "BE", "IE", "ZW", "QA"]) {
    assert.ok(COUNTRY_CENTROIDS[code], `missing centroid for ${code}`);
  }
});

test("projectPoint maps the origin and the extremes into the viewBox", () => {
  const origin = projectPoint(0, 0);
  assert.equal(origin.x, 500);
  assert.ok(Number.isFinite(origin.y) && origin.y > 0 && origin.y < 500);

  const east = projectPoint(180, 0);
  assert.equal(east.x, 1000);
  const west = projectPoint(-180, 0);
  assert.equal(west.x, 0);

  const cases = [
    [-180, 90],
    [180, -90],
    [0, 90],
    [0, -90],
    [-180, -90],
    [123.4, 84.9]
  ];
  for (const [lon, lat] of cases) {
    const { x, y } = projectPoint(lon, lat);
    assert.ok(Number.isFinite(x) && Number.isFinite(y), `non-finite for ${lon},${lat}`);
    assert.ok(x >= 0 && x <= MAP_VIEWBOX.width, `x out of bounds for ${lon},${lat}: ${x}`);
    assert.ok(y >= 0 && y <= MAP_VIEWBOX.height, `y out of bounds for ${lon},${lat}: ${y}`);
  }

  // Latitude is clamped, so the poles collapse onto the top and bottom edges.
  assert.equal(projectPoint(0, 90).y, 0);
  assert.equal(projectPoint(0, -90).y, MAP_VIEWBOX.height);
});

test("every centroid projects inside the viewBox", () => {
  for (const [code, [lon, lat]] of Object.entries(COUNTRY_CENTROIDS)) {
    const { x, y } = projectPoint(lon, lat);
    assert.ok(x >= 0 && x <= MAP_VIEWBOX.width, `${code} x out of bounds: ${x}`);
    assert.ok(y >= 0 && y <= MAP_VIEWBOX.height, `${code} y out of bounds: ${y}`);
  }
});

test("CONTINENT_PATHS holds valid closed landmass rings", () => {
  const names = Object.keys(CONTINENT_PATHS);
  assert.ok(names.length >= 6, `expected 6+ landmasses, got ${names.length}`);

  for (const name of ["North America", "South America", "Europe", "Africa", "Asia", "Oceania", "Greenland", "United Kingdom", "Japan", "Madagascar", "New Zealand", "Indonesia"]) {
    assert.ok(CONTINENT_PATHS[name], `missing landmass: ${name}`);
  }

  for (const [name, d] of Object.entries(CONTINENT_PATHS)) {
    assert.equal(typeof d, "string");
    assert.ok(d.startsWith("M"), `${name} does not start with M`);
    const rings = parseRings(d);
    assert.ok(rings.length >= 1, `${name} has no rings`);
    for (const ring of rings) {
      assert.ok(ring.length >= 3, `${name} has a ring with fewer than 3 points`);
      for (const [x, y] of ring) {
        assert.ok(x >= 0 && x <= MAP_VIEWBOX.width, `${name} x out of bounds: ${x}`);
        assert.ok(y >= 0 && y <= MAP_VIEWBOX.height, `${name} y out of bounds: ${y}`);
      }
    }
  }
});

test("COUNTRY_SHAPES holds 45+ recognisable country silhouettes", () => {
  const codes = Object.keys(COUNTRY_SHAPES);
  assert.ok(codes.length >= 45, `expected 45+ shapes, got ${codes.length}`);

  for (const code of ["US", "CA", "MX", "BR", "AR", "GB", "FR", "DE", "ES", "IT", "NO", "SE", "UA", "RU", "TR", "SA", "EG", "DZ", "MA", "NG", "ZA", "KE", "ET", "ZW", "IN", "PK", "CN", "JP", "KR", "ID", "AU", "NZ", "TH", "VN", "PH", "IR", "KZ"]) {
    assert.ok(COUNTRY_SHAPES[code], `missing country shape: ${code}`);
  }

  for (const [code, d] of Object.entries(COUNTRY_SHAPES)) {
    assert.ok(d.startsWith("M"), `${code} does not start with M`);
    for (const ring of parseRings(d)) {
      assert.ok(ring.length >= 3, `${code} has a ring with fewer than 3 points`);
    }
  }

  // Every shape must be drawable in the same projection, so it needs a centre too.
  for (const code of codes) {
    assert.ok(COUNTRY_CENTROIDS[code], `shape ${code} has no centroid`);
  }
});

test("computeMapStats aggregates chats, pairings, talkRate and messages", () => {
  const chats = [
    { id: "c1", country: "JP", myMsgCount: 3, theirMsgCount: 2, totalMsgCount: 5 },
    { id: "c2", country: "JP", myMsgCount: 0, theirMsgCount: 0, totalMsgCount: 0 }
  ];
  const pairings = [
    // Same id as chat c1: must not be counted twice.
    { id: "c1", country: "JP", bothSpoke: true, totalMsgCount: 5 },
    { id: "p1", country: "JP", bothSpoke: true, totalMsgCount: 2 },
    { id: "p2", country: "BR", bothSpoke: false, totalMsgCount: 1 },
    { id: "p3", country: "br", bothSpoke: true, totalMsgCount: 3 }
  ];

  const stats = computeMapStats(chats, pairings);
  assert.equal(stats.size, 2);

  const jp = stats.get("JP");
  assert.equal(jp.code, "JP");
  assert.equal(jp.chats, 2);
  assert.equal(jp.pairings, 1);
  assert.equal(jp.talked, 2);
  assert.equal(jp.msgs, 7);
  assert.ok(Math.abs(jp.talkRate - 2 / 3) < 1e-9);

  const br = stats.get("BR");
  assert.equal(br.chats, 0);
  assert.equal(br.pairings, 2);
  assert.equal(br.talked, 1);
  assert.equal(br.msgs, 4);
  assert.equal(br.talkRate, 0.5);
});

test("computeMapStats skips unknown countries and empty input", () => {
  const stats = computeMapStats(
    [{ id: "a", country: "T1", totalMsgCount: 2 }, { id: "b", country: "", totalMsgCount: 1 }, { id: "c" }],
    [{ id: "d", country: "XX", totalMsgCount: 1 }]
  );
  assert.equal(stats.size, 0);
  assert.equal(computeMapStats().size, 0);
  assert.equal(computeMapStats(null, undefined).size, 0);
});

test("computeMapStats derives talk and messages from events when counts are missing", () => {
  const stats = computeMapStats([], [{
    id: "e1",
    country: "KE",
    events: [
      { kind: "msg", sender: "me", text: "hi" },
      { kind: "msg", sender: "them", text: "hey" },
      { kind: "game", sender: "me" }
    ]
  }]);

  const ke = stats.get("KE");
  assert.equal(ke.pairings, 1);
  assert.equal(ke.talked, 1);
  assert.equal(ke.msgs, 2);
  assert.equal(ke.talkRate, 1);
});

test("the renderer and PNG exporter are exported functions", () => {
  assert.equal(typeof renderWorldMap, "function");
  assert.equal(typeof exportWorldMapPng, "function");
  assert.deepEqual(MAP_METRICS, ["chats", "talkRate", "pairings"]);
});
