let CANVAS_W = 800;
let CANVAS_H = 500;
const THUMB_SIZE = 74;
const GRID_STEP = 40;
const MAX_HOLD = 20;
const MAX_UNDO = 100;
const SMOOTH_WINDOW = 4;
const WHITE_THRESHOLD = 240;
const STORAGE_KEY = 'wanis_v1';
const MAX_RECENT_COLORS = 8;
const MIN_CANVAS = 100;
const MAX_CANVAS = 3000;
const UPLOAD_TIMEOUT_MS = 15000;
const HAS_HOVER = window.matchMedia('(hover: hover)').matches;
const DEFAULT_FONT = 'Comic Sans MS';
const CANVAS_FONT_FALLBACK = '"Comic Sans MS", "Noto Sans", "Segoe UI", Arial, sans-serif';

function __t(key, vars) {
  if (typeof window.t === 'function') {
    try { return window.t(key, vars); } catch (_) {}
  }
  return key;
}
function __tf(key, vars) {
  // fallback: trả về chính key nếu chưa có i18n
  return __t(key, vars);
}
let simplifyPts = pts => pts; // replaced by simplify-js once it has loaded

const Storage = (() => {
  const DB_NAME = 'wanis_db';
  const DB_VERSION = 1;
  const STORE_NAME = 'kv';
  let db = null;
  let available = false;
  const memory = {};
  function openDB() {
    return new Promise((resolve, reject) => {
      let req;
      try { req = indexedDB.open(DB_NAME, DB_VERSION); }
      catch (e) { reject(e); return; }
      req.onupgradeneeded = (e) => {
        const d = e.target.result;
        if (!d.objectStoreNames.contains(STORE_NAME)) d.createObjectStore(STORE_NAME);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IDB failed'));
    });
  }
  function dbGet(key) {
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      } catch (e) { reject(e); }
    });
  }
  function dbDel(key) {
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const req = tx.objectStore(STORE_NAME).delete(key);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      } catch (e) { reject(e); }
    });
  }
  function dbSet(key, value) {
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const req = tx.objectStore(STORE_NAME).put(value, key);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      } catch (e) { reject(e); }
    });
  }
  async function migrate() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const legacy = JSON.parse(raw);
      const existing = await dbGet(STORAGE_KEY);
      if (!existing) await dbSet(STORAGE_KEY, legacy);
      try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
    } catch (_) {}
  }
  return {
    async init() {
      try { db = await openDB(); available = true; await migrate(); return true; }
      catch (e) { available = false; return false; }
    },
    isAvailable: () => available,
    async del(key) {
      if (!available) { delete memory[key]; return; }
      try { await dbDel(key); } catch (_) {}
    },
    async get(key) {
      if (!available) return memory[key] || null;
      try { return (await dbGet(key)) || null; } catch (_) { return null; }
    },
    async set(key, value) {
      if (!available) { memory[key] = value; return 'memory'; }
      try { await dbSet(key, value); return 'stored'; }
      catch (e) {
        if (e && e.name === 'QuotaExceededError') return 'quota';
        return 'error';
      }
    }
  };
})();

const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const onionCanvas = document.getElementById('onionCanvas');
const onionCtx = onionCanvas.getContext('2d');
const gridCanvas = document.getElementById('gridCanvas');
const gridCtx = gridCanvas.getContext('2d');
const playbackOverlay = document.getElementById('playbackOverlay');
const playbackCanvas = document.getElementById('playbackCanvas');
const playbackCtx = playbackCanvas.getContext('2d');
const fpsInput = document.getElementById('fpsInput');
const canvasArea = document.getElementById('canvasArea');
const canvasWrapper = document.getElementById('canvasWrapper');
const onionBtn = document.getElementById('onionBtn');
const gridBtn = document.getElementById('gridBtn');
const framesContainer = document.getElementById('framesContainer');
const framesStripWrap = document.getElementById('framesStripWrap');
const projectBadge = document.getElementById('projectBadge');
const sizeSlider = document.getElementById('sizeSlider');
const sizeDisplay = document.getElementById('sizeDisplay');
const colorPicker = document.getElementById('colorPicker');
const fillColorPicker = document.getElementById('fillColorPicker');
const recentColorsEl = document.getElementById('recentColors');
const statusFlashEl = document.getElementById('statusFlash');
const toastEl = document.getElementById('toastEl');

const canvasScroll = document.getElementById('canvasScroll');
const zoomResetBtn = document.getElementById('zoomResetBtn');
const smoothBtn = document.getElementById('smoothBtn');
let zoomLevel = 1, fitW = 0, fitH = 0;
const ZOOM_MIN = 0.5, ZOOM_MAX = 6;
// Stroke smoothing levels: how many recent points are averaged, and the minimum step between points.
const STROKE_LEVELS = [
  { name: 'Off',  window: 1,  dist: 0.2, pfSmooth: 0.0, pfStreamline: 0.0 },
  { name: 'Low',  window: 5,  dist: 0.5, pfSmooth: 0.3, pfStreamline: 0.3 },
  { name: 'Med',  window: 10, dist: 0.8, pfSmooth: 0.5, pfStreamline: 0.5 },
  { name: 'High', window: 20, dist: 1.2, pfSmooth: 0.7, pfStreamline: 0.7 }
];
let smoothLevel = 0;

function applyZoom() {
  canvasWrapper.style.width = Math.round(fitW * zoomLevel) + 'px';
  canvasWrapper.style.height = Math.round(fitH * zoomLevel) + 'px';
  if (zoomResetBtn) zoomResetBtn.textContent = Math.round(zoomLevel * 100) + '%';
}
// Zoom so the point under (cx, cy) stays under the same spot on screen. Defaults to the centre.
function zoomAt(newZoom, cx, cy) {
  newZoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, newZoom));
  if (Math.abs(newZoom - zoomLevel) < 1e-3) return;
  const sr = canvasScroll.getBoundingClientRect();
  if (cx == null) { cx = sr.left + sr.width / 2; cy = sr.top + sr.height / 2; }
  const ax = cx - sr.left, ay = cy - sr.top;
  const wr0 = canvasWrapper.getBoundingClientRect();
  const w0 = canvasWrapper.offsetWidth || 1, h0 = canvasWrapper.offsetHeight || 1;
  const fx = (ax - (wr0.left - sr.left)) / w0, fy = (ay - (wr0.top - sr.top)) / h0;
  zoomLevel = newZoom;
  applyZoom();
  const wr1 = canvasWrapper.getBoundingClientRect();
  canvasScroll.scrollLeft += (wr1.left - sr.left) - (ax - fx * canvasWrapper.offsetWidth);
  canvasScroll.scrollTop += (wr1.top - sr.top) - (ay - fy * canvasWrapper.offsetHeight);
}
function updateSmoothBtn() {
  smoothBtn.querySelector('.smooth-lbl').textContent = STROKE_LEVELS[smoothLevel].name;
}
function cycleSmooth() {
  smoothLevel = (smoothLevel + 1) % STROKE_LEVELS.length;
  updateSmoothBtn();
  flashStatus(__tf('status.smoothing', [STROKE_LEVELS[smoothLevel].name]));
}
// Adds one raw pointer sample to the live stroke. Points are stored smoothed; the stroke is drawn as
// quadratic curves through the midpoints, which matches how applyCommand replays it later.
/* patch: perfect-freehand */
// perfect-freehand is loaded at startup; until then (or if it fails) the plain curve drawing is used.
let pfGetStroke = null;
function fillPenOutline(c, pts, size, color, pfSmooth, pfStreamline) {
  const s = (pfSmooth == null) ? 0.3 : pfSmooth;
  const st = (pfStreamline == null) ? 0.3 : pfStreamline;
  const o = pfGetStroke(pts.map(p => [p.x, p.y, 0.5]), { size, thinning: 0.5, smoothing: s, streamline: st });
  if (!o || o.length < 3) return;
  c.beginPath();
  c.moveTo(o[0][0], o[0][1]);
  for (let i = 1; i < o.length - 1; i++) {
    const mx = (o[i][0] + o[i + 1][0]) / 2, my = (o[i][1] + o[i + 1][1]) / 2;
    c.quadraticCurveTo(o[i][0], o[i][1], mx, my);
  }
  c.closePath();
  c.fillStyle = color;
  c.fill();
}
// Live preview: repaint the saved frame, then the stroke in progress on top.
function renderLiveStroke() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.drawImage(frames[currentFrame].getRaster(), 0, 0);
  if (!liveStroke) return;
  const pts = liveStroke.points;
  if (!pts || pts.length === 0) return;

  // Vẽ live stroke bằng quadratic curve trực tiếp (ổn định, không phụ thuộc pf)
  ctx.save();
  ctx.strokeStyle = liveStroke.color;
  ctx.fillStyle = liveStroke.color;
  ctx.lineWidth = liveStroke.size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, liveStroke.size / 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (pts.length === 2) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 0; i < pts.length - 2; i++) {
      const mx = (pts[i].x + pts[i + 1].x) / 2;
      const my = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    const a = pts[pts.length - 2];
    const b = pts[pts.length - 1];
    ctx.quadraticCurveTo(a.x, a.y, b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();
}
function strokeAddRaw(pos) {
  if (!liveStroke) return;
  const lvl = STROKE_LEVELS[smoothLevel] || STROKE_LEVELS[1];
  const pts = liveStroke.points;
  const prev = pts.at(-1);

  // Lọc điểm nhảy cóc (lỗi cảm ứng)
  if (prev) {
    const d = Math.hypot(pos.x - prev.x, pos.y - prev.y);
    if (d > 200) return;
  }

  smoothBuffer.push(pos);
  lastRawPos = pos;
  if (smoothBuffer.length > lvl.window) smoothBuffer.shift();
  const avg = averagePoint(smoothBuffer);

  if (!prev) {
    pts.push(avg);
    renderLiveStroke();
    return;
  }

  // Ngưỡng dist thấp để không mất nét khi tay chậm
  if (Math.hypot(avg.x - prev.x, avg.y - prev.y) < Math.max(0.3, lvl.dist * 0.5)) return;
  pts.push(avg);
  renderLiveStroke();
}

// --- Bổ sung: click vào input share URL để chọn toàn bộ ---
{
  const sui = document.getElementById('shareUrlInput');
  if (sui) sui.addEventListener('click', () => sui.select());
}
let projects = {};
let projectOrder = [];
let activeProjectId = null;
let autosaveTimer = null;
let newProjectRequired = false;
let confirmYesCallback = null;
let confirmThirdCallback = null;
let renameTargetId = null;
let recentColors = [];
let toastTimer = null;


// ===== Config + Clipboard persisted in IndexedDB =====
const CONFIG_KEY = STORAGE_KEY + ':config';
const CLIPBOARD_KEY = STORAGE_KEY + ':clipboard';

function saveConfig() {
  const cfg = {
    smoothLevel,
    currentTool,
    currentSize,
    penSize,
    eraserSize,
    currentColor,
    fillColor,
    onion: onionBtn ? onionBtn.classList.contains('active') : true,
    grid: gridBtn ? gridBtn.classList.contains('active') : true,
    zoom: zoomLevel,
    updatedAt: Date.now()
  };
  Storage.set(CONFIG_KEY, cfg).catch(function(){});
}

async function loadConfig() {
  try {
    const cfg = await Storage.get(CONFIG_KEY);
    if (!cfg || typeof cfg !== 'object') return;
    if (typeof cfg.smoothLevel === 'number') {
      smoothLevel = Math.max(0, Math.min(3, cfg.smoothLevel));
      if (typeof updateSmoothBtn === 'function') updateSmoothBtn();
    }
    if (typeof cfg.currentSize === 'number') currentSize = cfg.currentSize;
    if (typeof cfg.penSize === 'number') penSize = cfg.penSize;
    if (typeof cfg.eraserSize === 'number') eraserSize = cfg.eraserSize;
    if (typeof cfg.currentColor === 'string') {
      currentColor = cfg.currentColor;
      if (colorPicker) colorPicker.value = cfg.currentColor;
    }
    if (typeof cfg.fillColor === 'string') {
      fillColor = cfg.fillColor;
      if (fillColorPicker) fillColorPicker.value = cfg.fillColor;
    }
    if (cfg.onion !== undefined && onionBtn) onionBtn.classList.toggle('active', !!cfg.onion);
    if (cfg.grid !== undefined && gridBtn) gridBtn.classList.toggle('active', !!cfg.grid);
    if (typeof cfg.zoom === 'number') { zoomLevel = cfg.zoom; if (typeof applyZoom === 'function') applyZoom(); }
    if (typeof updateSizeUI === 'function') updateSizeUI();
  } catch (e) { console.warn('[WAnis] loadConfig failed', e); }
}

function saveClipboardPersist() {
  try {
    if (!clipboardFrame) {
      Storage.del(CLIPBOARD_KEY).catch(function(){});
      return;
    }
    Storage.set(CLIPBOARD_KEY, {
      commands: clipboardFrame.commands,
      holdDuration: clipboardFrame.holdDuration
    }).catch(function(){});
  } catch(e){}
}

async function loadClipboardPersist() {
  try {
    const c = await Storage.get(CLIPBOARD_KEY);
    if (c && Array.isArray(c.commands)) {
      clipboardFrame = new Frame(c.commands, c.holdDuration || 1);
    }
  } catch(e){}
}

function projectSlug() {
  const p = projects[activeProjectId];
  if (!p) return 'wanis';
  return p.name.replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '').toLowerCase() || 'wanis';
}
function nameExists(name, exceptId) {
  const n = name.trim().toLowerCase();
  if (!n) return false;
  return Object.keys(projects).some(id => id !== exceptId && projects[id].name.trim().toLowerCase() === n);
}
const PROJ_KEY = id => STORAGE_KEY + ':p:' + id;
const dirtyProjects = new Set();
// Writes the small index plus only the projects that changed (not every project on every save).
function setAutosaveState(state) {
  const el = document.getElementById('autosaveIndicator');
  if (!el) return;
  el.classList.remove('saving', 'saved', 'error');
  el.classList.add('show');
  if (state === 'saving') {
    el.textContent = '💾';
    el.classList.add('saving');
    el.title = 'Saving...';
  } else if (state === 'saved') {
    el.textContent = '✓';
    el.classList.add('saved');
    el.title = 'Saved';
    setTimeout(() => { el.classList.remove('show'); }, 2000);
  } else if (state === 'error') {
    el.textContent = '⚠';
    el.classList.add('error');
    el.title = 'Save failed';
  }
}


// ===== Storage quota governance + eviction =====
let _quotaCache = { ts: 0, usage: 0, quota: 0 };
let _storageChannel = null;
try { if ('BroadcastChannel' in window) _storageChannel = new BroadcastChannel('wanis-storage'); } catch (_) {}

async function _getQuotaInfo(force) {
  if (!force && _quotaCache.quota && Date.now() - _quotaCache.ts < 5000) return _quotaCache;
  try {
    if (!navigator.storage || !navigator.storage.estimate) return null;
    const est = await navigator.storage.estimate();
    _quotaCache = { ts: Date.now(), usage: est.usage || 0, quota: est.quota || 0 };
    return _quotaCache;
  } catch (_) { return null; }
}

async function _evictOneOldProject(excludeId) {
  const candidates = projectOrder.filter(function (id) {
    return id !== excludeId && id !== activeProjectId && projects[id];
  });
  if (candidates.length === 0) return null;
  candidates.sort(function (a, b) {
    return (projects[a].updatedAt || projects[a].createdAt || 0) - (projects[b].updatedAt || projects[b].createdAt || 0);
  });
  const victim = candidates[0];
  const victimName = projects[victim] && projects[victim].name || victim;
  try { await Storage.del(PROJ_KEY(victim)); } catch (_) {}
  delete projects[victim];
  projectOrder = projectOrder.filter(function (x) { return x !== victim; });
  if (_storageChannel) {
    try { _storageChannel.postMessage({ type: 'deleted', id: victim }); } catch (_) {}
  }
  try {
    if (typeof renderProjectList === 'function' && document.getElementById('projectsModal').classList.contains('show')) renderProjectList();
  } catch (_) {}
  if (typeof toast === 'function') toast('Đã xoá project cũ để giải phóng chỗ: ' + victimName, 3000);
  if (typeof window.__wanisDebugLog === 'function') window.__wanisDebugLog('Evicted project: ' + victim, 'WARN');
  return victim;
}

if (_storageChannel) {
  try {
    _storageChannel.addEventListener('message', function (ev) {
      const d = ev.data;
      if (!d || d.type !== 'deleted' || !d.id) return;
      if (d.id === activeProjectId) return;
      if (projects[d.id]) {
        delete projects[d.id];
        projectOrder = projectOrder.filter(function (x) { return x !== d.id; });
        try {
          if (typeof renderProjectList === 'function' && document.getElementById('projectsModal').classList.contains('show')) renderProjectList();
        } catch (_) {}
      }
    });
  } catch (_) {}
}

async function persistAll() {
  const hasDirty = dirtyProjects.size > 0;
  if (hasDirty && typeof setAutosaveState === 'function') setAutosaveState('saving');

  try {
    const q = await _getQuotaInfo();
    if (q && q.quota && (q.usage / q.quota) > 0.9) {
      await _evictOneOldProject(activeProjectId);
    }
  } catch (_) {}

  Storage.set(STORAGE_KEY, { v: 2, order: projectOrder, active: activeProjectId }).catch(function () {});
  const ids = Array.from(dirtyProjects);
  dirtyProjects.clear();

  let anyError = false;
  let quotaHit = false;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (!projects[id]) continue;
    let r = await Storage.set(PROJ_KEY(id), projects[id]);
    if (r === 'quota') {
      quotaHit = true;
      const ev = await _evictOneOldProject(id);
      if (ev) r = await Storage.set(PROJ_KEY(id), projects[id]);
    }
    if (r === 'quota') { quotaHit = true; anyError = true; }
    else if (r === 'error') { anyError = true; }
  }

  if (hasDirty && typeof setAutosaveState === 'function') setAutosaveState(anyError ? 'error' : 'saved');

  if (quotaHit) {
    if (typeof toast === 'function') toast('Storage đầy — đã cố xoá project cũ. Hãy export .wanis để backup!', 5000);
    if (typeof window.__wanisDebugLog === 'function') window.__wanisDebugLog('Storage quota hit', 'ERROR');
    try {
      if (typeof showConfirm === 'function') {
        showConfirm('Storage đầy!', 'Không lưu được project. Hãy export .wanis để backup rồi xoá bớt project cũ.',
          function () { try { if (typeof shareCurrentProject === 'function') shareCurrentProject(); } catch (_) {} }, 'Export backup');
      }
    } catch (_) {}
  }
}
function saveCurrentProject() {
  if (!activeProjectId || !projects[activeProjectId]) return;
  const p = projects[activeProjectId];
  p.frames = frames.map(f => ({
    commands: f.commands.map(c => {
      if (c._unused_outline) {
        const { _unused_outline, ...rest } = c;
        return rest;
      }
      return c;
    }),
    holdDuration: f.holdDuration
  }));
  p.fps = getFps();
  p.currentFrame = currentFrame;
  p.canvasW = CANVAS_W;
  p.canvasH = CANVAS_H;
  p.recentColors = recentColors.slice();
  p.updatedAt = Date.now();
  try { saveConfig(); } catch(_) {}
  dirtyProjects.add(activeProjectId);
  persistAll();
}
function scheduleAutosave() {
  if (!activeProjectId) return;
  if (autosaveTimer) clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    autosaveTimer = null;
    try { saveCurrentProject(); } catch (_) {}
  }, 1500);
}
function markDirty() { scheduleAutosave(); }

function toast(msg, duration) {
  duration = duration || 3000;
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('show');
  }, duration);
}

