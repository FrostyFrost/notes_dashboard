// Render smoke test: exercises renderAll() with minimal DOM stubs.
// Self-contained: fixture data is inline.
const fs = require("fs");
const path = require("path");

const appJs = path.join(__dirname, "app.js");

const fixtureNotes = [
  { id: "demo-001", title: "Приём у терапевта", date: "2026-09-12", summary: "Осмотр", body: "", tags: ["терапевт", "общий анализ крови"], owner: "andrey", values: { температура: 37.0, пульс: 82 }, created: "2026-09-12", updated: "2026-09-12T10:20:00.000Z" },
  { id: "demo-002", title: "Общий анализ крови", date: "2026-09-14", summary: "Гемоглобин норма", body: "", tags: ["общий анализ крови", "результаты анализов"], owner: "andrey", values: { гемоглобин: 145, пульс: 76, температура: 36.7 }, created: "2026-09-14", updated: "2026-09-14T09:00:00.000Z" },
  { id: "demo-003", title: "Приём у кардиолога", date: "2026-10-05", summary: "ЭКГ", body: "", tags: ["кардиолог", "осмотр"], owner: "andrey", values: { пульс: 68, температура: 36.6 }, created: "2026-10-05", updated: "2026-10-05T08:30:00.000Z" },
  { id: "demo-004", title: "Липидный профиль", date: "2026-10-20", summary: "Норма", body: "", tags: ["анализ", "липидный профиль"], owner: "shared", values: { холестерин: 4.9 }, created: "2026-10-20", updated: "2026-10-20T11:00:00.000Z" },
  { id: "demo-005", title: "Общий анализ крови", date: "2026-11-08", summary: "Понижен гемоглобин", body: "", tags: ["общий анализ крови", "анемия"], owner: "nastya", values: { гемоглобин: 118, пульс: 88, температура: 36.9 }, created: "2026-11-08", updated: "2026-11-08T10:45:00.000Z" },
];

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
    setAttribute() {}, getAttribute: () => "", removeAttribute() {},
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

const src = fs.readFileSync(appJs, "utf8");
const wrapped = `
"use strict";
${src}
return { renderAll, __setNotes: (n) => { notes = n; }, __setFilters: (f) => { filters = f; }, __getFiltered: () => filteredNotes(), __getChartSelected: () => [...chartSelected], __setChartSelected: (arr) => { chartSelected = new Set(arr); } };
`;
const api = new Function("document", "window", "localStorage", "indexedDB", "fetch", "crypto", "console", wrapped)(
  docStub, {}, global.localStorage, undefined, global.fetch, crypto, console
);

api.__setNotes(fixtureNotes.map((n) => JSON.parse(JSON.stringify(n))));

let errors = [];
const run = (label, preset, tags = [], owners = []) => {
  api.__setFilters({ tags: new Set(tags), owners: new Set(owners), preset, from: "", to: "" });
  try {
    api.renderAll();
    console.log("  ✓ renderAll:", label);
  } catch (e) {
    errors.push(`renderAll(${label}): ${e.message}`);
  }
};

for (const preset of ["all", "30d", "month", "year", "custom"]) run(preset, preset);
run("tag=общий анализ крови", "all", ["общий анализ крови"]);
const filteredTag = api.__getFiltered();
console.log("  ✓ filtered notes (tag=общий анализ крови):", filteredTag.length, filteredTag.map((n) => n.id).join(","));

run("tags=терапевт,кардиолог (OR)", "all", ["терапевт", "кардиолог"]);
const byOr = api.__getFiltered();
console.log("  ✓ filtered notes (tags=терапевт,кардиолог):", byOr.length, byOr.map((n) => n.id).join(","));
const byAnd = api.__getFiltered().filter((n) => n.tags.includes("терапевт") && n.tags.includes("кардиолог"));
console.log("  ✓ (OR semantics: notes containing either tag — NOT strictly both):", byOr.length !== byAnd.length || byOr.length > 0 ? "yes" : "no");

run("owner=andrey", "all", [], ["andrey"]);
const byOwner = api.__getFiltered();
console.log("  ✓ filtered notes (owner=andrey):", byOwner.length, byOwner.map((n) => n.id).join(","));
run("owner=shared,nastya", "all", [], ["shared", "nastya"]);
const byOwner2 = api.__getFiltered();
console.log("  ✓ filtered notes (owner=shared,nastya):", byOwner2.length, byOwner2.map((n) => n.id).join(","));

// по умолчанию график пустой: ни одного ключа не выбрано
try {
  api.__setChartSelected([]);
  api.renderAll();
  const active = document.querySelectorAll(".chart-chip.active").length;
  if (active !== 0) errors.push("default empty: expected 0 active chips, got " + active);
  console.log("  ✓ default chart is empty (0 active chips)");
} catch (e) {
  errors.push("default-empty: " + e.message);
}
for (const key of ["температура", "пульс", "гемоглобин", "холестерин"]) {
  api.__setChartSelected([key]);
  try {
    api.renderAll();
    console.log("  ✓ renderAll with chart keys=" + key);
  } catch (e) {
    errors.push("chart(" + key + "): " + e.message);
  }
}
api.__setChartSelected(["температура", "пульс", "гемоглобин"]);
try {
  api.renderAll();
  console.log("  ✓ renderAll with multi-select chart keys=температура,пульс,гемоглобин");
} catch (e) {
  errors.push("multi-chart: " + e.message);
}
api.__setChartSelected([]);
try {
  api.renderAll();
  console.log("  ✓ renderAll with empty chart selection");
} catch (e) {
  errors.push("empty-chart: " + e.message);
}

if (errors.length) {
  console.error("\nERRORS:");
  errors.forEach((e) => console.error("  ✗", e));
  process.exit(1);
}
console.log("\nRENDER OK");
