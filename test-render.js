// Rendering smoke test: exercises renderAll() with DOM stubs.
const fs = require("fs");

function makeElStub() {
  const el = {
    classList: {
      _s: new Set(),
      add(...c) { c.forEach((x) => this._s.add(x)); },
      remove(...c) { c.forEach((x) => this._s.delete(x)); },
      toggle(c, f) { if (f) this._s.add(c); else this._s.delete(c); },
      contains(c) { return this._s.has(c); },
    },
    style: {}, dataset: {}, value: "", checked: false,
    innerHTML: "", textContent: "", className: "", disabled: false,
    addEventListener() {}, appendChild() {}, click() {}, focus() {},
    querySelector: () => makeElStub(),
    querySelectorAll: () => [],
  };
  return el;
}
const docStub = {
  querySelector: () => makeElStub(),
  querySelectorAll: () => [],
  addEventListener() {},
  createElement: () => makeElStub(),
  activeElement: null,
  getElementById: () => makeElStub(),
};
global.document = docStub;
global.window = {};
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
global.indexedDB = undefined;
global.fetch = () => Promise.reject(new Error("no network"));

const src = fs.readFileSync("/workspace/notes-service/app.js", "utf8");
// simpler: load app.js with a wrapper that exposes internals
const wrapped = `
"use strict";
${src}
return { renderAll, __setNotes: (n) => { notes = n; }, __setFilters: (f) => { filters = f; }, __getFiltered: () => filteredNotes(), __getChartKey: () => chartKey, __setChartKey: (k) => { chartKey = k; } };
`;
const api = new Function("document", "window", "localStorage", "indexedDB", "fetch", "crypto", "console", wrapped)(
  docStub, {}, global.localStorage, undefined, global.fetch, crypto, console
);

const sample = fs.readFileSync("/workspace/notes-service/sample-notes.jsonl", "utf8")
  .trim().split("\n").map((l) => JSON.parse(l));
api.__setNotes(sample.map((n) => JSON.parse(JSON.stringify(n))));

let errors = [];
// render all filters/timeline/chart with each preset
for (const preset of ["all", "30d", "month", "year", "custom"]) {
  api.__setFilters({ tags: new Set(), preset, from: "", to: "" });
  try {
    api.renderAll();
    console.log("  ✓ renderAll:", preset);
  } catch (e) {
    errors.push(`renderAll(${preset}): ${e.message}`);
  }
}
// with tag filter
api.__setFilters({ tags: new Set(["терапевт"]), preset: "all", from: "", to: "" });
try { api.renderAll(); console.log("  ✓ renderAll: tag=терапевт"); } catch (e) { errors.push("tag: " + e.message); }

const filtered = api.__getFiltered();
console.log("  ✓ filtered notes (tag=терапевт):", filtered.length);

// chart with numeric key
api.__setChartKey("температура");
try { api.renderAll(); console.log("  ✓ renderAll with chart key=температура"); } catch (e) { errors.push("chart: " + e.message); }

// chart with all-same-value key
api.__setChartKey("холестерин");
try { api.renderAll(); console.log("  ✓ renderAll with chart key=холестерин"); } catch (e) { errors.push("chart2: " + e.message); }

if (errors.length) {
  console.error("\nERRORS:");
  errors.forEach((e) => console.error("  ✗", e));
  process.exit(1);
}
console.log("\nRENDER OK");
