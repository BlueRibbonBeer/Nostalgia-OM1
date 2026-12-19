#!/usr/bin/env python3
"""Builder for OM SYSTEM OM-1 (E143 v1.9) Nostalgia-OM firmware."""

from __future__ import annotations

import hashlib
import json
import shutil
import struct
import subprocess
import sys
import types
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OM1_SRC = HERE / 'src' / 'om1'

BASE = 0x60021020
STOCK_NAME = 'OLY_E_143_1900_0000_0000.BIN'
STOCK_BYTES = 240_779_264
STOCK_SHA256 = '342954a48b60bb900614791d6c44d2ba88a67e7a0e03a065069160daa5fbd75a'
MAIN_SHA256 = '7f791611580925f3550d394baa9e8cca4e8f4c38e427ccd498170e8d1feb67e9'

FB_CAVE = (0x602F5000, 0x6034D000)
EXT_CAVE = (0x60F29000, 0x6102B000)
LOADER_FB_ADDR = 0x60045E3A
LOADER_EXT_ADDR = 0x60045E52

HOOK_NAMES = (
    '.hook_fv', '.hook_str',
    '.hook_fb_key', '.hook_fb_clock', '.hook_fb_touch',
    '.hook_vsc_osd_adr', '.hook_vsc_dma',
    '.hook_shutter', '.hook_color', '.hook_tone', '.hook_mx', '.hook_ex',
    '.hook_nr1', '.hook_nr2', '.hook_sh', '.hook_cl',
    '.hook_s2_bayer', '.hook_s2_wb_tap', '.hook_a53_sget', '.hook_a53_rv',
)


def _install_scipy_stub() -> None:
    """Provide minimal scipy.ndimage fallback on environments without scipy."""
    try:
        import scipy.ndimage  # noqa: F401
        return
    except ImportError:
        pass

    sc = types.ModuleType('scipy')
    nd = types.ModuleType('scipy.ndimage')

    def binary_dilation(arr, structure=None, iterations=1):
        out = np.asarray(arr, dtype=bool).copy()
        cross_only = (
            structure is not None
            and structure.shape == (3, 3)
            and not structure[0, 0]
        )
        for _ in range(int(iterations)):
            p = np.pad(out, 1, mode='constant', constant_values=False)
            nxt = p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
            if not cross_only:
                nxt = nxt | p[:-2, :-2] | p[:-2, 2:] | p[2:, :-2] | p[2:, 2:]
            out = nxt
        return out

    nd.binary_dilation = binary_dilation
    nd.gaussian_filter = lambda a, sigma: np.asarray(a, dtype=float)
    nd.distance_transform_edt = lambda a: np.zeros_like(a, dtype=float)
    sc.ndimage = nd
    sys.modules['scipy'] = sc
    sys.modules['scipy.ndimage'] = nd


def _pick_font() -> str:
    candidates = [
        '/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed.ttf',
        '/usr/share/fonts/truetype/liberation/LiberationSansNarrow-Regular.ttf',
        '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
        r'\\wsl.localhost\Ubuntu\usr\share\fonts\truetype\liberation\LiberationSansNarrow-Regular.ttf',
        r'\\wsl.localhost\Ubuntu\usr\share\fonts\truetype\dejavu\DejaVuSans.ttf',
        'C:/Windows/Fonts/arial.ttf',
        'C:/Windows/Fonts/bahnschrift.ttf',
        'C:/Windows/Fonts/segoeui.ttf',
    ]
    for cand in candidates:
        if Path(cand).is_file():
            return cand
    raise SystemExit('No TrueType sans-serif font found for UI bitmap generation')


def _emit_bytes(name: str, data: bytes, balign: int = 4) -> list[str]:
    lines = [f' .balign {balign}', f'{name}:']
    for i in range(0, len(data), 16):
        chunk = ','.join(f'0x{b:02x}' for b in data[i:i + 16])
        lines.append(f' .byte {chunk}')
    return lines


def _emit_longs(name: str, data: bytes) -> list[str]:
    assert len(data) % 4 == 0
    lines = [' .balign 4', f'{name}:']
    vals = struct.unpack(f'<{len(data) // 4}I', data)
    for i in range(0, len(vals), 8):
        chunk = ','.join(f'0x{v:08x}' for v in vals[i:i + 8])
        lines.append(f' .long {chunk}')
    return lines


