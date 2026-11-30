/* Заметки — приложение (локальный файл + синхронизация через GitHub Contents API) */
"use strict";

/* ---------- Константы ---------- */
const DEFAULT_SETTINGS = {
  token: "",
  repo: "FrostyFrost/notes_data",
  file: "notes.jsonl",
  branch: "main",
};
const TOKEN_NOTICE_KEY = "notes.token-notice-seen";
const SETTINGS_KEY = "notes.settings";
const NOTE_SELECT_FILE_ACTIVE_KEY = "notes.fileHandle";

/* ---------- Состояние ---------- */
let notes = [];             // текущий список заметок
let tombstones = [];        // [{id, deletedAt}]
let filters = { tags: new Set(), owners: new Set(), preset: "all", from: "", to: "" };
let currentView = "timeline";

function setView(name) {
  currentView = name;
  document.body.dataset.view = name;
  if (els.viewTimeline) els.viewTimeline.classList.toggle("hidden", name !== "timeline");
  if (els.viewChart) els.viewChart.classList.toggle("hidden", name !== "chart");
  if (els.btnChart) els.btnChart.setAttribute("aria-pressed", name === "chart" ? "true" : "false");
  if (name === "chart") renderChart();
}

function filterSummaryText() {
  const parts = [];
  if (filters.owners.size) parts.push("владелец: " + [...filters.owners].map(ownerLabel).join(", "));
  else parts.push("все владельцы");
  if (filters.tags.size) parts.push("теги: " + [...filters.tags].join(", "));
  else parts.push("все теги");
  const preset = filters.preset || "all";
  if (preset === "all") parts.push("всё время");
  else if (preset === "30d") parts.push("последние 30 дней");
  else if (preset === "month") parts.push("этот месяц");
  else if (preset === "year") parts.push("этот год");
  else if (preset === "custom") {
    const from = filters.from || "…", to = filters.to || "…";
    parts.push("период " + from + " — " + to);
  }
  return "По фильтрам: " + parts.join(" · ");
}
let editingId = null;
let fileHandle = null;
const DEMO_FILE = "demo/sample-notes.jsonl";  // демо-записи публичного UI-репо
let demoMode = false;                           // true = отображаются демо-записи из demo/
/* Демо-записи: только публичные, не сохраняются, не синхронизируются */
/* График: множественные показатели */
const CHART_PALETTE = ["#5b8def", "#f5a524", "#34d399", "#a78bfa", "#f472b6", "#22d3ee", "#fb923c", "#a3e635", "#f87171", "#facc15", "#2dd4bf", "#e879f9"];
let chartSelected = new Set();  // выбранные ключи графика — сперва пустой (по умолчанию график пустой)
let chartHoverState = null;     // метаданные для hover-тултипа
let chartLastX = null;          // x-позиция кросс-линии по событию

/* ---------- DOM ---------- */
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

const els = {
  timeline: $("#timeline"),
  tagFilter: $("#tag-filter"),
  ownerFilter: $("#owner-filter"),
  timePreset: $("#time-preset"),
  timeFrom: $("#time-from"),
  timeTo: $("#time-to"),
  filteredCount: $("#filtered-count"),
  chartKeys: $("#chart-keys"),
  chartStats: $("#chart-stats"),
  chartBody: $("#chart-body"),
  chartTooltip: $("#chart-tooltip"),
  chartNote: $("#chart-note"),
  chartHoverText: $("#chart-hover-text"),
  chartClearBtn: $("#chart-clear"),
  chartEmpty: $("#chart-empty"),
  chartFilterNote: $("#chart-filter-note"),
  chartClose: $("#chart-close"),
  btnChart: $("#btn-chart"),
  viewTimeline: $("#view-timeline"),
  viewChart: $("#view-chart"),
  syncStatus: $("#sync-status"),
  modal: $("#modal"),
  modalTitle: $("#modal-title"),
  form: $("#note-form"),
  noteId: $("#note-id"),
  noteTitle: $("#note-title"),
  noteDate: $("#note-date"),
  noteSummary: $("#note-summary"),
  noteTags: $("#note-tags"),
  noteOwner: $("#note-owner"),
  knownTags: $("#known-tags"),
  knownOwners: $("#known-owners"),
  noteBody: $("#note-body"),
  metricsRows: $("#metrics-rows"),
  noteDelete: $("#note-delete"),
  noteDownload: $("#note-download"),
  settingsModal: $("#settings-modal"),
  settingsForm: $("#settings-form"),
  statTotal: $("#stat-total"),
  statMonth: $("#stat-month"),
  statTags: $("#stat-tags"),
};

/* ---------- Утилиты ---------- */
function genId() {
  if (crypto && crypto.randomUUID) return crypto.randomUUID();
  return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}
