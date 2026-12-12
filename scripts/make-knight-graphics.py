"""Build the knight icon set + OG images from /tmp/knight-src.jpg (generated knight art).

The dark photo background is turned transparent by luminance (dark -> alpha 0,
bright marble -> alpha 255), then the knight is composited on the site dark
background #05060f. Any-size icons use ~84% height; maskable uses 62% so the
knight stays inside the safe zone.
"""
import random
from PIL import Image, ImageDraw, ImageFont, ImageFilter

SRC = '/tmp/knight-src.jpg'
BG = (5, 6, 15, 255)
BOLD = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
REG = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'

src = Image.open(SRC).convert('RGB')
lum = src.convert('L')
alpha = lum.point([0 if v < 25 else 255 if v > 95 else int((v - 25) * 255 / 70) for v in range(256)])
knight = src.convert('RGBA')
knight.putalpha(alpha)
bbox = knight.getbbox()
knight = knight.crop((max(bbox[0] - 16, 0), max(bbox[1] - 16, 0),
                      min(bbox[2] + 16, knight.width), min(bbox[3] + 16, knight.height)))
print('knight bbox size:', knight.size)


def fit_height(img, target_h):
    w = round(img.width * target_h / img.height)
    return img.resize((w, target_h), Image.LANCZOS)


def icon(size, height_frac):
    canvas = Image.new('RGBA', (size, size), BG)
    k = fit_height(knight, round(size * height_frac))
    canvas.alpha_composite(k, ((size - k.width) // 2, (size - k.height) // 2))
    return canvas.convert('RGB')


icon(512, 0.84).save('assets/icons/android-chrome-512x512.png')
icon(192, 0.84).save('assets/icons/android-chrome-192x192.png')
icon(512, 0.62).save('assets/icons/maskable-512x512.png')
icon(180, 0.84).save('assets/icons/apple-touch-icon.png')
icon(32, 0.92).save('assets/icons/favicon-32x32.png')
icon(16, 0.92).save('assets/icons/favicon-16x16.png')
icon(256, 0.84).save('assets/icons/favicon.ico',
                     format='ICO', sizes=[(16, 16), (32, 32), (48, 48)])


def og(path, sub1, sub2):
    W, H = 1200, 630
    img = Image.new('RGB', (W, H), (5, 6, 15))
    # soft radial glow, centre-left
    glow = Image.new('L', (W, H), 0)
    gd = ImageDraw.Draw(glow)
    gd.ellipse([-220, -160, 760, 720], fill=70)
    glow = glow.filter(ImageFilter.GaussianBlur(140))
    blue = Image.new('RGB', (W, H), (16, 24, 58))
    img = Image.composite(blue, img, glow.point(lambda v: v * 3 // 2))
    # stars
    rnd = random.Random(42)
    sd = ImageDraw.Draw(img, 'RGBA')
    for _ in range(260):
        x, y = rnd.randrange(W), rnd.randrange(H)
        r = rnd.choice([1, 1, 1, 2, 2, 3])
        a = rnd.randrange(70, 230)
        tint = (200, 225, 255, a) if rnd.random() < 0.5 else (255, 255, 255, a)
        sd.ellipse([x - r, y - r, x + r, y + r], fill=tint)
    # knight, right side
    k = fit_height(knight.convert('RGBA'), 540)
    img.paste(k, (W - k.width - 55, (H - k.height) // 2), k)
    d = ImageDraw.Draw(img)
    t_title = ImageFont.truetype(BOLD, 96)
    t_sub = ImageFont.truetype(REG, 33)
    x = 72
    d.text((x, 150), 'COSMIC', font=t_title, fill=(57, 215, 255))
    d.text((x, 258), 'CHESS', font=t_title, fill=(234, 248, 255))
    d.text((x, 392), sub1, font=t_sub, fill=(255, 255, 255))
    d.text((x, 438), sub2, font=t_sub, fill=(255, 255, 255))
    d.rectangle([x, 500, x + 420, 510], fill=(92, 242, 207))
    img.save(path)
    print('wrote', path)


og('assets/images/og-image.png',
   'Play chess against the computer —', 'free, offline, in your browser')
og('assets/images/og-image-ru.png',
   'Играйте в шахматы против компьютера —', 'бесплатно, офлайн, в вашем браузере')
print('done')
