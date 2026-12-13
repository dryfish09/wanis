#!/data/data/com.termux/files/usr/bin/bash
set -e
cd "$(dirname "$0")"

# Tim file HTML
HTML=""
for f in index.html *.html; do
  [ -f "$f" ] && HTML="$f" && break
done
[ -z "$HTML" ] && { echo "✗ Khong tim thay HTML"; exit 1; }

echo "HTML: $HTML"
cp "$HTML" "$HTML.bak14"

# ================================================================
# Buoc 1: Check da co chua
# ================================================================
HAS_CSS=0; HAS_JS=0
grep -q 'id="wanisDrawFix"' "$HTML" && HAS_CSS=1
grep -q 'id="wanisDrawFixJS"' "$HTML" && HAS_JS=1

# ================================================================
# Buoc 2: Them CSS vao truoc </head>
# ================================================================
if [ "$HAS_CSS" = "0" ]; then
  CSS_FILE=$(mktemp)
  cat > "$CSS_FILE" << 'CSS_END'
<style id="wanisDrawFix">
#canvas {
  touch-action: none !important;
  -webkit-user-select: none !important;
  user-select: none !important;
}
body:not(.tour-active) #tourOverlay,
body:not(.tour-active) .tour-overlay,
body:not(.tour-active) #tourBackdrop,
body:not(.tour-active) #tourHighlight,
body:not(.tour-active) #tourArrow {
  display: none !important;
  visibility: hidden !important;
  pointer-events: none !important;
  opacity: 0 !important;
  z-index: -1 !important;
}
body.tour-active #tourOverlay { display: block !important; }
</style>
CSS_END
  awk -v cssfile="$CSS_FILE" '
    /<\/head>/ && !done { while ((getline line < cssfile) > 0) print line; close(cssfile); done=1 }
    { print }
    END { if (!done) { while ((getline line < cssfile) > 0) print line; close(cssfile) } }
  ' "$HTML" > "$HTML.tmp" && mv "$HTML.tmp" "$HTML"
  rm -f "$CSS_FILE"
  echo "✓ Them CSS bao hiem"
else
  echo "✓ CSS da co, bo qua"
fi

# ================================================================
# Buoc 3: Them JS truoc </body>
# ================================================================
if [ "$HAS_JS" = "0" ]; then
  JS_FILE=$(mktemp)
  cat > "$JS_FILE" << 'JS_END'
<script id="wanisDrawFixJS">
(function() {
  if (window.__wanisDrawFix) return;
  window.__wanisDrawFix = true;

  function neutralizeTour() {
    if (document.body.classList.contains('tour-active')) return;
    var els = document.querySelectorAll('#tourOverlay, .tour-overlay, #tourBackdrop');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      el.style.setProperty('display', 'none', 'important');
      el.style.setProperty('pointer-events', 'none', 'important');
      el.style.setProperty('visibility', 'hidden', 'important');
      el.style.setProperty('z-index', '-1', 'important');
    }
  }

  function boot() {
    neutralizeTour();
    setTimeout(neutralizeTour, 2000);
    var obs = new MutationObserver(function() { neutralizeTour(); });
    obs.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  window.__wanisDrawDebug = function() {
    var c = document.getElementById('canvas');
    if (!c) return 'no canvas';
    var cs = getComputedStyle(c);
    var ov = document.getElementById('tourOverlay');
    return {
      touchAction: cs.touchAction,
      pointerEvents: cs.pointerEvents,
      bodyClasses: document.body.className,
      overlayDisplay: ov ? ov.style.display : 'no overlay',
      overlayPointerEvents: ov ? ov.style.pointerEvents : 'no overlay'
    };
  };
})();
</script>
JS_END
  awk -v jsfile="$JS_FILE" '
    /<\/body>/ && !done { while ((getline line < jsfile) > 0) print line; close(jsfile); done=1 }
    { print }
    END { if (!done) { while ((getline line < jsfile) > 0) print line; close(jsfile) } }
  ' "$HTML" > "$HTML.tmp" && mv "$HTML.tmp" "$HTML"
  rm -f "$JS_FILE"
  echo "✓ Them JS bao hiem"
else
  echo "✓ JS da co, bo qua"
fi

# ================================================================
# Buoc 4: Dam bao nut Replay co onclick (neu co nut)
# ================================================================
if grep -q 'id="replayTourBtn"' "$HTML" && ! grep -q 'replayTourBtn.*onclick="window.__wanisTourReplay' "$HTML"; then
  sed -i 's|id="replayTourBtn"|id="replayTourBtn" onclick="window.__wanisTourReplay \&\& window.__wanisTourReplay()"|' "$HTML"
  echo "✓ Them onclick cho nut Replay"
else
  echo "✓ Nut Replay OK hoac khong co"
fi

echo ""
echo "================================================"
echo "XONG. Backup: $HTML.bak14"
echo ""
echo "Buoc tiep:"
echo "  1. Dong han tab WAnis (khong chi chuyen tab)"
echo "  2. Mo lai"
echo "  3. Ve thu - phai keo duoc net"
echo ""
echo "Neu van loi:"
echo "  - Thu ?killtour=1 tren URL"
echo "  - Mo Console, go: __wanisDrawDebug()"
echo "  - Gui output cho minh"
echo "================================================"