function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function isoOf(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d.getTime())) return iso;
  const months = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "нояб", "дек"];
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}
function fmtDateLong(iso) {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d.getTime())) return iso;
  const days = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];
  const months = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}, ${days[d.getDay()]}`;
}
function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function toast(msg, type = "ok", durationMs = 3500) {
  const el = document.createElement("div");
  el.className = "toast" + (type === "err" ? " err" : type === "ok" ? " ok" : "");
  el.textContent = msg;
  $("#toast-container").appendChild(el);
  setTimeout(() => el.remove(), durationMs);
}
function normalizeTags(str) {
  if (Array.isArray(str)) str = str.join(",");
  const seen = new Set();
  return str
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter((t) => {
      if (!t) return false;
      if (seen.has(t)) return false;
      seen.add(t);
      return true;
    });
}
function fmtNum(n) {
  if (typeof n !== "number" || !isFinite(n)) return String(n);
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

/* ---------- Нормализация заметки ---------- */
function normalizeValues(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = String(k ?? "").trim().toLowerCase();
    if (!key) continue;
    let num;
    if (typeof v === "number" && isFinite(v)) num = v;
    else {
      const parsed = Number(String(v).trim().replace(",", "."));
      if (isFinite(parsed) && String(v).trim() !== "") num = parsed;
    }
    if (num === undefined) continue;
    out[key] = num;
  }
  return out;
}
// По умолчанию — только «Общее». Прочих владельцев пользователи создают сами (в поле «Кому»).
// LEGACY_OWNER_LABELS — только для рендера старых данных (andrey/nastya), не для новых записей.
const OWNER_LABELS = { shared: "Общее" };
const LEGACY_OWNER_LABELS = { andrey: "Андрей", nastya: "Настя" };

function ownerLabel(key) {
  if (!key) return "Общее";
  if (OWNER_LABELS[key]) return OWNER_LABELS[key];
  if (LEGACY_OWNER_LABELS[key]) return LEGACY_OWNER_LABELS[key];
  return key.split("-").map((p) => (p ? p[0].toUpperCase() + p.slice(1) : "")).join("-");
}
function normalizeOwner(v) {
  if (typeof v !== "string") return "shared";
  const s = v.trim().toLowerCase();
  if (!s) return "shared";
  if (["общее", "общий", "shared", "all"].includes(s)) return "shared";
  // legacy ключи из старых данных сохраняем как есть
  if (["andrey", "nastya"].includes(s)) return s;
  // пользовательский ввод — slug (кириллица сохраняется, пробелы → «-»)
  return s.replace(/\s+/g, "-");
}
function ownerKeySafe(key) {
  const s = String(key || "").trim().toLowerCase();
  return /^[a-zа-яё0-9-]+$/i.test(s) ? s : "shared";
}
function ownerBadgeHtml(n) {
  const o = ownerKeySafe(n && n.owner ? normalizeOwner(n.owner) : "shared");
  return `<span class="owner-badge owner-${o}">${escapeHtml(ownerLabel(o))}</span>`;
}
function fillKnownOwners() {
  const users = new Set();
  for (const n of notes) {
    const o = normalizeOwner(n.owner || "");
    if (o) users.add(o);
  }
  users.delete("shared"); // «Общее» — по умолчанию, не предлагаем как вариант
  const list = [...users].sort();
  els.knownOwners.innerHTML = list.map((u) => `<option value="${escapeHtml(ownerLabel(u))}"></option>`).join("");
}
function normalizePreview(p) {
  if (!p || typeof p !== "object") return null;
  const path = String(p.path ?? "").trim();
  if (!path) return null;
  const name = String(p.name ?? path.split("/").pop() ?? "preview.png").trim();
  const mime = String(p.mime ?? "image/png").trim() || "image/png";
  const size = Number(p.size) > 0 ? Number(p.size) : 0;
  return { path, name, mime, size };
}
function normalizeAttachment(a) {
  if (!a || typeof a !== "object") return null;
  const path = String(a.path ?? a.file ?? "").trim();
  if (!path) return null;
  const name = String(a.name ?? path.split("/").pop() ?? "файл").trim();
  const mime = String(a.mime ?? "application/octet-stream").trim() || "application/octet-stream";
  const size = Number(a.size) > 0 ? Number(a.size) : 0;
  const preview = normalizePreview(a.preview);
  const out = { path, name, mime, size };
  if (preview) out.preview = preview;
  return out;
}
function fmtSize(bytes) {
  if (!bytes) return "";
  if (bytes >= 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + " МБ";
  if (bytes >= 1024) return Math.round(bytes / 1024) + " КБ";
  return bytes + " Б";
}
function guessMime(name) {
  const ext = (name || "").split(".").pop().toLowerCase();
  const map = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", txt: "text/plain", md: "text/markdown", json: "application/json", csv: "text/csv" };
  return map[ext] || "application/octet-stream";
}
function attachmentHtml(n) {
  if (!n.attachment) return "";
  const a = n.attachment;
  return `<span class="attach-badge" role="img" title="📎 Вложение: ${escapeHtml(a.name)} — нажмите на карточку, чтобы открыть" aria-label="Вложение">📎</span>`;
}
function normalizeNote(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = String(raw.title ?? raw.text ?? "").trim();
  if (!title) return null;
  const date = typeof raw.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : (typeof raw.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.due) ? raw.due : "");
  return {
    id: String(raw.id || genId()),
    title,
    date: date || todayISO(),
    summary: String(raw.summary ?? "").trim(),
    body: String(raw.body ?? raw.notes ?? "").trim(),
    tags: normalizeTags(raw.tags ?? []),
    owner: normalizeOwner(raw.owner ?? raw.assignee ?? raw.who),
    attachment: normalizeAttachment(raw.attachment),
    values: normalizeValues(raw.values ?? raw.metrics ?? {}),
    created: typeof raw.created === "string" && raw.created ? raw.created : todayISO(),
    updated: typeof raw.updated === "string" && raw.updated ? raw.updated : todayISO(),
  };
}

/* ---------- Парсинг / сериализация JSONL ---------- */
function parseJSONL(text) {
  const out = [];
  const tombstonesOut = [];
  let skipped = 0;
  for (const line of (text || "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (obj && obj.tombstone === true && obj.id) {
        tombstonesOut.push({
          id: String(obj.id),
          deletedAt: typeof obj.deletedAt === "string" && obj.deletedAt ? obj.deletedAt : new Date().toISOString(),
        });
        continue;
      }
      const n = normalizeNote(obj);
      if (n) out.push(n);
      else skipped++;
    } catch {
      skipped++;
    }
  }
  if (skipped > 0) console.warn(`Пропущено невалидных строк: ${skipped}`);
  return { notes: out, tombstones: tombstonesOut };
}
function serializeJSONL(list, tombs = []) {
  const lines = (list || []).map((n) => JSON.stringify(n));
  for (const tomb of (tombs || [])) {
    lines.push(JSON.stringify({ tombstone: true, id: tomb.id, deletedAt: tomb.deletedAt }));
  }
  return lines.length ? lines.join("\n") + "\n" : "";
}

/* ---------- localStorage ---------- */
const LS_KEY = "notes.data";
function saveLocalStorage() {
  if (demoMode) return;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({ notes, tombstones }));
  } catch (e) {
    console.warn("Не удалось сохранить в localStorage", e);
  }
}
function loadLocalStorage() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) {
      return { notes: arr.map(normalizeNote).filter(Boolean), tombstones: [] };
    }
    if (arr && typeof arr === "object" && Array.isArray(arr.notes)) {
      const tombs = Array.isArray(arr.tombstones) ? arr.tombstones : [];
      return {
        notes: arr.notes.map(normalizeNote).filter(Boolean),
        tombstones: tombs.filter((t) => t && t.id && t.deletedAt),
      };
    }
    return null;
  } catch {
    return null;
  }
}

/* ---------- IndexedDB (для file handle) ---------- */
const IDB_NAME = "notes";
const IDB_STORE = "handles";
function idbOpen() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbGet(key) {
  const db = await idbOpen();
  return new Promise((resolve) => {
    const tx = db.transaction(IDB_STORE, "readonly");
    const req = tx.objectStore(IDB_STORE).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}
async function idbPut(key, value) {
  const db = await idbOpen();
  return new Promise((resolve) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

/* ---------- Файл (File System Access API; fallback локально) ---------- */
async function loadFileHandle() {
  try {
    const h = await idbGet(NOTE_SELECT_FILE_ACTIVE_KEY);
    if (h) {
      const perm = await h.queryPermission({ mode: "readwrite" });
      if (perm === "granted") return h;
      const p = await h.requestPermission({ mode: "readwrite" });
      if (p === "granted") return h;
    }
  } catch (e) {
    console.warn("Ошибка при загрузке file handle", e);
  }
  return null;
}
async function pickFile() {
  if (!window.showOpenFilePicker) {
    toast("Выберите файл вручную (ваш браузер не поддерживает File System Access API)", "err");
    downloadAll();
    return null;
  }
  try {
    const [handle] = await window.showOpenFilePicker({
      types: [{ description: "JSONL", accept: { "application/jsonl": [".jsonl"], "text/plain": [".jsonl"], "application/json": [".json"] } }],
      multiple: false,
    });
    return handle;
  } catch (e) {
    return null;
  }
}
async function readFileHandle(handle) {
  const file = await handle.getFile();
  return await file.text();
}
async function writeFileHandle(handle, content) {
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
}

let fileBoundToastShown = false;
async function autoSaveFile({ silent = false } = {}) {
  if (demoMode) return;  // демо-данные не сохраняются в localStorage/файл
  saveLocalStorage();
  if (!fileHandle) {
    if (!silent && !fileBoundToastShown) {
      fileBoundToastShown = true;
      setSyncStatus("⚠ Файл не привязан — нажмите 📁", "warn");
      toast("Файл заметок не привязан — нажмите 📁. Изменения сохраняются только локально", "err");
    }
    return;
  }
  try {
    await writeFileHandle(fileHandle, serializeJSONL(notes, tombstones));
    fileBoundToastShown = false;
    setSyncStatus("Файл сохранён", "ok");
  } catch (e) {
    console.warn("Не удалось сохранить файл", e);
    setSyncStatus("Ошибка сохранения файла", "err");
  }
}
function downloadAll() {
  const blob = new Blob([serializeJSONL(notes, tombstones)], { type: "application/jsonl" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "notes.jsonl";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------- Настройки ---------- */
function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
function saveSettings(s) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

/* ---------- GitHub (Contents API) ---------- */
function setSyncStatus(text, type = "") {
  els.syncStatus.textContent = text;
  els.syncStatus.className = "sync-status" + (type ? " " + type : "");
}
async function githubGetJson(url, token) {
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "notes-app" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { headers });
  if (res.status === 404) return null;
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message ? `GitHub API вернул ${res.status}: ${err.message}` : `GitHub API вернул ${res.status}`);
  }
  return await res.json();
}
async function githubRawFetch(repoPath, branch, path) {
  const url = `https://raw.githubusercontent.com/${repoPath}/${branch}/${path}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`raw fetch ${res.status}`);
  return await res.text();
}
async function githubPull() {
  const s = loadSettings();
  const filePath = s.file;
  let content = null;
  try {
    content = await githubRawFetch(s.repo, s.branch, filePath);
    setSyncStatus("Загружаю из GitHub", "ok");
    return content;
  } catch (rawErr) {
    console.warn("raw fetch не удался:", rawErr);
  }
  if (!s.token) {
    throw new Error("Не удалось загрузить из GitHub (репозиторий приватный? нужен PAT в ⚙)");
  }
  const apiUrl = `https://api.github.com/repos/${s.repo}/contents/${filePath}?ref=${encodeURIComponent(s.branch)}`;
  const data = await githubGetJson(apiUrl, s.token);
  if (!data) throw new Error("Файл не найден на GitHub");
  const bin = atob(data.content.replace(/\s/g, ""));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder("utf-8").decode(bytes);
}
async function githubPush() {
  const s = loadSettings();
  if (!s.token) throw new Error("Нет токена — откройте ⚙ и введите PAT");
  const api = `https://api.github.com/repos/${s.repo}/contents/${s.file}`;
  const headers = {
    Authorization: `Bearer ${s.token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "notes-app",
    "Content-Type": "application/json",
  };
  let sha = null;
  const getUrl = `${api}?ref=${encodeURIComponent(s.branch)}`;
  const existing = await githubGetJson(getUrl, s.token);
  if (existing && existing.sha) sha = existing.sha;

  const contentStr = serializeJSONL(notes, tombstones);
  const bytes = new TextEncoder().encode(contentStr);
  const contentB64 = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
  const body = {
    message: "sync: обновление заметок",
    content: contentB64,
    branch: s.branch,
  };
  if (sha) body.sha = sha;

  const res = await fetch(api, { method: "PUT", headers, body: JSON.stringify(body) });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || `GitHub API вернул ${res.status}`);
  }
  return await res.json();
}

/* ---------- Фильтры ---------- */
function tagCounts() {
  const counts = new Map();
  for (const n of notes) for (const t of n.tags) counts.set(t, (counts.get(t) || 0) + 1);
  return counts;
}
function effectiveRange() {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth();
  switch (filters.preset) {
    case "30d": {
      const from = new Date(now); from.setDate(from.getDate() - 29);
      return { from: isoOf(from), to: todayISO() };
    }
    case "month":
      return { from: `${y}-${String(m + 1).padStart(2, "0")}-01`, to: todayISO() };
    case "year":
      return { from: `${y}-01-01`, to: todayISO() };
    case "custom":
      return { from: filters.from || "", to: filters.to || "" };
    default:
      return { from: "", to: "" };
  }
}
function filteredNotes() {
  const { from, to } = effectiveRange();
  const out = [];
  for (const n of notes) {
    if (filters.tags.size) {
      let ok = false;
      for (const t of filters.tags) if (n.tags.includes(t)) { ok = true; break; }
      if (!ok) continue;
    }
    if (filters.owners.size && !filters.owners.has(n.owner)) continue;
    if (from && n.date < from) continue;
    if (to && n.date > to) continue;
    out.push(n);
  }
  out.sort((a, b) => (b.date < a.date ? -1 : b.date > a.date ? 1 : 0) || (String(b.updated) < String(a.updated) ? -1 : 1));
  return out;
}

function ownerChipsHtml() {
  const counts = new Map();
  for (const n of notes) {
    const o = ownerKeySafe(normalizeOwner(n.owner));
    counts.set(o, (counts.get(o) || 0) + 1);
  }
  const keys = [...counts.keys()];
  keys.sort((a, b) => {
    if (a === "shared") return -1;
    if (b === "shared") return 1;
    const d = counts.get(b) - counts.get(a);
    return d !== 0 ? d : a.localeCompare(b);
  });
  return keys.map((o) => {
    const active = filters.owners.has(o);
    const cnt = counts.get(o) || 0;
    const label = ownerLabel(o);
    const oSafe = ownerKeySafe(o);
    return `<button type="button" class="owner-chip owner-${oSafe} ${active ? "active" : ""}" data-owner="${oSafe}" title="Показать: ${escapeHtml(label)}">${escapeHtml(label)} <span class="cnt">${cnt}</span></button>`;
  }).join("");
}
function renderOwnerFilter() {
  els.ownerFilter.innerHTML = ownerChipsHtml();
  els.ownerFilter.querySelectorAll(".owner-chip").forEach((el) => {
    el.addEventListener("click", () => {
      const o = el.dataset.owner;
      if (filters.owners.has(o)) filters.owners.delete(o);
      else filters.owners.add(o);
      renderAll();
    });
  });
}
function renderFilters() {
  renderOwnerFilter();
  const counts = tagCounts();
  const sorted = [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], "ru"));
  if (!sorted.length) {
    els.tagFilter.innerHTML = `<span class="tag-filter-empty">Пока нет тегов — добавьте заметку с тегами</span>`;
  } else {
    els.tagFilter.innerHTML = sorted.map(([tag, cnt]) =>
      `<button type="button" class="tag-chip ${filters.tags.has(tag) ? "active" : ""}" data-tag="${escapeHtml(tag)}" title="Показать заметки с тегом «${escapeHtml(tag)}»">${escapeHtml(tag)} <span class="cnt">${cnt}</span></button>`
    ).join("");
    els.tagFilter.querySelectorAll(".tag-chip").forEach((el) => {
      el.addEventListener("click", () => {
        const t = el.dataset.tag;
        if (filters.tags.has(t)) filters.tags.delete(t);
        else filters.tags.add(t);
        renderAll();
      });
    });
  }
  const custom = filters.preset === "custom";
  els.timeFrom.disabled = !custom;
  els.timeTo.disabled = !custom;
  if (!custom) {
    els.timeFrom.value = "";
    els.timeTo.value = "";
  }
  els.timePreset.value = filters.preset;
}

/* ---------- Рендер ---------- */
function renderStats() {
  els.statTotal.textContent = notes.length;
  const monthPrefix = todayISO().slice(0, 7);
  els.statMonth.textContent = notes.filter((n) => n.date.startsWith(monthPrefix)).length;
  const tagSet = new Set();
  for (const n of notes) for (const t of n.tags) tagSet.add(t);
  els.statTags.textContent = tagSet.size;
}

function metricsChips(n) {
  const keys = Object.keys(n.values || {});
  if (!keys.length) return "";
  return `<div class="item-metrics">${keys.map((k) => `<span class="metric-chip">${escapeHtml(k)}: ${escapeHtml(fmtNum(n.values[k]))}</span>`).join("")}</div>`;
}
function tagsHtml(n) {
  return n.tags.length ? `<div class="item-tags">${n.tags.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join("")}</div>` : "";
}

function renderTimeline() {
  const list = filteredNotes();
  els.filteredCount.textContent = list.length === notes.length
    ? `${notes.length} записей`
    : `${list.length} из ${notes.length} записей`;

  if (!list.length) {
    els.timeline.innerHTML = `<div class="empty-state">Заметок нет. Нажмите «+ Новая заметка» или сбросьте фильтры.</div>`;
    return;
  }

  const byMonth = new Map();
  for (const n of list) {
    const key = n.date.slice(0, 7);
    if (!byMonth.has(key)) byMonth.set(key, []);
    byMonth.get(key).push(n);
  }
  const months = [...byMonth.keys()].sort((a, b) => (a < b ? 1 : -1));
  const MONTHS_RU = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];

  let html = "";
  for (const m of months) {
    const [y, mo] = m.split("-").map(Number);
    html += `<div class="month-head"><b>${MONTHS_RU[mo - 1]} ${y}</b><span>${byMonth.get(m).length}</span></div>`;
    for (const n of byMonth.get(m)) {
      html += `
        <article class="timeline-item" data-id="${escapeHtml(n.id)}">
          <div class="item-meta-line">
            <span class="item-date">${escapeHtml(fmtDateLong(n.date))}</span>
            ${ownerBadgeHtml(n)}
            ${attachmentHtml(n)}
          </div>
          <h3 class="item-title">${escapeHtml(n.title)}</h3>
          ${n.summary ? `<p class="item-summary">${escapeHtml(n.summary)}</p>` : ""}
          ${tagsHtml(n)}
          ${metricsChips(n)}
        </article>
      `;
    }
  }
  els.timeline.innerHTML = html;
  els.timeline.querySelectorAll(".timeline-item").forEach((el) => {
    el.addEventListener("click", () => openModal(el.dataset.id));
  });
}

/* ---------- Просмотр файла (оверлей прямо в приложении) ---------- */
const previewCache = new Map(); // preview path -> objectUrl (живёт сессионно)

function isIOS() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent || "");
}

function isDemoPath(p) {
  return !!p && /^demo\//i.test(p);
}

async function fetchRepoFile(att) {
  const s = loadSettings();
  if (att && att.path && isDemoPath(att.path)) {
    const res = await fetch(att.path, { cache: "no-cache" });
    if (!res.ok) {
      const msg = res.status === 404 ? "файл не найден" : "HTTP " + res.status;
      throw new Error(`Демо-файл недоступен — ${msg} (${att.path})`);
    }
    return res.blob();
  }
  const url = `https://api.github.com/repos/${s.repo}/contents/${att.path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(s.branch)}`;
  const headers = { Authorization: `Bearer ${s.token}`, Accept: "application/vnd.github.raw", "User-Agent": "notes-app" };
  const res = await fetch(url, { headers });
  if (!res.ok) {
    let msg = "";
    try { msg = (await res.json()).message || ""; } catch {}
    const hint = res.status === 404
      ? ` — проверьте, что файл запушен в репозиторий ${s.repo} (ветка ${s.branch}) и что PAT даёт доступ к этому private-репо`
      : res.status === 401 ? " — PAT недействителен или истёк"
      : res.status === 403 ? " — PAT не имеет прав (нужен classic token с scope repo)"
      : "";
    throw new Error(`HTTP ${res.status}${msg ? " — " + msg : ""}${hint}`);
  }
  return res.blob();
}

async function ensurePreviewUrl(att) {
  const p = att && att.preview;
  if (!p) return null;
  if (previewCache.has(p.path)) return previewCache.get(p.path);
  const blob = await fetchRepoFile({ path: p.path });
  const objectUrl = URL.createObjectURL(blob);
  previewCache.set(p.path, objectUrl);
  return objectUrl;
}

let viewerState = null; // { url, name, blob, mime, previewUrl }

function closeFileViewer() {
  const viewer = $("#file-viewer");
  if (!viewer) return;
  viewer.classList.add("hidden");
  if (viewerState) {
    URL.revokeObjectURL(viewerState.url); // отменяем только свой blob; превью — в кэше
    viewerState = null;
  }
  const body = $("#file-viewer-body");
  if (body) body.innerHTML = "";
}

async function openFileViewer(att, blob, mime, previewUrl) {
  const fileName = (att && att.name) || "file";
  closeFileViewer();
  const url = URL.createObjectURL(blob);
  // Если явного превью нет — пробуем вывести по конвенции (<stem>-1.png для PDF)
  if (!previewUrl && att) {
    const derived = getPreviewFor(att);
    if (derived) {
      try { previewUrl = await ensurePreviewUrl({ ...att, preview: derived }); } catch { previewUrl = null; }
    }
  }
  viewerState = { url, name: fileName, blob, mime, previewUrl: previewUrl || null };
  $("#file-viewer-title").textContent = fileName;
  const body = $("#file-viewer-body");
  body.innerHTML = "";
  const hint = $("#file-viewer-hint");
  const showAsImage = previewUrl || (mime || "").startsWith("image/");
  if (showAsImage) {
    const img = new Image();
    img.src = previewUrl || url;
    img.alt = fileName;
    img.className = "file-viewer-img";
    img.onerror = () => {
      body.innerHTML = `<div class="file-viewer-note"><div class="icon">📄</div><p class="muted">Не удалось отобразить файл.<br>Используйте кнопку «Скачать».</p></div>`;
    };
    body.appendChild(img);
    hint.textContent = "";
  } else {
    body.innerHTML = `<div class="file-viewer-note"><div class="icon">📄</div><p class="muted">Предпросмотр недоступен для этого формата.<br>Используйте кнопку «Скачать».</p></div>`;
    hint.textContent = isIOS() ? "iOS: «Скачать» откроет share-панель (Files / AirDrop)" : "";
  }
  $("#file-viewer").classList.remove("hidden");
}

function downloadViewerFile() {
  if (!viewerState) return;
  const { url, name, blob, mime } = viewerState;
  // iOS не умеет «скачивать» blob — отдаём в share sheet (Files / AirDrop / отправить)
  if (isIOS()) {
    const file = new File([blob], name, { type: mime });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { navigator.share({ files: [file] }); } catch {}
      return;
    }
  }
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/* ---------- Полноэкранный просмотр изображения (зум) ---------- */
let imageViewer = null;  // { name, previewUrl, noteId }
let iv = null;           // { scale, x, y, baseScale, natW, natH }
let ivGesture = null;
let ivTap = { count: 0, ts: 0 };

function getPreviewFor(att) {
  if (!att) return null;
  if (att.preview) return att.preview;
  if (att.path && /\.pdf$/i.test(att.path)) {
    const derived = att.path.replace(/\.pdf$/i, "-1.png");
    return { path: derived, name: derived.split("/").pop(), mime: "image/png", size: 0 };
  }
  return null;
}

function stageRect() { return $("#image-viewer-stage").getBoundingClientRect(); }

function applyImageTransform(animate) {
  const img = $("#image-viewer-img");
  if (!img || !iv) return;
  img.style.transition = animate ? "transform 0.18s ease-out" : "none";
  img.style.transform = "translate(" + iv.x + "px, " + iv.y + "px) scale(" + iv.scale + ")";
}

function fitImageViewer() {
  const img = $("#image-viewer-img");
  const stage = $("#image-viewer-stage");
  const w = img.naturalWidth, h = img.naturalHeight;
  if (!w || !h) return;
  const rect = stage.getBoundingClientRect();
  const base = Math.min(rect.width / w, rect.height / h) * 0.97;
  iv = { baseScale: base, scale: base, x: 0, y: 0, natW: w, natH: h };
  applyImageTransform(false);
}

function clampImageZoom(s) {
  return Math.min(iv.baseScale * 8, Math.max(iv.baseScale * 0.85, s));
}

function zoomAtPoint(px, py, newScale) {
  if (!iv) return;
  const rect = stageRect();
  const cx = rect.width / 2, cy = rect.height / 2;
  const s0 = iv.scale;
  newScale = clampImageZoom(newScale);
  const lx = (px - cx - iv.x) / s0;
  const ly = (py - cy - iv.y) / s0;
  iv.x = px - cx - newScale * lx;
  iv.y = py - cy - newScale * ly;
  iv.scale = newScale;
  applyImageTransform(true);
}

function onIvPointerDown(e) {
  if (!iv) return;
  const stage = $("#image-viewer-stage");
  try { stage.setPointerCapture(e.pointerId); } catch {}
  const rect = stageRect();
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  if (!ivGesture || !ivGesture.pointers) {
    ivGesture = { pointers: {}, mode: "single", startDist: 0, startScale: 0, startMid: null, lastX: x, lastY: y, moved: 0, tapCount: 0, tapTs: 0 };
  }
  ivGesture.pointers[e.pointerId] = { x, y };
  const pts = Object.values(ivGesture.pointers);
  if (pts.length === 2) {
    ivGesture.mode = "pinch";
    ivGesture.startDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    ivGesture.startScale = iv.scale;
    ivGesture.startTx = iv.x;
    ivGesture.startTy = iv.y;
    ivGesture.startMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
  } else {
    ivGesture.mode = "single";
    ivGesture.lastX = x; ivGesture.lastY = y; ivGesture.moved = 0;
  }
  stage.classList.add("dragging");
  e.preventDefault();
}

function onIvPointerMove(e) {
  if (!iv || !ivGesture) return;
  const rect = stageRect();
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  if (ivGesture.pointers[e.pointerId]) ivGesture.pointers[e.pointerId] = { x, y };
  const pts = Object.values(ivGesture.pointers);
  if (ivGesture.mode === "pinch" && pts.length >= 2) {
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
    const s0 = ivGesture.startScale;
    const cx = rect.width / 2, cy = rect.height / 2;
    const lx = (ivGesture.startMid.x - cx - ivGesture.startTx) / s0;
    const ly = (ivGesture.startMid.y - cy - ivGesture.startTy) / s0;
    const newScale = clampImageZoom(s0 * (dist / (ivGesture.startDist || 1)));
    iv.scale = newScale;
    iv.x = mid.x - cx - newScale * lx;
    iv.y = mid.y - cy - newScale * ly;
    applyImageTransform(false);
    return;
  }
  if (pts.length === 1) {
    const zoomed = iv.scale > iv.baseScale * 1.08;
    const dx = x - ivGesture.lastX, dy = y - ivGesture.lastY;
    ivGesture.moved += Math.abs(dx) + Math.abs(dy);
    if (zoomed) { iv.x += dx; iv.y += dy; }
    else { iv.y += dy > 0 ? dy * 0.9 : dy * 0.35; }
    applyImageTransform(false);
    ivGesture.lastX = x; ivGesture.lastY = y;
  }
}

function onIvPointerEnd(e) {
  if (!ivGesture) return;
  const wasPinch = ivGesture.mode === "pinch";
  delete ivGesture.pointers[e.pointerId];
  const pts = Object.values(ivGesture.pointers);
  const stage = $("#image-viewer-stage");
  stage.classList.remove("dragging");
  if (wasPinch) {
    if (pts.length === 1) {
      ivGesture.mode = "single";
      ivGesture.lastX = pts[0].x; ivGesture.lastY = pts[0].y; ivGesture.moved = 0;
    } else {
      ivGesture = null;
    }
    if (iv && !ivGesture) { iv.scale = clampImageZoom(iv.scale); applyImageTransform(true); }
    return;
  }
  if (pts.length > 0) return;
  const now = performance.now();
  const dt = now - ivTap.ts;
  ivTap.count = dt < 280 ? ivTap.count + 1 : 1;
  ivTap.ts = now;
  const tapCount = ivTap.count;
  const moved = ivGesture.moved || 0;
  const dy = iv.y;
  const tapX = ivGesture.lastX, tapY = ivGesture.lastY;
  if (tapCount >= 2 && moved <= 12) {
    // double tap — toggle fit/zoom at tap point
    ivTap.count = 0;
    if (iv.scale <= iv.baseScale * 1.08) {
      zoomAtPoint(tapX, tapY, iv.baseScale * 2.25);
    } else { fitImageViewer(); applyImageTransform(true); }
  } else if (iv.scale <= iv.baseScale * 1.08 && dy > 90) {
    // свайп вниз в режиме fit — закрыть
    closeImageViewer();
  } else if (iv.scale <= iv.baseScale * 1.08) {
    // fit-режим — вернуть в исходную позицию
    iv.x = 0; iv.y = 0; iv.scale = iv.baseScale;
    applyImageTransform(true);
  }
  // в режиме зума единичный тап — без действий
  ivGesture = null;
}

function onIvWheel(e) {
  if (!iv) return;
  e.preventDefault();
  const rect = stageRect();
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018));
  zoomAtPoint(x, y, iv.scale * factor);
}

