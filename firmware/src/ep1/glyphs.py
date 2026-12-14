"""Generate the E-P1 menu glyphs in glyphs.json, independent of camera firmware.

Run from the repository root in the local caduceus-om3-dev:zh-cn image:
    python3 firmware/src/ep1/glyphs.py [--check]
Normal builds only read the checked-in JSON. Reference rasterizer: Pillow 10.2.0,
FreeType 2.13.2 and fonts-noto-cjk on Ubuntu 24.04.

Glyph artwork derived from Noto Sans CJK SC and TC Bold 2.004,
© 2014-2021 Adobe (http://www.adobe.com/). The bitmap subset is distributed
under the SIL Open Font License 1.1. See OFL.txt in this directory.
"""
import argparse
import hashlib
import json
from itertools import groupby
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONT = Path('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc')
FONT_SHA256 = 'faa5f3656a78b2e2d450d27fe8382c778bc2b6bb5ea29c986664a6a435056ceb'
OUTPUT = Path(__file__).with_name('glyphs.json')
FACES = {'zh-CN': (2, 'SC', '峰值斑马纹胶'), 'zh-TW': (3, 'TC', '峰斑馬紋膠')}

# Tight ink width and coverage threshold on the 18-row grid. A separate
# rasterization at 36 rows preserves the smaller strokes in the enlarged OSD.
METRICS = {
    '峰': (19, 154), '值': (18, 128), '斑': (19, 148),
    '马': (17, 139), '纹': (19, 143), '胶': (19, 152),
    '馬': (18, 141), '紋': (19, 157), '膠': (19, 166),
}


def hint(ink, char):
    """Keep narrow counters and gaps between radicals open at 18 pixels."""
    draw = ImageDraw.Draw(ink)
    if char == '峰':
        draw.line((7, 0, 7, 17), 0)
        draw.rectangle((8, 7, 18, 9), 0)
        draw.line((8, 8, 12, 6), 255, 2)
        draw.line((14, 6, 18, 8), 255, 2)
        draw.rectangle((8, 14, 18, 15), 255)
        draw.line((8, 10, 17, 10), 255)
        draw.line((9, 12, 16, 12), 255)
        draw.rectangle((12, 9, 13, 17), 255)
    elif char == '值':
        draw.line((5, 1, 5, 3), 0)
    elif char == '斑':
        draw.rectangle((6, 3, 12, 4), 255)
        draw.rectangle((5, 5, 6, 12), 0)
        draw.rectangle((7, 6, 11, 13), 0)
        draw.line((7, 6, 11, 14), 255, 2)
        draw.line((11, 5, 7, 15), 255, 2)
        draw.line((12, 6, 12, 14), 0)
        draw.line((11, 15, 12, 15), 0)
    elif char in '纹紋':
        draw.line((7, 4, 7, 5), 0)
        draw.rectangle((8, 4, 18, 5), 255)
    elif char in '胶膠':
        gap = 7 if char == '胶' else 6
        draw.line((gap, 0, gap, 15), 0)
    elif char == '馬':
        draw.line((3, 6, 15, 6), 255)
        draw.line((5, 7, 7, 7), 0)
        draw.line((11, 7, 15, 7), 0)
        draw.line((3, 11, 17, 11), 255)


def raster(font, char, scale):
    width, threshold = METRICS[char]
    source = Image.new('L', (300, 300))
    ImageDraw.Draw(source).text((0, 0), char, font=font, fill=255)
    source = source.crop(source.getbbox())
    ink = source.resize((width * scale, 18 * scale), Image.Resampling.LANCZOS)
    cutoff = threshold if scale == 1 else 120
    ink = ink.point(lambda p: 255 if p >= cutoff else 0)
    if scale == 1:
        hint(ink, char)
    # E068 Chinese menu cells have white ink in rows 3..20 or 6..41,
    # 1 or 2 px of black outline, and transparent unused pixels.
    mask = Image.new('L', ((width + 2) * scale, 25 * scale))
    mask.paste(ink, (scale, 3 * scale))
    result = Image.new('L', mask.size)
    result.paste(1, mask=mask.filter(ImageFilter.MaxFilter(2 * scale + 1)))
    result.paste(3, mask=mask)
    return result


def encode(bitmap):
    """E068 OSD format. End runs at each row, pack nibbles across rows."""
    dimensions = ((bitmap.width - 1) << 12) | (bitmap.height - 1)
    out = bytearray(dimensions.to_bytes(3, 'little') + b'\x01')
    runs = []
    pixels = bitmap.tobytes()
    for start in range(0, len(pixels), bitmap.width):
        for color, group in groupby(pixels[start:start + bitmap.width]):
            count = sum(1 for _ in group)
            while count:
                length = min(4, count)
                runs.append((color << 2) | (length - 1))
                count -= length
    if len(runs) % 2:
        runs.append(0)
    out.extend(lo | hi << 4 for lo, hi in zip(runs[::2], runs[1::2]))
    return out.hex()


def generate():
    if hashlib.sha256(FONT.read_bytes()).hexdigest() != FONT_SHA256:
        raise SystemExit('Expected Noto Sans CJK Bold 2.004 from the OM-3 build image')
    result = {}
    for locale, (index, face, chars) in FACES.items():
        font = ImageFont.truetype(str(FONT), 216, index=index, layout_engine=ImageFont.Layout.BASIC)
        if font.getname() != ('Noto Sans CJK ' + face, 'Bold'):
            raise SystemExit('Unexpected typeface for ' + locale)
        result[locale] = {
            ch: [encode(raster(font, ch, scale)) for scale in (1, 2)] for ch in chars
        }
    return (json.dumps(result, ensure_ascii=False, indent=2) + '\n').encode('utf-8')


def main():
    parser = argparse.ArgumentParser(description='Regenerate the E-P1 Chinese OSD glyphs.')
    parser.add_argument('--check', action='store_true', help='compare the checked-in bytes without writing')
    args = parser.parse_args()
    data = generate()
    if args.check:
        if OUTPUT.read_bytes().replace(b'\r\n', b'\n') != data:
            raise SystemExit('glyphs.json differs from the reference rasterization')
    else:
        OUTPUT.write_bytes(data)
    print(hashlib.sha256(data).hexdigest(), OUTPUT.name)


if __name__ == '__main__':
    main()