const ico = n => '<i class="fa-solid fa-' + n + '" aria-hidden="true"></i>';
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function compactCommand(cmd) {
  switch (cmd.type) {
    case 'pen':
    case 'eraser': {
      const raw = cmd.points || [];
      // Loc diem qua sat nhau (<1.2px) de giam size
      const filtered = [];
      for (let i = 0; i < raw.length; i++) {
        const p = raw[i];
        if (filtered.length === 0) { filtered.push(p); continue; }
        const prev = filtered[filtered.length - 1];
        if (Math.hypot(p.x - prev.x, p.y - prev.y) >= 1.2) filtered.push(p);
      }
      // Simplify manh hon (1.8px) chi khi dong goi
      const simp = simplifyPts(filtered, 1.8);
      const flat = [];
      for (const p of simp) flat.push(Math.round(p.x), Math.round(p.y));
      const arr = [cmd.type === 'pen' ? 'p' : 'e', cmd.color, Math.round(cmd.size), flat];
      // Chi them smoothLevel khi != 1 (mac dinh)
      if (cmd.smoothLevel != null && cmd.smoothLevel !== 1) arr.push(cmd.smoothLevel);
      return arr;
    }
    case 'line':
      return ['l', cmd.color, Math.round(cmd.size), Math.round(cmd.x1), Math.round(cmd.y1), Math.round(cmd.x2), Math.round(cmd.y2)];
    case 'rect':
      return ['r', cmd.color, Math.round(cmd.size), Math.round(cmd.x1), Math.round(cmd.y1), Math.round(cmd.x2), Math.round(cmd.y2)];
    case 'circle':
      return ['o', cmd.color, Math.round(cmd.size), Math.round(cmd.x1), Math.round(cmd.y1), Math.round(cmd.x2), Math.round(cmd.y2)];
    case 'fill':
      return ['f', cmd.color, Math.round(cmd.x), Math.round(cmd.y)];
    case 'text':
      return ['t', cmd.color, Math.round(cmd.size), Math.round(cmd.x), Math.round(cmd.y), cmd.text, cmd.font || DEFAULT_FONT];
    default: return null;
  }
}
function expandCommand(arr) {
  if (!Array.isArray(arr) || arr.length === 0) return null;
  switch (arr[0]) {
    case 'p':
    case 'e': {
      const pts = [];
      const flat = arr[3] || [];
      for (let i = 0; i < flat.length; i += 2) pts.push({ x: flat[i], y: flat[i+1] });
      const sLvl = (typeof arr[4] === 'number' && arr[4] >= 0 && arr[4] < 4) ? arr[4] : 1;
      return { type: arr[0] === 'p' ? 'pen' : 'eraser', color: arr[1], size: arr[2], points: pts, smoothLevel: sLvl };
    }
    case 'l': return { type: 'line', color: arr[1], size: arr[2], x1: arr[3], y1: arr[4], x2: arr[5], y2: arr[6] };
    case 'r': return { type: 'rect', color: arr[1], size: arr[2], x1: arr[3], y1: arr[4], x2: arr[5], y2: arr[6] };
    case 'o': return { type: 'circle', color: arr[1], size: arr[2], x1: arr[3], y1: arr[4], x2: arr[5], y2: arr[6] };
    case 'f': return { type: 'fill', color: arr[1], x: arr[2], y: arr[3] };
    case 't': return { type: 'text', color: arr[1], size: arr[2], x: arr[3], y: arr[4], text: arr[5], font: arr[6] || DEFAULT_FONT };
    default: return null;
  }
}

// Pipe bytes through a (De)CompressionStream. Errors surface as a rejected promise instead of an unhandled rejection.
async function streamBytes(stream, bytes) {
  const writer = stream.writable.getWriter();
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

async function encodeProject(payload) {
  const compacted = { v: 2, name: payload.name, fps: payload.fps, w: payload.canvasW, h: payload.canvasH, f: [] };
  const framesArr = payload.frames;
  for (let i = 0; i < framesArr.length; i++) {
    const fr = framesArr[i];
    compacted.f.push({
      c: (fr.commands || []).map(compactCommand).filter(Boolean),
      h: fr.holdDuration
    });
    if (i % 8 === 7) await new Promise(r => setTimeout(r, 0));
  }

  try {
    const ju = await loadJsonUrl();
    const codec = ju('lzstring');
    let encoded;
    try { encoded = await codec.compress(compacted); }
    catch (e1) { encoded = await codec.compress(JSON.stringify(compacted)); }
    if (typeof encoded === 'string' && encoded.length > 0) {
      const safe = encoded.replace(/%/g, '%25').replace(/#/g, '%23');
      return 'ju.' + safe;
    }
  } catch (e) { console.warn('[WAnis] json-url encode failed, fallback gzip:', e); }

  const json = JSON.stringify(compacted);
  const data = new TextEncoder().encode(json);
  let outBytes, prefix;
  if (typeof CompressionStream !== 'undefined') {
    outBytes = await streamBytes(new CompressionStream('gzip'), data);
    prefix = 'gz.';
  } else {
    try { outBytes = (await loadFflate()).gzipSync(data); prefix = 'gz.'; }
    catch (_) { outBytes = data; prefix = 'raw.'; }
  }
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < outBytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, outBytes.subarray(i, i + chunk));
  }
  return prefix + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function decodeProject(hash) {
  if (hash.startsWith('ju.')) {
    const rest = hash.slice(3);
    let ju;
    try { ju = await loadJsonUrl(); }
    catch (e) { throw new Error('Cannot load json-url decoder: ' + (e && e.message ? e.message : e)); }
    const codec = ju('lzstring');
    let parsed;
    try { parsed = await codec.decompress(rest); }
    catch (e1) {
      if (rest.indexOf('%') !== -1) {
        try { parsed = await codec.decompress(decodeURIComponent(rest)); }
        catch (e2) { throw e1; }
      } else { throw e1; }
    }
    if (typeof parsed === 'string') {
      try { parsed = JSON.parse(parsed); } catch (_) {}
    }
    if (parsed && parsed.v === 2 && Array.isArray(parsed.f)) {
      return {
        name: parsed.name, fps: parsed.fps,
        canvasW: parsed.w, canvasH: parsed.h,
        frames: parsed.f.map(f => ({
          commands: (f.c || []).map(expandCommand).filter(Boolean),
          holdDuration: f.h || 1
        }))
      };
    }
    return parsed;
  }

  let prefix, b64;
  if (hash.startsWith('gz.')) { prefix = 'gz'; b64 = hash.slice(3); }
  else if (hash.startsWith('raw.')) { prefix = 'raw'; b64 = hash.slice(4); }
  else throw new Error('Unknown format');

  const b64Std = b64.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64Std);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  let outBytes;
  if (prefix === 'gz') {
    const hasDS = typeof DecompressionStream !== 'undefined';
    try {
      outBytes = hasDS ? await streamBytes(new DecompressionStream('gzip'), bytes) : (await loadFflate()).gunzipSync(bytes);
    } catch (_) {
      const err = new Error('The share data is incomplete or corrupted. The link was most likely cut off when it was copied or sent (only ' + hash.length + ' characters arrived).');
      err.name = 'TruncatedDataError';
      throw err;
    }
  } else {
    outBytes = bytes;
  }
  const parsed = JSON.parse(new TextDecoder().decode(outBytes));
  if (parsed.v === 2 && Array.isArray(parsed.f)) {
    return {
      name: parsed.name, fps: parsed.fps,
      canvasW: parsed.w, canvasH: parsed.h,
      frames: parsed.f.map(f => ({
        commands: (f.c || []).map(expandCommand).filter(Boolean),
        holdDuration: f.h || 1
      }))
    };
  }
  return parsed;
}

async function uploadToPaste(payload) {
  const services = [
    {
      name: 'pastes.dev',
      run: async () => {
        const res = await fetch('https://api.pastes.dev/post', {
          method: 'POST',
          body: payload,
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS)
        });
        if (!res.ok) throw new Error('HTTP ' + res.status, { cause: e });
        const j = await res.json();
        if (!j || !j.key) throw new Error('No key', { cause: e });
        return 'https://api.pastes.dev/' + j.key;
      }
    },
    {
      name: 'mclo.gs',
      run: async () => {
        const res = await fetch('https://api.mclo.gs/1/log', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'content=' + encodeURIComponent(payload),
          signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS)
        });
        if (!res.ok) throw new Error('HTTP ' + res.status, { cause: e });
        const j = await res.json();
        if (!j || !j.success) throw new Error('Upload failed', { cause: e });
        return j.raw || j.url;
      }
    },
    {
      name: 'litterbox',
      run: async () => {
        const form = new FormData();
        form.append('reqtype', 'fileupload');
        form.append('time', '72h');
        form.append('fileToUpload', new File([payload], 'wanis.txt', { type: 'text/plain' }));
        const res = await fetch('https://litterbox.catbox.moe/resources/internals/api.php', {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS)
        });
        if (!res.ok) throw new Error('HTTP ' + res.status, { cause: e });
        const text = (await res.text()).trim();
        if (!/^https?:\/\//.test(text)) throw new Error('Bad url: ' + text.slice(0, 80), { cause: e });
        return text;
      }
    },
    {
      name: 'catbox',
      run: async () => {
        const form = new FormData();
        form.append('reqtype', 'fileupload');
        form.append('fileToUpload', new File([payload], 'wanis.txt', { type: 'text/plain' }));
        const res = await fetch('https://catbox.moe/user/api.php', {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS)
        });
        if (!res.ok) throw new Error('HTTP ' + res.status, { cause: e });
        const text = (await res.text()).trim();
        if (!/^https?:\/\//.test(text)) throw new Error('Bad url: ' + text.slice(0, 80), { cause: e });
        return text;
      }
    }
  ];
  const errors = [];
  for (const s of services) {
    try {
      const url = await s.run();
      return { url, service: s.name };
    } catch (e) {
      console.warn('[WAnis] upload ' + s.name + ' failed:', e);
      errors.push(s.name + ': ' + (e && e.message ? e.message : e));
    }
  }
  throw new Error('All upload services failed:\n' + errors.join('\n'), { cause: e });
}

async function fetchFromPaste(url) {
  // Normalize URL sang dang raw text neu co the
  if (/^https?:\/\/dpaste\.com\/[A-Za-z0-9]+\/?$/.test(url)) {
    url = url.replace(/\/$/, '') + '.txt';
  } else if (/^https?:\/\/mclo\.gs\/([A-Za-z0-9]+)\/?$/.test(url)) {
    const id = url.match(/mclo\.gs\/([A-Za-z0-9]+)/)[1];
    url = 'https://api.mclo.gs/1/raw/' + id;
  } else if (/^https?:\/\/pastes\.dev\/([A-Za-z0-9_-]+)\/?$/.test(url)) {
    const id = url.match(/pastes\.dev\/([A-Za-z0-9_-]+)/)[1];
    url = 'https://api.pastes.dev/' + id;
  } else if (/^https?:\/\/litterbox\.catbox\.moe\/([^\/]+)\/([^\/]+)/.test(url)) {
    // litterbox raw URL work truc tiep
  } else if (/^https?:\/\/files\.catbox\.moe\//.test(url)) {
    // catbox raw URL work truc tiep
  }

  const tryFetch = async (u) => {
    const res = await fetch(u, { headers: { Accept: 'text/plain,*/*' } });
    if (!res.ok) throw new Error('HTTP ' + res.status, { cause: e });
    let text = await res.text();
    // Mot so service boc text trong JSON
    if (text.trim().startsWith('{')) {
      try {
        const j = JSON.parse(text);
        if (j.data) text = j.data;
        else if (j.content) text = j.content;
      } catch (_) {}
    }
    return text.trim();
  };

  // 1. Direct fetch (pastes.dev, mclo.gs, litterbox, catbox deu CORS-friendly)
  try {
    return await tryFetch(url);
  } catch (e) {
    console.warn('[WAnis] Direct fetch failed:', e);
  }

  // 2. Public CORS proxies (bypass)
  const proxies = [
    u => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
    u => 'https://corsproxy.io/?url=' + encodeURIComponent(u),
    u => 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(u),
    u => 'https://cors-anywhere.herokuapp.com/' + u  // fallback cuoi, hay bi rate limit
  ];
  for (const makeProxy of proxies) {
    const pu = makeProxy(url);
    try {
      return await tryFetch(pu);
    } catch (e) {
      console.warn('[WAnis] Proxy failed: ' + pu, e);
    }
  }

  throw new Error('Could not fetch paste from ' + url + ' (CORS blocked, all proxies failed). Try manual import.', { cause: e });
}

async function copyTextToClipboard(text) {
  try { await navigator.clipboard.writeText(text); toast(__t('share.copied'), 1800); return true; }
  catch (_) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { document.execCommand('copy'); toast(__t('share.copied'), 1800); ok = true; }
    catch (e) { toast("Couldn't copy automatically — please select and copy manually.", 3000); }
    ta.remove();
    return ok;
  }
}

function addWanisDownloadButton(hash) {
  const old = document.getElementById('wanisDlBtn');
  if (old) old.remove();
  const b = document.createElement('button');
  b.id = 'wanisDlBtn';
  b.innerHTML = ico('floppy-disk') + ' Download .wanis file';
  b.onclick = () => {
    // Dung MIME application/octet-stream de trinh duyet/Android TV khong tu them .txt
    // Filename van la .wanis (duoi that cua file)
    saveBlob(new Blob([hash], { type: 'application/octet-stream' }), projectSlug() + '.wanis');
  };
  document.getElementById('closeShareBtn').before(b);
}

async function shareCurrentProject() {
  if (!activeProjectId) { toast(__t('share.openFirst'), 2500); return; }
  saveCurrentProject();
  const p = projects[activeProjectId];
  const modal = document.getElementById('shareModal');
  const status = document.getElementById('shareStatus');
  const urlInput = document.getElementById('shareUrlInput');
  const qrBox = document.getElementById('shareQrBox');
  const actionsEl = document.getElementById('shareActions');

  status.innerHTML = ico('spinner fa-spin') + ' ' + __t('share.packing');
  urlInput.style.display = 'none';
  urlInput.value = '';
  qrBox.style.display = 'none';
  qrBox.innerHTML = '';
  actionsEl.innerHTML = '';
  const oldDl = document.getElementById('wanisDlBtn');
  if (oldDl) oldDl.remove();
  modal.classList.add('show');

  try {
    const hash = await encodeProject({
      name: p.name, fps: p.fps,
      canvasW: p.canvasW || CANVAS_W,
      canvasH: p.canvasH || CANVAS_H,
      frames: p.frames
    });

    const baseUrl = new URL(location.pathname, location.origin).href;
    const directUrl = baseUrl + '#share=' + hash;
    const urlFits = directUrl.length < 2000; // long links often get cut off by chat apps
    const kb = (hash.length / 1024).toFixed(1);
    addWanisDownloadButton(hash);

    if (urlFits) {
      urlInput.style.display = 'block';
      urlInput.value = directUrl;
      status.innerHTML = `${ico('circle-check')} ${__tf('share.linkReady', [kb])}`;

      actionsEl.innerHTML = `
        <button id="copyShareUrlBtn" class="success">${ico('copy')} Copy link</button>
        <button id="qrShareBtn">${ico('qrcode')} Show QR code</button>
      `;

      document.getElementById('copyShareUrlBtn').onclick = () => copyTextToClipboard(directUrl);

      document.getElementById('qrShareBtn').onclick = () => {
        const box = document.getElementById('shareQrBox');
        if (box.style.display === 'flex') {
          box.style.display = 'none';
          document.getElementById('qrShareBtn').innerHTML = ico('qrcode') + ' Show QR code';
        } else {
          showQr(directUrl);
          document.getElementById('qrShareBtn').innerHTML = ico('xmark') + ' Hide QR';
        }
      };
    } else {
      status.innerHTML = `${ico('triangle-exclamation')} Project is ${kb} KB — too big for a plain link. Upload it to get a link, or send the .wanis file below instead:`;
      actionsEl.innerHTML = '<button id="uploadPasteBtn" class="success">' + ico('cloud-arrow-up') + ' Upload & get shareable link</button><button id="manualCopyBtn">' + ico('clipboard') + ' Copy raw data manually</button>';

      document.getElementById('uploadPasteBtn').onclick = async () => {
        const btn = document.getElementById('uploadPasteBtn');
        btn.disabled = true; btn.innerHTML = ico('spinner fa-spin') + ' Uploading…';
        try {
          const { url } = await uploadToPaste(hash);
          const importUrl = baseUrl + '#paste=' + encodeURIComponent(url);
          urlInput.style.display = 'block';
          urlInput.value = importUrl;
          status.innerHTML = ico('circle-check') + ' Uploaded! Share this link:';
          actionsEl.innerHTML = `
            <button id="copyShareUrlBtn" class="success">${ico('copy')} Copy link</button>
            <button id="qrShareBtn">${ico('qrcode')} Show QR code</button>
            <p style="font-size:11px;color:#888;margin:8px 0;text-align:center;">Backup: <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="color:#58a6ff;">${escapeHtml(url)}</a></p>
          `;
          document.getElementById('copyShareUrlBtn').onclick = () => copyTextToClipboard(importUrl);
          document.getElementById('qrShareBtn').onclick = () => showQr(importUrl);
          toast(__t('share.uploaded'), 3000);
        } catch (e) {
          btn.disabled = false; btn.innerHTML = ico('cloud-arrow-up') + ' Upload & get shareable link';
          status.innerHTML = ico('circle-xmark') + ' Upload failed: ' + escapeHtml(e.message) + ' — try the manual copy option';
        }
      };
      document.getElementById('manualCopyBtn').onclick = () => copyTextToClipboard(hash);
    }
  } catch (e) {
    status.innerHTML = ico('circle-xmark') + ' Couldn\'t pack the project: ' + escapeHtml(e.message);
  }
}

async function showQr(text) {
  const qrBox = document.getElementById('shareQrBox');
  if (text.length > 2000) {
    toast('Link is too long for a QR code — use Copy instead', 3000);
    return;
  }
  let qr;
  try { qr = (await loadUqr()).encode(text, { ecc: 'L' }); }
  catch (e) { toast("Couldn't build the QR code — use Copy instead", 3000); return; }

  qrBox.innerHTML = `<canvas id="qrCanvas"></canvas><small>Scan with phone camera → opens and imports automatically</small><button id="downloadQrBtn" class="success" style="margin-top:8px;width:100%;font-size:12px;padding:6px;">${ico('download')} Save QR as Image</button>`;
  qrBox.style.display = 'flex';

  const n = qr.size, quiet = 3;
  const cell = Math.max(2, Math.floor(480 / (n + quiet * 2)));
  const px = (n + quiet * 2) * cell;
  const qc = document.getElementById('qrCanvas');
  qc.width = qc.height = px;
  const g = qc.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, px, px);
  g.fillStyle = '#000000';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.data[y][x]) g.fillRect((x + quiet) * cell, (y + quiet) * cell, cell, cell);

  document.getElementById('downloadQrBtn').onclick = () => {
    try {
      const a = document.createElement('a');
      a.href = qc.toDataURL('image/png'); a.download = 'wanis_share_qr.png';
      document.body.appendChild(a); a.click();
      setTimeout(() => { a.remove(); }, 1000);
    } catch (e) {
      toast("Couldn't download QR code — take a screenshot instead", 3000);
    }
  };
}

async function tryLoadFromShareHash() {
  if (location.hash.startsWith('#paste=')) {
    const pasteUrl = decodeURIComponent(location.hash.slice(7));
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const text = await fetchFromPaste(pasteUrl);
      return await importFromEncoded(text);
    } catch (e) {
      console.warn('[WAnis] Paste fetch failed:', e);
      showManualImportPrompt(pasteUrl, e);
      return true;
    }
  }
  if (location.hash.startsWith('#share=')) {
    const hashVal = location.hash.slice(7);
    history.replaceState(null, '', location.pathname + location.search);
    try {
      return await importFromEncoded(hashVal);
    } catch (e) {
      console.error('[WAnis] Share decode failed:', e);
      const modal = document.getElementById('modal');
      document.getElementById('modalTitle').innerHTML = ico('circle-xmark') + ' Share link failed';
      document.getElementById('modalText').textContent = 'This share link could not be loaded. The details below will help debug:';
      document.getElementById('modalPreview').innerHTML =
        '<div class="import-error show" style="margin:0;">' +
        '<span class="err-step">decode</span>' +
        '<div>' + escapeHtml(e.message || String(e)) + '</div>' +
        (e.name && e.name !== 'Error' ? '<code>' + escapeHtml(e.name) + ': ' + escapeHtml(e.message) + '</code>' : '') +
        '</div>';
      document.getElementById('modalFallbackHint').style.display = 'block';
      document.getElementById('modalFallbackHint').textContent = 'Common causes: link was truncated when copied, generated by an older version, or the paste service returned an error page.';
      document.getElementById('progressBar').style.display = 'none';
      document.getElementById('modalButtons').style.display = 'none';
      document.getElementById('modalButtons').innerHTML = '';
      modal.classList.add('show');
      return false;
    }
  }
  return false;
}

