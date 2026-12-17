/* WAnis i18n — Vietnamese / English bilingual support
 * window.t(key, vars) -> translated string
 * Elements with [data-i18n] get textContent replaced
 * [data-i18n-placeholder] -> placeholder attribute
 * [data-tip] -> translated via reverse map (parts split by "|")
 * Language switcher button auto-added near #projectBadge
 */
(function () {
  "use strict";
  if (window.__wanisI18nReady) return;
  window.__wanisI18nReady = true;

  var STORAGE_KEY = "wanis_lang";

  var DICT = {
    en: {
      "app.title": "WAnis: Pocket Animation Studio",
      "app.subtitle": "Pocket Animation Studio",
      "projects": "Projects",
      "import": "Import",
      "share": "Share",
      "size": "Size",
      "play": "Play",
      "undo": "Undo",
      "redo": "Redo",
      "clear": "Clear",
      "tool.pen": "Pen",
      "tool.eraser": "Eraser",
      "tool.line": "Line",
      "tool.rect": "Rect",
      "tool.circle": "Circle",
      "tool.fill": "Fill",
      "tool.text": "Text",
      "tool.eyedropper": "Pick",
      "color.pen": "Pen",
      "color.fill": "Fill",
      "onion": "Onion",
      "grid": "Grid",
      "fps": "FPS",
      "modal.close": "Close",
      "modal.cancel": "Cancel",
      "modal.create": "Create",
      "modal.apply": "Apply",
      "modal.yes": "Yes",
      "modal.no": "No",
      "modal.newProject": "+ New Project",
      "modal.projects.title": "Projects",
      "modal.share.title": "Share Project",
      "modal.import.title": "Import Project",
      "modal.canvasSize.title": "Canvas Size",
      "modal.canvasSize.current": "Current:",
      "modal.canvasSize.width": "Width",
      "modal.canvasSize.height": "Height",
      "modal.canvasSize.hint": "Your art won't be cropped — new pixels appear on the right and bottom.",
      "preset.landscape": "Landscape",
      "preset.square": "Square",
      "preset.portrait": "Portrait",
      "preset.fullhd": "Full HD",
      "import.drop": "Drop a .wanis or .txt file here, or click to browse",
      "import.tab.file": "File",
      "import.tab.paste": "Paste",
      "import.tab.url": "URL",
      "import.paste.placeholder": "Paste the encoded project data here (starts with gz. or raw.)...",
      "import.url.placeholder": "https://paste.rs/abc123 or full share link",
      "newProject.placeholder": "Untitled Animation",
      "status.frame": "Frame {0}/{1}",
      "lang.switch": "VI"
    },
    vi: {
      "app.title": "WAnis: Xưởng hoạt hình bỏ túi",
      "app.subtitle": "Xưởng hoạt hình bỏ túi",
      "projects": "Dự án",
      "import": "Nhập",
      "share": "Chia sẻ",
      "size": "Kích thước",
      "play": "Phát",
      "undo": "Hoàn tác",
      "redo": "Làm lại",
      "clear": "Xóa",
      "tool.pen": "Bút",
      "tool.eraser": "Tẩy",
      "tool.line": "Đoạn thẳng",
      "tool.rect": "Chữ nhật",
      "tool.circle": "Tròn",
      "tool.fill": "Tô",
      "tool.text": "Chữ",
      "tool.eyedropper": "Hút màu",
      "color.pen": "Bút",
      "color.fill": "Tô",
      "onion": "Bóng ma",
      "grid": "Lưới",
      "fps": "FPS",
      "modal.close": "Đóng",
      "modal.cancel": "Hủy",
      "modal.create": "Tạo",
      "modal.apply": "Áp dụng",
      "modal.yes": "Có",
      "modal.no": "Không",
      "modal.newProject": "+ Dự án mới",
      "modal.projects.title": "Dự án",
      "modal.share.title": "Chia sẻ dự án",
      "modal.import.title": "Nhập dự án",
      "modal.canvasSize.title": "Kích thước khung",
      "modal.canvasSize.current": "Hiện tại:",
      "modal.canvasSize.width": "Rộng",
      "modal.canvasSize.height": "Cao",
      "modal.canvasSize.hint": "Tranh không bị cắt — pixel mới xuất hiện ở bên phải và dưới.",
      "preset.landscape": "Ngang",
      "preset.square": "Vuông",
      "preset.portrait": "Dọc",
      "preset.fullhd": "Full HD",
      "import.drop": "Thả file .wanis hoặc .txt vào đây, hoặc bấm để chọn",
      "import.tab.file": "Tệp",
      "import.tab.paste": "Dán",
      "import.tab.url": "URL",
      "import.paste.placeholder": "Dán dữ liệu dự án đã mã hóa vào đây (bắt đầu bằng gz. hoặc raw.)...",
      "import.url.placeholder": "https://paste.rs/abc123 hoặc link chia sẻ đầy đủ",
      "newProject.placeholder": "Hoạt hình chưa đặt tên",
      "status.frame": "Khung {0}/{1}",
      "lang.switch": "EN"
    }
  };

  
  // ===== Bổ sung key cho chuỗi động (toast/modal/confirm/status) =====
  var EXTRA = {
    en: {
      "storage.full": "Storage is full — export something to free up space 💾",
      "frame.needOne": "You need at least one frame 🐎",
      "trash.empty": "Trash is empty (not saved from previous session) ✨",
      "clipboard.empty": "Clipboard is empty (not saved from previous session) 📋",
      "frame.copied": "Frame copied! (session only — not saved after reload) 📋",
      "frame.pasted": "Frame pasted! 🎯",
      "frame.restored": "Frame is back! ♻",
      "project.deleted": "Deleted \"{0}\" 🗑️",
      "project.created": "Created \"{0}\" — let's animate! ✨",
      "project.renamed": "Renamed to \"{0}\" ✨",
      "project.imported": "Imported \"{0}\"! ✨",
      "project.opened": "Opened \"{0}\" 📂",
      "project.deleteFail": "Couldn't delete that project 😕",
      "status.pngDownloaded": "PNG downloaded",
      "status.gifDownloaded": "GIF downloaded",
      "status.zipDownloaded": "ZIP downloaded",
      "status.filled": "Filled",
      "status.clearedFrame": "Cleared frame 🧹",
      "status.clearedAll": "Cleared all {0} frames 🧹",
      "status.undo": "Undo",
      "status.redo": "Redo",
      "status.textAdded": "Text added",
      "status.textMoved": "Text moved",
      "status.dragCancelled": "Drag cancelled",
      "status.smoothing": "Smoothing: {0}",
      "status.canvas": "Canvas: {0} × {1}",
      "status.picked": "Picked {0}",
      "status.transparent": "Transparent pixel",
      "status.pickFail": "Could not pick color",
      "status.reset": "Reset to defaults",
      "status.movedToTrash": "Moved to trash (session only) ♻",
      "status.emptyRemoved": "Empty frame removed 🧧",
      "confirm.deleteFrame": "Delete frame {0}?",
      "confirm.deleteFrame.msg": "It has art on it! (You can undo with Alt+Z.)",
      "confirm.deleteIt": "Delete it",
      "confirm.deleteProject": "Delete \"{0}\"?",
      "confirm.delete": "Delete",
      "share.packing": "Packing your project…",
      "share.linkReady": "Link ready! {0} KB — anyone can open it",
      "share.copied": "Link copied! Nice. 📋",
      "share.uploaded": "Uploaded! Share the link or scan the QR 📱",
      "share.qrFail": "Couldn't download QR code — take a screenshot instead",
      "share.openFirst": "Open a project first! 📂",
      "export.popupBlocked": "Popup blocked — try Download instead 🙂",
      "import.pasteFirst": "Paste the data first!",
      "canvasSize.invalid": "Width and height must be between {0} and {1} pixels 📐",
      "canvasSize.same": "Already {0} × {1} — no change needed!",
      "canvasSize.resized": "Canvas resized to {0} × {1} 🖼️",
      "play.needFrames": "A 1-frame animation is just a picture 😅 Add another frame!",
      "play.preparing": "Preparing animation… {0}/{1}",
      "modal.no": "No"
    },
    vi: {
      "storage.full": "Bộ nhớ đầy — hãy xuất bớt để giải phóng chỗ 💾",
      "frame.needOne": "Cần ít nhất một khung 🐎",
      "trash.empty": "Thùng rác trống (không lưu sau khi tải lại) ✨",
      "clipboard.empty": "Bộ nhớ tạm trống (không lưu sau khi tải lại) 📋",
      "frame.copied": "Đã sao chép khung! (chỉ trong phiên — mất khi tải lại) 📋",
      "frame.pasted": "Đã dán khung! 🎯",
      "frame.restored": "Đã khôi phục khung! ♻",
      "project.deleted": "Đã xoá \"{0}\" 🗑️",
      "project.created": "Đã tạo \"{0}\" — bắt đầu vẽ thôi! ✨",
      "project.renamed": "Đã đổi tên thành \"{0}\" ✨",
      "project.imported": "Đã nhập \"{0}\"! ✨",
      "project.opened": "Đã mở \"{0}\" 📂",
      "project.deleteFail": "Không xoá được dự án 😕",
      "status.pngDownloaded": "Đã tải PNG",
      "status.gifDownloaded": "Đã tải GIF",
      "status.zipDownloaded": "Đã tải ZIP",
      "status.filled": "Đã tô",
      "status.clearedFrame": "Đã xoá khung 🧹",
      "status.clearedAll": "Đã xoá toàn bộ {0} khung 🧹",
      "status.undo": "Hoàn tác",
      "status.redo": "Làm lại",
      "status.textAdded": "Đã thêm chữ",
      "status.textMoved": "Đã di chuyển chữ",
      "status.dragCancelled": "Đã huỷ kéo",
      "status.smoothing": "Làm mượt: {0}",
      "status.canvas": "Khung: {0} × {1}",
      "status.picked": "Đã hút màu {0}",
      "status.transparent": "Điểm trong suốt",
      "status.pickFail": "Không hút được màu",
      "status.reset": "Đã đặt lại mặc định",
      "status.movedToTrash": "Đã chuyển vào thùng rác (chỉ phiên) ♻",
      "status.emptyRemoved": "Đã xoá khung trống 🧧",
      "confirm.deleteFrame": "Xoá khung {0}?",
      "confirm.deleteFrame.msg": "Khung có nét vẽ! (Có thể hoàn tác bằng Alt+Z.)",
      "confirm.deleteIt": "Xoá luôn",
      "confirm.deleteProject": "Xoá \"{0}\"?",
      "confirm.delete": "Xoá",
      "share.packing": "Đang đóng gói dự án…",
      "share.linkReady": "Sẵn sàng! {0} KB — ai mở cũng được",
      "share.copied": "Đã sao chép liên kết! 📋",
      "share.uploaded": "Đã tải lên! Chia sẻ liên kết hoặc quét mã QR 📱",
      "share.qrFail": "Không tải được mã QR — hãy chụp màn hình",
      "share.openFirst": "Hãy mở một dự án trước! 📂",
      "export.popupBlocked": "Popup bị chặn — hãy bấm Tải xuống",
      "import.pasteFirst": "Hãy dán dữ liệu trước!",
      "canvasSize.invalid": "Rộng và cao phải trong khoảng {0} đến {1} pixel 📐",
      "canvasSize.same": "Đã là {0} × {1} — không cần đổi!",
      "canvasSize.resized": "Đã đổi khung thành {0} × {1} 🖼️",
      "play.needFrames": "Hoạt hình 1 khung chỉ là ảnh tĩnh 😅 Hãy thêm khung!",
      "play.preparing": "Đang chuẩn bị hoạt hình… {0}/{1}",
      "modal.no": "Không"
    }
  };

  
  // Merge EXTRA vào DICT
  if (typeof EXTRA === "object" && EXTRA) {
    Object.keys(EXTRA).forEach(function (lang) {
      if (!DICT[lang]) DICT[lang] = {};
      Object.keys(EXTRA[lang]).forEach(function (k) { DICT[lang][k] = EXTRA[lang][k]; });
    });
  }

  
  // ===== Tooltip translations (EN/VI) =====
  var TIP_EXTRA = {
    en: {
      "tip.pen": "Pen|Draw freehand|B",
      "tip.eraser": "Eraser|Paint to erase strokes|E",
      "tip.line": "Line|Straight line|L",
      "tip.rect": "Rectangle|Drag to draw a box|R",
      "tip.circle": "Circle|Drag to draw an ellipse|C",
      "tip.fill": "Fill|Bucket-fill a region|F",
      "tip.text": "Text|Click empty space to add, drag text to move|T",
      "tip.eyedropper": "Eyedropper|Pick color from canvas|I",
      "tip.penColor": "Pen color|Tap to pick a colour",
      "tip.fillColor": "Fill color|Tap to pick a colour",
      "tip.smooth": "Smoothing|Steadies shaky lines. Tap to change level. Hold Shift while drawing for a straight line",
      "tip.size": "Brush size|Wheel on canvas also adjusts",
      "tip.onion": "Onion skin|Faintly show prev/next frame",
      "tip.grid": "Grid|Show alignment grid",
      "tip.undo": "Undo|Take back the last thing|Ctrl+Z",
      "tip.redo": "Redo|Put it back|Ctrl+Y",
      "tip.clear": "Clear|Clear current frame or all frames",
      "tip.play": "Play|Preview your animation|Space",
      "tip.projects": "Projects|Create, switch, rename, or delete projects",
      "tip.import": "Import|Open a .wanis file, paste data, or load from URL|I",
      "tip.share": "Share|Get a link anyone can open",
      "tip.sizeBtn": "Canvas size|Change width and height",
      "tip.gif": "GIF|Save animation as a GIF|Shift+click = instant download",
      "tip.mp4": "Video|Save as MP4 (or WebM if needed)|Shift+click = instant",
      "tip.png": "PNG|Save current frame as image|Shift+click = instant",
      "tip.zip": "ZIP|Every frame as a numbered PNG (repeated by its hold)|Shift+click = instant",
      "tip.copyFrame": "Copy frame|Copy current frame|Ctrl+C",
      "tip.pasteFrame": "Paste frame|Paste copied frame|Ctrl+V",
      "tip.delFrame": "Delete frame|Remove current frame|Del",
      "tip.restoreFrame": "Restore|Bring back last deleted|Alt+Z",
      "tip.addFrame": "Add frame|Insert blank frame after current",
      "tip.zoomOut": "Zoom out|Ctrl + scroll, or pinch with two fingers|-",
      "tip.zoomReset": "Fit|Fit the canvas to the screen|0",
      "tip.zoomIn": "Zoom in|Ctrl + scroll, or pinch with two fingers|+"
    },
    vi: {
      "tip.pen": "Bút|Vẽ tự do|B",
      "tip.eraser": "Tẩy|Tô để xóa nét|E",
      "tip.line": "Đoạn thẳng|Vẽ đường thẳng|L",
      "tip.rect": "Hình chữ nhật|Kéo để vẽ khung|R",
      "tip.circle": "Hình tròn|Kéo để vẽ elip|C",
      "tip.fill": "Tô màu|Tô vùng kín|F",
      "tip.text": "Chữ|Bấm chỗ trống để thêm, kéo chữ để di chuyển|T",
      "tip.eyedropper": "Hút màu|Lấy màu từ canvas|I",
      "tip.penColor": "Màu bút|Bấm để chọn màu",
      "tip.fillColor": "Màu tô|Bấm để chọn màu",
      "tip.smooth": "Làm mượt|Giảm rung tay. Bấm để đổi mức. Giữ Shift khi vẽ để thành đường thẳng",
      "tip.size": "Cỡ cọ|Lăn chuột trên canvas cũng chỉnh được",
      "tip.onion": "Bóng ma|Hiện mờ khung trước/sau",
      "tip.grid": "Lưới|Hiện lưới căn chỉnh",
      "tip.undo": "Hoàn tác|Trả lại thao tác vừa làm|Ctrl+Z",
      "tip.redo": "Làm lại|Lấy lại thao tác vừa hoàn tác|Ctrl+Y",
      "tip.clear": "Xóa|Xóa khung hiện tại hoặc tất cả khung",
      "tip.play": "Phát|Xem trước hoạt hình|Space",
      "tip.projects": "Dự án|Tạo, chuyển, đổi tên, hoặc xóa dự án",
      "tip.import": "Nhập|Mở file .wanis, dán dữ liệu, hoặc tải từ URL|I",
      "tip.share": "Chia sẻ|Lấy liên kết ai cũng mở được",
      "tip.sizeBtn": "Kích thước khung|Đổi rộng và cao",
      "tip.gif": "GIF|Lưu hoạt hình thành GIF|Shift+click = tải ngay",
      "tip.mp4": "Video|Lưu thành MP4 (hoặc WebM nếu cần)|Shift+click = tải ngay",
      "tip.png": "PNG|Lưu khung hiện tại thành ảnh|Shift+click = tải ngay",
      "tip.zip": "ZIP|Mỗi khung thành PNG đánh số (lặp theo hold)|Shift+click = tải ngay",
      "tip.copyFrame": "Sao chép khung|Sao chép khung hiện tại|Ctrl+C",
      "tip.pasteFrame": "Dán khung|Dán khung đã sao chép|Ctrl+V",
      "tip.delFrame": "Xóa khung|Xóa khung hiện tại|Del",
      "tip.restoreFrame": "Khôi phục|Lấy lại khung vừa xóa|Alt+Z",
      "tip.addFrame": "Thêm khung|Chèn khung trống sau khung hiện tại",
      "tip.zoomOut": "Thu nhỏ|Ctrl + lăn chuột, hoặc chụm 2 ngón tay|-",
      "tip.zoomReset": "Vừa khung|Vừa khung vào màn hình|0",
      "tip.zoomIn": "Phóng to|Ctrl + lăn chuột, hoặc chụm 2 ngón tay|+"
    }
  };
  if (typeof TIP_EXTRA === "object" && TIP_EXTRA) {
    Object.keys(TIP_EXTRA).forEach(function (lang) {
      if (!DICT[lang]) DICT[lang] = {};
      Object.keys(TIP_EXTRA[lang]).forEach(function (k) { DICT[lang][k] = TIP_EXTRA[lang][k]; });
    });
  }

  var REVERSE_EN = {};
  for (var k in DICT.en) {
    if (Object.prototype.hasOwnProperty.call(DICT.en, k)) {
      REVERSE_EN[DICT.en[k]] = k;
    }
  }

  function getLang() {
    try {
      var saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "vi" || saved === "en") return saved;
    } catch (_) {}
    var nav = (navigator.language || "").toLowerCase();
    return nav.indexOf("vi") === 0 ? "vi" : "en";
  }

  var currentLang = getLang();

  function t(key, vars) {
    var dict = DICT[currentLang] || DICT.en;
    var s = dict[key];
    if (s == null) s = (DICT.en[key] != null ? DICT.en[key] : key);
    if (vars && s) {
      s = String(s).replace(/\{(\d+)\}/g, function (m, i) {
        return (vars[+i] != null) ? vars[+i] : m;
      });
    }
    return s;
  }

  function translateText(text) {
    if (!text) return text;
    var trimmed = text.trim();
    if (REVERSE_EN[trimmed] != null) {
      return t(REVERSE_EN[trimmed]);
    }
    return text;
  }

  function applyI18n() {
    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      var key = el.getAttribute("data-i18n");
      el.textContent = t(key);
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach(function (el) {
      var key = el.getAttribute("data-i18n-placeholder");
      el.setAttribute("placeholder", t(key));
    });
    document.querySelectorAll("[data-tip]").forEach(function (el) {
      // Nếu có data-tip-key -> dùng key
      var key = el.getAttribute("data-tip-key");
      if (key) {
        var val = t(key);
        if (val && val !== key) el.setAttribute("data-tip", val);
        return;
      }
      // Fallback: dịch theo reverse dictionary
      if (!el.hasAttribute("data-tip-en")) {
        el.setAttribute("data-tip-en", el.getAttribute("data-tip") || "");
      }
      var orig = el.getAttribute("data-tip-en") || "";
      var parts = orig.split("|");
      var out = parts.map(function (p) { return translateText(p.trim()); });
      el.setAttribute("data-tip", out.join("|"));
    });
    if (DICT[currentLang] && DICT[currentLang]["app.title"]) {
      document.title = t("app.title");
    }
  }

  function updateSwitcherLabel() {
    var btn = document.getElementById("langSwitchBtn");
    if (btn) btn.textContent = t("lang.switch");
  }

  function setLang(lang) {
    if (lang !== "vi" && lang !== "en") return;
    currentLang = lang;
    try { localStorage.setItem(STORAGE_KEY, lang); } catch (_) {}
    applyI18n();
    updateSwitcherLabel();
    try {
      window.dispatchEvent(new CustomEvent("wanis-lang-change", { detail: { lang: lang } }));
    } catch (_) {}
  }

  function createSwitcher() {
    if (document.getElementById("langSwitchBtn")) return;
    var btn = document.createElement("button");
    btn.id = "langSwitchBtn";
    btn.type = "button";
    btn.textContent = t("lang.switch");
    btn.title = "Switch language / Đổi ngôn ngữ";
    btn.style.cssText = [
      "margin-left:8px", "padding:4px 10px", "border-radius:6px",
      "border:1px solid #30363d", "background:#21262d", "color:#c9d1d9",
      "cursor:pointer", "font-size:12px", "font-weight:600",
      "letter-spacing:0.5px"
    ].join(";");
    btn.addEventListener("click", function () {
      setLang(currentLang === "vi" ? "en" : "vi");
    });
    var badge = document.getElementById("projectBadge");
    if (badge && badge.parentNode) {
      badge.parentNode.insertBefore(btn, badge.nextSibling);
    } else {
      var header = document.querySelector(".header");
      if (header) header.appendChild(btn);
      else document.body.appendChild(btn);
    }
  }

  window.t = t;
  window.i18n = { getLang: getLang, setLang: setLang, apply: applyI18n, dict: DICT };

  function boot() {
    createSwitcher();
    applyI18n();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

  window.addEventListener("storage", function (e) {
    if (e.key === STORAGE_KEY && e.newValue && e.newValue !== currentLang) {
      currentLang = e.newValue;
      applyI18n();
      updateSwitcherLabel();
    }
  });
})();
