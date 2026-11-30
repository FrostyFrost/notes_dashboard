// Smoke test: loads app.js with minimal DOM stubs and exercises pure logic.
// Self-contained: fixture data is inline, no external files needed.
const fs = require("fs");
const path = require("path");

const appJs = path.join(__dirname, "app.js");

// Fixture: same shape as the sample notes (see notes_data repo).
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
      toggle(c, force) { if (force) this._s.add(c); else this._s.delete(c); },
      contains(c) { return this._s.has(c); },
    },
    style: {},
    dataset: {},
    value: "",
    checked: false,
    innerHTML: "",
    textContent: "",
    className: "",
    addEventListener() {},
    appendChild() {},
    querySelector() { return makeElStub(); },
    querySelectorAll() { return []; },
    click() {},
    focus() {},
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
global.localStorage = {
  _d: new Map(),
  getItem(k) { return this._d.has(k) ? this._d.get(k) : null; },
  setItem(k, v) { this._d.set(k, String(v)); },
  removeItem(k) { this._d.delete(k); },
  clear() { this._d.clear(); },
};
global.indexedDB = undefined;
global.fetch = () => Promise.reject(new Error("no network"));

const src = fs.readFileSync(appJs, "utf8");
const fn = new Function("module", "require", `
"use strict";
${src}
return {
  parseJSONL, serializeJSONL, normalizeNote, mergeNotes, filteredNotes,
  allKeys, normalizeValues, genId, todayISO, pickNewest
};
`);
const api = fn({ exports: {} }, require);

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.error("  ✗ FAIL:", name); }
}

// 1) Fixture parse
const sampleJsonl = fixtureNotes.map((n) => JSON.stringify(n)).join("\n") + "\n";
const { notes: parsed, tombstones: tombs } = api.parseJSONL(sampleJsonl);
check("fixture parse: 5 заметок", parsed.length === 5);
check("fixture parse: 0 tombstones", tombs.length === 0);
check("fixture: dates normalized", parsed.every((n) => /^\d{4}-\d{2}-\d{2}$/.test(n.date)));
check("fixture: owner normalized", parsed.every((n) => ["andrey", "nastya", "shared"].includes(n.owner)));
check("fixture: owners assigned", parsed[0].owner === "andrey" && parsed[4].owner === "nastya" && parsed[3].owner === "shared");
check("fixture: values coerced to numbers", parsed[0].values["температура"] === 37.0);

// 2) serialize round-trip
const ser = api.serializeJSONL(parsed, []);
const { notes: reParsed } = api.parseJSONL(ser);
check("round-trip: same count", reParsed.length === parsed.length);
check("round-trip: same titles", reParsed.map((n) => n.title).join("|") === parsed.map((n) => n.title).join("|"));
check("round-trip: values preserved", reParsed[4].values["гемоглобин"] === 118);

// 3) tombstone + merge
const remote = parsed.slice(0, 2);
const local = parsed.slice(2);
const { notes: merged, stats } = api.mergeNotes(local, remote, [], []);
check("merge: all notes present (5)", merged.length === 5);
check("merge: added>0", stats.added > 0);

// 4) tombstone resurrection protection
const sampleTomb = [{ id: parsed[0].id, deletedAt: new Date().toISOString() }];
const merged2 = api.mergeNotes([parsed[0]], [parsed[0]], sampleTomb, []);
check("merge: tombstone wins over same-id note", merged2.notes.length === 0);

// 5) normalizeValues
const vals = api.normalizeValues({ temp: "36.6", empty: "", junk: "abc", пульс: 82 });
check("normalizeValues: numeric strings coerced", vals.temp === 36.6 && vals["пульс"] === 82);
check("normalizeValues: junk dropped", !("junk" in vals) && !("empty" in vals));

// 6) normalizeNote edge cases
check("normalizeNote: missing title -> null", api.normalizeNote({ date: "2026-01-01" }) === null);
check("normalizeNote: bad date -> today", /^\d{4}-\d{2}-\d{2}$/.test(api.normalizeNote({ title: "x", date: "bad" }).date));
check("normalizeNote: missing owner -> shared", api.normalizeNote({ title: "x" }).owner === "shared");
check("normalizeNote: cyrillic owner -> normalized", api.normalizeNote({ title: "x", owner: "общее" }).owner === "shared" && api.normalizeNote({ title: "x", owner: "Настя" }).owner === "настя" && api.normalizeNote({ title: "x", owner: "андрей" }).owner === "андрей");
check("normalizeNote: legacy owner keys preserved", api.normalizeNote({ title: "x", owner: "andrey" }).owner === "andrey" && api.normalizeNote({ title: "x", owner: "nastya" }).owner === "nastya");

// 7) filter by tag
const byTag = (tag) => parsed.filter((n) => n.tags.includes(tag));
check("filter by tag 'терапевт'", byTag("терапевт").length === 1);
check("filter by tag 'общий анализ крови'", byTag("общий анализ крови").length === 3);

// 8) pickNewest
const a = { id: "x", title: "A", updated: "2026-11-01T00:00:00.000Z", created: "2026-10-01" };
const b = { id: "x", title: "B", updated: "2026-11-05T00:00:00.000Z", created: "2026-10-01" };
check("pickNewest: newer wins", api.pickNewest(a, b) === b);

// 9) attachments
const withAtt = api.normalizeNote({ title: "X", date: "2026-11-27", attachment: { path: "attachments/a.pdf", name: "a.pdf", mime: "application/pdf", size: 1000 } });
check("normalizeNote: attachment preserved", !!withAtt && withAtt.attachment && withAtt.attachment.path === "attachments/a.pdf" && withAtt.attachment.size === 1000);
check("normalizeNote: invalid attachment -> null", api.normalizeNote({ title: "x", attachment: { nope: 1 } }).attachment === null);
const roundtripAtt = api.parseJSONL(api.serializeJSONL([withAtt], []));
check("attachment round-trip", roundtripAtt.notes[0] && roundtripAtt.notes[0].attachment && roundtripAtt.notes[0].attachment.path === "attachments/a.pdf");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
