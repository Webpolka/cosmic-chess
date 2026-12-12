"""Build all app icons from one black knight silhouette on transparency.

Source: the classic chess knight glyph U+265E from DejaVu Sans (free font),
rendered large and reduced to its alpha channel, so every pixel of the knight
is pure black (0,0,0) and everything else is fully transparent. The tight-
cropped master is saved as scripts/knight-source.png (not published).

Transparent (no background at all):
  favicon.ico (16/32/48), favicon-16x16.png, favicon-32x32.png,
  android-chrome-192x192.png, android-chrome-512x512.png

Opaque on white (platform requirement, knight stays black):
  apple-touch-icon.png - iOS does not support transparency; it composites
    transparent areas onto black, which would hide a black knight.
  maskable-512x512.png - a maskable icon must fill the whole canvas inside
    the system crop mask; a transparent maskable icon would be filled with
    the manifest background color (#05060f) and the black knight would vanish.
    The knight is kept at 62% height, inside the maskable safe zone.
"""
from PIL import Image, ImageDraw, ImageFont

FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
GLYPH = '♞'  # BLACK CHESS KNIGHT
WHITE = (255, 255, 255, 255)

# Render the glyph very large, keep only its alpha channel (pure silhouette).
font = ImageFont.truetype(FONT, 1600)
canvas = Image.new('RGBA', (2400, 2400), (0, 0, 0, 0))
draw = ImageDraw.Draw(canvas)
draw.text((200, 200), GLYPH, font=font, fill=(0, 0, 0, 255))
bbox = canvas.getbbox()
assert bbox, 'glyph not found in font'
alpha = canvas.split()[3].crop(bbox)
# Small transparent safety margin so antialiasing never clips the shape.
pad = 24
master_alpha = Image.new('L', (alpha.width + 2 * pad, alpha.height + 2 * pad), 0)
master_alpha.paste(alpha, (pad, pad))
master = Image.new('RGBA', master_alpha.size, (0, 0, 0, 0))
master.putalpha(master_alpha)
master.save('scripts/knight-source.png')
print('master:', master.size, 'bbox:', bbox)


def fit(img, size, height_frac):
    """Scale img to height_frac of size (never wider than 96% of size), centered."""
    h = round(size * height_frac)
    w = round(img.width * h / img.height)
    if w > round(size * 0.96):
        w = round(size * 0.96)
        h = round(img.height * w / img.width)
    return img.resize((w, h), Image.LANCZOS)


def transparent_icon(size, height_frac):
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    k = fit(master, size, height_frac)
    out.alpha_composite(k, ((size - k.width) // 2, (size - k.height) // 2))
    return out


def opaque_icon(size, height_frac):
    out = Image.new('RGBA', (size, size), WHITE)
    k = fit(master, size, height_frac)
    out.alpha_composite(k, ((size - k.width) // 2, (size - k.height) // 2))
    return out


transparent_icon(512, 0.96).save('assets/icons/android-chrome-512x512.png')
transparent_icon(192, 0.96).save('assets/icons/android-chrome-192x192.png')
transparent_icon(32, 0.96).save('assets/icons/favicon-32x32.png')
transparent_icon(16, 0.96).save('assets/icons/favicon-16x16.png')
# ICO: build each size directly from the master so small sizes stay crisp.
ico_base = transparent_icon(256, 0.96)
ico_base.save('assets/icons/favicon.ico', format='ICO', sizes=[(16, 16), (32, 32), (48, 48)])

opaque_icon(512, 0.62).save('assets/icons/maskable-512x512.png')  # safe zone
opaque_icon(180, 0.88).save('assets/icons/apple-touch-icon.png')  # iOS: no transparency
print('done')