function safeHref(url) {
  try {
    const u = new URL(url, location.origin);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
  } catch (_) {}
  return null;
}

const CMD_TYPES = ['pen', 'eraser', 'line', 'rect', 'circle', 'fill', 'text'];
const FONTS_OK = ['Comic Sans MS', 'Bangers', 'Chewy', 'Luckiest Guy', 'Permanent Marker', 'Fredoka One', 'Bubblegum Sans', 'Shantell Sans'];
function sanitizeCommand(c) {
  if (!c || typeof c !== 'object' || !CMD_TYPES.includes(c.type)) return null;
  const n = v => Number.isFinite(+v) ? +v : 0;
  const o = {
    type: c.type,
    color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#000000',
    size: Math.max(1, Math.min(300, n(c.size) || 1))
  };
  if (c.type === 'pen' || c.type === 'eraser') {
    if (!Array.isArray(c.points)) return null;
    o.points = c.points.slice(0, 50000).map(p => ({ x: n(p && p.x), y: n(p && p.y) }));
    if (typeof c.smoothLevel === 'number' && c.smoothLevel >= 0 && c.smoothLevel <= 3) {
      o.smoothLevel = Math.floor(c.smoothLevel);
    }
  } else if (c.type === 'fill') {
    o.x = n(c.x); o.y = n(c.y);
  } else if (c.type === 'text') {
    o.x = n(c.x); o.y = n(c.y);
    o.text = String(c.text || '').slice(0, 500);
    o.font = FONTS_OK.includes(c.font) ? c.font : DEFAULT_FONT;
  } else {
    o.x1 = n(c.x1); o.y1 = n(c.y1); o.x2 = n(c.x2); o.y2 = n(c.y2);
  }
  return o;
}

async function importFromEncoded(encoded, opts) {
  opts = opts || {};
  const onProgress = opts.onProgress || (() => {});

  onProgress(5, 'Validating input…');
  if (typeof encoded !== 'string' || !encoded.trim()) {
    throw new Error('Input is empty. Paste encoded data, choose a file, or provide a URL.', { cause: e });
  }
  const trimmed = encoded.trim();
  if (!trimmed.startsWith('gz.') && !trimmed.startsWith('raw.') && !trimmed.startsWith('ju.')) {
    const preview = trimmed.slice(0, 40).replace(/\s+/g, ' ');
    throw new Error('Data does not start with "gz.", "raw.", or "ju." — it may be corrupted or truncated. Preview: "' + preview + (trimmed.length > 40 ? '…' : '') + '"', { cause: e });
  }

  onProgress(15, 'Decoding base64…');
  let proj;
  try {
    proj = await decodeProject(trimmed);
  } catch (e) {
    let hint = e.name === 'TruncatedDataError' ? "Tip: ask the sender to use Share → Download .wanis file, then import that file here (Import → File). Files can't get cut off like links." : '';
    if (e.name === 'InvalidCharacterError' || /atob/i.test(e.message)) {
      hint = 'The encoded string contains invalid base64 characters. It may have been cut off when copying.';
    } else if (e.name === 'TypeError' && /decompress|DecompressionStream/i.test(e.message)) {
      hint = 'This browser does not support DecompressionStream. Try Chrome/Edge/Safari 16.4+.';
    } else if (e.name === 'SyntaxError' || /JSON/i.test(e.message)) {
      hint = 'The decoded data is not valid JSON. The project may be from a newer version.';
    }
    const err = new Error(e.message || 'Decode failed');
    err.name = e.name || 'DecodeError';
    err._hint = hint;
    throw err;
  }

  onProgress(40, 'Validating project structure…');
  if (!proj || typeof proj !== 'object') {
    throw new Error('Decoded project is not an object (got ' + (proj === null ? 'null' : typeof proj) + ').', { cause: e });
  }
  if (!Array.isArray(proj.frames)) {
    throw new Error('Project has no "frames" array. Got keys: ' + Object.keys(proj).join(', '), { cause: e });
  }
  if (proj.frames.length === 0) {
    throw new Error('Project has 0 frames — nothing to import.', { cause: e });
  }
  if (proj.frames.length > 500) {
    throw new Error('Too many frames (max 500).', { cause: e });
  }

  onProgress(55, 'Sanitizing ' + proj.frames.length + ' frames…');
  let skipped = 0;
  const sanitized = proj.frames.map(f => {
    if (!f || typeof f !== 'object') { skipped++; return { commands: [], holdDuration: 1 }; }
    const cmds = Array.isArray(f.commands)
      ? f.commands.map(sanitizeCommand).filter(Boolean)
      : [];
    return {
      commands: cmds,
      holdDuration: Math.max(1, Math.min(MAX_HOLD, parseInt(f.holdDuration) || 1))
    };
  });
  if (skipped > 0) console.warn('[WAnis] Import: skipped ' + skipped + ' malformed frame(s)');

  onProgress(70, 'Resolving project name…');
  const id = 'shared_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
  let cleanName = (typeof proj.name === 'string' ? proj.name : 'Shared').slice(0, 60).trim() || 'Shared';
  let uniqueName = cleanName;
  let n = 2;
  while (nameExists(uniqueName, null)) { uniqueName = cleanName + ' (' + n + ')'; n++; }

  onProgress(80, 'Applying canvas size…');
  const newW = Math.max(MIN_CANVAS, Math.min(MAX_CANVAS, parseInt(proj.canvasW) || CANVAS_W));
  const newH = Math.max(MIN_CANVAS, Math.min(MAX_CANVAS, parseInt(proj.canvasH) || CANVAS_H));

  onProgress(90, 'Saving project…');
  projects[id] = {
    name: uniqueName, createdAt: Date.now(), updatedAt: Date.now(),
    frames: sanitized,
    fps: Math.max(1, Math.min(60, parseInt(proj.fps) || 12)),
    canvasW: newW, canvasH: newH,
    currentFrame: 0, recentColors: []
  };
  projectOrder.push(id);
  dirtyProjects.add(id);
  persistAll();

  onProgress(95, 'Opening project…');
  try {
    openProject(id);
  } catch (e) {
    try {
      delete projects[id];
      dirtyProjects.delete(id);
      Storage.del(PROJ_KEY(id));
      projectOrder = projectOrder.filter(x => x !== id);
      persistAll();
    } catch (_) {}
    throw new Error('Project registered but could not be opened for rendering: ' + e.message, { cause: _ });
  }

  onProgress(100, 'Done!');
  toast(__tf('project.imported', [uniqueName]), 3500);
  return true;
}

function showManualImportPrompt(pasteUrl, cause) {
  const modal = document.getElementById('modal');
  document.getElementById('modalTitle').innerHTML = ico('file-import') + ' Manual Import';
  document.getElementById('modalText').textContent = 'Auto-fetch was blocked (CORS). Open the link below in a new tab, copy everything, then paste it here:';

  const safe = safeHref(pasteUrl);
  const linkHtml = safe
    ? '<a href="' + safe.replace(/"/g, '&quot;') + '" target="_blank" rel="noopener noreferrer" style="display:block; word-break:break-all; color:#58a6ff; margin:12px 0; font-size:13px;">' + safe.replace(/</g, '&lt;') + '</a>'
    : '<div style="color:#f85149; font-size:13px; margin:12px 0;"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Invalid URL (only http/https allowed)</div>';

  const causeHtml = cause
    ? '<div style="font-size:11px;color:#ff7b72;margin-bottom:8px;padding:6px 10px;background:rgba(218,54,51,0.1);border-radius:4px;">Auto-fetch failed: ' + escapeHtml(cause.message || String(cause)) + '</div>'
    : '';

  document.getElementById('modalPreview').innerHTML =
    causeHtml + linkHtml +
    '<textarea id="manualImportText" style="width:100%; height:150px; background:#0d1117; color:#c9d1d9; border:1px solid #30363d; border-radius:8px; padding:10px; font-size:11px; margin-top:8px;" placeholder="Paste the encoded data here..."></textarea>';
  document.getElementById('modalFallbackHint').style.display = 'none';
  document.getElementById('progressBar').style.display = 'none';
  document.getElementById('modalButtons').style.display = 'flex';
  document.getElementById('modalButtons').innerHTML = '<button id="manualImportBtn" class="success">' + ico('file-import') + ' Import</button>';
  document.getElementById('manualImportBtn').onclick = async () => {
    const text = document.getElementById('manualImportText').value.trim();
    if (!text) { toast(__t('import.pasteFirst'), 2000); return; }
    try { await importFromEncoded(text); closeModal(); }
    catch (e) {
      console.error('[WAnis] Manual import failed:', e);
      document.getElementById('modalPreview').insertAdjacentHTML('afterbegin',
        '<div class="import-error show" style="margin:0 0 8px 0;"><span class="err-step">decode</span><div>' + escapeHtml(e.message || String(e)) + '</div></div>');
    }
  };
  modal.classList.add('show');
}

function applyCanvasSize(w, h, opts) {
  opts = opts || {};
  w = Math.max(MIN_CANVAS, Math.min(MAX_CANVAS, Math.floor(w)));
  h = Math.max(MIN_CANVAS, Math.min(MAX_CANVAS, Math.floor(h)));
  if (w === CANVAS_W && h === CANVAS_H) return false;
  CANVAS_W = w; CANVAS_H = h;
  canvas.width = w; canvas.height = h;
  onionCanvas.width = w; onionCanvas.height = h;
  gridCanvas.width = w; gridCanvas.height = h;
  playbackCanvas.width = w; playbackCanvas.height = h;
  frames.forEach(f => f.invalidate());
  if (activeProjectId && projects[activeProjectId]) {
    projects[activeProjectId].canvasW = w;
    projects[activeProjectId].canvasH = h;
  }
  if (!opts.skipRender) {
    layoutCanvas(); drawGrid(); rebuildThumbnails(); renderCurrentFrame(); updateStatus();
  }
  if (!opts.skipSave) markDirty();
  return true;
}

function openCanvasSizeModal() {
  document.getElementById('canvasSizeCurrent').textContent = CANVAS_W + ' × ' + CANVAS_H;
  document.getElementById('canvasWInput').value = CANVAS_W;
  document.getElementById('canvasHInput').value = CANVAS_H;
  document.getElementById('canvasSizeModal').classList.add('show');
}
function closeCanvasSizeModal() {
  document.getElementById('canvasSizeModal').classList.remove('show');
  restoreFocus();
}
function submitCanvasSize() {
  let w = parseInt(document.getElementById('canvasWInput').value, 10);
  let h = parseInt(document.getElementById('canvasHInput').value, 10);
  if (isNaN(w) || isNaN(h) || w < MIN_CANVAS || h < MIN_CANVAS || w > MAX_CANVAS || h > MAX_CANVAS) {
    toast(__tf('canvasSize.invalid', [MIN_CANVAS, MAX_CANVAS]), 3500);
    return;
  }
  if (w === CANVAS_W && h === CANVAS_H) { closeCanvasSizeModal(); toast(__tf('canvasSize.same', [w, h]), 2000); return; }
  applyCanvasSize(w, h);
  closeCanvasSizeModal();
  toast(__tf('canvasSize.resized', [w, h]), 2500);
  flashStatus(__tf('status.canvas', [w, h]));
}

function openProject(id) {
  if (!projects[id]) return;
  if (activeProjectId && projects[activeProjectId]) { try { saveCurrentProject(); } catch (_) {} }
  const p = projects[id];

  activeProjectId = id;
  rasterLRU.length = 0;

  const w = Math.max(MIN_CANVAS, Math.min(MAX_CANVAS, parseInt(p.canvasW) || 800));
  const h = Math.max(MIN_CANVAS, Math.min(MAX_CANVAS, parseInt(p.canvasH) || 500));
  const _sizeChanged = applyCanvasSize(w, h, { skipRender: true, skipSave: true });
  if (_sizeChanged) dirtyProjects.add(id);
  frames = (p.frames && p.frames.length) ? p.frames.map(f => new Frame(f.commands || [], f.holdDuration || 1)) : [new Frame()];
  currentFrame = Math.max(0, Math.min(p.currentFrame || 0, frames.length - 1));
  fpsInput.value = p.fps || 12;
  undoStack = frames.map(() => []);
  redoStack = frames.map(() => []);
  trash = [];
  recentColors = Array.isArray(p.recentColors) ? p.recentColors.slice() : [];

  layoutCanvas();
  drawGrid();
  rebuildThumbnails();
  renderCurrentFrame(true);
  renderRecentColors();
  updateStatus();
  updateTrashButton();
  updateProjectBadge();
  persistAll();
}

function createNewProject(name) {
  const clean = (name || '').trim() || 'Untitled Animation';
  if (nameExists(clean, null)) { toast('"' + clean + '" is already taken — try another name 🙂', 3000); return null; }
  const id = 'p_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
  projects[id] = {
    name: clean, createdAt: Date.now(), updatedAt: Date.now(),
    frames: [{ commands: [], holdDuration: 1 }],
    fps: 12, canvasW: CANVAS_W, canvasH: CANVAS_H,
    currentFrame: 0, recentColors: []
  };
  projectOrder.push(id);
  dirtyProjects.add(id);
  persistAll();
  openProject(id);
  toast(__tf('project.created', [clean]), 2400);
  return id;
}

function deleteProject(id) {
  try {
    if (!projects[id]) return;
    const p = projects[id];
    const wasActive = id === activeProjectId;
    delete projects[id];
    dirtyProjects.delete(id);
    Storage.del(PROJ_KEY(id));
    projectOrder = projectOrder.filter(x => x !== id);
    if (projectOrder.length === 0) {
      activeProjectId = null;
      frames = [new Frame()]; currentFrame = 0;
      undoStack = [[]]; redoStack = [[]]; trash = [];
      recentColors = [];
      persistAll(); updateProjectBadge(); closeProjectsModal();
      rebuildThumbnails(); renderRecentColors(); renderCurrentFrame(); updateStatus();
      showNewProjectModal(true);
      return;
    }
    if (wasActive) { activeProjectId = null; openProject(projectOrder[0]); }
    persistAll(); renderProjectList(); updateProjectBadge();
    toast(__tf('project.deleted', [p.name]), 2400);
  } catch (err) { toast(__t('project.deleteFail'), 3000); }
}

function updateProjectBadge() {
  if (!activeProjectId || !projects[activeProjectId]) { projectBadge.classList.add('hidden'); return; }
  const p = projects[activeProjectId];
  projectBadge.classList.remove('hidden');
  projectBadge.innerHTML = (Storage.isAvailable() ? '' : ico('triangle-exclamation') + ' ') + escapeHtml(p.name);
}

function renderProjectList() {
  const list = document.getElementById('projectList');
  const warning = document.getElementById('projectsStorageWarning');
  warning.style.display = Storage.isAvailable() ? 'none' : 'block';
  if (projectOrder.length === 0) {
    list.innerHTML = '<div class="project-empty">No projects yet.<br>Click "New Project" to start! <i class="fa-solid fa-palette" aria-hidden="true"></i></div>';
    return;
  }
  list.innerHTML = '';
  projectOrder.slice().reverse().forEach(id => {
    const p = projects[id];
    if (!p) return;
    const item = document.createElement('div');
    item.className = 'project-item' + (id === activeProjectId ? ' active' : '');
    const info = document.createElement('div');
    info.className = 'info';
    const nameEl = document.createElement('div');
    nameEl.className = 'pname';
    nameEl.textContent = p.name;
    info.appendChild(nameEl);
    const meta = document.createElement('div');
    meta.className = 'pmeta';
    const frameCount = p.frames ? p.frames.length : 1;
    const date = new Date(p.updatedAt || p.createdAt || Date.now());
    meta.textContent = frameCount + ' frame' + (frameCount === 1 ? '' : 's') + ' · ' + date.toLocaleDateString();
    info.appendChild(meta);
    item.appendChild(info);
    const renameBtn = document.createElement('button');
    renameBtn.className = 'rename-proj';
    renameBtn.innerHTML = ico('pen');
    renameBtn.addEventListener('pointerdown', e => { e.stopPropagation(); });
    renameBtn.addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); showRenameModal(id); });
    item.appendChild(renameBtn);
    const del = document.createElement('button');
    del.className = 'del-proj';
    del.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';
    del.addEventListener('pointerdown', e => { e.stopPropagation(); });
    del.addEventListener('click', e => {
      e.stopPropagation(); e.preventDefault();
      const hasContent = (p.frames || []).some(f => f.commands && f.commands.length > 0);
      const msg = hasContent
        ? '"' + p.name + '" has ' + frameCount + ' frame(s) with art. Can\'t be undone.'
        : '"' + p.name + '" is empty — safe to delete.';
      showConfirm(__tf('confirm.deleteProject', [p.name]), msg, () => deleteProject(id), __t('confirm.delete'));
    });
    item.appendChild(del);
    item.addEventListener('click', e => {
      if (del.contains(e.target) || renameBtn.contains(e.target)) return;
      closeProjectsModal();
      if (id !== activeProjectId) { openProject(id); toast(__tf('project.opened', [p.name]), 1800); }
    });
    list.appendChild(item);
  });
}

function openProjectsModal() { renderProjectList(); document.getElementById('projectsModal').classList.add('show'); }
function closeProjectsModal() { document.getElementById('projectsModal').classList.remove('show'); restoreFocus(); }

function showConfirm(title, text, onYes, yesLabel, onThird, thirdLabel) {
  confirmYesCallback = onYes;
  confirmThirdCallback = onThird || null;
  document.getElementById('confirmTitle').textContent = title;
  document.getElementById('confirmText').textContent = text;
  document.getElementById('confirmYes').textContent = yesLabel || __t('modal.yes');
  const thirdBtn = document.getElementById('confirmThird');
  if (onThird) {
    thirdBtn.textContent = thirdLabel || 'Alternative';
    thirdBtn.classList.remove('hidden');
    thirdBtn.style.display = '';
  } else {
    thirdBtn.classList.add('hidden');
    thirdBtn.style.display = 'none';
  }
  document.getElementById('confirmModal').classList.add('show');
}
function hideConfirm() {
  document.getElementById('confirmModal').classList.remove('show');
  confirmYesCallback = null; confirmThirdCallback = null;
  restoreFocus();
}

