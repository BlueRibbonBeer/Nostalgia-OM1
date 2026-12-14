"""Reproduce box-title.json in caduceus-om3-dev:zh-cn.

    python3 firmware/src/ep1/box-title.py [--check]

As in glyphs.py, use Pillow 10.2.0, FreeType 2.13.2 and Noto Sans CJK
SC/TC Bold 2.004. Artwork © 2014-2021 Adobe, SIL OFL 1.1 (OFL.txt).
"""
import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from glyphs import FONT, FONT_SHA256, hint

OUTPUT = Path(__file__).with_suffix('.json')
HEIGHT = 18
TITLES = {'zh-CN': '胶卷盒', 'zh-TW': '膠卷盒', 'en': 'FILM BOX'}
LATIN_WIDTHS = dict(zip('FILMBOX', (10, 3, 9, 13, 11, 13, 12)))


def letter(font, ch):
    width = LATIN_WIDTHS.get(ch, 19)
    cutoff = {'胶': 152, '膠': 166, '卷': 194, '盒': 171}.get(ch, 138)
    source = Image.new('L', (300, 300))
    ImageDraw.Draw(source).text((0, 0), ch, font=font, fill=255)
    ink = source.crop(source.getbbox()).resize((width, HEIGHT), Image.Resampling.LANCZOS)
    ink = ink.point(lambda p: 255 if p >= cutoff else 0)
    hint(ink, ch)
    # Keep the gaps between radicals, and the enclosed spaces in 盒, open
    # on the final one-bit grid. No outline or background is baked in.
    draw = ImageDraw.Draw(ink)
    if ch == '胶':
        draw.line((7, 15, 7, 17), 0)
        draw.point((9, 9), 0)
    elif ch == '膠':
        draw.rectangle((3, 2, 4, 3), 0)
        draw.rectangle((3, 6, 4, 8), 0)
        draw.rectangle((1, 9, 5, 10), 255)
        draw.line((2, 11, 2, 14), 255)
        draw.rectangle((7, 1, 18, 5), 0)
        for x in (7, 13):
            draw.line((x+4, 0, x+4, 5), 255)
            draw.line((x+1, 1, x+2, 2), 255)
            draw.line((x, 5, x+3, 4), 255)
    elif ch == '盒':
        draw.line((5, 5, 13, 5), 255)
        draw.rectangle((4, 7, 14, 10), 255)
        draw.rectangle((6, 8, 12, 9), 0)
        draw.rectangle((2, 12, 16, 15), 255)
        for x in (4, 8, 12):
            draw.rectangle((x, 13, x+2, 15), 0)
    return [''.join('1' if ink.getpixel((x, y)) else '0' for x in range(width)) for y in range(HEIGHT)]


def title(locale, text):
    index = 3 if locale == 'zh-TW' else 2
    font = ImageFont.truetype(str(FONT), 216, index=index, layout_engine=ImageFont.Layout.BASIC)
    words = []
    for word in text.split():
        letters = [letter(font, ch) for ch in word]
        words.append(['00'.join(row) for row in zip(*letters)])
    rows = ['000000'.join(row) for row in zip(*words)]
    if len(rows) != HEIGHT or not all(len(row) == len(rows[0]) <= 92 for row in rows):
        raise SystemExit('Invalid title dimensions for ' + locale)
    return rows


def main():
    parser = argparse.ArgumentParser(description='Rebuild the E-P1 film box titles.')
    parser.add_argument('--check', action='store_true', help='compare the generated and checked-in titles')
    args = parser.parse_args()
    if hashlib.sha256(FONT.read_bytes()).hexdigest() != FONT_SHA256:
        raise SystemExit('Expected Noto Sans CJK Bold 2.004 from the OM-3 build image')
    titles = {lang: title(lang, text) for lang, text in TITLES.items()}
    data = (json.dumps(titles, indent=2) + '\n').encode('ascii')
    if args.check:
        if OUTPUT.read_bytes().replace(b'\r\n', b'\n') != data:
            raise SystemExit('box-title.json differs from the reference rasterization')
    else:
        OUTPUT.write_bytes(data)
    print(hashlib.sha256(data).hexdigest(), OUTPUT.name)


if __name__ == '__main__':
    main()