function onIvDblClick(e) {
  if (!iv) return;
  const rect = stageRect();
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  if (iv.scale <= iv.baseScale * 1.08) zoomAtPoint(x, y, iv.baseScale * 2.25);
  else { fitImageViewer(); applyImageTransform(true); }
}

function openImageViewer({ name, previewUrl, noteId }) {
  const el = $("#image-viewer");
  const img = $("#image-viewer-img");
  const stage = $("#image-viewer-stage");
  if (!el || !img || !stage) {
    // Старый кэш/нет блока image-viewer — фолбэк на файловый вьюер с PNG-превью
    const note = noteId ? notes.find((x) => x.id === noteId) : null;
    if (note && note.attachment && previewUrl) {
      fetch(previewUrl).then((r) => r.blob()).then((blob) => {
        openFileViewer(note.attachment, blob, "image/png", previewUrl).catch(() => {
          toast("Не удалось загрузить превью", "err", 6000);
        });
      }).catch(() => {
        toast("Не удалось загрузить превью", "err", 6000);
      });
      return;
    }
    toast("Стораница загружена не полностью — обновите её (Ctrl+Shift+R)", "err", 8000);
    return;
  }
  imageViewer = { name, previewUrl, noteId };
  const titleEl = $("#image-viewer-title");
  if (titleEl) titleEl.textContent = name || "Изображение";
  iv = null;
  img.onload = () => { fitImageViewer(); };
  img.src = previewUrl;
  el.classList.remove("hidden");
  document.body.classList.add("no-scroll");
  requestAnimationFrame(() => el.classList.add("show"));
  if (img.complete && img.naturalWidth) { fitImageViewer(); }
}