function showNewProjectModal(required) {
  renameTargetId = null;
  newProjectRequired = !!required;
  const title = document.getElementById('newProjectTitle');
  const subtitle = document.getElementById('newProjectSubtitle');
  const cancelBtn = document.getElementById('cancelNewProjectBtn');
  const input = document.getElementById('newProjectName');
  const error = document.getElementById('newProjectError');
  if (required) {
    title.textContent = 'Welcome to WAnis!';
    subtitle.textContent = 'Name your first project to get started';
    cancelBtn.style.display = 'none';
  } else {
    title.textContent = 'New Project';
    subtitle.textContent = 'Give your animation a name';
    cancelBtn.style.display = 'inline-flex';
  }
  input.value = '';
  input.classList.remove('error');
  error.classList.add('hidden');
  document.getElementById('newProjectModal').classList.add('show');
  setTimeout(() => input.focus(), 100);
}
function showRenameModal(id) {
  if (!projects[id]) return;
  renameTargetId = id;
  newProjectRequired = false;
  document.getElementById('newProjectTitle').textContent = 'Rename Project';
  document.getElementById('newProjectSubtitle').textContent = 'Pick a new name';
  document.getElementById('cancelNewProjectBtn').style.display = 'inline-flex';
  const input = document.getElementById('newProjectName');
  input.value = projects[id].name;
  input.classList.remove('error');
  document.getElementById('newProjectError').classList.add('hidden');
  document.getElementById('newProjectModal').classList.add('show');
  setTimeout(() => { input.focus(); input.select(); }, 100);
}
function hideNewProjectModal() {
  if (newProjectRequired) return;
  renameTargetId = null;
  document.getElementById('newProjectModal').classList.remove('show');
  restoreFocus();
}
function showNewProjectError(msg) {
  const error = document.getElementById('newProjectError');
  const input = document.getElementById('newProjectName');
  error.textContent = msg;
  error.classList.remove('hidden');
  input.classList.add('error');
  input.focus(); input.select();
}
function clearNewProjectError() {
  document.getElementById('newProjectError').classList.add('hidden');
  document.getElementById('newProjectName').classList.remove('error');
}
function submitNewProject() {
  const input = document.getElementById('newProjectName');
  const name = input.value.trim() || 'Untitled Animation';
  if (renameTargetId) {
    if (!projects[renameTargetId]) { renameTargetId = null; return; }
    if (nameExists(name, renameTargetId)) { showNewProjectError('"' + name + '" is used by another project.'); return; }
    const wasActive = renameTargetId === activeProjectId;
    projects[renameTargetId].name = name;
    projects[renameTargetId].updatedAt = Date.now();
    dirtyProjects.add(renameTargetId);
    persistAll();
    renameTargetId = null;
    document.getElementById('newProjectModal').classList.remove('show');
    renderProjectList();
    if (wasActive) updateProjectBadge();
    toast(__tf('project.renamed', [name]), 2000);
    restoreFocus();
    return;
  }
  if (nameExists(name, null)) { showNewProjectError('"' + name + '" is already taken.'); return; }
  document.getElementById('newProjectModal').classList.remove('show');
  newProjectRequired = false;
  createNewProject(name);
  restoreFocus();
}
function restoreFocus() {
  const active = document.activeElement;
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) active.blur();
}

let recentColorTimer = null;
function scheduleAddRecentColor(hex) {
  if (recentColorTimer) clearTimeout(recentColorTimer);
  recentColorTimer = setTimeout(() => { recentColorTimer = null; addRecentColor(hex); }, 250);
}
function addRecentColor(hex) {
  hex = (hex || '').toLowerCase();
  if (!hex) return;
  const idx = recentColors.indexOf(hex);
  if (idx === 0) return;
  if (idx > -1) recentColors.splice(idx, 1);
  recentColors.unshift(hex);
  if (recentColors.length > MAX_RECENT_COLORS) recentColors.length = MAX_RECENT_COLORS;
  renderRecentColors();
  if (activeProjectId && projects[activeProjectId]) {
    projects[activeProjectId].recentColors = recentColors.slice();
    scheduleAutosave();
  }
}
/* patch: vanilla-colorful */
// vanilla-colorful: touch-friendly colour picker. The hidden <input type=color> stays the source of truth.
function syncSwatches() {
  const p = document.getElementById('penSwatch'), f = document.getElementById('fillSwatch');
  if (p) p.style.background = colorPicker.value;
  if (f) f.style.background = fillColorPicker.value;
}
/* patch: own colour picker */
function setupColorPickers() {
  const penSw = document.getElementById('penSwatch');
  const fillSw = document.getElementById('fillSwatch');
  const openNativePicker = (input) => {
    if (!input) return;
    const cs = getComputedStyle(input);
    const wasHidden = cs.display === 'none' || cs.visibility === 'hidden';
    const savedCss = input.style.cssText;
    if (wasHidden) {
      input.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;border:0;padding:0;';
    }
    try { input.click(); }
    catch (_) { try { input.focus(); input.click(); } catch (_) {} }
    if (wasHidden) { setTimeout(() => { input.style.cssText = savedCss; }, 100); }
  };
  if (penSw && colorPicker) {
    penSw.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); openNativePicker(colorPicker); });
  }
  if (fillSw && fillColorPicker) {
    fillSw.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); openNativePicker(fillColorPicker); });
  }
  if (colorPicker) {
    colorPicker.addEventListener('input', () => {
      if (typeof syncSwatches === 'function') syncSwatches();
      currentColor = colorPicker.value;
    });
    colorPicker.addEventListener('change', () => {
      if (typeof scheduleAddRecentColor === 'function') scheduleAddRecentColor(colorPicker.value);
    });
  }
  if (fillColorPicker) {
    fillColorPicker.addEventListener('input', () => {
      if (typeof syncSwatches === 'function') syncSwatches();
      fillColor = fillColorPicker.value;
    });
    fillColorPicker.addEventListener('change', () => {
      if (typeof scheduleAddRecentColor === 'function') scheduleAddRecentColor(fillColorPicker.value);
    });
  }
  if (typeof syncSwatches === 'function') syncSwatches();
}

function renderRecentColors() {
  recentColorsEl.innerHTML = '';
  recentColors.forEach(hex => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'recent-color';
    b.style.background = hex;
    b.setAttribute('data-tip', 'Recent ' + hex + '|Click to apply');
    b.addEventListener('click', () => {
      if (currentTool === 'fill') { fillColor = hex; fillColorPicker.value = hex; syncSwatches(); }
      else { currentColor = hex; colorPicker.value = hex; syncSwatches(); }
    });
    recentColorsEl.appendChild(b);
  });
}

let statusFlashTimer = null;
function flashStatus(msg, duration) {
  duration = duration || 1500;
  statusFlashEl.textContent = msg;
  statusFlashEl.classList.add('show');
  clearTimeout(statusFlashTimer);
  statusFlashTimer = setTimeout(() => statusFlashEl.classList.remove('show'), duration);
}
function cmdTypeLabel(type) {
  return ({ pen: 'stroke', eraser: 'eraser', line: 'line', rect: 'rectangle', circle: 'circle', fill: 'fill', text: 'text' }[type] || 'action');
}

// Rasters are cached per frame but bounded, so hundreds of frames can't exhaust memory.
const RASTER_PIXEL_BUDGET = (matchMedia('(pointer: coarse)').matches || (navigator.deviceMemory || 8) <= 4) ? 48e6 : 96e6;
const rasterLRU = [];
function touchRaster(f) { const i = rasterLRU.indexOf(f); if (i !== -1) rasterLRU.splice(i, 1); rasterLRU.push(f); }
function dropRaster(f) { const i = rasterLRU.indexOf(f); if (i !== -1) rasterLRU.splice(i, 1); f._raster = null; f._thumb = null; }

class Frame {
  constructor(commands, holdDuration) {
    this.commands = commands || [];
    this.holdDuration = holdDuration || 1;
    this._raster = null;
    this._thumb = null;
  }
  invalidate() { dropRaster(this); }
  getRaster() {
    if (this._raster) { touchRaster(this); return this._raster; }
    const c = document.createElement('canvas');
    c.width = CANVAS_W; c.height = CANVAS_H;
    const cc = c.getContext('2d', { willReadFrequently: true });
    cc.fillStyle = '#ffffff';
    cc.fillRect(0, 0, CANVAS_W, CANVAS_H);
    for (const cmd of this.commands) applyCommand(cmd, cc);
    this._raster = c;
    touchRaster(this);
    return c;
  }
  // Append one command and paint just that command onto the cached bitmap (no full replay).
  addCommand(cmd) {
    this.commands.push(cmd);
    if (this._raster) applyCommand(cmd, this._raster.getContext('2d'));
    this._thumb = null;
  }
}

let frames = [new Frame()];
let currentFrame = 0;
let undoStack = [[]];
let redoStack = [[]];
let currentTool = 'pen';
let currentColor = '#000000';
let fillColor = '#ff6b6b';
let penSize = 8;
let eraserSize = 15;
let currentSize = 8;
let isDrawing = false;
let liveStroke = null;
let shapePreview = null;
let smoothBuffer = [];
let lastRawPos = null;
let draggingText = null;
let cancelTextDrag = false;
let isPlaying = false;
let playRafId = null;
let playStartTime = 0;
let playRenderedFrames = null;
let playFps = 12;
let preparingPlay = false;
let playSchedule = null;
let playLastShown = -1;
let clipboardFrame = null;
let trash = [];
let exportInProgress = false;
let activeObjectUrls = new Set();

const mod = e => e.ctrlKey || e.metaKey;

function getFps() {
  let v = parseInt(fpsInput.value, 10);
  if (isNaN(v)) v = 12;
  if (v < 1) v = 1;
  if (v > 60) v = 60;
  return v;
}
fpsInput.addEventListener('input', () => {
  const v = parseInt(fpsInput.value, 10);
  if (isNaN(v)) return;
  if (v < 1) fpsInput.value = 1;
  if (v > 60) fpsInput.value = 60;
  updateStatus(); markDirty();
});
fpsInput.addEventListener('blur', () => { fpsInput.value = getFps(); updateStatus(); });

function makeTempCanvas() {
  const c = document.createElement('canvas');
  c.width = CANVAS_W; c.height = CANVAS_H;
  return c;
}
function hexToRgb(hex) {
  return [parseInt(hex.slice(1,3),16), parseInt(hex.slice(3,5),16), parseInt(hex.slice(5,7),16), 255];
}
function cloneFrame(f) { return new Frame(structuredClone(f.commands), f.holdDuration); }
function trackUrl(url) { activeObjectUrls.add(url); return url; }
function revokeAllUrls() {
  activeObjectUrls.forEach(u => { try { URL.revokeObjectURL(u); } catch (_) {} });
  activeObjectUrls.clear();
}

async function saveBlob(blob, filename) {
  // Fix: file .wanis bi trinh duyet/Android tu them .txt neu MIME la text/plain
  // (vi Android coi text/plain la file van ban va tu them duoi .txt)
  if (filename && /\.wanis$/i.test(filename) && blob && blob.type === 'text/plain') {
    blob = new Blob([blob], { type: 'application/octet-stream' });
  }

  // Fix: file .wanis bi trinh duyet/Android tu them .txt neu MIME la text/plain
  // (vi Android coi text/plain la file van ban va tu them duoi .txt)
  if (filename && /\.wanis$/i.test(filename) && blob && blob.type === 'text/plain') {
    blob = new Blob([blob], { type: 'application/octet-stream' });
  }

  const file = new File([blob], filename, { type: blob.type });
  // Only use the native share sheet on touch devices; desktop should just download.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return 'shared'; }
    catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
  }
  const blobUrl = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = blobUrl; a.download = filename; a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(blobUrl); }, 30000);
    return 'download';
  } catch (e) {}
  if (blob.size < 5 * 1024 * 1024) {
    try {
      const dataUrl = await new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.onerror = rej;
        fr.readAsDataURL(blob);
      });
      const a = document.createElement('a');
      a.href = dataUrl; a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => a.remove(), 5000);
      URL.revokeObjectURL(blobUrl);
      return 'download-dataurl';
    } catch (e) {}
  }
  try {
    const w = window.open(blobUrl, '_blank');
    if (w) return 'opened';
  } catch (e) {}
  URL.revokeObjectURL(blobUrl);
  return 'failed';
}

function showExportResult(blob, filename, ext, mediaType) {
  const preview = document.getElementById('modalPreview');
  const hint = document.getElementById('modalFallbackHint');
  const buttons = document.getElementById('modalButtons');
  const text = document.getElementById('modalText');
  const sizeStr = blob.size > 1024*1024 ? (blob.size/1024/1024).toFixed(2)+' MB' : Math.round(blob.size/1024)+' KB';
  text.textContent = ext.toUpperCase() + ' ready — ' + sizeStr + '';
  document.getElementById('progressBar').style.display = 'none';
  const url = trackUrl(URL.createObjectURL(blob));
  if (mediaType === 'image') {
    preview.innerHTML = '<img src="' + url + '" alt="Preview" style="max-width:100%;max-height:50vh;border-radius:10px;margin:10px auto;display:block;">';
  } else if (mediaType === 'video') {
    preview.innerHTML = '<video src="' + url + '" controls loop playsinline style="max-width:100%;max-height:50vh;border-radius:10px;margin:10px auto;display:block;"></video>';
  } else {
    preview.innerHTML = '<div style="font-size:48px;margin:14px;color:var(--accent)">' + ico('file-zipper') + '</div>';
  }
  const isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
  hint.style.display = 'block';
  hint.textContent = isTouch
    ? "If the download doesn't work: tap and hold the preview, then choose Save image/video."
    : "If the download doesn't start: right-click the preview and choose Save image/video as…";
  buttons.style.display = 'flex';
  buttons.innerHTML = '<button id="modalDownloadBtn" class="success">' + ico('download') + ' Download</button><button id="modalOpenBtn">' + ico('up-right-from-square') + ' Open in new tab</button>';
  document.getElementById('modalDownloadBtn').onclick = async () => {
    const result = await saveBlob(blob, filename);
    const msgs = {
      shared: ico('circle-check') + ' Shared!', cancelled: ico('pause') + ' Cancelled',
      download: ico('download') + ' Download started!',
      'download-dataurl': ico('download') + ' Download started (data URL method)!',
      opened: ico('up-right-from-square') + ' Opened in new tab — save from there!',
      failed: ico('triangle-exclamation') + " Auto-save didn't work — use the hint above."
    };
    text.innerHTML = msgs[result] || msgs.failed;
  };
  document.getElementById('modalOpenBtn').onclick = () => {
    const w = window.open(url, '_blank');
    if (!w) toast(__t('export.popupBlocked'), 2500);
  };
}

function floodFillCtx(c, x, y, color) {
  const w = c.canvas.width, h = c.canvas.height;
  x = Math.floor(x); y = Math.floor(y);
  if (x < 0 || y < 0 || x >= w || y >= h) return;
  const img = c.getImageData(0, 0, w, h);
  const d = img.data;
  const ti = (y * w + x) * 4;
  const tr = d[ti], tg = d[ti + 1], tb = d[ti + 2], ta = d[ti + 3];
  const fc = hexToRgb(color);
  if (tr === fc[0] && tg === fc[1] && tb === fc[2] && ta === fc[3]) return;
  const tol = 32;
  const match = i => Math.abs(d[i] - tr) < tol && Math.abs(d[i + 1] - tg) < tol && Math.abs(d[i + 2] - tb) < tol && Math.abs(d[i + 3] - ta) < tol;
  const visited = new Uint8Array(w * h);
  const stack = [x, y];
  // Scanline fill: paints whole horizontal runs, far fewer steps than pixel-by-pixel.
  while (stack.length) {
    const cy = stack.pop(), cx = stack.pop();
    if (visited[cy * w + cx]) continue;
    let lx = cx;
    while (lx > 0 && !visited[cy * w + lx - 1] && match((cy * w + lx - 1) * 4)) lx--;
    let up = false, down = false;
    for (let px = lx; px < w; px++) {
      const pid = cy * w + px;
      if (visited[pid] || !match(pid * 4)) break;
      visited[pid] = 1;
      const i = pid * 4;
      d[i] = fc[0]; d[i + 1] = fc[1]; d[i + 2] = fc[2]; d[i + 3] = fc[3];
      if (cy > 0) {
        const u = (cy - 1) * w + px, ok = !visited[u] && match(u * 4);
        if (ok && !up) { stack.push(px, cy - 1); up = true; } else if (!ok) up = false;
      }
      if (cy < h - 1) {
        const dn = (cy + 1) * w + px, ok = !visited[dn] && match(dn * 4);
        if (ok && !down) { stack.push(px, cy + 1); down = true; } else if (!ok) down = false;
      }
    }
  }
  c.putImageData(img, 0, 0);
}

function applyCommand(cmd, c) {
  c.save();
  c.strokeStyle = cmd.color;
  c.fillStyle = cmd.color;
  c.lineWidth = cmd.size;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  switch (cmd.type) {
    case 'pen':
    case 'eraser': {
      const pts = cmd.points;
      if (!pts || pts.length === 0) break;
      if (pts.length > 1 && pfGetStroke) {
        const lvl = STROKE_LEVELS[cmd.smoothLevel != null ? cmd.smoothLevel : 1] || STROKE_LEVELS[1];
        fillPenOutline(c, pts, cmd.size, cmd.color, lvl.pfSmooth, lvl.pfStreamline);
        break;
      }
      if (pts.length === 1) {
        c.beginPath();
        c.arc(pts[0].x, pts[0].y, cmd.size/2, 0, Math.PI*2);
        c.fill();
      } else {
        c.beginPath();
        c.moveTo(pts[0].x, pts[0].y);
        if (pts.length === 2) c.lineTo(pts[1].x, pts[1].y);
        else {
          for (let i = 0; i < pts.length - 2; i++) {
            const mx = (pts[i].x + pts[i + 1].x) / 2, my = (pts[i].y + pts[i + 1].y) / 2;
            c.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
          }
          const a = pts.at(-2), b = pts.at(-1);
          c.quadraticCurveTo(a.x, a.y, b.x, b.y);
        }
        c.stroke();
      }
      break;
    }
    case 'line':
      c.beginPath(); c.moveTo(cmd.x1, cmd.y1); c.lineTo(cmd.x2, cmd.y2); c.stroke();
      break;
    case 'rect':
      c.strokeRect(cmd.x1, cmd.y1, cmd.x2-cmd.x1, cmd.y2-cmd.y1);
      break;
    case 'circle': {
      const cx = (cmd.x1+cmd.x2)/2, cy = (cmd.y1+cmd.y2)/2;
      const rx = Math.abs(cmd.x2-cmd.x1)/2, ry = Math.abs(cmd.y2-cmd.y1)/2;
      c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI*2); c.stroke();
      break;
    }
    case 'fill':
      floodFillCtx(c, cmd.x, cmd.y, cmd.color);
      break;
    case 'text': {
      const fontFamily = cmd.font || DEFAULT_FONT;
      const actualSize = cmd.size * 1.2;
      c.font = `normal ${actualSize}px "${fontFamily}", ${CANVAS_FONT_FALLBACK}`;
      c.textBaseline = 'top';
      c.lineJoin = 'round';
      c.strokeStyle = '#000000';
      c.lineWidth = 2; // constant outline: brush size changes font size only, not weight
      c.strokeText(cmd.text, cmd.x, cmd.y);
      c.fillStyle = cmd.color;
      c.fillText(cmd.text, cmd.x, cmd.y);
      break;
    }
  }
  c.restore();
}

function getTextBounds(cmd) {
  const c = document.createElement('canvas').getContext('2d');
  const fontFamily = cmd.font || DEFAULT_FONT;
  const actualSize = cmd.size * 1.2;
  c.font = `normal ${actualSize}px "${fontFamily}", ${CANVAS_FONT_FALLBACK}`;
  const m = c.measureText(cmd.text);
  return { x: cmd.x, y: cmd.y, w: m.width, h: actualSize * 1.2 };
}

function findTextAt(commands, pos) {
  for (let i = commands.length - 1; i >= 0; i--) {
    const cmd = commands[i];
    if (cmd.type !== 'text') continue;
    const b = getTextBounds(cmd);
    const pad = 6;
    if (pos.x >= b.x - pad && pos.x <= b.x + b.w + pad &&
        pos.y >= b.y - pad && pos.y <= b.y + b.h + pad) return i;
  }
  return -1;
}

// Free cached bitmaps of far-away frames when the canvas is big and there are many frames.
function trimCaches() {
  const px = CANVAS_W * CANVAS_H;
  if (rasterLRU.length * px <= RASTER_PIXEL_BUDGET) return;
  const keep = new Set([frames[currentFrame - 1], frames[currentFrame], frames[currentFrame + 1]]);
  for (let i = 0; i < rasterLRU.length && rasterLRU.length * px > RASTER_PIXEL_BUDGET;) {
    const f = rasterLRU[i];
    if (keep.has(f)) { i++; continue; }
    f._raster = null; rasterLRU.splice(i, 1);
  }
}

function renderCurrentFrame(skipSave) {
  trimCaches();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.drawImage(frames[currentFrame].getRaster(), 0, 0);
  drawPendingPreview();
  updateOnionSkin();
  updateFrameThumbnail(currentFrame);
  updateUndoRedoButtons();
  if (!skipSave) markDirty();
}

