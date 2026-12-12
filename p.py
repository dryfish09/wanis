#!/usr/bin/env python3
"""
Vá file wannis.js:
- Gắn sự kiện cho nút zoom in / zoom out (HTML có nhưng JS chưa xử lý)
- Đảm bảo modalCloseBtn đóng được modal
- Gắn select() cho shareUrlInput thay vì inline onclick
"""
import glob, os, sys

def find_js_file():
    candidates = [f for f in glob.glob('*.js') if os.path.isfile(f)]
    if not candidates:
        print("LỖI: không tìm thấy file .js"); sys.exit(1)
    for f in candidates:
        with open(f, 'r', encoding='utf-8') as fh:
            if 'CANVAS_W' in fh.read():
                return f
    return candidates[0]

def patch(path):
    with open(path, 'r', encoding='utf-8') as f:
        src = f.read()
    original = src
    applied = []

    # ------------------------------------------------------------------
    # FIX 1: Gắn listener cho zoomInBtn / zoomOutBtn nếu chưa có
    # Tìm chỗ khai báo zoomResetBtn và thêm listener ngay sau nó
    # ------------------------------------------------------------------
    if "zoomInBtn" not in src:
        anchor = "const smoothBtn = document.getElementById('smoothBtn');"
        inject = anchor + """
// --- Bổ sung: nút zoom in/out (HTML có sẵn nhưng JS thiếu listener) ---
{
  const zin = document.getElementById('zoomInBtn');
  const zout = document.getElementById('zoomOutBtn');
  if (zin) zin.addEventListener('click', () => zoomAt(zoomLevel * 1.25));
  if (zout) zout.addEventListener('click', () => zoomAt(zoomLevel / 1.25));
  const zr = document.getElementById('zoomResetBtn');
  if (zr) zr.addEventListener('click', () => { zoomLevel = 1; applyZoom(); });
}"""
        if anchor in src:
            src = src.replace(anchor, inject, 1)
            applied.append("zoom in/out + reset: gắn listener")
        else:
            print("WARN: không tìm thấy anchor smoothBtn")

    # ------------------------------------------------------------------
    # FIX 2: Gắn modalCloseBtn nếu JS chưa có
    # ------------------------------------------------------------------
    if "modalCloseBtn" not in src:
        # Tìm chỗ gần hàm closeModal để chèn
        anchor = "function closeModal() {"
        if anchor in src:
            # Thêm listener ngay trước định nghĩa closeModal
            inject = """// --- Bổ sung: nút Close của modal export ---
{
  const mc = document.getElementById('modalCloseBtn');
  if (mc) mc.addEventListener('click', () => closeModal());
}
"""
            src = src.replace(anchor, inject + anchor, 1)
            applied.append("modalCloseBtn: gắn listener closeModal()")
        else:
            print("WARN: không tìm thấy closeModal()")

    # ------------------------------------------------------------------
    # FIX 3: Bỏ inline onclick trong HTML — thêm listener select()
    #        cho shareUrlInput (nếu JS chưa có)
    # ------------------------------------------------------------------
    if "shareUrlInput" in src and ".select()" not in src.split("shareUrlInput")[-1][:200]:
        # Thêm sau khi DOMContentLoaded hoặc ngay đầu file
        anchor = "let projects = {};"
        if anchor in src:
            inject = """// --- Bổ sung: click vào input share URL để chọn toàn bộ ---
{
  const sui = document.getElementById('shareUrlInput');
  if (sui) sui.addEventListener('click', () => sui.select());
}
"""
            src = src.replace(anchor, inject + anchor, 1)
            applied.append("shareUrlInput: select() khi click")

    # ------------------------------------------------------------------
    if src != original:
        with open(path, 'w', encoding='utf-8') as f:
            f.write(src)
        print(f"\n✅ Đã vá {path}")
        for m in applied:
            print(f"   • {m}")
    else:
        print("\nKhông có gì thay đổi.")

if __name__ == '__main__':
    fp = find_js_file()
    print(f"File JS: {os.path.abspath(fp)}")
    patch(fp)
