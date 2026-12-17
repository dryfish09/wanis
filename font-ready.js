/* Đảm bảo font "Comic Sans MS" load đủ glyph tiếng Việt trước khi canvas vẽ.
 * Nếu font đã có, việc này là no-op (chỉ chờ ~0-100ms).
 */
(function () {
  "use strict";
  if (window.__wanisFontReady) return;
  window.__wanisFontReady = true;

  var FONT_FAMILY = "Comic Sans MS";
  var VN_SAMPLE = "ĂăĐđƠơƯưẤấẦầẨẩẪẫẬậẮắẰằẲẳẴẵẶặẾếỀềỂểỄễỆệỐốỒồỔổỖỗỘộỚớỜờỞởỠỡỢợỨứỪừỬửỮữỰựẤ";

  function waitFonts() {
    if (!document.fonts) {
      // fallback cho trình duyệt cũ: chỉ việc chạy sau khi load
      window.__wanisFontLoaded = true;
      window.dispatchEvent(new Event("wanis-font-ready"));
      return;
    }
    var tasks = [
      document.fonts.load('16px "' + FONT_FAMILY + '"'),
      document.fonts.load('16px "' + FONT_FAMILY + '"', VN_SAMPLE),
      document.fonts.ready
    ];
    Promise.all(tasks).then(function () {
      window.__wanisFontLoaded = true;
      window.dispatchEvent(new Event("wanis-font-ready"));
      console.log("[WAnis] Font ready:", document.fonts.check('16px "' + FONT_FAMILY + '"', VN_SAMPLE));
    }).catch(function (e) {
      window.__wanisFontLoaded = true;
      window.dispatchEvent(new Event("wanis-font-ready"));
      console.warn("[WAnis] Font load issue:", e);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", waitFonts);
  } else {
    waitFonts();
  }
})();