function updateOnionSkin() {
  onionCtx.setTransform(1, 0, 0, 1, 0, 0);
  onionCtx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  if (!onionBtn.classList.contains('active')) return;
  // The canvas uses CSS mix-blend-mode: multiply, so the white paper of neighbouring frames disappears by itself.
  if (currentFrame > 0) { onionCtx.globalAlpha = 0.28; onionCtx.drawImage(frames[currentFrame - 1].getRaster(), 0, 0); }
  if (currentFrame < frames.length - 1) { onionCtx.globalAlpha = 0.16; onionCtx.drawImage(frames[currentFrame + 1].getRaster(), 0, 0); }
  onionCtx.globalAlpha = 1;
}

function drawGrid() {
  gridCtx.setTransform(1, 0, 0, 1, 0, 0);
  gridCtx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  if (!gridBtn.classList.contains('active')) return;
  const offsetX = (CANVAS_W % GRID_STEP) / 2;
  const offsetY = (CANVAS_H % GRID_STEP) / 2;
  gridCtx.strokeStyle = 'rgba(88, 166, 255, 0.25)';
  gridCtx.lineWidth = 1;
  for (let x = offsetX; x <= CANVAS_W; x += GRID_STEP) {
    gridCtx.beginPath(); gridCtx.moveTo(x+0.5, 0); gridCtx.lineTo(x+0.5, CANVAS_H); gridCtx.stroke();
  }
  for (let y = offsetY; y <= CANVAS_H; y += GRID_STEP) {
    gridCtx.beginPath(); gridCtx.moveTo(0, y+0.5); gridCtx.lineTo(CANVAS_W, y+0.5); gridCtx.stroke();
  }
  gridCtx.strokeStyle = 'rgba(210, 153, 34, 0.5)';
  gridCtx.lineWidth = 1.5;
  gridCtx.beginPath(); gridCtx.moveTo(CANVAS_W/2+0.5, 0); gridCtx.lineTo(CANVAS_W/2+0.5, CANVAS_H); gridCtx.stroke();
  gridCtx.beginPath(); gridCtx.moveTo(0, CANVAS_H/2+0.5); gridCtx.lineTo(CANVAS_W, CANVAS_H/2+0.5); gridCtx.stroke();
}

function layoutCanvas() {
  const cs = getComputedStyle(canvasScroll);
  const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
  const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
  const availW = Math.max(60, canvasScroll.clientWidth - padX);
  const availH = Math.max(60, canvasScroll.clientHeight - padY);
  const aspect = CANVAS_W / CANVAS_H;
  let w = Math.min(availW, CANVAS_W);
  let h = w / aspect;
  if (h > availH) { h = availH; w = h * aspect; }
  fitW = Math.max(120, Math.floor(w));
  fitH = Math.max(75, Math.floor(h));
  applyZoom();
}

function updateFrameScrollIndicators() {
  const hasL = framesContainer.scrollLeft > 4;
  const hasR = framesContainer.scrollLeft + framesContainer.clientWidth < framesContainer.scrollWidth - 4;
  framesStripWrap.classList.toggle('has-overflow-left', hasL);
  framesStripWrap.classList.toggle('has-overflow-right', hasR);
}
framesContainer.addEventListener('scroll', updateFrameScrollIndicators);
window.addEventListener('resize', () => { updateFrameScrollIndicators(); layoutCanvas(); });
window.addEventListener('orientationchange', () => setTimeout(layoutCanvas, 200));
if (window.ResizeObserver) new ResizeObserver(() => layoutCanvas()).observe(canvasArea);
framesContainer.addEventListener('wheel', (e) => {
  if (Math.abs(e.deltaY) < 1) return;
  e.preventDefault();
  framesContainer.scrollLeft += e.deltaY + e.deltaX;
  updateFrameScrollIndicators();
}, { passive: false });

function scrollFrameIntoView(index) {
  const frameEl = framesContainer.children[index];
  if (!frameEl) return;
  const elLeft = frameEl.offsetLeft;
  const elRight = elLeft + frameEl.offsetWidth;
  const viewLeft = framesContainer.scrollLeft;
  const viewRight = viewLeft + framesContainer.clientWidth;
  const m = 20;
  if (elLeft - m < viewLeft) framesContainer.scrollTo({ left: elLeft - m, behavior: 'smooth' });
  else if (elRight + m > viewRight) framesContainer.scrollTo({ left: elRight + m - framesContainer.clientWidth, behavior: 'smooth' });
}

function getPos(e) {
  const rect = canvas.getBoundingClientRect();
  const w = rect.width || CANVAS_W;
  const h = rect.height || CANVAS_H;
  return {
    x: (e.clientX - rect.left) * (CANVAS_W / w),
    y: (e.clientY - rect.top) * (CANVAS_H / h)
  };
}
function averagePoint(buf) {
  let sx = 0, sy = 0;
  for (const p of buf) { sx += p.x; sy += p.y; }
  return { x: sx / buf.length, y: sy / buf.length };
}

function startTextInput(pos) {
  document.querySelectorAll('.text-toolbar').forEach(el => {
    if (typeof el._commit === 'function') {
      try { el._commit(); } catch (_) {}
    } else {
      el.remove();
    }
  });

  const rect = canvas.getBoundingClientRect();
  const scaleX = rect.width / CANVAS_W;
  const scaleY = rect.height / CANVAS_H;
  const fontSize = Math.max(12, Math.min(200, currentSize * 4));

  const wrapper = document.createElement('div');
  wrapper.className = 'text-toolbar';
  wrapper.style.left = (rect.left + pos.x * scaleX) + 'px';
  wrapper.style.top = (rect.top + pos.y * scaleY) + 'px';

  const fontList = [
    'Comic Sans MS',
    'Bangers',
    'Chewy',
    'Luckiest Guy',
    'Permanent Marker',
    'Fredoka One',
    'Bubblegum Sans',
    'Shantell Sans'
  ];
  let selectedFont = 'Comic Sans MS';

  const customSelect = document.createElement('div');
  customSelect.className = 'custom-select';

  const trigger = document.createElement('div');
  trigger.className = 'custom-select-trigger';
  trigger.innerHTML = `<span style="font-family:'${selectedFont}'">${selectedFont}</span> <span style="font-size:10px;">▼</span>`;
  trigger.style.fontFamily = `"${selectedFont}", ${CANVAS_FONT_FALLBACK}`;

  const options = document.createElement('div');
  options.className = 'custom-select-options';

  fontList.forEach(font => {
    const opt = document.createElement('div');
    opt.className = 'custom-option';
    opt.textContent = font;
    opt.style.fontFamily = `"${font}", ${CANVAS_FONT_FALLBACK}`;

    opt.onclick = (e) => {
      e.stopPropagation();
      selectedFont = font;
      trigger.innerHTML = `<span style="font-family:'${font}'">${font}</span> <span style="font-size:10px;">▼</span>`;
      trigger.style.fontFamily = `"${font}", ${CANVAS_FONT_FALLBACK}`;
      options.classList.remove('show');
      input.style.fontFamily = `"${font}", ${CANVAS_FONT_FALLBACK}`;
      input.focus();
    };
    options.appendChild(opt);
  });

  trigger.onclick = (e) => {
    e.stopPropagation();
    options.classList.toggle('show');
  };

  const closeDropdown = (e) => {
    if (!customSelect.contains(e.target)) {
      options.classList.remove('show');
    }
  };
  document.addEventListener('pointerdown', closeDropdown);

  customSelect.appendChild(trigger);
  customSelect.appendChild(options);

  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = 'Type text...';
  input.style.fontFamily = `"${selectedFont}", ${CANVAS_FONT_FALLBACK}`;
  input.style.fontSize = Math.max(16, Math.min(fontSize, 24)) + 'px';

  const btnRow = document.createElement('div');
  btnRow.style.cssText = 'display:flex; gap:6px; justify-content:flex-end; margin-top:4px;';

  const doneBtn = document.createElement('button');
  doneBtn.textContent = 'Done';
  doneBtn.className = 'success';
  doneBtn.style.cssText = 'padding:4px 12px; font-size:12px;';

/* patch: text cancel */
  const cancelBtn = document.createElement('button');
  cancelBtn.textContent = 'Cancel';
  cancelBtn.style.cssText = 'padding:4px 12px; font-size:12px;';
  cancelBtn.onclick = () => {
    committed = true;
    document.removeEventListener('pointerdown', closeDropdown);
    wrapper.remove();
    wrapper._commit = null;
    pendingText = null;
    renderCurrentFrame(true);
  };
  btnRow.appendChild(cancelBtn);
  btnRow.appendChild(doneBtn);

/* patch: text grip */
  // Drag handle: moves the text being typed. Pointer capture keeps the moves on this element.
  const grip = document.createElement('div');
  grip.innerHTML = '<i class="fa-solid fa-arrows-up-down-left-right" aria-hidden="true"></i> Drag';
  grip.style.cssText = 'cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;font-size:11px;color:var(--text-secondary);padding:2px 4px;';
  const gridPos = (cx, cy) => {
    const r = canvas.getBoundingClientRect();
    return { x: (cx - r.left) * CANVAS_W / r.width, y: (cy - r.top) * CANVAS_H / r.height };
  };
  let gripOff = null;
  grip.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    grip.setPointerCapture(ev.pointerId);
    const p0 = gridPos(ev.clientX, ev.clientY);
    gripOff = { x: p0.x - pos.x, y: p0.y - pos.y };
    grip.style.cursor = 'grabbing';
  });
  grip.addEventListener('pointermove', (ev) => {
    if (!gripOff) return;
    const p = gridPos(ev.clientX, ev.clientY);
    pos.x = p.x - gripOff.x;
    pos.y = p.y - gripOff.y;
    placePending();
    renderCurrentFrame(true);
  });
  const gripEnd = () => { gripOff = null; grip.style.cursor = 'grab'; };
  grip.addEventListener('pointerup', gripEnd);
  grip.addEventListener('pointercancel', gripEnd);
  wrapper.appendChild(grip);
  wrapper.appendChild(customSelect);
  wrapper.appendChild(input);
  wrapper.appendChild(btnRow);
  document.body.appendChild(wrapper);
  // keep the text popup on screen (also after the on-screen keyboard opens)
  const clampToolbar = () => {
    const r = wrapper.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    wrapper.style.left = Math.max(8, Math.min(r.left, vw - r.width - 8)) + 'px';
    wrapper.style.top = Math.max(8, Math.min(r.top, vh - r.height - 8)) + 'px';
  };
  clampToolbar();
  setTimeout(() => input.focus(), 50);
  setTimeout(() => { if (wrapper.isConnected) placePending(); }, 400);

  let committed = false;
  const commit = () => {
    if (committed) return;
    committed = true;
    document.removeEventListener('pointerdown', closeDropdown);
    const val = input.value.trim();
    wrapper.remove();
    wrapper._commit = null;
    pendingText = null;
    if (!val) { renderCurrentFrame(true); return; }
    pushUndo();
    frames[currentFrame].addCommand({
      type: 'text',
      x: pos.x,
      y: pos.y,
      text: val,
      color: currentColor,
      size: fontSize,
      font: selectedFont
    });
    renderCurrentFrame();
    flashStatus(__t('status.textAdded'));
  };

  pendingText = { wrapper, pt: pos, text: () => input.value.trim(), font: () => selectedFont, size: fontSize };
  input.addEventListener('input', () => renderCurrentFrame(true));
  placePending();
  renderCurrentFrame(true);
  wrapper._commit = commit;

  doneBtn.onclick = commit;
  input.addEventListener('keydown', ev => {
    ev.stopPropagation();
    if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
    if (ev.key === 'Escape') { ev.preventDefault(); committed = true; wrapper.remove(); wrapper._commit = null; pendingText = null; renderCurrentFrame(true); document.removeEventListener('pointerdown', closeDropdown); }
  });
}

/* patch: pending text move */
// The text being typed: { wrapper, pt (the same object as the click position), text(), font(), size }.
// Dragging it on the canvas moves pt, so Done saves it at the new place.
let pendingText = null;
function placePending() {
  if (!pendingText) return;
  const rect = canvas.getBoundingClientRect();
  const sx = rect.width / CANVAS_W, sy = rect.height / CANVAS_H;
  const w = pendingText.wrapper;
  const textH = getTextBounds({ text: 'Ag', size: pendingText.size, font: pendingText.font() }).h * sy;
  const x = rect.left + pendingText.pt.x * sx;
  const yTop = rect.top + pendingText.pt.y * sy;
  const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  // popup sits above the text so the live preview stays visible; below it if there is no room
  let top = yTop - w.offsetHeight - 10;
  if (top < 8) top = yTop + textH + 10;
  top = Math.max(8, Math.min(top, vh - w.offsetHeight - 8));
  const left = Math.max(8, Math.min(x, window.innerWidth - w.offsetWidth - 8));
  w.style.left = left + 'px';
  w.style.top = top + 'px';
}
function drawPendingPreview() {
  if (!pendingText) return;
  const t = pendingText.text();
  if (!t) return;
  applyCommand({ type: 'text', x: pendingText.pt.x, y: pendingText.pt.y, text: t,
    color: currentColor, size: pendingText.size, font: pendingText.font() }, ctx);
}
function pendingHit(pos) {
  if (!pendingText) return false;
  const b = getTextBounds({ text: pendingText.text() || 'Aa', size: pendingText.size,
    font: pendingText.font(), x: pendingText.pt.x, y: pendingText.pt.y });
  const pad = 6;
  return pos.x >= b.x - pad && pos.x <= b.x + b.w + pad && pos.y >= b.y - pad && pos.y <= b.y + b.h + pad;
}

function startDraw(e) {
  if (isPlaying) return;
  if (e.button !== undefined && e.button !== 0) return;
  if (e.target !== canvas) return;
  const pos = getPos(e);

  if (currentTool === 'text') {
    if (pendingText && pendingHit(pos)) {
      pendingText.drag = { ox: pos.x - pendingText.pt.x, oy: pos.y - pendingText.pt.y };
      isDrawing = true;
      canvas.style.cursor = 'grabbing';
      return;
    }
    const idx = findTextAt(frames[currentFrame].commands, pos);
    if (idx !== -1) {
      const originalCmd = frames[currentFrame].commands[idx];
      const cmdCopy = { ...originalCmd };
      frames[currentFrame].commands[idx] = cmdCopy;
      const preDrag = frames[currentFrame].commands.slice();
      preDrag[idx] = originalCmd;
      draggingText = {
        idx, cmd: cmdCopy,
        offsetX: pos.x - originalCmd.x,
        offsetY: pos.y - originalCmd.y,
        preDragCommands: preDrag,
        moved: false
      };
      cancelTextDrag = false;
      isDrawing = true;
      canvas.style.cursor = 'grabbing';
      return;
    }
    startTextInput(pos);
    return;
  }

  isDrawing = true;

  if (currentTool === 'fill') {
    pushUndo();
    frames[currentFrame].addCommand({ type: 'fill', x: pos.x, y: pos.y, color: fillColor });
    isDrawing = false;
    renderCurrentFrame();
    flashStatus(__t('status.filled'));
    return;
  }

  if (currentTool === 'eyedropper') {
    // Đọc pixel từ canvas đã composite (không phải raster gốc)
    try {
      const srcCanvas = (typeof renderCurrentFrame === 'function')
        ? canvas   // canvas chính đang hiển thị frame đã render
        : frames[currentFrame].getRaster();
      const ctx2 = srcCanvas.getContext('2d', { willReadFrequently: true });
      const px = Math.floor(pos.x), py = Math.floor(pos.y);
      const d = ctx2.getImageData(px, py, 1, 1).data;
      if (d[3] === 0) {
        // pixel trong suốt -> thử raster gốc nếu có
        const raster = frames[currentFrame].getRaster();
        const rctx = raster.getContext('2d', { willReadFrequently: true });
        const rd = rctx.getImageData(px, py, 1, 1).data;
        if (rd[3] === 0) {
          flashStatus(__t('status.transparent'));
          isDrawing = false;
          return;
        }
        d[0] = rd[0]; d[1] = rd[1]; d[2] = rd[2];
      }
      const hex = '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join('');
      currentColor = hex;
      if (typeof colorPicker !== 'undefined' && colorPicker) colorPicker.value = hex;
      if (typeof syncSwatches === 'function') syncSwatches();
      if (typeof scheduleAddRecentColor === 'function') scheduleAddRecentColor(hex);
      flashStatus(__tf('status.picked', [hex]));
    } catch (e) {
      console.error('eyedropper failed', e);
      flashStatus(__t('status.pickFail'));
    }
    isDrawing = false;
    return;
  }

  if (currentTool === 'pen' || currentTool === 'eraser') {
    const color = currentTool === 'eraser' ? '#ffffff' : currentColor;
    liveStroke = { type: currentTool, color, size: currentSize, points: [pos], tail: pos, straight: !!e.shiftKey, smoothLevel: smoothLevel };
    smoothBuffer = [pos];
    lastRawPos = null;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, currentSize/2, 0, Math.PI*2);
    ctx.fill();
  } else {
    shapePreview = { type: currentTool, color: currentColor, size: currentSize, x1: pos.x, y1: pos.y, x2: pos.x, y2: pos.y };
  }
}

function draw(e) {
  if (!isDrawing || isPlaying) return;
  const pos = getPos(e);
  if (pendingText && pendingText.drag) {
    pendingText.pt.x = pos.x - pendingText.drag.ox;
    pendingText.pt.y = pos.y - pendingText.drag.oy;
    placePending();
    renderCurrentFrame(true);
    return;
  }

  if (draggingText) {
    const newX = pos.x - draggingText.offsetX;
    const newY = pos.y - draggingText.offsetY;
    if (Math.abs(newX - draggingText.cmd.x) > 0.5 || Math.abs(newY - draggingText.cmd.y) > 0.5) {
      draggingText.cmd.x = newX;
      draggingText.cmd.y = newY;
      draggingText.moved = true;
      if (!draggingText.base) {
        // everything except the dragged text, painted once
        const b = document.createElement('canvas');
        b.width = CANVAS_W; b.height = CANVAS_H;
        const bc = b.getContext('2d', { willReadFrequently: true });
        bc.fillStyle = '#ffffff'; bc.fillRect(0, 0, CANVAS_W, CANVAS_H);
        frames[currentFrame].commands.forEach((c, i) => { if (i !== draggingText.idx) applyCommand(c, bc); });
        draggingText.base = b;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
      ctx.drawImage(draggingText.base, 0, 0);
      applyCommand(draggingText.cmd, ctx);
    }
    return;
  }

  if (liveStroke) {
    const evs = (e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];
    for (const ev of evs) strokeAddRaw(getPos(ev));
  } else if (shapePreview) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.drawImage(frames[currentFrame].getRaster(), 0, 0);
    shapePreview.x2 = pos.x;
    shapePreview.y2 = pos.y;
    applyCommand(shapePreview, ctx);
  }
}

function endDraw() {
  if (!isDrawing) return;
  isDrawing = false;
  canvas.style.cursor = 'crosshair';
  if (pendingText && pendingText.drag) { pendingText.drag = null; return; }

  if (draggingText) {
    if (cancelTextDrag) {
      frames[currentFrame].commands[draggingText.idx] = draggingText.preDragCommands[draggingText.idx];
      cancelTextDrag = false;
      draggingText = null;
      frames[currentFrame].invalidate();
      renderCurrentFrame();
      flashStatus(__t('status.dragCancelled'));
      return;
    }
    if (draggingText.moved) {
      if (!undoStack[currentFrame]) undoStack[currentFrame] = [];
      if (!redoStack[currentFrame]) redoStack[currentFrame] = [];
      undoStack[currentFrame].push(draggingText.preDragCommands);
      if (undoStack[currentFrame].length > MAX_UNDO) undoStack[currentFrame].shift();
      redoStack[currentFrame] = [];
      updateUndoRedoButtons();
      flashStatus(__t('status.textMoved'));
    }
    draggingText = null;
    frames[currentFrame].invalidate();
    renderCurrentFrame();
    return;
  }

  if (liveStroke) {
    if (lastRawPos) {
      liveStroke.points.push(lastRawPos);
      lastRawPos = null;
    }
    pushUndo();
    if (liveStroke.straight && liveStroke.points.length > 1) liveStroke.points = [liveStroke.points[0], liveStroke.points.at(-1)];
    liveStroke.points = simplifyPts(liveStroke.points, 1.2);
    
    // Tinh outline 1 lan duy nhat va luu vao command
    if (liveStroke.points.length > 1 && pfGetStroke) {
      const lvl = STROKE_LEVELS[liveStroke.smoothLevel != null ? liveStroke.smoothLevel : 1] || STROKE_LEVELS[1];
      liveStroke._unused_outline = pfGetStroke(liveStroke.points.map(p => [p.x, p.y, 0.5]), { 
        size: liveStroke.size, thinning: 0.5, smoothing: lvl.pfSmooth, streamline: lvl.pfStreamline 
      });
    }

    frames[currentFrame].addCommand(liveStroke);
    liveStroke = null; smoothBuffer = [];
    renderCurrentFrame();
  } else if (shapePreview) {
    pushUndo();
    frames[currentFrame].addCommand(shapePreview);
    shapePreview = null;
    renderCurrentFrame();
  }
}