def _render_1bpp_msb(text: str, width: int, height: int, font: ImageFont.FreeTypeFont) -> bytes:
    im = Image.new('L', (width, height), 0)
    draw = ImageDraw.Draw(im)
    bbox = draw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    x = (width - tw) // 2 - bbox[0]
    y = (height - th) // 2 - bbox[1]
    draw.text((x, y), text, font=font, fill=255)
    arr = np.asarray(im, dtype=np.uint8) >= 110
    row_bytes = width // 8
    out = bytearray(row_bytes * height)
    for r in range(height):
        for c in range(width):
            if arr[r, c]:
                out[r * row_bytes + (c >> 3)] |= 0x80 >> (c & 7)
    return bytes(out)


def _render_ascii_font_2bpp(font_path: str) -> tuple[bytes, bytes]:
    font = ImageFont.truetype(font_path, 22)
    advances = bytearray()
    glyphs = bytearray()
    ascent, _ = font.getmetrics()
    baseline_y = min(25, max(18, ascent + 1))

    for code in range(32, 127):
        ch = chr(code)
        im = Image.new('L', (24, 32), 0)
        draw = ImageDraw.Draw(im)
        adv = max(6, min(22, int(round(font.getlength(ch)))))
        if ch != ' ':
            bbox = draw.textbbox((0, 0), ch, font=font)
            x0 = max(0, (adv - (bbox[2] - bbox[0])) // 2 - bbox[0])
            draw.text((x0, baseline_y), ch, font=font, fill=255, anchor='ls')
        advances.append(adv)
        arr = np.asarray(im, dtype=np.uint8)
        for r in range(32):
            for bx in range(6):
                byte = 0
                for sub in range(4):
                    if arr[r, bx * 4 + sub] >= 110:
                        byte |= 0xC0 >> (sub * 2)
                glyphs.append(byte)
    return bytes(advances), bytes(glyphs)


def _generate_includes(out_dir: Path, version: str) -> None:
    _install_scipy_stub()
    font_path = _pick_font()
    if str(HERE) not in sys.path:
        sys.path.insert(0, str(HERE))
    import mkicons
    import film_gate

    mkicons.FONT = font_path
    (_, _, rim_runs, rim_words, _, rim_bg_idx, _, _, _, colors_f) = film_gate.gate_surround()

    # 1. fvver.inc
    fv_codes = ','.join(str(ord(c)) for c in version)
    (out_dir / 'fvver.inc').write_text(
        ' .balign 2\n'
        'fv_ver:\n'
        f' .short {fv_codes},0\n',
        encoding='utf-8',
    )

    # 2. lgver.inc
    (out_dir / 'lgver.inc').write_text(
        '.section .om1_ext,"ax"\n'
        ' .balign 4\n'
        f'om1_build_ver: .asciz "{version}"\n',
        encoding='utf-8',
    )

    # 3. data4.inc
    (out_dir / 'data4.inc').write_text(
        '/* OM-1 static data tables placeholder */\n'
        ' .balign 4\n',
        encoding='utf-8',
    )

    # 4. fb_art.inc
    pill_font = ImageFont.truetype(font_path, 17)
    meta_font = ImageFont.truetype(font_path, 16)
    hint_on = _render_1bpp_msb('HOLD OK: FILTER ON', 240, 30, pill_font)
    hint_off = _render_1bpp_msb('HOLD OK: FILTER OFF', 240, 30, pill_font)
    date_na = _render_1bpp_msb('DATE BACK: N/A', 240, 30, pill_font)
    date_off = _render_1bpp_msb('INFO: DATE OFF', 240, 30, pill_font)
    date_on = _render_1bpp_msb('INFO: DATE ON', 240, 30, pill_font)

    mode_buf = b''.join(_render_1bpp_msb(s, 104, 24, meta_font) for s in ('COLOR', 'FILM'))
    cat_buf = b''.join(_render_1bpp_msb(s, 104, 24, meta_font) for s in ('NEG', 'SLIDE', 'B&W', 'CINE', 'LOOK'))
    iso_labels = (
        'ISO 50', 'ISO 64', 'ISO 100', 'ISO 160', 'ISO 200', 'ISO 250',
        'ISO 320', 'ISO 400', 'ISO 500', 'ISO 800', 'ISO 1600', 'AUTO',
    )
    iso_buf = b''.join(_render_1bpp_msb(s, 104, 24, meta_font) for s in iso_labels)
    advances, glyphs = _render_ascii_font_2bpp(font_path)
    looks_bin = (ROOT / 'card' / 'standard' / 'LOOKS.BIN').read_bytes()
    if len(looks_bin) < 1632:
        raise SystemExit(f'Invalid card/standard/LOOKS.BIN size: {len(looks_bin)}')
    fb_names_bytes = looks_bin[1312:1632]

    lines = [
        '.section .fb_runtime,"ax"',
        f' .set FB_RIM_BG, {int(rim_bg_idx)}',
    ]
    lines.extend(_emit_bytes('fb_names', fb_names_bytes, balign=4))
    lines.extend(_emit_longs('fb_rim_palette_film', colors_f))
    lines.extend(_emit_bytes('fb_rim_runs', rim_runs, balign=4))
    lines.extend(_emit_longs('fb_rim_words', rim_words))
    lines.extend(_emit_bytes('fb_hint_on', hint_on, balign=4))
    lines.extend(_emit_bytes('fb_hint_off', hint_off, balign=4))
    lines.extend(_emit_bytes('fb_date_na', date_na, balign=4))
    lines.extend(_emit_bytes('fb_date_off', date_off, balign=4))
    lines.extend(_emit_bytes('fb_date_on', date_on, balign=4))
    lines.extend(_emit_bytes('fb_meta_mode', mode_buf, balign=4))
    lines.extend(_emit_bytes('fb_meta_cat', cat_buf, balign=4))
    lines.extend(_emit_bytes('fb_meta_iso', iso_buf, balign=4))
    lines.extend(_emit_bytes('fb_advances', advances, balign=4))
    lines.extend(_emit_bytes('fb_font', glyphs, balign=4))
    lines.append(' .balign 4')
    (out_dir / 'fb_art.inc').write_text('\n'.join(lines) + '\n', encoding='utf-8')


def _to_wsl(p: Path) -> str:
    p = p.resolve()
    return f'/mnt/{p.drive[0].lower()}{p.as_posix()[2:]}'


def _run_tool(toolchain: str, tool: str, args: list[str], cwd: Path) -> str:
    use_wsl = (sys.platform == 'win32' and toolchain.startswith('/'))
    tool_path = f'{toolchain.rstrip("/")}/{tool}' if use_wsl else str(Path(toolchain) / tool)
    cmd = (['wsl', '-u', 'root', tool_path] if use_wsl else [tool_path]) + args
    res = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f'{tool} failed ({res.returncode}):\n{res.stdout}\n{res.stderr}')
    return res.stdout


