/* WAnis Debug Panel - goc duoi phai
 * - Bam vao nut "DEBUG" de mo panel
 * - Xem environment, polyfill, feature support, exception log
 * - Copy log de gui dev
 */
(function () {
  "use strict";

  var LOG = [];
  var MAX_LOG = 200;
  var panelOpen = false;

  function push(level, msg) {
    var t = new Date().toISOString().split("T")[1].slice(0, 8);
    LOG.push({ t: t, level: level, msg: String(msg) });
    if (LOG.length > MAX_LOG) LOG.shift();
    if (panelOpen) renderLog();
  }

  // ===== Exception capture =====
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

  // ===== Environment detection =====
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
    // Parse Chrome/WebView version
    var m = ua.match(/Chrome\/(\d+)/);
    out.chromeVersion = m ? parseInt(m[1], 10) : null;
    var mwv = ua.match(/wv\)/);
    out.isWebView = !!mwv;
    // Parse Android version
    var ma = ua.match(/Android\s+(\d+(?:\.\d+)?)/);
    out.androidVersion = ma ? ma[1] : null;
    // Parse iOS version
    var mi = ua.match(/OS\s+(\d+[_\d]*) like Mac/);
    out.iosVersion = mi ? mi[1].replace(/_/g, ".") : null;
    return out;
  }

  // ===== Feature support =====
  function detectFeatures() {
    var features = [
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
      ["getCoalescedEvents", (function () { try { return typeof new PointerEvent("pointermove").getCoalescedEvents === "function"; } catch (_) { return false; } })()],
      ["PointerEvent", typeof window.PointerEvent !== "undefined"],
      ["TouchEvent", typeof window.TouchEvent !== "undefined"]
    ];
    return features;
  }

  // ===== Polyfill status =====
  // polyfills.js dat window.__wanisPolyfills = array [name, applied:boolean]
  function detectPolyfills() {
    var list = window.__wanisPolyfills;
    if (Array.isArray(list)) return list;
    return [["(polyfills.js chua load hoac khong co)", false]];
  }

  // ===== UI =====
  function createButton() {
    var btn = document.createElement("button");
    btn.id = "wanisDebugBtn";
    btn.textContent = "🐞";
    btn.title = "Debug panel";
    btn.style.cssText = [
      "position:fixed", "bottom:8px", "right:8px",
      "width:36px", "height:36px", "border-radius:50%",
      "background:#21262d", "border:1px solid #30363d",
      "color:#c9d1d9", "font-size:18px", "cursor:pointer",
      "z-index:999999", "opacity:0.4", "transition:opacity 0.2s",
      "padding:0", "line-height:1", "display:flex",
      "align-items:center", "justify-content:center",
      "touch-action:manipulation"
    ].join(";");
    btn.addEventListener("mouseenter", function () { btn.style.opacity = "1"; });
    btn.addEventListener("mouseleave", function () { if (!panelOpen) btn.style.opacity = "0.4"; });
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      togglePanel();
    });
    document.body.appendChild(btn);
    return btn;
  }

  var panelEl = null;
  var btnEl = null;

  function buildPanel() {
    panelEl = document.createElement("div");
    panelEl.id = "wanisDebugPanel";
    panelEl.style.cssText = [
      "position:fixed", "bottom:52px", "right:8px",
      "width:min(360px, calc(100vw - 16px))", "max-height:70vh",
      "background:#0d1117", "border:1px solid #30363d",
      "border-radius:10px", "padding:10px", "overflow:auto",
      "color:#c9d1d9", "font-family:monospace", "font-size:11px",
      "z-index:999998", "box-shadow:0 8px 24px rgba(0,0,0,0.7)",
      "display:none"
    ].join(";");
    document.body.appendChild(panelEl);
  }

  function renderLog() {
    if (!panelEl) return;
    var logHtml = LOG.length === 0
      ? "<div style='color:#8b949e'>No logs yet</div>"
      : LOG.slice(-30).reverse().map(function (l) {
          var color = l.level === "ERROR" || l.level === "REJECT" ? "#f85149"
                    : l.level === "WARN" ? "#d29922"
                    : l.level === "INFO" ? "#58a6ff"
                    : "#c9d1d9";
          return "<div style='color:" + color + ";padding:2px 0;border-bottom:1px solid #21262d'>" +
                 "<span style='color:#6e7681'>[" + l.t + "]</span> " +
                 l.level + ": " + escapeHtml(l.msg) +
                 "</div>";
        }).join("");
    var logSection = document.getElementById("wanisDebugLog");
    if (logSection) logSection.innerHTML = logHtml;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c];
    });
  }

  function render() {
    if (!panelEl) return;
    var env = detectEnv();
    var features = detectFeatures();
    var polyfills = detectPolyfills();

    var okCount = features.filter(function (f) { return f[1]; }).length;
    var missCount = features.length - okCount;

    var html = "<div style='display:flex;justify-content:space-between;margin-bottom:8px;'>" +
      "<strong style='color:#58a6ff'>WAnis Debug</strong>" +
      "<span style='color:#8b949e;font-size:10px'>v" + (window.__wanisVersion || "?") + "</span>" +
      "</div>";

    // Environment
    html += "<div style='margin-bottom:10px'><div style='color:#58a6ff;font-weight:bold;margin-bottom:4px'>Environment</div>";
    html += "<div>Chrome: <b>" + (env.chromeVersion || "?") + "</b>" + (env.isWebView ? " (WebView)" : "") + "</div>";
    if (env.androidVersion) html += "<div>Android: <b>" + env.androidVersion + "</b></div>";
    if (env.iosVersion) html += "<div>iOS: <b>" + env.iosVersion + "</b></div>";
    html += "<div>Platform: " + escapeHtml(env.platform) + "</div>";
    html += "<div>Lang: " + escapeHtml(env.language) + "</div>";
    html += "<div>Screen: " + escapeHtml(env.screen) + "</div>";
    html += "<div>Viewport: " + escapeHtml(env.viewport) + "</div>";
    html += "<div>CPU: " + env.hardwareConcurrency + " cores, RAM: " + env.deviceMemory + "</div>";
    html += "<div>Touch: " + env.touch + ", Online: " + env.online + "</div>";
    html += "<div style='color:#6e7681;font-size:10px;margin-top:4px;word-break:break-all'>UA: " + escapeHtml(env.userAgent) + "</div>";
    html += "</div>";

    // Feature support
    html += "<div style='margin-bottom:10px'><div style='color:#58a6ff;font-weight:bold;margin-bottom:4px'>Features (" + okCount + "/" + features.length + ")</div>";
    features.forEach(function (f) {
      html += "<div style='color:" + (f[1] ? "#3fb950" : "#f85149") + "'>" +
              (f[1] ? "✓" : "✗") + " " + f[0] + "</div>";
    });
    if (missCount > 0) {
      html += "<div style='color:#d29922;margin-top:4px'>" + missCount + " feature(s) missing</div>";
    }
    html += "</div>";

    // Polyfills
    html += "<div style='margin-bottom:10px'><div style='color:#58a6ff;font-weight:bold;margin-bottom:4px'>Polyfills</div>";
    polyfills.forEach(function (p) {
      var name = p[0], applied = p[1];
      html += "<div style='color:" + (applied ? "#3fb950" : "#6e7681") + "'>" +
              (applied ? "✓ added" : "✗ not needed") + " " + escapeHtml(name) + "</div>";
    });
    html += "</div>";

    // Log
    html += "<div style='margin-bottom:8px'><div style='color:#58a6ff;font-weight:bold;margin-bottom:4px'>Log (" + LOG.length + ")</div>";
    html += "<div id='wanisDebugLog'></div></div>";

    // Actions
    html += "<div style='display:flex;gap:6px;margin-top:8px'>" +
      "<button id='wanisDebugCopy' style='flex:1;padding:5px;background:#238636;color:#fff;border:none;border-radius:5px;cursor:pointer;font-size:11px'>Copy all</button>" +
      "<button id='wanisDebugClear' style='flex:1;padding:5px;background:#21262d;color:#c9d1d9;border:1px solid #30363d;border-radius:5px;cursor:pointer;font-size:11px'>Clear log</button>" +
      "<button id='wanisDebugClose' style='padding:5px 10px;background:#21262d;color:#c9d1d9;border:1px solid #30363d;border-radius:5px;cursor:pointer;font-size:11px'>✕</button>" +
      "</div>";

    panelEl.innerHTML = html;
    renderLog();

    document.getElementById("wanisDebugCopy").onclick = function () {
      var txt = buildExportText();
      if (navigator.clipboard) {
        navigator.clipboard.writeText(txt).then(function () {
          push("INFO", "Log copied to clipboard");
        }).catch(function () { fallbackCopy(txt); });
      } else {
        fallbackCopy(txt);
      }
    };
    document.getElementById("wanisDebugClear").onclick = function () {
      LOG = [];
      renderLog();
    };
    document.getElementById("wanisDebugClose").onclick = function () {
      togglePanel();
    };
  }

  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); push("INFO", "Log copied (fallback)"); } catch (_) {}
    ta.remove();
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

  function togglePanel() {
    panelOpen = !panelOpen;
    if (!panelEl) buildPanel();
    if (panelOpen) {
      render();
      panelEl.style.display = "block";
      if (btnEl) btnEl.style.opacity = "1";
    } else {
      panelEl.style.display = "none";
      if (btnEl) btnEl.style.opacity = "0.4";
    }
  }

  // ===== Boot =====
  function boot() {
    btnEl = createButton();
    // Add hook global de WAnis co the log
    window.__wanisDebugLog = function (msg, level) {
      push(level || "INFO", msg);
    };
    push("INFO", "Debug panel loaded");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