function pushUndo() {
  if (!undoStack[currentFrame]) undoStack[currentFrame] = [];
  if (!redoStack[currentFrame]) redoStack[currentFrame] = [];
  undoStack[currentFrame].push(frames[currentFrame].commands.slice());
  if (undoStack[currentFrame].length > MAX_UNDO) undoStack[currentFrame].shift();
  redoStack[currentFrame] = [];
  updateUndoRedoButtons();
}
function undo() {
  if (!undoStack[currentFrame] || undoStack[currentFrame].length === 0) return;
  if (!redoStack[currentFrame]) redoStack[currentFrame] = [];
  const before = frames[currentFrame].commands;
  const beforeLen = before.length;
  redoStack[currentFrame].push(before.slice());
  frames[currentFrame].commands = undoStack[currentFrame].pop();
  frames[currentFrame].invalidate();
  renderCurrentFrame();
  const diff = beforeLen - frames[currentFrame].commands.length;
  if (diff === 1) flashStatus('Undid ' + cmdTypeLabel(before[beforeLen-1].type));
  else if (diff > 1) flashStatus('Undid ' + diff + ' actions');
  else if (diff < 0) flashStatus('Undid clear');
  else flashStatus(__t('status.undo'));
}
function redo() {
  if (!redoStack[currentFrame] || redoStack[currentFrame].length === 0) return;
  if (!undoStack[currentFrame]) undoStack[currentFrame] = [];
  const before = frames[currentFrame].commands;
  const beforeLen = before.length;
  undoStack[currentFrame].push(before.slice());
  const next = redoStack[currentFrame].pop();
  frames[currentFrame].commands = next;
  frames[currentFrame].invalidate();
  renderCurrentFrame();
  const diff = next.length - beforeLen;
  if (diff === 1) flashStatus('Redid ' + cmdTypeLabel(next.at(-1).type));
  else if (diff > 1) flashStatus('Redid ' + diff + ' actions');
  else flashStatus(__t('status.redo'));
}
function updateUndoRedoButtons() {
  document.getElementById('undoBtn').disabled = !undoStack[currentFrame] || undoStack[currentFrame].length === 0;
  document.getElementById('redoBtn').disabled = !redoStack[currentFrame] || redoStack[currentFrame].length === 0;
}

function addFrame() {
  const at = currentFrame + 1;
  frames.splice(at, 0, new Frame());
  undoStack.splice(at, 0, []);
  redoStack.splice(at, 0, []);
  currentFrame = at;
  insertFrameElement(at);
  updateActiveFrameClass();
  renderCurrentFrame(); updateStatus();
  scrollFrameIntoView(currentFrame);
}
function doDeleteFrame(index) {
  const frame = frames[index];
  const hadContent = frame && frame.commands && frame.commands.length > 0;
  if (hadContent) {
    trash.push({ frame: cloneFrame(frame), index: index });
  }
  dropRaster(frames.splice(index, 1)[0]);
  undoStack.splice(index, 1);
  redoStack.splice(index, 1);
  if (currentFrame > index) currentFrame--;
  else if (currentFrame >= frames.length) currentFrame = frames.length - 1;
  const el = framesContainer.children[index];
  if (el) {
    if (thumbObserver) thumbObserver.unobserve(el);
    el.remove();
  }
  for (let i = index; i < framesContainer.children.length; i++) {
    const child = framesContainer.children[i];
    child.dataset.index = i;
    const num = child.querySelector('.num');
    if (num) num.textContent = i + 1;
  }
  updateActiveFrameClass();
  renderCurrentFrame(); updateStatus();
  updateTrashButton(); scrollFrameIntoView(currentFrame);
  flashStatus(hadContent ? 'Moved to trash (session only) ♻' : 'Empty frame removed 🧧');
}
function deleteFrame(index) {
  if (frames.length === 1) { toast(__t('frame.needOne'), 3000); return; }
  const hasContent = frames[index].commands.length > 0;
  if (hasContent) {
    showConfirm(__tf('confirm.deleteFrame', [index + 1]),
      "It has art on it! (You can undo with Alt+Z.)",
      () => doDeleteFrame(index), __t('confirm.deleteIt'));
  } else {
    doDeleteFrame(index);
  }
}
function restoreFrame() {
  if (trash.length === 0) { toast(__t('trash.empty'), 2800); return; }
  const entry = trash.pop();
  const insertIdx = Math.min(entry.index, frames.length);
  frames.splice(insertIdx, 0, entry.frame);
  undoStack.splice(insertIdx, 0, []);
  redoStack.splice(insertIdx, 0, []);
  rebuildThumbnails(); selectFrame(insertIdx);
  updateStatus(); updateTrashButton();
  toast(__t('frame.restored'), 2000);
}
function copyFrame() {
  clipboardFrame = cloneFrame(frames[currentFrame]);
  saveClipboardPersist();
  toast(__t('frame.copied'), 2800);
}
function pasteFrame() {
  if (!clipboardFrame) { toast(__t('clipboard.empty'), 2800); return; }
  const at = currentFrame + 1;
  frames.splice(at, 0, cloneFrame(clipboardFrame));
  undoStack.splice(at, 0, []);
  redoStack.splice(at, 0, []);
  currentFrame = at;
  insertFrameElement(at);
  updateActiveFrameClass();
  renderCurrentFrame(); updateStatus();
  scrollFrameIntoView(currentFrame);
  toast(__t('frame.pasted'), 2000);
}
function updateTrashButton() {
  const btn = document.getElementById('restoreFrameBtn');
  btn.disabled = trash.length === 0;
  btn.innerHTML = ico('trash-can-arrow-up') + (trash.length > 0 ? ' <span class="cnt">' + trash.length + '</span>' : '');
}
function selectFrame(index) {
  if (index < 0 || index >= frames.length) return;
  document.querySelectorAll('.text-toolbar').forEach(el => {
    if (typeof el._commit === 'function') { try { el._commit(); } catch (_) {} }
  });
  currentFrame = index;
  if (projects[activeProjectId]) projects[activeProjectId].currentFrame = index;
  updateActiveFrameClass();
  renderCurrentFrame(true); updateStatus(); scrollFrameIntoView(index);
}
function cycleHold(index, delta) {
  const f = frames[index];
  // tap cycles up and wraps to 1 after the max (touch screens have no right-click to go down)
  let n = f.holdDuration + delta;
  if (n > MAX_HOLD) n = 1;
  f.holdDuration = Math.max(1, n);
  updateHoldBadge(index); updateStatus(); markDirty();
}
function updateHoldBadge(index) {
  const frameEl = document.querySelectorAll('.frame')[index];
  if (!frameEl) return;
  const badge = frameEl.querySelector('.hold');
  if (!badge) return;
  const n = frames[index].holdDuration;
  badge.textContent = '×' + n;
  badge.classList.toggle('long', n > 1);
}
// Draw a thumbnail that keeps the canvas aspect ratio (letterboxed).
const THUMB_PX = THUMB_SIZE * 2;
function renderThumbInto(thumbCanvas, f) {
  if (!thumbCanvas) return;
  if (!f._thumb) {
    const r = f.getRaster();
    const s = Math.min(THUMB_PX / r.width, THUMB_PX / r.height);
    const w = r.width * s, h = r.height * s;
    const tc = document.createElement('canvas');
    tc.width = tc.height = THUMB_PX;
    const c = tc.getContext('2d');
    c.fillStyle = '#e6e6e6'; c.fillRect(0, 0, THUMB_PX, THUMB_PX);
    c.drawImage(r, (THUMB_PX - w) / 2, (THUMB_PX - h) / 2, w, h);
    f._thumb = tc;
  }
  const g = thumbCanvas.getContext('2d');
  g.clearRect(0, 0, THUMB_PX, THUMB_PX);
  g.drawImage(f._thumb, 0, 0);
}
// Thumbnails are only painted when they scroll into view, so 500 frames don't mean 500 replays.
let thumbObserver = null;
function getThumbObserver() {
  if (!thumbObserver && 'IntersectionObserver' in window) {
    thumbObserver = new IntersectionObserver(entries => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        const el = en.target;
        thumbObserver.unobserve(el);
        const f = frames[+el.dataset.index];
        if (f && el.isConnected) renderThumbInto(el.querySelector('canvas'), f);
      }
    }, { root: framesContainer, rootMargin: '0px 300px' });
  }
  return thumbObserver;
}
function updateFrameThumbnail(index) {
  const frameEl = framesContainer.children[index];
  if (!frameEl || !frames[index]) return;
  renderThumbInto(frameEl.querySelector('canvas'), frames[index]);
}
function makeFrameEl(i, frame) {
  const div = document.createElement('div');
  div.className = 'frame' + (i === currentFrame ? ' active' : '');
  div.dataset.index = i;
  const thumb = document.createElement('canvas');
  thumb.width = THUMB_PX; thumb.height = THUMB_PX;
  div.appendChild(thumb);
  const num = document.createElement('div');
  num.className = 'num';
  num.textContent = i + 1;
  div.appendChild(num);
  const hold = document.createElement('div');
  hold.className = 'hold';
  hold.textContent = '\u00d7' + frame.holdDuration;
  if (frame.holdDuration > 1) hold.classList.add('long');
  hold.onclick = e => { e.stopPropagation(); cycleHold(+div.dataset.index, 1); };
  hold.oncontextmenu = e => { e.preventDefault(); e.stopPropagation(); cycleHold(+div.dataset.index, -1); };
  div.appendChild(hold);
  const del = document.createElement('button');
  del.className = 'del';
  del.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';
  del.onclick = e => { e.stopPropagation(); deleteFrame(+div.dataset.index); };
  div.appendChild(del);
  div.onclick = () => { if (!isPlaying) selectFrame(+div.dataset.index); };
  return div;
}

function insertFrameElement(at) {
  const frame = frames[at];
  const el = makeFrameEl(at, frame);
  if (at >= framesContainer.children.length) framesContainer.appendChild(el);
  else framesContainer.insertBefore(el, framesContainer.children[at]);
  for (let i = at + 1; i < framesContainer.children.length; i++) {
    const child = framesContainer.children[i];
    child.dataset.index = i;
    const num = child.querySelector('.num');
    if (num) num.textContent = i + 1;
  }
  const io = getThumbObserver();
  if (io) io.observe(el);
  renderThumbInto(el.querySelector('canvas'), frame);
}

function updateActiveFrameClass() {
  const children = framesContainer.children;
  for (let i = 0; i < children.length; i++) {
    children[i].classList.toggle('active', i === currentFrame);
  }
}

function rebuildThumbnails() {
  if (thumbObserver) thumbObserver.disconnect();
  framesContainer.innerHTML = '';
  const frag = document.createDocumentFragment();
  frames.forEach((frame, i) => frag.appendChild(makeFrameEl(i, frame)));
  framesContainer.appendChild(frag);
  const io = getThumbObserver();
  if (io) Array.from(framesContainer.children).forEach(el => io.observe(el));
  else frames.forEach((f, i) => renderThumbInto(framesContainer.children[i].querySelector('canvas'), f));
  requestAnimationFrame(() => { updateFrameScrollIndicators(); scrollFrameIntoView(currentFrame); });
}

async function play() {
  if (isPlaying || preparingPlay) return;
  const totalTicks = frames.reduce((s, f) => s + f.holdDuration, 0);
  if (totalTicks < 2) { toast(__t('play.needFrames'), 3500); return; }
  preparingPlay = true;
  try {
    const scale = Math.min(1, 1280 / Math.max(CANVAS_W, CANVAS_H));
    const pw = Math.max(1, Math.round(CANVAS_W * scale)), ph = Math.max(1, Math.round(CANVAS_H * scale));
    const rendered = [];
    for (let i = 0; i < frames.length; i++) {
      const src = frames[i].getRaster();
      if (scale === 1) rendered.push(src);
      else {
        const c = document.createElement('canvas');
        c.width = pw; c.height = ph;
        c.getContext('2d').drawImage(src, 0, 0, pw, ph);
        rendered.push(c);
      }
      trimCaches();
      if (frames.length > 12 && i % 6 === 5) {
        toast(__tf('play.preparing', [i + 1, frames.length]), 1200);
        await new Promise(r => setTimeout(r, 0));
      }
    }
    playSchedule = [];
    frames.forEach((f, i) => { for (let k = 0; k < f.holdDuration; k++) playSchedule.push(i); });
    playRenderedFrames = rendered;
    playFps = getFps();
    playbackCanvas.width = pw; playbackCanvas.height = ph;
    playLastShown = -1;
    playbackOverlay.classList.add('show');
    isPlaying = true;
    playStartTime = performance.now();
    document.getElementById('playBtn').classList.add('active');
    playRafId = requestAnimationFrame(playTick);
  } finally {
    preparingPlay = false;
  }
}
function playTick(timestamp) {
  if (!isPlaying) return;
  const frameTime = 1000 / playFps;
  const tick = Math.floor(((timestamp - playStartTime) % (playSchedule.length * frameTime)) / frameTime);
  const shown = playSchedule[Math.min(Math.max(tick, 0), playSchedule.length - 1)];
  if (shown !== playLastShown) {
    playLastShown = shown;
    playbackCtx.setTransform(1, 0, 0, 1, 0, 0);
    playbackCtx.fillStyle = '#ffffff';
    playbackCtx.fillRect(0, 0, playbackCanvas.width, playbackCanvas.height);
    playbackCtx.drawImage(playRenderedFrames[shown], 0, 0, playbackCanvas.width, playbackCanvas.height);
  }
  playRafId = requestAnimationFrame(playTick);
}
function stop() {
  isPlaying = false;
  if (playRafId) { cancelAnimationFrame(playRafId); playRafId = null; }
  playbackOverlay.classList.remove('show');
  document.getElementById('playBtn').classList.remove('active');
  playRenderedFrames = null;
  playSchedule = null;
  renderCurrentFrame(true);
}

function setExportBusy(busy) {
  exportInProgress = busy;
  ['exportGifBtn', 'exportMp4Btn', 'exportPngBtn', 'exportZipBtn'].forEach(id => { document.getElementById(id).disabled = busy; });
}
function openModal(titleText, textText) {
  revokeAllUrls();
  document.getElementById('modalTitle').textContent = titleText;
  document.getElementById('modalText').textContent = textText;
  document.getElementById('modalPreview').innerHTML = '';
  document.getElementById('modalFallbackHint').style.display = 'none';
  document.getElementById('modalButtons').style.display = 'none';
  document.getElementById('modalButtons').innerHTML = '';
  document.getElementById('progressBar').style.display = 'block';
  document.getElementById('progressFill').style.width = '0%';
  document.getElementById('modal').classList.add('show');
}
function closeModal() {
  document.getElementById('modal').classList.remove('show');
  revokeAllUrls();
  restoreFocus();
}