function closeImageViewer() {
  const el = $("#image-viewer");
  if (!el || el.classList.contains("hidden")) return;
  el.classList.remove("show");
  document.body.classList.remove("no-scroll");
  ivGesture = null;
  setTimeout(() => { if (!el.classList.contains("show")) el.classList.add("hidden"); }, 240);
  const img = $("#image-viewer-img");
  if (img) {
    img.onload = null;
    img.removeAttribute("src");
    img.style.transform = "";
    img.style.transition = "";
  }
  iv = null;
  imageViewer = null;
}

/* ---------- Вложение ---------- */
async function downloadAttachmentById(id) {
  const n = notes.find((x) => x.id === id);
  if (!n || !n.attachment) return;
  const s = loadSettings();
  const att = n.attachment;
  if (!s.token && !isDemoPath(att.path)) {
    toast("Нет GitHub PAT. Откройте ⚙ и введите токен — файл будет прочитан из private-репозитория", "err", 6000);
    return;
  }
  setSyncStatus("Загрузка файла…");
  try {
    const rawBlob = await fetchRepoFile(att);
    const mime = rawBlob.type || att.mime || guessMime(att.name);
    const blob = new Blob([rawBlob], { type: mime });
    setSyncStatus("");
    // iOS не умеет «скачивать» blob — share sheet
    if (isIOS()) {
      const file = new File([blob], att.name, { type: mime });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file] }); } catch {}
        return;
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = att.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  } catch (e) {
    toast("Не получилось скачать файл: " + e.message, "err", 6000);
    setSyncStatus("");
  }
}

