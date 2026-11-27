# Microsoft Store(MSIX) 용 타일 · 로고 그림을 finder-symbol.png 에서 만든다. (GitHub Actions 가 실행)
# 결과: build/appx/*.png  (electron-builder 가 MSIX 안에 넣는다)
import os
from PIL import Image

sym = Image.open('finder-symbol.png').convert('RGBA')
os.makedirs(os.path.join('build', 'appx'), exist_ok=True)

def square(size, pad):
    c = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    inner = int(size * (1 - 2 * pad)); w, h = sym.size; k = inner / max(w, h)
    s = sym.resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS)
    c.alpha_composite(s, ((size - s.width) // 2, (size - s.height) // 2)); return c

def wide(W, H, pad):
    c = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    inner = int(H * (1 - 2 * pad)); w, h = sym.size; k = inner / h
    s = sym.resize((round(w * k), round(h * k)), Image.LANCZOS)
    c.alpha_composite(s, ((W - s.width) // 2, (H - s.height) // 2)); return c

out = {}
for sc, f in ((100, 1), (200, 2), (400, 4)):
    sfx = '' if sc == 100 else '.scale-%d' % sc
    out['StoreLogo%s.png' % sfx] = square(50 * f, 0.06)
    out['Square44x44Logo%s.png' % sfx] = square(44 * f, 0.08)
    out['Square150x150Logo%s.png' % sfx] = square(150 * f, 0.2)
    if sc <= 200:
        out['Wide310x150Logo%s.png' % sfx] = wide(310 * f, 150 * f, 0.14)
for t in (16, 24, 32, 48, 256):
    out['Square44x44Logo.targetsize-%d.png' % t] = square(t, 0.04)
    out['Square44x44Logo.targetsize-%d_altform-unplated.png' % t] = square(t, 0.04)
for name, im in out.items():
    im.save(os.path.join('build', 'appx', name))
print('Store 그림 %d개를 만들었어요.' % len(out))