async function loadModule(paths, validate) {
  let lastErr;
  for (const u of paths) {
    try { const m = await import(u); if (validate(m)) return m; }
    catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Failed to load module');
}

const loadJsonUrl = () => loadModule([
  'https://cdn.jsdelivr.net/npm/json-url@3.0.2/+esm',
  'https://esm.sh/json-url@3.0.2',
  'https://unpkg.com/json-url@3.0.2/dist/json-url.esm.js'
], m => typeof (m.default || m) === 'function');

const loadGifenc = () => loadModule([
  'https://cdn.jsdelivr.net/npm/gifenc@1.0.3/+esm',
  'https://unpkg.com/gifenc@1.0.3/+esm',
  'https://esm.sh/gifenc@1.0.3'
], m => m.GIFEncoder && m.quantize && m.applyPalette);
const loadFflate = () => loadModule([
  'https://cdn.jsdelivr.net/npm/fflate@0.8.2/+esm',
  'https://esm.sh/fflate@0.8.2'
], m => m.zipSync && m.gzipSync && m.gunzipSync);
const loadUqr = () => loadModule([
  'https://cdn.jsdelivr.net/npm/uqr@0.1.3/+esm',
  'https://esm.sh/uqr@0.1.3'
], m => typeof m.encode === 'function');
const loadMediabunny = () => loadModule([
  'https://cdn.jsdelivr.net/npm/mediabunny@1.66.6/+esm',
  'https://unpkg.com/mediabunny@1.66.6/+esm',
  'https://esm.sh/mediabunny@1.66.6'
], m => m.Output && m.CanvasSource && m.BufferTarget);

async function exportPNG(quick) {
  if (exportInProgress) return;
  setExportBusy(true);
  if (!quick) openModal('PNG ready', 'Preparing your image…');
  try {
    frames[currentFrame].getRaster().toBlob(async blob => {
      if (!blob) {
        if (!quick) {
          document.getElementById('modalText').textContent = "Couldn't create the PNG";
          document.getElementById('progressBar').style.display = 'none';
        }
        setExportBusy(false);
        return;
      }
      const filename = projectSlug() + '_frame_' + (currentFrame + 1) + '.png';
      if (quick) {
        const result = await saveBlob(blob, filename);
        setExportBusy(false);
        if (result === 'failed') {
          openModal('PNG ready', "Quick download didn't take — use the button below");
          showExportResult(blob, filename, 'png', 'image');
        } else if (result === 'download' || result === 'download-dataurl' || result === 'opened') {
          flashStatus(__t('status.pngDownloaded'));
        }
      } else {
        showExportResult(blob, filename, 'png', 'image');
        setExportBusy(false);
      }
    }, 'image/png');
  } catch (e) {
    if (!quick) {
      document.getElementById('modalText').textContent = 'PNG export failed: ' + e.message;
      document.getElementById('progressBar').style.display = 'none';
    }
    setExportBusy(false);
  }
}

async function exportGIF(quick) {
  if (exportInProgress) return;
  setExportBusy(true);
  openModal('Creating GIF', quick ? 'Quick export…' : 'Loading GIF library…');
  const modalText = document.getElementById('modalText');
  const progressFill = document.getElementById('progressFill');
  try {
    const gifenc = await loadGifenc();
    const GIFEncoder = gifenc.GIFEncoder;
    const quantize = gifenc.quantize;
    const applyPalette = gifenc.applyPalette;
    const fps = getFps();
    const gif = GIFEncoder();
    for (let i = 0; i < frames.length; i++) {
      const frame = frames[i];
      const delay = Math.round((1000 / fps) * frame.holdDuration);
      const img = frame.getRaster().getContext('2d').getImageData(0, 0, CANVAS_W, CANVAS_H);
      const palette = quantize(img.data, 256);
      const index = applyPalette(img.data, palette);
      gif.writeFrame(index, CANVAS_W, CANVAS_H, { palette: palette, delay: delay });
      const pct = Math.round(((i+1) / frames.length) * 100);
      progressFill.style.width = pct + '%';
      modalText.textContent = 'Encoding frame ' + (i+1) + ' / ' + frames.length + '… ' + pct + '%';
      trimCaches();
      await new Promise(r => setTimeout(r, 0));
    }
    gif.finish();
    const blob = new Blob([gif.bytes()], { type: 'image/gif' });
    const filename = projectSlug() + '_' + Date.now() + '.gif';
    if (quick) {
      const result = await saveBlob(blob, filename);
      if (result === 'failed') {
        showExportResult(blob, filename, 'gif', 'image');
        modalText.textContent = "Quick save didn't take — use the button below";
      } else {
        closeModal();
        if (result === 'download' || result === 'download-dataurl' || result === 'opened') flashStatus(__t('status.gifDownloaded'));
      }
    } else {
      showExportResult(blob, filename, 'gif', 'image');
    }
  } catch (err) {
    modalText.textContent = 'GIF export failed: ' + err.message;
    document.getElementById('progressBar').style.display = 'none';
  } finally {
    setExportBusy(false);
  }
}

async function exportMP4(quick) {
  if (exportInProgress) return;
  setExportBusy(true);
  openModal('Creating video', quick ? 'Quick export…' : 'Loading video encoder…');
  const modalText = document.getElementById('modalText');
  const progressFill = document.getElementById('progressFill');
  if (!window.VideoEncoder) {
    modalText.textContent = 'WebCodecs not available — try a recent Chrome/Edge/Safari.';
    document.getElementById('progressBar').style.display = 'none';
    setExportBusy(false);
    return;
  }
  let mb;
  try { mb = await loadMediabunny(); }
  catch (err) {
    modalText.textContent = "Couldn't load encoder: " + err.message;
    document.getElementById('progressBar').style.display = 'none';
    setExportBusy(false);
    return;
  }
  const Output = mb.Output, Mp4OutputFormat = mb.Mp4OutputFormat, WebMOutputFormat = mb.WebMOutputFormat;
  const BufferTarget = mb.BufferTarget, CanvasSource = mb.CanvasSource, QUALITY_HIGH = mb.QUALITY_HIGH;
  const fps = getFps();
  const recCanvas = makeTempCanvas();
  // H.264 needs even dimensions
  recCanvas.width = CANVAS_W + (CANVAS_W % 2);
  recCanvas.height = CANVAS_H + (CANVAS_H % 2);
  const rctx = recCanvas.getContext('2d');
  async function tryEncode(OutputFormat, codec, ext, mimeType) {
    const output = new Output({ format: new OutputFormat(), target: new BufferTarget() });
    const vs = new CanvasSource(recCanvas, { codec: codec, bitrate: QUALITY_HIGH });
    output.addVideoTrack(vs);
    await output.start();
    let t = 0;
    for (let i = 0; i < frames.length; i++) {
      const frame = frames[i];
      const dur = frame.holdDuration / fps;
      rctx.setTransform(1, 0, 0, 1, 0, 0);
      rctx.fillStyle = '#ffffff';
      rctx.fillRect(0, 0, recCanvas.width, recCanvas.height);
      rctx.drawImage(frame.getRaster(), 0, 0);
      await vs.add(t, dur);
      t += dur;
      trimCaches();
      const pct = Math.round(((i+1) / frames.length) * 100);
      progressFill.style.width = pct + '%';
      modalText.textContent = ext.toUpperCase() + ' frame ' + (i+1) + ' / ' + frames.length + '… ' + pct + '%';
    }
    await output.finalize();
    if (!output.target.buffer) throw new Error('No output buffer', { cause: err });
    return new Blob([output.target.buffer], { type: mimeType });
  }
  try {
    let blob, ext;
    try {
      blob = await tryEncode(Mp4OutputFormat, 'avc', 'mp4', 'video/mp4');
      ext = 'mp4';
    } catch (mp4Err) {
      modalText.textContent = 'MP4 codec not available, trying WebM…';
      blob = await tryEncode(WebMOutputFormat, 'vp9', 'webm', 'video/webm');
      ext = 'webm';
    }
    const filename = projectSlug() + '_' + Date.now() + '.' + ext;
    if (quick) {
      const result = await saveBlob(blob, filename);
      if (result === 'failed') {
        showExportResult(blob, filename, ext, 'video');
        modalText.textContent = "Quick save didn't take — use the button below";
      } else {
        closeModal();
        if (result === 'download' || result === 'download-dataurl' || result === 'opened') flashStatus(ext.toUpperCase() + ' downloaded');
      }
    } else {
      showExportResult(blob, filename, ext, 'video');
    }
  } catch (err) {
    modalText.textContent = 'Video export failed: ' + err.message;
    document.getElementById('progressBar').style.display = 'none';
  } finally {
    setExportBusy(false);
  }
}

async function exportZIP(quick) {
  if (exportInProgress) return;
  setExportBusy(true);
  openModal('Creating ZIP', 'Loading ZIP library…');
  const modalText = document.getElementById('modalText');
  const progressFill = document.getElementById('progressFill');
  try {
    const { zipSync } = await loadFflate();
    const files = {};
    const total = frames.reduce((s, f) => s + f.holdDuration, 0);
    const digits = Math.max(3, String(total).length);
    let n = 0;
    for (let i = 0; i < frames.length; i++) {
      const png = await new Promise(res => frames[i].getRaster().toBlob(res, 'image/png'));
      if (!png) throw new Error('Could not encode frame ' + (i + 1), { cause: err });
      const bytes = new Uint8Array(await png.arrayBuffer());
      for (let k = 0; k < frames[i].holdDuration; k++) { n++; files['frame_' + String(n).padStart(digits, '0') + '.png'] = [bytes, { level: 0 }]; }
      const pct = Math.round(((i + 1) / frames.length) * 100);
      progressFill.style.width = pct + '%';
      modalText.textContent = 'Encoding frame ' + (i + 1) + ' / ' + frames.length + '… ' + pct + '%';
      trimCaches();
      await new Promise(r => setTimeout(r, 0));
    }
    modalText.textContent = 'Packing ZIP…';
    await new Promise(r => setTimeout(r, 0));
    const blob = new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' });
    const filename = projectSlug() + '_frames_' + Date.now() + '.zip';
    if (quick) {
      const result = await saveBlob(blob, filename);
      if (result === 'failed') {
        showExportResult(blob, filename, 'zip', 'file');
        modalText.textContent = "Quick save didn't take — use the button below";
      } else {
        closeModal();
        if (result === 'download' || result === 'download-dataurl' || result === 'opened') flashStatus(__t('status.zipDownloaded'));
      }
    } else {
      showExportResult(blob, filename, 'zip', 'file');
    }
  } catch (err) {
    modalText.textContent = 'ZIP export failed: ' + err.message;
    document.getElementById('progressBar').style.display = 'none';
  } finally {
    setExportBusy(false);
  }
}

// Drag & drop to reorder frames (long-press on touch screens so the strip can still be scrolled)
function moveFrame(from, to) {
  if (from == null || to == null || from === to) return;
  const cur = frames[currentFrame];
  frames.splice(to, 0, frames.splice(from, 1)[0]);
  undoStack.splice(to, 0, undoStack.splice(from, 1)[0]);
  redoStack.splice(to, 0, redoStack.splice(from, 1)[0]);
  currentFrame = frames.indexOf(cur);
  for (let i = 0; i < framesContainer.children.length; i++) {
    const child = framesContainer.children[i];
    child.dataset.index = i;
    const num = child.querySelector('.num');
    if (num) num.textContent = i + 1;
  }
  updateActiveFrameClass();
  renderCurrentFrame(); updateStatus();
}
async function initFrameSorting() {
  try {
    const mm = await loadModule([
      'https://cdn.jsdelivr.net/npm/sortablejs@1.15.7/+esm',
      'https://esm.sh/sortablejs@1.15.7'
    ], m => typeof (m.default || m).create === 'function');
    (mm.default || mm).create(framesContainer, {
      animation: 150, draggable: '.frame', delay: 180, delayOnTouchOnly: true, touchStartThreshold: 6,
      filter: '.hold, .del', preventOnFilter: false, ghostClass: 'frame-ghost', chosenClass: 'frame-chosen',
      onEnd: evt => moveFrame(evt.oldIndex, evt.newIndex)
    });
  } catch (e) { console.warn('[WAnis] SortableJS unavailable — frame reordering disabled', e); }
}

let sizeIndicatorEl = null;
let sizeIndicatorTimer = null;
function showSizeIndicator(x, y, size) {
  if (sizeIndicatorEl) sizeIndicatorEl.remove();
  clearTimeout(sizeIndicatorTimer);
  sizeIndicatorEl = document.createElement('div');
  sizeIndicatorEl.textContent = (currentTool === 'eraser' ? 'Eraser: ' : 'Size: ') + size;
  sizeIndicatorEl.style.cssText = 'position:fixed;left:' + (x+18) + 'px;top:' + (y-12) +
    'px;background:var(--bg-panel);color:#fff;padding:6px 12px;border-radius:8px;' +
    'font-size:13px;font-weight:bold;border:1px solid ' + (currentTool === 'eraser' ? 'var(--danger)' : 'var(--accent)') +
    ';pointer-events:none;z-index:99997;box-shadow:0 4px 12px rgba(0,0,0,0.5);';
  document.body.appendChild(sizeIndicatorEl);
  sizeIndicatorTimer = setTimeout(() => { if (sizeIndicatorEl) { sizeIndicatorEl.remove(); sizeIndicatorEl = null; } }, 800);
}
function updateSizeUI() {
  const isEraser = currentTool === 'eraser';
  const _slMax = parseInt(sizeSlider.max, 10) || 50;
  const _slMin = parseInt(sizeSlider.min, 10) || 1;
  if (currentSize > _slMax) currentSize = _slMax;
  if (currentSize < _slMin) currentSize = _slMin;
  sizeDisplay.textContent = currentSize;
  sizeDisplay.classList.toggle('eraser', isEraser);
  sizeSlider.value = currentSize;
}

const tooltipEl = document.createElement('div');
tooltipEl.className = 'tooltip';
document.body.appendChild(tooltipEl);

function positionTooltip(x, y) {
  const rect = tooltipEl.getBoundingClientRect();
  const pad = 14;
  let left = x + pad, top = y + pad;
  if (left + rect.width > window.innerWidth - 8) left = x - rect.width - pad;
  if (top + rect.height > window.innerHeight - 8) top = y - rect.height - pad;
  tooltipEl.style.left = Math.max(8, left) + 'px';
  tooltipEl.style.top = Math.max(8, top) + 'px';
}

document.addEventListener('mouseover', (e) => {
  if (!HAS_HOVER) return;
  const target = e.target.closest('[data-tip]');
  if (!target || target.disabled) return;

  const raw = target.getAttribute('data-tip') || '';
  const parts = raw.split('|');
  tooltipEl.innerHTML = '';

  const nameEl = document.createElement('div');
  nameEl.className = 'tip-name';
  nameEl.textContent = parts[0] || '';
  tooltipEl.appendChild(nameEl);

  if (parts[1]) {
    const descEl = document.createElement('div');
    descEl.className = 'tip-desc';
    descEl.textContent = parts[1];
    tooltipEl.appendChild(descEl);
  }

  if (parts[2]) {
    const kbdEl = document.createElement('span');
    kbdEl.className = 'tip-kbd';
    kbdEl.textContent = parts[2];
    tooltipEl.appendChild(kbdEl);
  }

  positionTooltip(e.clientX, e.clientY);
  tooltipEl.classList.add('show');
});

document.addEventListener('mousemove', (e) => {
  if (!HAS_HOVER) return;
  if (tooltipEl.classList.contains('show')) {
    positionTooltip(e.clientX, e.clientY);
  }
});

document.addEventListener('mouseout', (e) => {
  if (!HAS_HOVER) return;
  const target = e.target.closest('[data-tip]');
  if (target) {
    tooltipEl.classList.remove('show');
  }
});

document.addEventListener('click', () => tooltipEl.classList.remove('show'), true);
document.addEventListener('scroll', () => tooltipEl.classList.remove('show'), true);

// One pointer draws. Two touches pinch-zoom instead (and cancel any stroke that was started).
let activePointerId = null;
const touchPts = new Map();
let pinch = null;
function pinchState() {
  const [a, b] = [...touchPts.values()];
  return { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
}
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') {
    touchPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touchPts.size >= 2) {
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      if (activePointerId !== null) {
        activePointerId = null;
        liveStroke = null; shapePreview = null; draggingText = null; isDrawing = false;
        renderCurrentFrame(true);
      }
      if (touchPts.size === 2) {
        const s = pinchState();
        pinch = { dist: s.dist, zoom: zoomLevel, lastMx: s.mx, lastMy: s.my };
      }
      return;
    }
  }
  if (e.button !== 0) return;
  if (isDrawing || activePointerId !== null) return;
  activePointerId = e.pointerId;
  try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  startDraw(e);
  if (!isDrawing) activePointerId = null;
});
canvas.addEventListener('pointermove', (e) => {
  if (touchPts.has(e.pointerId)) {
    touchPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && touchPts.size === 2) {
      const s = pinchState();
      zoomAt(pinch.zoom * s.dist / pinch.dist, pinch.lastMx, pinch.lastMy);   // zoom about the previous midpoint
      canvasScroll.scrollLeft -= s.mx - pinch.lastMx;                           // then follow the fingers
      canvasScroll.scrollTop -= s.my - pinch.lastMy;
      pinch.lastMx = s.mx; pinch.lastMy = s.my;
      return;
    }
  }
  if (e.pointerId === activePointerId) draw(e);
});
const endTouch = (e) => {
  if (!touchPts.has(e.pointerId)) return;
  touchPts.delete(e.pointerId);
  if (touchPts.size < 2) pinch = null;
};
canvas.addEventListener('pointerup', endTouch);
canvas.addEventListener('pointercancel', endTouch);
const endPointer = (e) => { if (e.pointerId !== activePointerId) return; activePointerId = null; endDraw(); };
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('lostpointercapture', (e) => {
  if (e.pointerId === activePointerId) { activePointerId = null; if (isDrawing) endDraw(); }
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) { zoomAt(zoomLevel * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY); return; }
  const dir = e.deltaY > 0 ? -1 : 1;
  currentSize = Math.max(1, Math.min(50, currentSize + dir));
  if (currentTool === 'eraser') eraserSize = currentSize;
  else penSize = currentSize;
  updateSizeUI(); updateStatus();
  showSizeIndicator(e.clientX, e.clientY, currentSize);
}, { passive: false });
canvas.addEventListener('mousemove', (e) => {
  const _coordEl = document.getElementById('coordDisplay');
  if (_coordEl) {
    const _p = getPos(e);
    _coordEl.textContent = 'x: ' + Math.round(_p.x) + ', y: ' + Math.round(_p.y) + ' · size: ' + currentSize;
    _coordEl.classList.add('show');
  }
});

canvas.addEventListener('mouseleave', () => {
  const _coordEl = document.getElementById('coordDisplay');
  if (_coordEl) _coordEl.classList.remove('show');
});

canvas.addEventListener('mousemove', (e) => {
  if (isDrawing || draggingText || isPlaying) return;
  if (currentTool === 'text') {
    const pos = getPos(e);
    const hit = (pendingText && pendingHit(pos)) || findTextAt(frames[currentFrame].commands, pos) !== -1;
    canvas.style.cursor = hit ? 'grab' : 'crosshair';
  } else {
    canvas.style.cursor = 'crosshair';
  }
});

const toolButtons = document.querySelectorAll('.tool-btn');
function switchTool(newTool) {
  if (newTool === currentTool) return;
  if (currentTool === 'eraser') eraserSize = currentSize;
  else penSize = currentSize;
  toolButtons.forEach(b => {
    b.classList.remove('active');
    b.setAttribute('aria-pressed', 'false');
  });
  const target = document.querySelector('.tool-btn[data-tool="' + newTool + '"]');
  if (target) {
    target.classList.add('active');
    target.setAttribute('aria-pressed', 'true');
    target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  currentTool = newTool;
  currentSize = newTool === 'eraser' ? eraserSize : penSize;
  updateSizeUI();
  updateStatus();
  canvas.style.cursor = 'crosshair';
}
toolButtons.forEach(btn => { btn.onclick = () => switchTool(btn.dataset.tool); });

colorPicker.oninput = e => {
  currentColor = e.target.value;
  if (typeof syncSwatches === 'function') syncSwatches();
};
colorPicker.onchange = e => {
  if (typeof syncSwatches === 'function') syncSwatches();
  scheduleAddRecentColor(e.target.value);
};
fillColorPicker.oninput = e => {
  fillColor = e.target.value;
  if (typeof syncSwatches === 'function') syncSwatches();
};
fillColorPicker.onchange = e => {
  if (typeof syncSwatches === 'function') syncSwatches();
  scheduleAddRecentColor(e.target.value);
};
sizeSlider.oninput = e => { saveConfig();
  currentSize = parseInt(e.target.value);
  if (currentTool === 'eraser') eraserSize = currentSize;
  else penSize = currentSize;
  updateSizeUI(); updateStatus();
};

document.getElementById('addFrameBtn').onclick = addFrame;
document.getElementById('playBtn').onclick = play;
document.getElementById('undoBtn').onclick = undo;
document.getElementById('redoBtn').onclick = redo;
document.getElementById('copyFrameBtn').onclick = copyFrame;
document.getElementById('pasteFrameBtn').onclick = pasteFrame;
document.getElementById('deleteFrameBtn').onclick = () => deleteFrame(currentFrame);
document.getElementById('restoreFrameBtn').onclick = restoreFrame;

document.getElementById('clearBtn').onclick = () => {
  const currentHasContent = frames[currentFrame].commands.length > 0;
  const anyHasContent = frames.some(f => f.commands.length > 0);
  if (!anyHasContent) { toast("Everything's blank — nothing to clear ✨", 2500); return; }
  const clearCurrent = () => {
    pushUndo();
    frames[currentFrame].commands = [];
    frames[currentFrame].invalidate();
    renderCurrentFrame();
    flashStatus(__t('status.clearedFrame'));
  };
  const clearAll = () => {
    frames.forEach(f => { f.commands = []; f.invalidate(); });
    undoStack = frames.map(() => []);
    redoStack = frames.map(() => []);
    rebuildThumbnails(); renderCurrentFrame();
    flashStatus(__tf('status.clearedAll', [frames.length]));
  };
  if (currentHasContent) {
    showConfirm('Clear?', 'Clear this frame, or wipe all ' + frames.length + ' frames?',
      clearCurrent, 'This frame', clearAll, 'All frames');
  } else {
    showConfirm('Clear all frames?', 'Current is blank. Wipe all ' + frames.length + ' frames?',
      clearAll, 'All frames');
  }
};

onionBtn.onclick = () => { onionBtn.classList.toggle('active'); updateOnionSkin(); saveConfig(); };
gridBtn.onclick = () => { gridBtn.classList.toggle('active'); drawGrid(); saveConfig(); };

document.getElementById('exportPngBtn').onclick = (e) => exportPNG(e.shiftKey);
document.getElementById('exportZipBtn').onclick = (e) => exportZIP(e.shiftKey);
document.getElementById('exportGifBtn').onclick = (e) => exportGIF(e.shiftKey);
document.getElementById('exportMp4Btn').onclick = (e) => exportMP4(e.shiftKey);
document.getElementById('modalCloseBtn').onclick = closeModal;

// Reset về mặc định — dùng defaults đã chụp lúc khởi tạo nếu có
{
  const resetBtn = document.getElementById('resetDefaultsBtn');
  if (resetBtn) {
    resetBtn.onclick = () => {
      const d = (typeof APP_DEFAULTS !== 'undefined') ? APP_DEFAULTS : {
        size: 8, penSize: 8, eraserSize: 15, smooth: 1, zoom: 1
      };
      currentSize = d.size;
      penSize = d.penSize;
      eraserSize = d.eraserSize;
      smoothLevel = d.smooth;
      zoomLevel = d.zoom;
      if (typeof updateSmoothBtn === 'function') updateSmoothBtn();
      if (typeof updateSizeUI === 'function') updateSizeUI();
      if (typeof applyZoom === 'function') applyZoom();
      if (typeof switchTool === 'function') switchTool('pen');
      if (typeof flashStatus === 'function') flashStatus(__t('status.reset'));
      if (typeof markDirty === 'function') markDirty();
    };
  }
}
document.getElementById('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
playbackOverlay.onclick = () => { if (isPlaying) stop(); };

document.getElementById('projectsBtn').onclick = openProjectsModal;
projectBadge.onclick = openProjectsModal;
document.getElementById('projectsCloseBtn').onclick = closeProjectsModal;
document.getElementById('projectsModal').addEventListener('click', (e) => { if (e.target.id === 'projectsModal') closeProjectsModal(); });
document.getElementById('newProjectBtn').onclick = () => {
  if (activeProjectId) saveCurrentProject();
  closeProjectsModal();
  showNewProjectModal(false);
};
document.getElementById('createProjectBtn').onclick = submitNewProject;
document.getElementById('cancelNewProjectBtn').onclick = hideNewProjectModal;
document.getElementById('newProjectModal').addEventListener('click', (e) => { if (e.target.id === 'newProjectModal') hideNewProjectModal(); });
document.getElementById('newProjectName').addEventListener('input', clearNewProjectError);
document.getElementById('newProjectName').addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') { e.preventDefault(); submitNewProject(); }
  if (e.key === 'Escape' && !newProjectRequired) { e.preventDefault(); hideNewProjectModal(); }
});