async function openAttachmentById(id) {
  const n = notes.find((x) => x.id === id);
  if (!n || !n.attachment) return;
  const s = loadSettings();
  const att = n.attachment;
  if (!s.token && !isDemoPath(att.path)) {
    toast("Нет GitHub PAT. Откройте ⚙ и введите токен — файл будет прочитан из private-репозитория", "err", 6000);
    return;
  }
  try {
    setSyncStatus("Чтение файла…");
    const rawBlob = await fetchRepoFile(att);
    const mime = rawBlob.type || att.mime || guessMime(att.name);
    const blob = new Blob([rawBlob], { type: mime });
    // Параллельно подтягиваем картинку-предпросмотр (явная или выведенная по конвенции)
    let previewUrl = null;
    const preview = getPreviewFor(att);
    if (preview) {
      try { previewUrl = await ensurePreviewUrl({ ...att, preview }); } catch { previewUrl = null; }
    }
    setSyncStatus("");
    await openFileViewer(att, blob, mime, previewUrl);
  } catch (e) {
    toast("Не получилось открыть файл: " + e.message, "err", 6000);
    setSyncStatus("");
  }
}

/* ---------- График ---------- */
function allKeys() {
  const set = new Set();
  for (const n of notes) for (const k of Object.keys(n.values || {})) set.add(k);
  return [...set].sort((a, b) => a.localeCompare(b, "ru"));
}
function chartColorFor(key) {
  const keys = allKeys();
  const idx = keys.indexOf(key);
  return CHART_PALETTE[(idx < 0 ? 0 : idx) % CHART_PALETTE.length];
}

function renderChartChips() {
  const keys = allKeys();
  if (!keys.length) {
    els.chartKeys.innerHTML = `<span class="muted">Нет показателей — добавьте метрики в заметки</span>`;
    chartSelected = new Set();
    return;
  }
  // отбросить ключи, исчезнувшие из данных
  for (const k of [...chartSelected]) if (!keys.includes(k)) chartSelected.delete(k);
  els.chartKeys.innerHTML = keys.map((k) => {
    const active = chartSelected.has(k);
    const color = chartColorFor(k);
    const count = notes.filter((n) => n.values && typeof n.values[k] === "number" && isFinite(n.values[k])).length;
    return `<button type="button" class="chart-chip ${active ? "active" : ""}" data-key="${escapeHtml(k)}" aria-pressed="${active}" style="--chip-color:${color}" ${count < 1 ? 'disabled' : ''} title="${escapeHtml(k)}: ${count} измер."><span class="chart-chip-dot"></span>${escapeHtml(k)}</button>`;
  }).join("");
}

function hideChartTooltip() {
  if (els.chartTooltip) els.chartTooltip.classList.add("hidden");
  // текстовый блок под графиком остаётся с последней выбранной датой — его читают пользователи
  const svg = els.chartBody ? els.chartBody.querySelector("svg") : null;
  if (svg) {
    svg.querySelectorAll(".chart-dot.active").forEach((d) => d.classList.remove("active"));
    const cross = svg.querySelector("#chart-crosshair");
    if (cross) cross.setAttribute("visibility", "hidden");
  }
}