def _align_up(val: int, align: int) -> int:
    return (val + align - 1) & ~(align - 1)


def _encode_mn103_call_d2d3(from_pc: int, target: int) -> bytes:
    rel = target - from_pc
    return b'\xdd' + struct.pack('<i', rel) + b'\xc0\x0c'


def build_om1(args) -> dict:
    out_dir = Path(args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    stock_path = Path(args.stock).resolve() if args.stock else (ROOT.parent / 'firmware-contrast' / STOCK_NAME)
    if not stock_path.is_file():
        raise SystemExit(f'Missing OM-1 stock firmware: {stock_path}')

    raw = stock_path.read_bytes()
    if len(raw) != STOCK_BYTES:
        raise SystemExit(f'Unexpected stock size {len(raw)} != {STOCK_BYTES}')
    raw_sha = hashlib.sha256(raw).hexdigest()
    if raw_sha != STOCK_SHA256:
        raise SystemExit(f'Stock container SHA-256 mismatch: {raw_sha}')

    if str(HERE) not in sys.path:
        sys.path.insert(0, str(HERE))
    import oe_container
    from om3_sdk.memory import AssemblySafetyAuditor

    comps = oe_container.parse(raw, model='E147')
    if not all(c['checksum_ok'] for c in comps):
        raise SystemExit('Stock OE container checksum failure')
    m = bytearray(comps[0]['dec'])
    main_sha = hashlib.sha256(m).hexdigest()
    if main_sha != MAIN_SHA256:
        raise SystemExit(f'Stock main.bin SHA-256 mismatch: {main_sha}')

    # Verify verified metadata
    ver = json.loads((OM1_SRC / 'e143_verified.json').read_text(encoding='utf-8'))
    version = args.version or 'v0.8.0-om1'

    # Static assembly audit
    issues = AssemblySafetyAuditor.scan_directory(OM1_SRC)
    errs = [i for i in issues if i.severity == 'ERROR']
    for i in issues:
        print(f'[{i.severity}] {i.file}:{i.line} {i.code}: {i.message}')
    if errs:
        raise SystemExit(f'AssemblySafetyAuditor reported {len(errs)} error(s)')

    # Generate includes and assemble + link
    _generate_includes(out_dir, version)
    use_wsl = (sys.platform == 'win32' and args.toolchain.startswith('/'))
    p_fmt = _to_wsl if use_wsl else str

    obj_p = out_dir / 'om1.o'
    elf_p = out_dir / 'om1.elf'
    _run_tool(
        args.toolchain, 'gas/as-new',
        ['-I', p_fmt(out_dir), '-I', p_fmt(OM1_SRC), '-o', p_fmt(obj_p), p_fmt(OM1_SRC / 'om1_main.s')],
        cwd=out_dir,
    )
    _run_tool(
        args.toolchain, 'ld/ld-new',
        ['-T', p_fmt(OM1_SRC / 'om1.ld'), '-o', p_fmt(elf_p), p_fmt(obj_p)],
        cwd=out_dir,
    )
    nm_out = _run_tool(args.toolchain, 'binutils/nm-new', ['-n', p_fmt(elf_p)], cwd=out_dir)
    syms: dict[str, int] = {}
    for ln in nm_out.splitlines():
        parts = ln.split()
        if len(parts) >= 3:
            syms[parts[2]] = int(parts[0], 16)

    secs: dict[str, bytes] = {}
    for sec in ('.fb_runtime', '.om1_ext', *HOOK_NAMES):
        bin_name = sec.lstrip('.') + '.bin'
        bin_p = out_dir / bin_name
        _run_tool(
            args.toolchain, 'binutils/objcopy',
            ['-O', 'binary', '-j', sec, p_fmt(elf_p), p_fmt(bin_p)],
            cwd=out_dir,
        )
        secs[sec] = bin_p.read_bytes()

    # Check Section 1 (.fb_runtime) & Section 6 (.om1_ext) cave bounds and pure-0xFF stock
    fb_bytes = secs['.fb_runtime']
    ext_bytes = secs['.om1_ext']
    fb_end = FB_CAVE[0] + len(fb_bytes)
    ext_end = EXT_CAVE[0] + len(ext_bytes)
    if fb_end > FB_CAVE[1]:
        raise SystemExit(f'.fb_runtime overflow: {len(fb_bytes)} > {FB_CAVE[1] - FB_CAVE[0]}')
    if ext_end > EXT_CAVE[1]:
        raise SystemExit(f'.om1_ext overflow: {len(ext_bytes)} > {EXT_CAVE[1] - EXT_CAVE[0]}')
    if any(b != 0xFF for b in m[FB_CAVE[0] - BASE : FB_CAVE[1] - BASE]):
        raise SystemExit('.fb_runtime cave is not pure 0xFF in stock main.bin')
    if any(b != 0xFF for b in m[EXT_CAVE[0] - BASE : EXT_CAVE[1] - BASE]):
        raise SystemExit('.om1_ext cave is not pure 0xFF in stock main.bin')

    # Verify hooks match stock bytes + sizes
    hook_checks: dict[str, tuple[int, bytes]] = {}
    for h in HOOK_NAMES:
        info = ver['hooks'][h]
        h_addr = int(info['e143_addr'], 16)
        stock_full = bytes.fromhex(info['e143_bytes'])
        patch_len = len(secs[h])
        if patch_len == 0 or patch_len > len(stock_full):
            raise SystemExit(f'{h} patch size {patch_len} invalid for stock slot {len(stock_full)}')
        hook_checks[h] = (h_addr, stock_full[:patch_len])
    hook_errs = AssemblySafetyAuditor.verify_hooks_against_main(hook_checks, m, BASE)
    if hook_errs:
        raise SystemExit('Hook verification failed:\n' + '\n'.join(hook_errs))

    # Raise Section 1 & Section 6 loader end words
    if struct.unpack_from('<I', m, LOADER_FB_ADDR - BASE)[0] != FB_CAVE[0]:
        raise SystemExit('Unexpected stock loader Section 1 word at 0x60045e3a')
    if struct.unpack_from('<I', m, LOADER_EXT_ADDR - BASE)[0] != EXT_CAVE[0]:
        raise SystemExit('Unexpected stock loader Section 6 word at 0x60045e52')
    new_fb_end = _align_up(fb_end, 2048)
    new_ext_end = _align_up(ext_end, 4096)
    struct.pack_into('<I', m, LOADER_FB_ADDR - BASE, new_fb_end)
    struct.pack_into('<I', m, LOADER_EXT_ADDR - BASE, new_ext_end)

    # Patch WB_SITES & AWB_SITES -> wb_get
    wb_get_addr = syms['wb_get']
    getter_addr = 0x600627FA
    for site_hex in ver['sites']['WB_SITES'] + ver['sites']['AWB_SITES']:
        site = int(site_hex, 16)
        off = site - BASE
        expected = _encode_mn103_call_d2d3(site, getter_addr)
        if bytes(m[off : off + 7]) != expected:
            raise SystemExit(f'Site {site_hex} stock bytes mismatch: {m[off:off+7].hex()} != {expected.hex()}')
        m[off : off + 7] = _encode_mn103_call_d2d3(site, wb_get_addr)

    # Widen Firmware Version value & label boxes
    for box_hex in ver['sites']['FWVER_VAL_BOXES']:
        off = int(box_hex, 16) - BASE
        x, y, w, h = struct.unpack_from('<hhhh', m, off)
        if (x, w, h) != (477, 80, 62):
            raise SystemExit(f'Unexpected FWVER val box @ {box_hex}: {(x, y, w, h)}')
        struct.pack_into('<hhhh', m, off, x, y, 300, h)
    for box_hex in ver['sites']['FWVER_LAB_BOXES']:
        off = int(box_hex, 16) - BASE
        x, y, w, h = struct.unpack_from('<hhhh', m, off)
        if (w, h) != (160, 62):
            raise SystemExit(f'Unexpected FWVER lab box @ {box_hex}: {(x, y, w, h)}')
        struct.pack_into('<hhhh', m, off, x - 160, y, 320, h)

    # Install sections and hooks
    m[FB_CAVE[0] - BASE : fb_end - BASE] = fb_bytes
    m[EXT_CAVE[0] - BASE : ext_end - BASE] = ext_bytes
    for h in HOOK_NAMES:
        h_addr, _ = hook_checks[h]
        h_off = h_addr - BASE
        m[h_off : h_off + len(secs[h])] = secs[h]

    # Repack OE container (Component 0 updated, Components 1..5 preserved)
    c0 = comps[0]
    m_bytes = bytes(m)
    partial_sum = (oe_container.wordsum(c0['hdr']) + oe_container.wordsum(m_bytes) + oe_container.wordsum(c0['trl'][:28])) & 0xFFFFFFFF
    fix_csum = (-partial_sum) & 0xFFFFFFFF
    new_trl0 = c0['trl'][:28] + struct.pack('<I', fix_csum)
    new_comp0 = c0['hdr'] + oe_container.encode(m_bytes) + new_trl0
    out_fw = new_comp0 + b''.join(c['hdr'] + c['enc'] + c['trl'] for c in comps[1:])
    if len(out_fw) != STOCK_BYTES:
        raise SystemExit(f'Repacked firmware length mismatch: {len(out_fw)} != {STOCK_BYTES}')

    verify_comps = oe_container.parse(out_fw, model='E147')
    if not all(c['checksum_ok'] for c in verify_comps):
        raise SystemExit('Repacked OE container checksum verification failed')

    # Write outputs & OM3MOD card bundle
    (out_dir / 'main.bin').write_bytes(m_bytes)
    (out_dir / 'E1439999.BIN').write_bytes(out_fw)
    dc_dir = out_dir / 'DCOLYMP'
    dc_dir.mkdir(exist_ok=True)
    (dc_dir / 'E1439999.BIN').write_bytes(out_fw)

    card_out = out_dir / 'OM3MOD'
    card_out.mkdir(exist_ok=True)
    std_card = ROOT / 'card' / 'standard'
    copied_card = []
    for p in sorted(std_card.iterdir()):
        if p.is_file():
            shutil.copy2(p, card_out / p.name)
            copied_card.append(p.name)
    a53_dat = ROOT / 'tools' / 'a53_bench' / 'A53BENCH.DAT'
    if not a53_dat.is_file():
        raise SystemExit(f'Missing {a53_dat}')
    shutil.copy2(a53_dat, card_out / 'A53BENCH.DAT')
    copied_card.append('A53BENCH.DAT')

    report = {
        'model': 'E143',
        'version': version,
        'stock_sha256': raw_sha,
        'main_sha256': hashlib.sha256(m_bytes).hexdigest(),
        'out_fw_sha256': hashlib.sha256(out_fw).hexdigest(),
        'out_fw_bytes': len(out_fw),
        'fb_runtime': {'start': hex(FB_CAVE[0]), 'used': len(fb_bytes), 'max': FB_CAVE[1] - FB_CAVE[0], 'loader_end': hex(new_fb_end)},
        'om1_ext': {'start': hex(EXT_CAVE[0]), 'used': len(ext_bytes), 'max': EXT_CAVE[1] - EXT_CAVE[0], 'loader_end': hex(new_ext_end)},
        'hooks_patched': len(HOOK_NAMES),
        'wb_awb_sites_patched': len(ver['sites']['WB_SITES']) + len(ver['sites']['AWB_SITES']),
        'card_files': copied_card,
    }
    (out_dir / 'build.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(json.dumps(report, indent=2))
    return report
