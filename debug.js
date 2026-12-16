/* WAnis Debug Panel - draggable, storage estimate, exception log */
(function () {
  "use strict";
  if (window.__wanisDebugLoaded) return;
  window.__wanisDebugLoaded = true;

  var LOG = [];
  var MAX_LOG = 200;
  var panelOpen = false;
  var panelEl = null;
  var btnEl = null;

  function push(level, msg) {
    var t = new Date().toISOString().split("T")[1].slice(0, 8);
    LOG.push({ t: t, level: level, msg: String(msg) });
    if (LOG.length > MAX_LOG) LOG.shift();
    if (panelOpen) renderLog();
  }

  window.addEventListener("error", function (e) {
    var loc = (e.filename || "") + ":" + (e.lineno || "?") + ":" + (e.colno || "?");
    push("ERROR", (e.message || "?") + " @ " + loc);
  });
  window.addEventListener("unhandledrejection", function (e) {
    var r = e.reason;
    var msg = r && r.message ? r.message : String(r);
    var stack = r && r.stack ? "\n" + r.stack.split("\n").slice(0, 3).join("\n") : "";
    push("REJECT", msg + stack);
  });

  function detectEnv() {
    var ua = navigator.userAgent || "";
    var out = {
      userAgent: ua,
      platform: navigator.platform || "?",
      language: navigator.language || "?",
      deviceMemory: navigator.deviceMemory ? navigator.deviceMemory + "GB" : "n/a",
      hardwareConcurrency: navigator.hardwareConcurrency || "?",
      screen: (screen.width || "?") + "x" + (screen.height || "?") + " @ " + (window.devicePixelRatio || 1) + "x",
      viewport: window.innerWidth + "x" + window.innerHeight,
      online: navigator.onLine,
      touch: "ontouchstart" in window || navigator.maxTouchPoints > 0,
      webdriver: navigator.webdriver || false,
      cookiesEnabled: navigator.cookieEnabled
    };
    var m = ua.match(/Chrome\/(\d+)/);
    out.chromeVersion = m ? parseInt(m[1], 10) : null;
    out.isWebView = /wv\)/.test(ua);
    var ma = ua.match(/Android\s+(\d+(?:\.\d+)?)/);
    out.androidVersion = ma ? ma[1] : null;
    var mi = ua.match(/OS\s+(\d+[_\d]*) like Mac/);
    out.iosVersion = mi ? mi[1].replace(/_/g, ".") : null;
    try {
      if (navigator.userAgentData) {
        out.uaDataPlatform = navigator.userAgentData.platform || null;
        out.uaDataPlatformVersion = navigator.userAgentData.platformVersion || null;
        if (navigator.userAgentData.platform === "Android" && out.uaDataPlatformVersion) {
          var mv = String(out.uaDataPlatformVersion).match(/^(\d+)/);
          if (mv) { out.androidVersion = mv[1]; out.androidVersionReliable = true; }
        }
      }
    } catch (_) {}
    return out;
  }

  function detectFeatures() {
    return [
      ["structuredClone", typeof window.structuredClone === "function"],
      ["Object.hasOwn", typeof Object.hasOwn === "function"],
      ["Array.at", typeof Array.prototype.at === "function"],
      ["String.at", typeof String.prototype.at === "function"],
      ["Array.findLast", typeof Array.prototype.findLast === "function"],
      ["toReversed", typeof Array.prototype.toReversed === "function"],
      ["toSorted", typeof Array.prototype.toSorted === "function"],
      ["CompressionStream", typeof window.CompressionStream !== "undefined"],
      ["DecompressionStream", typeof window.DecompressionStream !== "undefined"],
      ["AbortSignal.timeout", typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"],
      ["IndexedDB", typeof window.indexedDB !== "undefined"],
      ["Canvas 2D", (function () { try { return !!document.createElement("canvas").getContext("2d"); } catch (_) { return false; } })()],
      ["OffscreenCanvas", typeof window.OffscreenCanvas !== "undefined"],
      ["IntersectionObserver", typeof window.IntersectionObserver !== "undefined"],
      ["ResizeObserver", typeof window.ResizeObserver !== "undefined"],
      ["MutationObserver", typeof window.MutationObserver !== "undefined"],
      ["VisualViewport", typeof window.visualViewport !== "undefined"],
      ["WebGL", (function () { try { return !!document.createElement("canvas").getContext("webgl"); } catch (_) { return false; } })()],
      ["WebGL2", (function () { try { return !!document.createElement("canvas").getContext("webgl2"); } catch (_) { return false; } })()],
      ["PointerEvent", typeof window.PointerEvent !== "undefined"],
      ["TouchEvent", typeof window.TouchEvent !== "undefined"]
    ];
  }

  function detectPolyfills() {
    if (Array.isArray(window.__wanisPolyfills)) return window.__wanisPolyfills;
    return [["(polyfills.js chưa load hoặc không có)", false]];
  }

  function detectStorage() {
    return new Promise(function (resolve) {
      var out = { quota: null, usage: null, percent: null, localUsage: null, localMax: 5242880 };
      try {
        var lsBytes = 0;
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i);
          var v = localStorage.getItem(k) || "";
          lsBytes += (k.length + v.length) * 2;
        }
        out.localUsage = lsBytes;
      } catch (_) {}
      if (navigator.storage && navigator.storage.estimate) {
        navigator.storage.estimate().then(function (est) {
          out.quota = est.quota || null;
          out.usage = est.usage || null;
          if (out.quota && out.usage != null) out.percent = Math.round(out.usage / out.quota * 1000) / 10;
          resolve(out);
        }).catch(function () { resolve(out); });
      } else resolve(out);
    });
  }

  function fmtBytes(b) {
    if (b == null) return "n/a";
    if (b < 1024) return b + " B";
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + " KB";
    if (b < 1024 * 1024 * 1024) return (b / 1024 / 1024).toFixed(1) + " MB";
    return (b / 1024 / 1024 / 1024).toFixed(2) + " GB";
  }

  function renderStorageTo(container, st) {
    if (!container) return;
    var html = "<div style='color:#58a6ff;font-weight:bold;margin-bottom:4px'>Storage</div>";
    if (st.quota != null && st.usage != null) {
      var free = Math.max(0, st.quota - st.usage);
      var pct = st.percent == null ? 0 : st.percent;
      var barColor = pct > 90 ? "#f85149" : pct > 70 ? "#d29922" : "#3fb950";
      html += "<div>IndexedDB + Cache: <b>" + fmtBytes(st.usage) + "</b> / " + fmtBytes(st.quota) + " (" + pct + "%)</div>";
      html += "<div style='color:#6e7681;font-size:10px'>Còn trống: " + fmtBytes(free) + "</div>";
      html += "<div style='width:100%;height:6px;background:#21262d;border-radius:3px;overflow:hidden;margin-top:3px'><div style='height:100%;width:" + Math.min(100, pct) + "%;background:" + barColor + "'></div></div>";
    } else {
      html += "<div>IndexedDB: <span style='color:#8b949e'>không lấy được estimate</span></div>";
    }
    if (st.localUsage != null) {
      var lpct = Math.min(100, Math.round(st.localUsage / st.localMax * 100));
      html += "<div style='margin-top:6px'>LocalStorage: <b>" + fmtBytes(st.localUsage) + "</b> / ~5 MB (" + lpct + "%)</div>";
      html += "<div style='width:100%;height:6px;background:#21262d;border-radius:3px;overflow:hidden;margin-top:3px'><div style='height:100%;width:" + lpct + "%;background:" + (lpct > 90 ? '#f85149' : lpct > 70 ? '#d29922' : '#3fb950') + "'></div></div>";
    }
    container.innerHTML = html;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c];
    });
  }

  function createButton() {
    btnEl = document.createElement("button");
    btnEl.id = "wanisDebugBtn";
    btnEl.textContent = "🐞";
    btnEl.title = "Debug panel";
    btnEl.style.cssText = [
      "position:fixed", "bottom:12px", "right:12px",
      "width:40px", "height:40px", "border-radius:50%",
      "background:#21262d", "border:1px solid #30363d",
      "color:#c9d1d9", "font-size:20px", "cursor:move",
      "z-index:2147483647", "opacity:0.55", "transition:opacity 0.2s",
      "padding:0", "line-height:1", "display:flex",
      "align-items:center", "justify-content:center",
      "touch-action:none", "user-select:none", "box-shadow:0 2px 8px rgba(0,0,0,0.5)"
    ].join(";");
    btnEl.addEventListener("mouseenter", function () { btnEl.style.opacity = "1"; });
    btnEl.addEventListener("mouseleave", function () { if (!panelOpen) btnEl.style.opacity = "0.55"; });
    document.body.appendChild(btnEl);

    var POS_KEY = "wanis_debug_pos";
    function loadPos() {
      try {
        var p = JSON.parse(localStorage.getItem(POS_KEY) || "null");
        if (p && typeof p.left === "number" && typeof p.top === "number") {
          btnEl.style.left = p.left + "px";
          btnEl.style.top = p.top + "px";
          btnEl.style.right = "auto";
          btnEl.style.bottom = "auto";
        }
      } catch (_) {}
    }
    function savePos(left, top) {
      try { localStorage.setItem(POS_KEY, JSON.stringify({ left: left, top: top })); } catch (_) {}
    }
    function clampPos() {
      var w = window.innerWidth, h = window.innerHeight;
      var r = btnEl.getBoundingClientRect();
      if (r.left < 0) btnEl.style.left = "0px";
      if (r.top < 0) btnEl.style.top = "0px";
      if (r.right > w) btnEl.style.left = Math.max(0, w - r.width) + "px";
      if (r.bottom > h) btnEl.style.top = Math.max(0, h - r.height) + "px";
    }
    loadPos();
    var dragState = null;
    btnEl.addEventListener("pointerdown", function (ev) {
      var r = btnEl.getBoundingClientRect();
      dragState = { startX: ev.clientX, startY: ev.clientY, origLeft: r.left, origTop: r.top, moved: false, pointerId: ev.pointerId };
      btnEl.style.opacity = "1";
      try { btnEl.setPointerCapture(ev.pointerId); } catch (_) {}
      ev.preventDefault();
    });
    btnEl.addEventListener("pointermove", function (ev) {
      if (!dragState) return;
      var dx = ev.clientX - dragState.startX;
      var dy = ev.clientY - dragState.startY;
      if (Math.abs(dx) + Math.abs(dy) > 4) dragState.moved = true;
      if (dragState.moved) {
        btnEl.style.left = (dragState.origLeft + dx) + "px";
        btnEl.style.top = (dragState.origTop + dy) + "px";
        btnEl.style.right = "auto";
        btnEl.style.bottom = "auto";
        clampPos();
      }
    });
    function endDrag(ev) {
      if (!dragState) return;
      var moved = dragState.moved;
      var r = btnEl.getBoundingClientRect();
      dragState = null;
      try { btnEl.releasePointerCapture(ev.pointerId); } catch (_) {}
      if (moved) {
        savePos(Math.round(r.left), Math.round(r.top));
        btnEl._suppressClick = true;
        setTimeout(function () { btnEl._suppressClick = false; }, 50);
      }
    }
    btnEl.addEventListener("pointerup", endDrag);
    btnEl.addEventListener("pointercancel", endDrag);
    btnEl.addEventListener("click", function (e) {
      e.stopPropagation();
      if (btnEl._suppressClick) return;
      togglePanel();
    });
    window.addEventListener("resize", clampPos);
    return btnEl;
  }

  function buildPanel() {
    panelEl = document.createElement("div");
    panelEl.id = "wanisDebugPanel";
    panelEl.style.cssText = [
      "position:fixed", "bottom:60px", "right:12px",
      "width:min(360px, calc(100vw - 24px))", "max-height:70vh",
      "background:#0d1117", "border:1px solid #30363d",
      "border-radius:10px", "padding:10px", "overflow:auto",
      "color:#c9d1d9", "font-family:monospace", "font-size:11px",
      "z-index:2147483646", "box-shadow:0 8px 24px rgba(0,0,0,0.7)",
      "display:none"
    ].join(";");
    document.body.appendChild(panelEl);
  }

  function renderLog() {
    if (!panelEl) return;
    var logHtml = LOG.length === 0 ? "<div style='color:#8b949e'>No logs yet</div>" :
      LOG.slice(-30).reverse().map(function (l) {
        var color = l.level === "ERROR" || l.level === "REJECT" ? "#f85149" :
          l.level === "WARN" ? "#d29922" : l.level === "INFO" ? "#58a6ff" : "#c9d1d9";
        return "<div style='color:" + color + ";padding:2px 0;border-bottom:1px solid #21262d'>" +
          "<span style='color:#6e7681'>[" + l.t + "]</span> " + l.level + ": " + escapeHtml(l.msg) + "</div>";
      }).join("");
    var logSection = document.getElementById("wanisDebugLog");
    if (logSection) logSection.innerHTML = logHtml;
  }

  function buildExportText() {
    var env = detectEnv();
    var features = detectFeatures();
    var polyfills = detectPolyfills();
    var lines = [];
    lines.push("=== WAnis Debug Report ===");
    lines.push("Timestamp: " + new Date().toISOString());
    lines.push("URL: " + location.href);
    lines.push("");
    lines.push("--- Environment ---");
    Object.keys(env).forEach(function (k) { lines.push(k + ": " + env[k]); });
    lines.push("");
    lines.push("--- Features ---");
    features.forEach(function (f) { lines.push((f[1] ? "YES" : "NO ") + " " + f[0]); });
    lines.push("");
    lines.push("--- Polyfills ---");
    polyfills.forEach(function (p) { lines.push((p[1] ? "applied " : "skipped ") + p[0]); });
    lines.push("");
    lines.push("--- Log (" + LOG.length + ") ---");
    LOG.forEach(function (l) { lines.push("[" + l.t + "] " + l.level + ": " + l.msg); });
    return lines.join("\n");
  }

  function render() {
    if (!panelEl) return;
    var env = detectEnv();
    var features = detectFeatures();
    var polyfills = detectPolyfills();
    var okCount = features.filter(function (f) { return f[1]; }).length;

    var html = "<div style='display:flex;justify-content:space-between;margin-bottom:8px;'><strong style='color:#58a6ff'>WAnis Debug</strong><span style='color:#8b949e;font-size:10px'>" + new Date().toLocaleTimeString() + "</span></div>";

    html += "<div style='margin-bottom:10px'><div style='color:#58a6ff;font-weight:bold;margin-bottom:4px'>Environment</div>";
    html += "<div>Chrome: <b>" + (env.chromeVersion || "?") + "</b>" + (env.isWebView ? " (WebView)" : "") + "</div>";
    if (env.androidVersion) html += "<div>Android: <b>" + env.androidVersion + "</b>" + (env.androidVersionReliable ? "" : " (từ UA, có thể bị reduce)") + "</div>";
    if (env.iosVersion) html += "<div>iOS: <b>" + env.iosVersion + "</b></div>";
    html += "<div>Platform: " + escapeHtml(env.platform) + "</div>";
    html += "<div>Screen: " + escapeHtml(env.screen) + "</div>";
    html += "<div>Viewport: " + escapeHtml(env.viewport) + "</div>";
    html += "<div>CPU: " + env.hardwareConcurrency + " cores, RAM: " + env.deviceMemory + "</div>";
    html += "<div>Touch: " + env.touch + ", Online: " + env.online + "</div>";
    html += "<div style='color:#6e7681;font-size:10px;margin-top:4px;word-break:break-all'>UA: " + escapeHtml(env.userAgent) + "</div></div>";

    html += "<div style='margin-bottom:10px'><div style='color:#58a6ff;font-weight:bold;margin-bottom:4px'>Features (" + okCount + "/" + features.length + ")</div>";
    features.forEach(function (f) { html += "<div style='color:" + (f[1] ? "#3fb950" : "#f85149") + "'>" + (f[1] ? "✓" : "✗") + " " + f[0] + "</div>"; });
    html += "</div>";

    html += "<div style='margin-bottom:10px'><div style='color:#58a6ff;font-weight:bold;margin-bottom:4px'>Polyfills</div>";
    polyfills.forEach(function (p) { html += "<div style='color:" + (p[1] ? "#3fb950" : "#6e7681") + "'>" + (p[1] ? "✓ added" : "✗ not needed") + " " + escapeHtml(p[0]) + "</div>"; });
    html += "</div>";

    html += "<div class='debug-storage' id='wanisDebugStorage'></div>";
    html += "<div style='margin-bottom:8px'><div style='color:#58a6ff;font-weight:bold;margin-bottom:4px'>Log (" + LOG.length + ")</div><div id='wanisDebugLog'></div></div>";

    html += "<div style='display:flex;gap:6px;margin-top:8px'>" +
      "<button id='wanisDebugCopy' style='flex:1;padding:5px;background:#238636;color:#fff;border:none;border-radius:5px;cursor:pointer;font-size:11px'>Copy all</button>" +
      "<button id='wanisDebugClear' style='flex:1;padding:5px;background:#21262d;color:#c9d1d9;border:1px solid #30363d;border-radius:5px;cursor:pointer;font-size:11px'>Clear log</button>" +
      "<button id='wanisDebugClose' style='padding:5px 10px;background:#21262d;color:#c9d1d9;border:1px solid #30363d;border-radius:5px;cursor:pointer;font-size:11px'>✕</button>" +
      "</div>";

    panelEl.innerHTML = html;
    renderLog();

    detectStorage().then(function (st) {
      var box = document.getElementById("wanisDebugStorage");
      if (box) renderStorageTo(box, st);
    });

    document.getElementById("wanisDebugCopy").onclick = function () {
      var txt = buildExportText();
      if (navigator.clipboard) {
        navigator.clipboard.writeText(txt).then(function () { push("INFO", "Log copied"); }).catch(function () { fallbackCopy(txt); });
      } else fallbackCopy(txt);
    };
    document.getElementById("wanisDebugClear").onclick = function () { LOG = []; renderLog(); };
    document.getElementById("wanisDebugClose").onclick = function () { togglePanel(); };
  }

  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); push("INFO", "Log copied (fallback)"); } catch (_) {}
    ta.remove();
  }

  function togglePanel() {
    panelOpen = !panelOpen;
    if (!panelEl) buildPanel();
    if (panelOpen) {
      render();
      panelEl.style.display = "block";
      if (btnEl) btnEl.style.opacity = "1";
    } else {
      panelEl.style.display = "none";
      if (btnEl) btnEl.style.opacity = "0.55";
    }
  }

  window.__wanisDebugLog = function (msg, level) { push(level || "INFO", msg); };

  function boot() {
    if (!document.getElementById("wanisDebugBtn")) createButton();
    push("INFO", "Debug panel loaded");
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