function renderChart() {
  renderChartChips();
  if (els.chartFilterNote) els.chartFilterNote.textContent = filterSummaryText();
  if (els.chartClearBtn) els.chartClearBtn.hidden = chartSelected.size === 0;
  hideChartTooltip();
  if (els.chartHoverText) {
    els.chartHoverText.innerHTML = "";
    els.chartHoverText.classList.add("hidden");
  }
  const list = filteredNotes();

  const series = [];
  for (const key of chartSelected) {
    const pts = list
      .filter((n) => n.values && typeof n.values[key] === "number" && isFinite(n.values[key]) && n.date)
      .map((n) => ({ date: n.date, value: n.values[key], title: n.title }))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    if (pts.length) series.push({ key, pts, color: chartColorFor(key) });
  }

  const dateSet = new Set();
  for (const s of series) for (const p of s.pts) dateSet.add(p.date);
  const unionDates = [...dateSet].sort();

  if (!series.length) {
    els.chartBody.innerHTML = "";
    els.chartStats.innerHTML = "";
    els.chartNote.textContent = "";
    if (els.chartHoverText) {
      els.chartHoverText.innerHTML = "";
      els.chartHoverText.classList.add("hidden");
    }
    els.chartEmpty.classList.remove("hidden");
    els.chartEmpty.textContent = chartSelected.size
      ? "Нет данных для выбранных показателей в выбранном периоде"
      : "Выберите показатели в списке выше";
    chartHoverState = null;
    return;
  }

  els.chartEmpty.classList.add("hidden");

  // per-metric stats
  const totalPts = series.reduce((a, s) => a + s.pts.length, 0);
  els.chartStats.innerHTML = series.map((s) => {
    const last = s.pts[s.pts.length - 1];
    return `<span class="chart-stat-chip"><i style="background:${s.color}"></i>${escapeHtml(s.key)}: <b>${escapeHtml(fmtNum(last.value))}</b></span>`;
  }).join("") + `<span class="chart-stat-dim">измерений: ${totalPts}</span>`;

  const containerW = els.chartBody.clientWidth || (window.innerWidth < 640 ? Math.min(430, Math.max(280, window.innerWidth - 32)) : 560);
  const W = Math.max(280, Math.round(containerW));
  const H = window.innerWidth < 640 ? 340 : 240;
  const padL = 46, padR = 78, padT = 16, padB = 32;
  const innerW = W - padL - padR, innerH = H - padT - padB;
  const n = unionDates.length;
  const xOf = (i) => n === 1 ? padL + innerW / 2 : padL + (i / (n - 1)) * innerW;
  const dateIndex = new Map(unionDates.map((d, i) => [d, i]));

  const metricNorm = series.map((s) => {
    const vals = s.pts.map((p) => p.value);
    const rawMin = Math.min(...vals), rawMax = Math.max(...vals);
    let yMin = rawMin, yMax = rawMax;
    if (yMin === yMax) { yMin -= 1; yMax += 1; }
    const pad = (yMax - yMin) * 0.12;
    const norm = { ...s, yMin: yMin - pad, yMax: yMax + pad, rawMin, rawMax };
    norm.yOf = (v) => padT + (1 - (v - norm.yMin) / (norm.yMax - norm.yMin)) * innerH;
    return norm;
  });

  // grid (normalized 0-100%)
  const gridLines = 4;
  let gridHtml = "";
  for (let i = 0; i <= gridLines; i++) {
    const y = padT + (i / gridLines) * innerH;
    gridHtml += `<line class="chart-grid" x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}"/>`;
  }

  const labelEvery = Math.max(1, Math.ceil(n / 6));
  let xHtml = "";
  for (let i = 0; i < n; i += labelEvery) {
    const label = unionDates[i].slice(2);
    xHtml += `<text class="chart-axis" x="${xOf(i)}" y="${H - 10}" text-anchor="middle">${escapeHtml(label)}</text>`;
  }

  let linesHtml = "", dotsHtml = "";
  for (const m of metricNorm) {
    const pts = m.pts.map((p) => ({ ...p, x: xOf(dateIndex.get(p.date)), y: m.yOf(p.value) }));
    if (pts.length > 1) {
      linesHtml += `<polyline class="chart-line" style="stroke:${m.color}" points="${pts.map((p) => `${p.x},${p.y}`).join(" ")}"/>`;
    }
    dotsHtml += pts.map((p) => `<circle class="chart-dot" data-date="${escapeHtml(p.date)}" data-key="${escapeHtml(m.key)}" cx="${p.x}" cy="${p.y}" r="4.5" style="fill:${m.color}"></circle>`).join("");
  }

  // абсолутное значение последней точки — подпись справа в цвете серии
  let labelsHtml = "";
  const lastLabels = metricNorm.map((m) => {
    const last = m.pts[m.pts.length - 1];
    return { color: m.color, key: m.key, value: last.value, y: m.yOf(last.value) };
  }).sort((a, b) => a.y - b.y);
  const minGap = 16;
  const topPad = padT + 8;
  const bottomPad = padT + innerH - 2;
  for (let i = 1; i < lastLabels.length; i++) {
    if (lastLabels[i].y - lastLabels[i - 1].y < minGap) lastLabels[i].y = lastLabels[i - 1].y + minGap;
  }
  if (lastLabels.length && lastLabels[lastLabels.length - 1].y > bottomPad) {
    const overflow = lastLabels[lastLabels.length - 1].y - bottomPad;
    for (const l of lastLabels) l.y -= overflow;
  }
  if (lastLabels.length && lastLabels[0].y < topPad) {
    const shift = topPad - lastLabels[0].y;
    for (const l of lastLabels) l.y += shift;
  }
  for (const l of lastLabels) {
    labelsHtml += `<text class="chart-last-value" x="${W - padR + 10}" y="${l.y + 4}" fill="${l.color}">${escapeHtml(fmtNum(l.value))}</text>`;
  }

  // максимум и минимум каждой серии — подписи у крайних точек
  let extremesHtml = "";
  for (const m of metricNorm) {
    let minPt = m.pts[0], maxPt = m.pts[0];
    for (const p of m.pts) { if (p.value < minPt.value) minPt = p; if (p.value > maxPt.value) maxPt = p; }
    const mx = xOf(dateIndex.get(maxPt.date)), my = m.yOf(maxPt.value);
    const nx = xOf(dateIndex.get(minPt.date)), ny = m.yOf(minPt.value);
    const same = maxPt.date === minPt.date && maxPt.value === minPt.value;
    const clampX = (x) => Math.max(padL + 24, Math.min(W - padR - 24, x));
    const topLim = padT + 6, botLim = padT + innerH - 4;
    if (same) {
      // единая точка — показываем одну подпись
      const y = my > (padT + innerH / 2) ? ny - 12 : ny + 18;
      extremesHtml += `<text class="chart-extreme" x="${clampX(mx)}" y="${y}" fill="${m.color}" text-anchor="middle">${escapeHtml(fmtNum(maxPt.value))}</text>`;
    } else {
      const maxAbove = my - 14 >= topLim;
      extremesHtml += `<text class="chart-extreme" x="${clampX(mx)}" y="${maxAbove ? my - 10 : my + 18}" fill="${m.color}" text-anchor="middle">▲ ${escapeHtml(fmtNum(maxPt.value))}</text>`;
      const minBelow = ny + 20 <= botLim;
      extremesHtml += `<text class="chart-extreme" x="${clampX(nx)}" y="${minBelow ? ny + 18 : ny - 10}" fill="${m.color}" text-anchor="middle">▼ ${escapeHtml(fmtNum(minPt.value))}</text>`;
    }
  }

  els.chartBody.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="График показателей">
      ${gridHtml}
      ${linesHtml}
      ${dotsHtml}
      ${labelsHtml}
      ${extremesHtml}
      ${xHtml}
      <line id="chart-crosshair" class="chart-crosshair" y1="${padT}" y2="${padT + innerH}" x1="0" x2="0" visibility="hidden"/>
    </svg>
  `;
  els.chartNote.textContent = "Каждый показатель — в собственном диапазоне; справа — абсолютное значение последней точки. Подробнее — в подсказке при наведении (или после тапа).";

  chartHoverState = {
    unionDates, n, W, H, padL, padR, padT, innerW, innerH,
    xOf,
    series: metricNorm.map((m) => ({
      key: m.key,
      color: m.color,
      pts: m.pts.map((p) => ({ date: p.date, value: p.value, title: p.title })),
    })),
  };
}

function chartHoverHtml(st, date) {
  const rows = [];
  for (const s of st.series) {
    const p = s.pts.find((p) => p.date === date);
    if (!p) continue;
    rows.push(`<div class="chart-tooltip-row"><i style="background:${s.color}"></i><span class="chart-tooltip-key">${escapeHtml(s.key)}</span><b>${escapeHtml(fmtNum(p.value))}</b></div>`);
  }
  const rowsHtml = rows.length ? rows.join("") : `<div class="chart-tooltip-row"><span class="chart-tooltip-key">—</span></div>`;
  return `<div class="chart-tooltip-date">${escapeHtml(date.slice(5).replace("-", "."))}</div>${rowsHtml}`;
}

function showChartTooltip(clientX, clientY) {
  const st = chartHoverState;
  const svg = els.chartBody ? els.chartBody.querySelector("svg") : null;
  if (!st || !svg || !st.unionDates.length) return;
  const svgRect = svg.getBoundingClientRect();
  const relX = (clientX - svgRect.left) / svgRect.width * st.W;
  const n = st.n;
  let bestI = 0, bestDist = Infinity;
  for (let i = 0; i < n; i++) {
    const d = Math.abs(st.xOf(i) - relX);
    if (d < bestDist) { bestDist = d; bestI = i; }
  }
  const date = st.unionDates[bestI];
  const x = st.xOf(bestI);
  const cross = svg.querySelector("#chart-crosshair");
  if (cross) {
    cross.setAttribute("x1", x);
    cross.setAttribute("x2", x);
    cross.setAttribute("visibility", "visible");
  }
  svg.querySelectorAll(".chart-dot").forEach((d) => d.classList.toggle("active", d.getAttribute("data-date") === date));

  const hoverHtml = chartHoverHtml(st, date);
  if (els.chartHoverText) {
    els.chartHoverText.innerHTML = hoverHtml;
    els.chartHoverText.classList.remove("hidden");
  }
  if (els.chartTooltip) {
    els.chartTooltip.innerHTML = hoverHtml;
    els.chartTooltip.classList.remove("hidden");
  }

  const card = els.chartBody.closest(".chart-card");
  if (!card) return;
  const cardRect = card.getBoundingClientRect();
  const tRect = els.chartTooltip.getBoundingClientRect();
  let left = clientX - cardRect.left + 14;
  if (left + tRect.width > cardRect.width - 6) left = clientX - cardRect.left - tRect.width - 14;
  if (left < 4) left = 4;
  let top = clientY - cardRect.top - tRect.height - 14;
  if (top < 4) top = clientY - cardRect.top + 18;
  els.chartTooltip.style.left = left + "px";
  els.chartTooltip.style.top = top + "px";
}

function setDemoBadge() {
  const el = document.getElementById("demo-badge");
  if (!el) return;
  el.classList.toggle("hidden", !demoMode);
}

function renderAll() {
  setDemoBadge();
  renderStats();
  renderFilters();
  renderTimeline();
  renderChart();
}

/* ---------- Модалка ---------- */
function fillKnownTags() {
  const tags = new Set();
  for (const n of notes) for (const t of n.tags) tags.add(t);
  els.knownTags.innerHTML = [...tags].map((t) => `<option value="${escapeHtml(t)}"></option>`).join("");
}

function addMetricRow(key = "", value = "") {
  const row = document.createElement("div");
  row.className = "metric-row";
  row.innerHTML = `
    <input type="text" class="metric-key" placeholder="температура" value="${escapeHtml(key)}" maxlength="60">
    <input type="text" class="metric-val" placeholder="36.6" value="${escapeHtml(value)}" inputmode="decimal" maxlength="20">
    <button type="button" class="icon-btn metric-remove" title="Убрать">✕</button>
  `;
  row.querySelector(".metric-remove").addEventListener("click", () => row.remove());
  els.metricsRows.appendChild(row);
}
function readMetricsFromForm() {
  const out = {};
  els.metricsRows.querySelectorAll(".metric-row").forEach((row) => {
    const k = row.querySelector(".metric-key").value.trim().toLowerCase();
    const vRaw = row.querySelector(".metric-val").value.trim();
    if (!k || !vRaw) return;
    const v = Number(vRaw.replace(",", "."));
    if (!isFinite(v)) return;
    out[k] = v;
  });
  return out;
}

function openModal(id = null) {
  if (demoMode && !id) {
    toast("Демо-режим — личные заметки недоступны. Настройте GitHub в ⚙ и откройте личные записи", "err", 7000);
    return;
  }
  if (id) {
    const n = notes.find((x) => x.id === id);
    if (!n) return;
    editingId = n.id;
    els.modalTitle.textContent = "Редактировать заметку";
    els.noteId.value = n.id;
    els.noteTitle.value = n.title;
    els.noteDate.value = n.date;
    els.noteSummary.value = n.summary;
    els.noteTags.value = n.tags.join(", ");
    els.noteOwner.value = ownerLabel(normalizeOwner(n.owner));
    els.noteBody.value = n.body;
    els.metricsRows.innerHTML = "";
    for (const [k, v] of Object.entries(n.values || {})) addMetricRow(k, fmtNum(v));
    els.noteDelete.classList.remove("hidden");
  } else {
    editingId = null;
    els.modalTitle.textContent = "Новая заметка";
    els.noteId.value = "";
    els.noteTitle.value = "";
    els.noteDate.value = todayISO();
    els.noteSummary.value = "";
    els.noteTags.value = "";
    els.noteOwner.value = "";
    els.noteBody.value = "";
    els.metricsRows.innerHTML = "";
    addMetricRow();
    els.noteDelete.classList.add("hidden");
  }
  const nForAtt = id ? notes.find((x) => x.id === id) : null;
  els.noteDownload.classList.toggle("hidden", !(nForAtt && nForAtt.attachment));
  fillKnownTags();
  fillKnownOwners();
  fillModalPreview(id).catch(() => {});
  els.modal.classList.remove("hidden");
  setTimeout(() => els.noteTitle.focus(), 30);
}

async function fillModalPreview(id) {
  const strip = $("#modal-preview");
  const img = $("#modal-preview-img");
  const hint = $("#modal-preview-hint");
  const n = id ? notes.find((x) => x.id === id) : null;
  hint.hidden = true;
  hint.textContent = "";
  img.removeAttribute("src");
  img.onerror = null;
  const att = n && n.attachment;
  const preview = att ? getPreviewFor(att) : null;
  if (!att || !preview) {
    strip.classList.add("hidden");
    return;
  }
  strip.classList.add("hidden");
  img.onclick = () => {
    if (!editingId) return;
    const nn = notes.find((x) => x.id === editingId);
    if (!nn || !nn.attachment) return;
    const pv = getPreviewFor(nn.attachment);
    if (!pv) return;
    ensurePreviewUrl({ ...nn.attachment, preview: pv }).then((url) => {
      if (!url) {
        toast("Превью недоступно — проверьте PAT в ⚙", "err", 6000);
        return;
      }
      openImageViewer({ name: pv.name || nn.attachment.name, previewUrl: url, noteId: editingId });
    }).catch((e) => {
      toast("Не удалось загрузить превью: " + (e && e.message ? e.message : "проверьте PAT в ⚙"), "err", 8000);
    });
  };
  const showHint = (msg) => {
    img.hidden = true;
    hint.textContent = msg;
    hint.hidden = false;
    strip.classList.remove("hidden");
  };
  try {
    const cached = previewCache.get(preview.path);
    const url = cached || (await ensurePreviewUrl({ ...att, preview }));
    if (!url) { showHint("Превью недоступно"); return; }
    img.hidden = false;
    img.onerror = () => { img.onerror = null; img.hidden = true; img.removeAttribute("src"); showHint("Превью не отображается — проверьте PAT в ⚙"); };
    img.src = url;
    strip.classList.remove("hidden");
  } catch (e) {
    img.hidden = true;
    showHint("Превью недоступно: " + (e && e.message ? e.message : "проверьте PAT в ⚙"));
  }
}
function closeModal() {
  els.modal.classList.add("hidden");
  editingId = null;
  const strip = $("#modal-preview");
  const img = $("#modal-preview-img");
  const hint = $("#modal-preview-hint");
  if (strip) strip.classList.add("hidden");
  if (img) { img.removeAttribute("src"); img.onclick = null; img.onerror = null; }
  if (hint) { hint.hidden = true; hint.textContent = ""; }
  if (els.noteDownload) els.noteDownload.classList.add("hidden");
}
function saveNoteFromForm() {
  if (demoMode) {
    toast("Демо-режим — правки недоступны. Право на запись можно получить через личную синхронизацию", "err", 7000);
    closeModal();
    return;
  }
  const title = els.noteTitle.value.trim();
  if (!title) { toast("Введите заголовок", "err"); return; }
  const date = els.noteDate.value || todayISO();
  const summary = els.noteSummary.value.trim();
  const tags = normalizeTags(els.noteTags.value);
  const owner = normalizeOwner(els.noteOwner.value);
  const body = els.noteBody.value.trim();
  const values = readMetricsFromForm();
  const existing = editingId ? notes.find((x) => x.id === editingId) : null;

  if (existing) {
    existing.title = title;
    existing.date = date;
    existing.summary = summary;
    existing.tags = tags;
    existing.owner = owner;
    existing.body = body;
    existing.values = values;
    existing.updated = new Date().toISOString();
  } else {
    notes.push({
      id: genId(),
      title,
      date,
      summary,
      body,
      tags,
      owner,
      values,
      created: todayISO(),
      updated: new Date().toISOString(),
    });
  }
  closeModal();
  renderAll();
  autoSaveFile();
  toast(existing ? "Заметка обновлена" : "Заметка добавлена");
}
function deleteNote(id) {
  if (demoMode) {
    toast("Демо-режим — удаление недоступно", "err", 6000);
    return;
  }
  if (!confirm("Удалить заметку?")) return;
  notes = notes.filter((n) => n.id !== id);
  tombstones = [...tombstones.filter((t) => t.id !== id), { id, deletedAt: new Date().toISOString() }];
  closeModal();
  renderAll();
  autoSaveFile();
  toast("Заметка удалена");
}

/* ---------- Инициализация / загрузка ---------- */
async function loadNotes() {
  const handle = await loadFileHandle();
  if (handle) {
    try {
      const text = await readFileHandle(handle);
      const { notes: parsed, tombstones: parsedTombs } = parseJSONL(text);
      notes = parsed;
      tombstones = parsedTombs;
      fileHandle = handle;
      setSyncStatus(parsed.length ? "Файл загружен" : "Файл пуст", "ok");
      return;
    } catch (e) {
      console.warn("Ошибка чтения файла:", e);
    }
  }
  const fromLs = loadLocalStorage();
  if (fromLs && (fromLs.notes.length || fromLs.tombstones.length)) {
    notes = fromLs.notes;
    tombstones = fromLs.tombstones;
    setSyncStatus("Загружено из localStorage", "ok");
    return;
  }
  // Пустой профиль (свежий браузер / публичный деплой) — подгружаем демо-записи
  try {
    const res = await fetch(DEMO_FILE, { cache: "no-cache" });
    if (res.ok) {
      const text = await res.text();
      const { notes: demoNotes, tombstones: demoTombs } = parseJSONL(text);
      if (demoNotes.length) {
        notes = demoNotes;
        tombstones = demoTombs;
        demoMode = true;
        setSyncStatus("Демо — тестовые данные", "demo");
        return;
      }
    }
  } catch (e) {
    console.warn("Демо-загрузка не удалась:", e);
  }
  notes = [];
  tombstones = [];
  setSyncStatus("Новый список", "");
}

function pickNewest(a, b) {
  const ta = Date.parse(a.updated || a.created || "") || 0;
  const tb = Date.parse(b.updated || b.created || "") || 0;
  if (ta === tb) return a;
  return ta > tb ? a : b;
}
function mergeNotes(localNotes, remoteNotes, localTombstones = [], remoteTombstones = []) {
  const tombMap = new Map();
  for (const t of [...localTombstones, ...remoteTombstones]) {
    if (!t || !t.id) continue;
    const existing = tombMap.get(t.id);
    if (!existing || Date.parse(t.deletedAt) >= Date.parse(existing.deletedAt)) {
      tombMap.set(t.id, { id: t.id, deletedAt: t.deletedAt });
    }
  }
  const isTombstoned = (n) => {
    const tomb = tombMap.get(n.id);
    if (!tomb) return false;
    const ts = Date.parse(tomb.deletedAt);
    const tt = Date.parse(n.updated || (n.created || "")) || 0;
    return ts >= tt;
  };
  const byId = new Map();
  for (const n of localNotes) {
    if (isTombstoned(n)) continue;
    byId.set(n.id, n);
  }
  const stats = { added: 0, updated: 0, kept: 0, tombstoned: 0 };
  for (const n of remoteNotes) {
    if (isTombstoned(n)) { stats.tombstoned++; continue; }
    const local = byId.get(n.id);
    if (!local) { byId.set(n.id, n); stats.added++; continue; }
    const winner = pickNewest(local, n);
    if (winner === n) { byId.set(n.id, n); stats.updated++; }
    else { byId.set(n.id, local); stats.kept++; }
  }
  const mergedNotes = [...byId.values()].filter((n) => !isTombstoned(n));
  const liveIds = new Set(mergedNotes.map((n) => n.id));
  const mergedTombstones = [...tombMap.values()].filter((t) => !liveIds.has(t.id));
  return { notes: mergedNotes, tombstones: mergedTombstones, stats };
}

async function autoLoadRemote() {
  const s = loadSettings();
  if (!s.token) return; // без PAT нечего тянуть — локальные данные остаются
  const demoBackup = demoMode ? { notes, tombstones } : null;
  if (demoMode) {
    notes = [];
    tombstones = [];
    demoMode = false;
  }
  try {
    setSyncStatus("Загрузка из GitHub…", "");
    const remoteText = await githubPull();
    if (!remoteText) { setSyncStatus("Не удалось загрузить", "err"); return; }
    const { notes: remoteNotes, tombstones: remoteTombstones } = parseJSONL(remoteText);
    const { notes: merged, tombstones: mergedTombstones, stats } = mergeNotes(
      notes, remoteNotes, tombstones, remoteTombstones
    );
    notes = merged;
    tombstones = mergedTombstones;
    renderAll();
    autoSaveFile({ silent: true });
    if (stats.added || stats.updated) {
      setSyncStatus("Загружено из GitHub ✓", "ok");
      toast(`Загружено из облака — новых: ${stats.added}, обновлено: ${stats.updated}`, "ok", 6000);
    } else {
      setSyncStatus("Синхронизировано ✓", "ok");
    }
  } catch (e) {
    setSyncStatus("Ошибка загрузки", "err");
    // Ошибку не показываем повторно каждые открытие — локальные данные остаются валидными
    if (demoBackup) {
      notes = demoBackup.notes;
      tombstones = demoBackup.tombstones;
      demoMode = true;
      renderAll();
      setSyncStatus("Демо — тестовые данные", "demo");
    }
  }
}

async function syncAll() {
  const s = loadSettings();
  if (demoMode) {
    toast("Демо-режим — личная синхронизация недоступна. Откройте ⚙ и введите PAT, затем загрузите личные заметки", "err", 8000);
    return;
  }
  setSyncStatus("Синхронизация…", "");
  let remoteText;
  try {
    remoteText = await githubPull();
  } catch (e) {
    setSyncStatus("Ошибка загрузки", "err");
    toast("Не удалось загрузить из GitHub: " + e.message, "err");
    return;
  }
  if (!remoteText) {
    setSyncStatus("Ошибка загрузки", "err");
    toast("Не удалось загрузить из GitHub", "err");
    return;
  }
  const { notes: remoteNotes, tombstones: remoteTombstones } = parseJSONL(remoteText);
  const { notes: merged, tombstones: mergedTombstones, stats } = mergeNotes(
    notes, remoteNotes, tombstones, remoteTombstones
  );
  notes = merged;
  tombstones = mergedTombstones;
  renderAll();
  autoSaveFile({ silent: true });
  console.log(`merge: added=${stats.added}, updated=${stats.updated}, kept=${stats.kept}, tombstoned=${stats.tombstoned}`);

  if (!s.token) {
    downloadAll();
    setSyncStatus("Загружено — токен не задан", "warn");
    toast(`Загружено — новых: ${stats.added}, обновлено из облака: ${stats.updated}, локальные актуальнее: ${stats.kept}, удалённых не воскресили: ${stats.tombstoned || 0}. Токен не задан — файл скачан, сделайте коммит/push вручную`, "err", 9000);
    return;
  }
  setSyncStatus("Загрузка на GitHub…", "");
  try {
    await githubPush();
    setSyncStatus("Синхронизировано ✓", "ok");
    toast(`Синхронизировано — новых: ${stats.added}, обновлено из облака: ${stats.updated}, локальные актуальнее: ${stats.kept}, удалённых не воскресили: ${stats.tombstoned || 0}`);
  } catch (e) {
    setSyncStatus("Ошибка отправки", "err");
    const hint = /401/.test(e.message)
      ? " — токен невалиден или истёк (⚙ → введите свежий PAT)"
      : /403/.test(e.message)
        ? " — нет прав на репозиторий (проверьте repo и scope PAT в ⚙)"
        : /404/.test(e.message)
          ? " — репозиторий или файл не найден (проверьте repo, branch и file в ⚙)"
          : /422/.test(e.message)
            ? " — проверьте ветку и путь к файлу (⚙)"
            : /Failed to fetch|NetworkError|TypeError|Load failed/i.test(e.message)
              ? " — нет сети или браузер заблокировал запрос (проверьте прокси/VPN)"
              : "";
    toast("Не удалось отправить на GitHub: " + e.message + hint + " (данные уже загружены локально)", "err", 9000);
  }
}

/* ---------- UI ---------- */
function isTyping() {
  const tag = document.activeElement && document.activeElement.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}
function openSettings() {
  const s = loadSettings();
  $("#gh-token").value = s.token;
  $("#gh-repo").value = s.repo;
  $("#gh-file").value = s.file;
  $("#gh-branch").value = s.branch;
  els.settingsModal.classList.remove("hidden");
}

function setupEvents() {
  $("#btn-new").addEventListener("click", () => openModal(null));

  $("#btn-settings").addEventListener("click", openSettings);
  $("#btn-file").addEventListener("click", async () => {
    const h = await pickFile();
    if (!h) return;
    try {
      const text = await readFileHandle(h);
      const { notes: parsed, tombstones: parsedTombs } = parseJSONL(text);
      notes = parsed;
      tombstones = parsedTombs;
      demoMode = false;
      fileHandle = h;
      idbPut(NOTE_SELECT_FILE_ACTIVE_KEY, h);
      renderAll();
      autoSaveFile();
      setSyncStatus("Файл загружен", "ok");
      toast("Файл загружен");
    } catch (e) {
      toast("Ошибка чтения файла: " + e.message, "err");
    }
  });
  $("#btn-sync").addEventListener("click", () => syncAll());

  els.timePreset.addEventListener("change", () => {
    filters.preset = els.timePreset.value;
    if (filters.preset === "custom") {
      els.timeFrom.value = filters.from;
      els.timeTo.value = filters.to;
    }
    renderAll();
  });
  els.timeFrom.addEventListener("change", () => {
    filters.from = els.timeFrom.value;
    if (filters.preset !== "custom") { filters.preset = "custom"; els.timePreset.value = "custom"; }
    renderAll();
  });
  els.timeTo.addEventListener("change", () => {
    filters.to = els.timeTo.value;
    if (filters.preset !== "custom") { filters.preset = "custom"; els.timePreset.value = "custom"; }
    renderAll();
  });
  $("#filters-clear").addEventListener("click", () => {
    filters = { tags: new Set(), owners: new Set(), preset: "all", from: "", to: "" };
    renderAll();
  });

  // кнопка в шапке — отдельная вкладка графика
  if (els.btnChart) {
    els.btnChart.addEventListener("click", () => setView("chart"));
  }
  if (els.chartClose) {
    els.chartClose.addEventListener("click", () => setView("timeline"));
  }
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    if (currentView !== "chart") return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => renderChart(), 160);
  });

  // очистка выбора показателей графика
  if (els.chartClearBtn) {
    els.chartClearBtn.addEventListener("click", () => {
      chartSelected = new Set();
      renderChart();
    });
  }

  // мультиселектор показателей (чипы)
  els.chartKeys.addEventListener("click", (e) => {
    const btn = e.target.closest(".chart-chip");
    if (!btn || btn.disabled) return;
    const key = btn.getAttribute("data-key");
    if (chartSelected.has(key)) chartSelected.delete(key);
    else chartSelected.add(key);
    renderChart();
  });

  // hover/touch-подсказка на графике
  els.chartBody.addEventListener("mousemove", (e) => showChartTooltip(e.clientX, e.clientY));
  els.chartBody.addEventListener("mouseleave", hideChartTooltip);
  els.chartBody.addEventListener("touchstart", (e) => {
    if (e.touches[0]) showChartTooltip(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });
  els.chartBody.addEventListener("touchmove", (e) => {
    if (e.touches[0]) showChartTooltip(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });
  els.chartBody.addEventListener("touchend", () => setTimeout(hideChartTooltip, 1600));

  // форма
  els.form.addEventListener("submit", (e) => {
    e.preventDefault();
    saveNoteFromForm();
  });
  $("#metric-add").addEventListener("click", () => addMetricRow());
  $("#note-cancel").addEventListener("click", closeModal);
  $("#modal-close").addEventListener("click", closeModal);
  $("#note-download").addEventListener("click", () => { if (editingId) downloadAttachmentById(editingId); });
  els.noteDelete.addEventListener("click", () => { if (editingId) deleteNote(editingId); });
  els.modal.addEventListener("click", (e) => { if (e.target === els.modal) closeModal(); });

  // настройки
  $("#settings-cancel").addEventListener("click", () => els.settingsModal.classList.add("hidden"));
  $("#settings-close").addEventListener("click", () => els.settingsModal.classList.add("hidden"));
  $("#settings-clear-token").addEventListener("click", () => { $("#gh-token").value = ""; });
  els.settingsForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const s = {
      token: $("#gh-token").value.trim(),
      repo: $("#gh-repo").value.trim() || DEFAULT_SETTINGS.repo,
      file: $("#gh-file").value.trim() || "notes.jsonl",
      branch: $("#gh-branch").value.trim() || "main",
    };
    saveSettings(s);
    els.settingsModal.classList.add("hidden");
    if (s.token && !localStorage.getItem(TOKEN_NOTICE_KEY)) {
      localStorage.setItem(TOKEN_NOTICE_KEY, "1");
      toast("⚠ Токен сохранён в localStorage браузера — он виден через DevTools → Application → Local Storage. Не вставляйте токен в чаты и не коммитьте его в git.", "err", 9000);
    } else {
      toast("Настройки сохранены");
    }
  });
  els.settingsModal.addEventListener("click", (e) => { if (e.target === els.settingsModal) els.settingsModal.classList.add("hidden"); });

  // поворот экрана / изменение размера окна — пересчёт fit
  window.addEventListener("resize", () => { if (iv) fitImageViewer(); });

  // просмотр изображения (зум)
  $("#image-viewer-stage").addEventListener("pointerdown", onIvPointerDown);
  $("#image-viewer-stage").addEventListener("pointermove", onIvPointerMove);
  $("#image-viewer-stage").addEventListener("pointerup", onIvPointerEnd);
  $("#image-viewer-stage").addEventListener("pointercancel", onIvPointerEnd);
  $("#image-viewer-stage").addEventListener("wheel", onIvWheel, { passive: false });
  $("#image-viewer-stage").addEventListener("dblclick", onIvDblClick);
  $("#image-viewer-close").addEventListener("click", closeImageViewer);
  $("#image-viewer-close-bottom").addEventListener("click", closeImageViewer);
  $("#image-viewer-download").addEventListener("click", () => {
    if (imageViewer && imageViewer.noteId) downloadAttachmentById(imageViewer.noteId);
  });

  // просмотр файла
  $("#file-viewer-close").addEventListener("click", closeFileViewer);
  $("#file-viewer-download").addEventListener("click", downloadViewerFile);
  $("#file-viewer").addEventListener("click", (e) => { if (e.target.id === "file-viewer") closeFileViewer(); });

  // клавиатура
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeImageViewer();
      closeFileViewer();
      closeModal();
      els.settingsModal.classList.add("hidden");
    }
    if (e.key === "n" && !isTyping() && els.modal.classList.contains("hidden")) openModal(null);
    if (e.key === "s" && !isTyping() && els.modal.classList.contains("hidden")) syncAll();
  });
}

async function init() {
  setupEvents();
  await loadNotes();
  renderAll();
  await autoLoadRemote().catch(() => {});
}

document.addEventListener("DOMContentLoaded", init);
