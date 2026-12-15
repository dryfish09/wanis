/* WAnis persist-state: luu clipboard, trash, prefs vao IndexedDB
 * - Hook vao cac bien toan cuc cua wanis.js (khong sua file chinh)
 * - Tu dong luu khi co thay doi
 * - Tu dong khoi phuc khi load lai trang
 */
(function () {
  "use strict";
  if (window.__wanisPersist) return;
  window.__wanisPersist = true;

  var DB_NAME = "wanis_db";
  var STORE = "kv";
  var PREFIX = "wanis_v1:persist:";
  var db = null;

  function openDB() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function (e) {
        var d = e.target.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function dbGet(key) {
    return new Promise(function (resolve) {
      try {
        var tx = db.transaction(STORE, "readonly");
        var req = tx.objectStore(STORE).get(key);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { resolve(null); };
      } catch (_) { resolve(null); }
    });
  }
  function dbSet(key, value) {
    return new Promise(function (resolve) {
      try {
        var tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(value, key);
        tx.oncomplete = function () { resolve({ ok: true }); };
        tx.onerror = function () {
          var err = tx.error;
          if (err && err.name === "QuotaExceededError") {
            resolve({ ok: false, quota: true });
          } else {
            resolve({ ok: false, error: err });
          }
        };
        tx.onabort = function () {
          var err = tx.error;
          if (err && err.name === "QuotaExceededError") {
            resolve({ ok: false, quota: true });
          } else {
            resolve({ ok: false, error: err });
          }
        };
      } catch (_) { resolve({ ok: false }); }
    });
  }
  function dbDel(key) {
    return new Promise(function (resolve) {
      try {
        var tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(key);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { resolve(false); };
      } catch (_) { resolve(false); }
    });
  }

  // Debounce luu de khong spam IDB
  var timers = {};
  function save(key, value, delay) {
    delay = delay || 400;
    if (timers[key]) clearTimeout(timers[key]);
    timers[key] = setTimeout(function () {
      timers[key] = null;
      dbSet(PREFIX + key, value);
    }, delay);
  }

  // ===== Luu state =====
  function snapshotPrefs() {
    return {
      smoothLevel: window.smoothLevel,
      currentTool: window.currentTool,
      currentSize: window.currentSize,
      penSize: window.penSize,
      eraserSize: window.eraserSize,
      currentColor: window.currentColor,
      fillColor: window.fillColor,
      fps: (typeof window.getFps === "function") ? window.getFps() : null,
      onionActive: window.onionBtn && window.onionBtn.classList.contains("active"),
      gridActive: window.gridBtn && window.gridBtn.classList.contains("active"),
      zoomLevel: window.zoomLevel,
      updatedAt: Date.now()
    };
  }

  function snapshotClipboard() {
    if (!window.clipboardFrame) return null;
    var cf = window.clipboardFrame;
    if (typeof cf !== "object") return null;
    // Frame object: { commands, holdDuration }
    return {
      commands: cf.commands || [],
      holdDuration: cf.holdDuration || 1,
      savedAt: Date.now()
    };
  }

  function snapshotTrash() {
    if (!Array.isArray(window.trash)) return [];
    return window.trash.slice(-5).map(function (t) {
      return {
        frame: { commands: t.frame.commands || [], holdDuration: t.frame.holdDuration || 1 },
        index: t.index
      };
    });
  }

  // ===== Restore state =====
  function restorePrefs(p) {
    if (!p) return;
    try {
      if (typeof p.smoothLevel === "number") {
        window.smoothLevel = p.smoothLevel;
        if (typeof window.updateSmoothBtn === "function") window.updateSmoothBtn();
      }
      if (typeof p.penSize === "number") window.penSize = p.penSize;
      if (typeof p.eraserSize === "number") window.eraserSize = p.eraserSize;
      if (typeof p.currentSize === "number") window.currentSize = p.currentSize;
      if (typeof p.currentColor === "string") {
        window.currentColor = p.currentColor;
        var cp = document.getElementById("colorPicker");
        if (cp) cp.value = p.currentColor;
      }
      if (typeof p.fillColor === "string") {
        window.fillColor = p.fillColor;
        var fcp = document.getElementById("fillColorPicker");
        if (fcp) fcp.value = p.fillColor;
      }
      if (typeof window.syncSwatches === "function") window.syncSwatches();
      if (p.onionActive !== undefined && window.onionBtn) {
        window.onionBtn.classList.toggle("active", !!p.onionActive);
        if (typeof window.updateOnionSkin === "function") window.updateOnionSkin();
      }
      if (p.gridActive !== undefined && window.gridBtn) {
        window.gridBtn.classList.toggle("active", !!p.gridActive);
        if (typeof window.drawGrid === "function") window.drawGrid();
      }
      if (typeof p.zoomLevel === "number" && typeof window.applyZoom === "function") {
        window.zoomLevel = p.zoomLevel;
        window.applyZoom();
      }
      if (p.fps) {
        var fi = document.getElementById("fpsInput");
        if (fi) fi.value = p.fps;
      }
      if (typeof window.updateSizeUI === "function") window.updateSizeUI();
    } catch (e) { console.warn("[persist] restorePrefs:", e); }
  }

  function restoreClipboard(c) {
    if (!c || !Array.isArray(c.commands)) return;
    try {
      // Tao Frame-like object (dua vao constructor Frame neu co)
      var FrameCtor = window.Frame;
      var frame;
      if (typeof FrameCtor === "function") {
        try { frame = new FrameCtor(c.commands, c.holdDuration || 1); }
        catch (_) { frame = { commands: c.commands, holdDuration: c.holdDuration || 1, invalidate: function() {}, getRaster: function() {}, addCommand: function() {} }; }
      } else {
        frame = { commands: c.commands, holdDuration: c.holdDuration || 1 };
      }
      window.clipboardFrame = frame;
      console.log("[persist] Restored clipboard:", c.commands.length, "commands");
    } catch (e) { console.warn("[persist] restoreClipboard:", e); }
  }

  function restoreTrash(t) {
    if (!Array.isArray(t) || t.length === 0) return;
    try {
      var FrameCtor = window.Frame;
      var out = [];
      t.forEach(function (entry) {
        if (!entry || !entry.frame) return;
        var frame;
        if (typeof FrameCtor === "function") {
          try { frame = new FrameCtor(entry.frame.commands || [], entry.frame.holdDuration || 1); }
          catch (_) { frame = { commands: entry.frame.commands || [], holdDuration: entry.frame.holdDuration || 1 }; }
        } else {
          frame = { commands: entry.frame.commands || [], holdDuration: entry.frame.holdDuration || 1 };
        }
        out.push({ frame: frame, index: entry.index || 0 });
      });
      window.trash = out;
      if (typeof window.updateTrashButton === "function") window.updateTrashButton();
      console.log("[persist] Restored trash:", out.length, "entries");
    } catch (e) { console.warn("[persist] restoreTrash:", e); }
  }

  // ===== Hook: luu khi thay doi =====
  // Hook cac ham trong wanis.js de luu state sau khi chung chay

  function hookAfter(fnName, cb) {
    var orig = window[fnName];
    if (typeof orig !== "function") return false;
    window[fnName] = function () {
      var r = orig.apply(this, arguments);
      try { cb(r, arguments); } catch (e) {}
      return r;
    };
    return true;
  }

  function hookBefore(fnName, cb) {
    var orig = window[fnName];
    if (typeof orig !== "function") return false;
    window[fnName] = function () {
      try { cb(arguments); } catch (e) {}
      return orig.apply(this, arguments);
    };
    return true;
  }

  // ===== Boot =====
  async function boot() {
    try { db = await openDB(); } catch (e) {
      console.warn("[persist] Khong mo duoc IndexedDB:", e);
      return;
    }

    // Khoi phuc state da luu
    var [prefs, clipboard, trash] = await Promise.all([
      dbGet(PREFIX + "prefs"),
      dbGet(PREFIX + "clipboard"),
      dbGet(PREFIX + "trash")
    ]);
    if (prefs) restorePrefs(prefs);
    if (clipboard) restoreClipboard(clipboard);
    if (trash) restoreTrash(trash);

    // Hook cac ham luu
    hookAfter("saveCurrentProject", function () {
      save("prefs", snapshotPrefs(), 500);
    });
    hookAfter("markDirty", function () {
      save("prefs", snapshotPrefs(), 800);
    });
    hookAfter("copyFrame", function () {
      save("clipboard", snapshotClipboard(), 200);
    });
    hookAfter("doDeleteFrame", function () {
      save("trash", snapshotTrash(), 200);
      save("prefs", snapshotPrefs(), 500);
    });
    hookAfter("restoreFrame", function () {
      save("trash", snapshotTrash(), 200);
    });
    hookAfter("cycleSmooth", function () {
      save("prefs", snapshotPrefs(), 200);
    });
    hookAfter("switchTool", function () {
      save("prefs", snapshotPrefs(), 200);
    });
    hookAfter("applyCanvasSize", function () {
      save("prefs", snapshotPrefs(), 500);
    });
    hookAfter("addRecentColor", function () {
      save("prefs", snapshotPrefs(), 500);
    });

    // Luu them khi thay doi input color / fps
    var cp = document.getElementById("colorPicker");
    if (cp) cp.addEventListener("change", function () { save("prefs", snapshotPrefs(), 300); });
    var fcp = document.getElementById("fillColorPicker");
    if (fcp) fcp.addEventListener("change", function () { save("prefs", snapshotPrefs(), 300); });
    var fi = document.getElementById("fpsInput");
    if (fi) fi.addEventListener("change", function () { save("prefs", snapshotPrefs(), 300); });

    // Luu thêm trước khi unload (dung cho tab close)
    window.addEventListener("beforeunload", function () {
      // Sync write khong kip trong beforeunload voi IDB, nhung co the goi dbSet (se co gang)
      dbSet(PREFIX + "prefs", snapshotPrefs());
      var c = snapshotClipboard();
      if (c) dbSet(PREFIX + "clipboard", c);
      dbSet(PREFIX + "trash", snapshotTrash());
    });

    console.log("[persist] State persistence enabled (prefs + clipboard + trash)");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      setTimeout(boot, 500); // doi wanis.js khoi tao xong
    });
  } else {
    setTimeout(boot, 500);
  }
})();