document.getElementById('shareBtn').onclick = shareCurrentProject;
document.getElementById('closeShareBtn').onclick = () => {
  document.getElementById('shareModal').classList.remove('show');
  restoreFocus();
};

document.getElementById('sizeBtn').onclick = openCanvasSizeModal;
document.getElementById('cancelCanvasSizeBtn').onclick = closeCanvasSizeModal;
document.getElementById('canvasSizeModal').addEventListener('click', (e) => { if (e.target.id === 'canvasSizeModal') closeCanvasSizeModal(); });
document.getElementById('applyCanvasSizeBtn').onclick = submitCanvasSize;
document.querySelectorAll('.preset-grid button').forEach(btn => {
  btn.onclick = () => {
    document.getElementById('canvasWInput').value = btn.dataset.w;
    document.getElementById('canvasHInput').value = btn.dataset.h;
  };
});

document.getElementById('confirmYes').onclick = () => {
  const cb = confirmYesCallback;
  hideConfirm();
  if (cb) { try { cb(); } catch (_) { toast('Something went wrong 😕', 3000); } }
};
document.getElementById('confirmThird').onclick = () => {
  const cb = confirmThirdCallback;
  hideConfirm();
  if (cb) { try { cb(); } catch (_) { toast('Something went wrong 😕', 3000); } }
};
document.getElementById('confirmNo').onclick = hideConfirm;
document.getElementById('confirmModal').addEventListener('click', (e) => { if (e.target.id === 'confirmModal') hideConfirm(); });

const ImportTracker = {
  el: null, labelEl: null, pctEl: null, fillEl: null, logEl: null,
  init() {
    this.el = document.getElementById('importProgress');
    this.labelEl = document.getElementById('importStepLabel');
    this.pctEl = document.getElementById('importStepPct');
    this.fillEl = document.getElementById('importProgressFill');
    this.logEl = document.getElementById('importStepsLog');
  },
  show() {
    if (!this.el) this.init();
    this.el.classList.add('show');
    this.logEl.innerHTML = '';
    this.set(0, 'Preparing…');
  },
  hide() {
    if (this.el) this.el.classList.remove('show');
  },
  set(pct, label) {
    if (!this.el) this.init();
    const p = Math.max(0, Math.min(100, Math.round(pct)));
    this.fillEl.style.width = p + '%';
    this.pctEl.textContent = p + '%';
    if (label) this.labelEl.textContent = label;
  },
  step(text, state) {
    if (!this.el) this.init();
    const div = document.createElement('div');
    div.className = state || 'run';
    div.textContent = text;
    this.logEl.appendChild(div);
    this.logEl.scrollTop = this.logEl.scrollHeight;
    return div;
  },
  updateStep(div, state, text) {
    if (!div) return;
    div.className = state;
    if (text) div.textContent = text;
  }
};

function showImportError(step, err, extra) {
  const el = document.getElementById('importError');
  if (!el) return;
  const name = err && err.name ? err.name : 'Error';
  const msg = err && err.message ? err.message : String(err || 'Unknown error');
  let html = '<strong>' + ico('triangle-exclamation') + ' Import failed</strong>';
  html += '<span class="err-step">' + escapeHtml(step || 'unknown') + '</span>';
  html += '<div>' + escapeHtml(msg) + '</div>';
  if (name !== 'Error' && name !== 'TypeError') {
    html += '<code>' + escapeHtml(name) + ': ' + escapeHtml(msg) + '</code>';
  }
  if (extra) {
    html += '<div style="margin-top:6px;font-size:11px;color:var(--text-secondary);">' + escapeHtml(extra) + '</div>';
  }
  el.innerHTML = html;
  el.classList.add('show');
}
function clearImportError() {
  const el = document.getElementById('importError');
  if (el) { el.innerHTML = ''; el.classList.remove('show'); }
}

let importState = { tab: 'file', file: null, fileText: null };

function openImportModal() {
  clearImportError();
  ImportTracker.hide();
  document.getElementById('importPasteText').value = '';
  document.getElementById('importUrlInput').value = '';
  document.getElementById('importFileName').style.display = 'none';
  document.getElementById('importFileName').textContent = '';
  importState = { tab: 'file', file: null, fileText: null };
  setImportTab('file');
  document.getElementById('importModal').classList.add('show');
  setTimeout(() => {
    const input = document.getElementById('importPasteText');
    if (input) input.focus();
  }, 100);
}
function closeImportModal() {
  document.getElementById('importModal').classList.remove('show');
  ImportTracker.hide();
  clearImportError();
  restoreFocus();
}
function setImportTab(tab) {
  importState.tab = tab;
  document.querySelectorAll('.import-tab').forEach(el => {
    el.classList.toggle('active', el.dataset.importTab === tab);
  });
  document.querySelectorAll('.import-tab-panel').forEach(el => {
    el.classList.toggle('active', el.dataset.importPanel === tab);
  });
}

document.querySelectorAll('.import-tab').forEach(el => {
  el.onclick = () => setImportTab(el.dataset.importTab);
});

const fileDrop = document.getElementById('importFileDrop');
const fileInput = document.getElementById('importFileInput');

fileDrop.onclick = () => fileInput.click();
fileInput.onchange = () => {
  if (fileInput.files && fileInput.files[0]) handleImportFile(fileInput.files[0]);
};
['dragenter', 'dragover'].forEach(ev => {
  fileDrop.addEventListener(ev, (e) => {
    e.preventDefault(); e.stopPropagation();
    fileDrop.classList.add('dragover');
  });
});
['dragleave', 'drop'].forEach(ev => {
  fileDrop.addEventListener(ev, (e) => {
    e.preventDefault(); e.stopPropagation();
    fileDrop.classList.remove('dragover');
  });
});
fileDrop.addEventListener('drop', (e) => {
  const f = e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) handleImportFile(f);
});

function handleImportFile(file) {
  clearImportError();
  importState.file = file;
  const fnEl = document.getElementById('importFileName');
  fnEl.innerHTML = ico('paperclip') + ' ' + escapeHtml(file.name) + ' (' + Math.round(file.size / 1024) + ' KB)';
  fnEl.style.display = 'block';
  const reader = new FileReader();
  reader.onload = () => {
    importState.fileText = String(reader.result || '');
  };
  reader.onerror = () => {
    showImportError('read-file', new Error('Could not read file: ' + (reader.error ? reader.error.message : 'unknown')));
  };
  reader.readAsText(file);
}

document.getElementById('importSubmitBtn').onclick = async () => {
  clearImportError();
  ImportTracker.show();
  ImportTracker.set(0, 'Starting…');
  let stepDivs = {};

  try {
    let encoded = null;

    if (importState.tab === 'file') {
      if (!importState.file) {
        throw new Error('No file selected. Click the drop zone to choose a .wanis file.', { cause: _ });
      }
      if (!importState.fileText) {
        stepDivs.read = ImportTracker.step('Reading file…', 'run');
        throw new Error('File content not loaded yet — try again in a moment.', { cause: _ });
      }
      stepDivs.read = ImportTracker.step('Read ' + importState.file.name, 'ok');
      encoded = importState.fileText;
    } else if (importState.tab === 'paste') {
      encoded = document.getElementById('importPasteText').value;
      if (!encoded.trim()) throw new Error('Paste area is empty. Copy the encoded data first.', { cause: _ });
      stepDivs.paste = ImportTracker.step('Got pasted data (' + encoded.length + ' chars)', 'ok');
    } else if (importState.tab === 'url') {
      let url = document.getElementById('importUrlInput').value.trim();
      if (!url) throw new Error('URL field is empty.', { cause: _ });
      if (url.includes('#share=')) {
        encoded = url.slice(url.indexOf('#share=') + 7);
        stepDivs.url = ImportTracker.step('Extracted #share= from URL', 'ok');
      } else if (url.includes('#paste=')) {
        const pasteUrl = decodeURIComponent(url.slice(url.indexOf('#paste=') + 7));
        stepDivs.url = ImportTracker.step('Fetching from paste URL…', 'run');
        try {
          encoded = await fetchFromPaste(pasteUrl);
          ImportTracker.updateStep(stepDivs.url, 'ok', 'Fetched ' + encoded.length + ' chars from paste');
        } catch (e) {
          ImportTracker.updateStep(stepDivs.url, 'fail', 'Fetch failed: ' + e.message);
          throw new Error('Could not fetch paste URL: ' + e.message, { cause: e });
        }
      } else if (/^https?:\/\//.test(url)) {
        stepDivs.url = ImportTracker.step('Fetching raw URL…', 'run');
        try {
          encoded = await fetchFromPaste(url);
          ImportTracker.updateStep(stepDivs.url, 'ok', 'Fetched ' + encoded.length + ' chars');
        } catch (e) {
          ImportTracker.updateStep(stepDivs.url, 'fail', 'Fetch failed: ' + e.message);
          throw new Error('Could not fetch URL: ' + e.message, { cause: e });
        }
      } else {
        encoded = url;
        stepDivs.url = ImportTracker.step('Treated input as raw data', 'ok');
      }
    }

    stepDivs.decode = ImportTracker.step('Decoding…', 'run');
    await importFromEncoded(encoded, {
      onProgress: (pct, label) => {
        ImportTracker.set(pct, label);
      }
    });
    if (stepDivs.decode) ImportTracker.updateStep(stepDivs.decode, 'ok', 'Decoded + sanitized');

    ImportTracker.set(100, 'Import complete');
    setTimeout(() => { closeImportModal(); }, 500);
  } catch (e) {
    console.error('[WAnis] Import failed:', e);
    ImportTracker.step('Failed: ' + (e.message || e), 'fail');
    showImportError(
      importState.tab === 'url' ? 'fetch-url' :
      importState.tab === 'file' ? 'read-file' :
      'decode',
      e,
      e._hint || ''
    );
    ImportTracker.set(0, 'Failed — see details below');
  }
};
document.getElementById('importCancelBtn').onclick = closeImportModal;
document.getElementById('importModal').addEventListener('click', (e) => {
  if (e.target.id === 'importModal') closeImportModal();
});
document.getElementById('importBtn').onclick = openImportModal;

document.addEventListener('keydown', e => {
  if (draggingText && e.key === 'Escape') { cancelTextDrag = true; return; }
  const inInput = e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT';
  if (inInput) return;

  if (e.key === 'Escape') {
    if (document.getElementById('confirmModal').classList.contains('show')) { e.preventDefault(); hideConfirm(); return; }
    if (document.getElementById('canvasSizeModal').classList.contains('show')) { e.preventDefault(); closeCanvasSizeModal(); return; }
    if (document.getElementById('shareModal').classList.contains('show')) { e.preventDefault(); document.getElementById('shareModal').classList.remove('show'); return; }
    if (document.getElementById('importModal').classList.contains('show')) { e.preventDefault(); closeImportModal(); return; }
    if (document.getElementById('newProjectModal').classList.contains('show')) {
      if (!newProjectRequired) { e.preventDefault(); hideNewProjectModal(); }
      return;
    }
    if (document.getElementById('projectsModal').classList.contains('show')) { e.preventDefault(); closeProjectsModal(); return; }
    if (document.getElementById('modal').classList.contains('show')) { e.preventDefault(); closeModal(); return; }
    if (isPlaying) { e.preventDefault(); stop(); return; }
  }

  // Ignore all other shortcuts while any dialog is open
  if (document.querySelector('.modal.show')) return;

  const lower = e.key.length === 1 ? e.key.toLowerCase() : '';

  if (lower === 'i' && !mod(e) && !e.altKey) {
    e.preventDefault();
    openImportModal();
    return;
  }

  const toolKeys = { b: 'pen', e: 'eraser', l: 'line', r: 'rect', c: 'circle', f: 'fill', t: 'text' };
  if (toolKeys[lower] && !mod(e) && !e.altKey) {
    e.preventDefault();
    switchTool(toolKeys[lower]);
    return;
  }

  if (mod(e) && e.key === 'z') { e.preventDefault(); undo(); return; }
  if (mod(e) && (e.key === 'y' || (e.shiftKey && e.key === 'Z'))) { e.preventDefault(); redo(); return; }
  if (mod(e) && e.key === 'c') { e.preventDefault(); copyFrame(); return; }
  if (mod(e) && e.key === 'v') { e.preventDefault(); pasteFrame(); return; }
  if (e.key === 'Delete') { e.preventDefault(); deleteFrame(currentFrame); return; }
  if (e.altKey && e.key === 'z') { e.preventDefault(); restoreFrame(); return; }

  if (e.key === ' ') {
    if (e.repeat) return;
    const active = document.activeElement;
    if (active && active.tagName === 'BUTTON') return;
    e.preventDefault();
    if (isPlaying) stop(); else play();
    return;
  }

  if (!isPlaying && e.key === 'ArrowRight' && currentFrame < frames.length - 1) { selectFrame(currentFrame + 1); return; }
  if (!isPlaying && e.key === 'ArrowLeft' && currentFrame > 0) { selectFrame(currentFrame - 1); return; }
});

window.addEventListener('beforeunload', (e) => {
  if (autosaveTimer) {
    clearTimeout(autosaveTimer); autosaveTimer = null;
    try { saveCurrentProject(); } catch (_) {}
  }
  if (!Storage.isAvailable() && frames.some(f => f.commands.length > 0)) {
    e.preventDefault(); e.returnValue = '';
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && autosaveTimer) {
    clearTimeout(autosaveTimer); autosaveTimer = null;
    try { saveCurrentProject(); } catch (_) {}
  }
});

function updateStatus() {
  const total = frames.reduce((s, f) => s + f.holdDuration, 0);
  const dur = (total / getFps()).toFixed(2);
  const dims = CANVAS_W + '×' + CANVAS_H;
  const hint = currentTool === 'text' ? ' · click to add, drag to move' : '';
  document.getElementById('status').textContent =
    dims + ' · Frame ' + (currentFrame + 1) + '/' + frames.length + ' · ' + currentTool + hint + ' · Size ' + currentSize + ' · ' + dur + 's';
}

async function initProjectSystem() {
  try {
    await Storage.init();
    try { await loadConfig(); } catch(_) {}
    try { await loadClipboardPersist(); } catch(_) {}
    let data = null;
    try { data = await Storage.get(STORAGE_KEY); } catch (_) {}
    if (data && data.projects && data.order) {
      // Old single-blob format: split into one record per project. Projects first, index last,
      // and only if every write succeeded, so nothing is lost if storage is full.
      projects = data.projects;
      projectOrder = data.order.filter(id => projects[id]);
      let ok = true;
      for (const id of projectOrder) {
        const r = await Storage.set(PROJ_KEY(id), projects[id]);
        if (r !== 'stored' && r !== 'memory') ok = false;
      }
      if (ok) await Storage.set(STORAGE_KEY, { v: 2, order: projectOrder, active: data.active || null });
      else projectOrder.forEach(id => dirtyProjects.add(id));
    } else if (data && Array.isArray(data.order)) {
      for (const id of data.order) {
        const pr = await Storage.get(PROJ_KEY(id));
        if (pr && Array.isArray(pr.frames)) { projects[id] = pr; projectOrder.push(id); }
      }
    }
    const shareLoaded = await tryLoadFromShareHash();
    if (shareLoaded) {
      if (!Storage.isAvailable()) {
        setTimeout(() => toast('Storage unavailable — keep this tab open! 🔒', 5000), 2000);
      }
      return;
    }
    if (projectOrder.length === 0) showNewProjectModal(true);
    else {
      const active = (data && data.active && projects[data.active]) ? data.active : projectOrder[0];
      openProject(active);
    }
    if (!Storage.isAvailable()) {
      setTimeout(() => toast('Storage unavailable — keep this tab open! 🔒', 5000), 1500);
    }
  } catch (err) {
    console.error('[WAnis] Init failed:', err);
    showNewProjectModal(true);
  }
}

updateSizeUI();
layoutCanvas();

// perfect-freehand: load it, then redraw so saved strokes use the new look too
loadModule([
  'https://cdn.jsdelivr.net/npm/perfect-freehand@1.2.3/+esm',
  'https://esm.sh/perfect-freehand@1.2.3'
], m => typeof m.getStroke === 'function').then(m => {
  pfGetStroke = m.getStroke;
  renderCurrentFrame(true);
}).catch(() => console.warn('[WAnis] perfect-freehand unavailable, using plain strokes'));

// zoom and smoothing controls
document.getElementById('zoomInBtn').onclick = () => zoomAt(zoomLevel * 1.25);
document.getElementById('zoomOutBtn').onclick = () => zoomAt(zoomLevel / 1.25);
zoomResetBtn.onclick = () => zoomAt(1);
smoothBtn.onclick = cycleSmooth;
updateSmoothBtn();
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || document.querySelector('.modal.show')) return;
  if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomAt(zoomLevel * 1.25); }
  else if (e.key === '-') { e.preventDefault(); zoomAt(zoomLevel / 1.25); }
  else if (e.key === '0' && !mod(e)) { e.preventDefault(); zoomAt(1); }
});

onionBtn.classList.add('active');
gridBtn.classList.add('active');
updateOnionSkin();
drawGrid();

updateStatus();
updateTrashButton();
renderRecentColors();

// Pasting a share link into an already-open tab should import it too
window.addEventListener('hashchange', () => {
  if (/^#(share|paste)=/.test(location.hash)) tryLoadFromShareHash();
});

initProjectSystem();
initFrameSorting();
loadModule([
  'https://cdn.jsdelivr.net/npm/simplify-js@1.2.4/+esm',
  'https://esm.sh/simplify-js@1.2.4'
], m => typeof (m.default || m) === 'function').then(m => {
  const fn = m.default || m;
  simplifyPts = (pts, tol) => pts.length > 2 ? fn(pts, tol, true) : pts;
}).catch(() => console.warn('[WAnis] simplify-js unavailable — strokes are saved without point reduction'));

// Canvas text only uses a web font once it is loaded: preload them, then redraw.
if (document.fonts && document.fonts.load) {
  const fontsToLoad = ['Comic Neue', 'Bangers', 'Chewy', 'Luckiest Guy', 'Permanent Marker', 'Fredoka One', 'Bubblegum Sans', 'Shantell Sans'];
  Promise.allSettled(fontsToLoad.map(f => document.fonts.load('20px "' + f + '"'))).then(() => {
    frames.forEach(f => f.invalidate());
    rebuildThumbnails();
    renderCurrentFrame();
  });
}


// ===== Đảm bảo debug panel tồn tại và không bị che =====
(function() {
  function ensureDebugBtn() {
    if (document.getElementById("wanisDebugBtn")) return;
    if (typeof window.__wanisDebugLog === "function") return; // debug.js đã chạy
    if (document.querySelector('script[src*="debug.js"]')) return; // sẽ tự boot
    var s = document.createElement("script");
    s.src = "debug.js";
    s.defer = true;
    document.body.appendChild(s);
  }
  window.addEventListener("error", function() {
    setTimeout(ensureDebugBtn, 500);
  });
  window.addEventListener("load", function() {
    setTimeout(ensureDebugBtn, 1000);
  });
})();


// Khi font load xong, re-render để chữ tiếng Việt hiển thị đúng font
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('wanis-font-ready', function () {
    try {
      if (typeof renderCurrentFrame === 'function') renderCurrentFrame(true);
      if (typeof rebuildThumbnails === 'function') rebuildThumbnails();
    } catch (e) {}
  });
}
