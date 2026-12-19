#!/usr/bin/env python3
"""End-to-end verification of Nostalgia-OM E143 firmware in om-emu."""

import json
import os
import re
import struct
import subprocess
import sys
import time
import urllib.request
import zlib
from pathlib import Path

OUT_DIR = Path(os.environ.get('OM1_OUT_DIR') or (Path(__file__).resolve().parents[3] / 'out_om1'))
MAIN_BIN = OUT_DIR / 'main.bin'
CARD_DIR = OUT_DIR / 'OM3MOD'

NODE = '/root/node-v26.11.1-linux-x64/bin/node'
PLAY = '/root/om-emu/emu/bin/play.mjs'

def load_elf_addrs() -> dict[str, int]:
    nm = subprocess.check_output(
        ['/root/binutils-2.43/binutils/nm-new', '-n', str(OUT_DIR / 'om1.elf')],
        text=True,
    )
    syms = {}
    for ln in nm.splitlines():
        parts = ln.split()
        if len(parts) >= 3:
            syms[parts[2]] = int(parts[0], 16)
    return {
        'SEC_READY':       0xa32df1f4,
        'SECBITS':         0xa32df1f8,
        'LG_GUI':          0x62c8f970,
        'EYE_WORD':        0xa32c1f44,
        'FB_MM_BANK_3200': 0xa31f6870,
        'OM1_CUR_SLOT':    syms['OM1_CUR_SLOT'],
        'FB_SLOT':         syms['FB_SLOT'],
        'FB_OFF':          syms['FB_OFF'],
        'A53_DATE_ON':     syms['A53_DATE_ON'],
        'OM1_CARD_LOADED': syms['OM1_CARD_LOADED'],
        'OM1_LOOKS_OK':    syms['OM1_LOOKS_OK'],
        'OM1_BUNDLES_OK':  syms['OM1_BUNDLES_OK'],
        'OM1_CURVES_OK':   syms['OM1_CURVES_OK'],
        'OM1_PHYS_OK':     syms['OM1_PHYS_OK'],
        'OM1_A53_READY':   syms['OM1_A53_READY'],
        'OM1_Y33_SLOT':    syms['OM1_Y33_SLOT'],
        'OM1_LG_TID':      syms['OM1_LG_TID'],
        'PH_HAS_PHF':      syms['PH_HAS_PHF'],
        'OM1_HOOK_HITS':   syms['OM1_HOOK_HITS'],
        'FB_OSD_CHANNEL':  syms['FB_OSD_CHANNEL'],
        'FB_PAGES':        syms['FB_PAGES'],
    }


ADDR = load_elf_addrs()


def write_png_rgba(path: Path, w: int, h: int, rgba: bytes) -> None:
    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', crc)

    raw_rows = bytearray()
    stride = w * 4
    for y in range(h):
        raw_rows.append(0)
        raw_rows.extend(rgba[y * stride : (y + 1) * stride])
    png = (
        b'\x89PNG\r\n\x1a\n'
        + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0))
        + chunk(b'IDAT', zlib.compress(bytes(raw_rows), level=6))
        + chunk(b'IEND', b'')
    )
    path.write_bytes(png)


class Emu:
    def __init__(self, port: int, token: str):
        self.base = f'http://127.0.0.1:{port}'
        self.hdrs = {'x-token': token}
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def get(self, path: str, timeout: int = 30):
        req = urllib.request.Request(self.base + path, headers=self.hdrs)
        with self.opener.open(req, timeout=timeout) as r:
            return r.status, dict(r.headers), r.read()

    def get_json(self, path: str, timeout: int = 30):
        _, _, body = self.get(path, timeout=timeout)
        return json.loads(body)

    def post(self, path: str, obj: dict, timeout: int = 120):
        req = urllib.request.Request(
            self.base + path,
            data=json.dumps(obj).encode(),
            headers={**self.hdrs, 'Content-Type': 'application/json'},
            method='POST',
        )
        with self.opener.open(req, timeout=timeout) as r:
            return json.loads(r.read())

    def read_bytes(self, addr: int, size: int) -> bytes:
        res = self.post('/api/debug?timeout=60', {'op': 'read', 'addr': hex(addr), 'size': size})
        assert res.get('ok'), res
        return bytes.fromhex(res['hex'])

    def read_u32(self, addr: int) -> int:
        return struct.unpack('<I', self.read_bytes(addr, 4))[0]

    def read_i32(self, addr: int) -> int:
        return struct.unpack('<i', self.read_bytes(addr, 4))[0]

    def key(self, kid: str, hold: float = 0.12, settle: float = 0.35):
        self.post('/api/input', {'type': 'key', 'id': kid, 'action': 'down'})
        time.sleep(hold)
        self.post('/api/input', {'type': 'key', 'id': kid, 'action': 'up'})
        time.sleep(settle)

    def save_shot(self, out_path: Path):
        time.sleep(0.35)
        st, hdrs, body = self.get('/api/frame?after=0', timeout=30)
        assert st == 200, f'/api/frame status {st}'
        ct = hdrs.get('Content-Type', '') or hdrs.get('content-type', '')
        if 'image/png' in ct:
            out_path.write_bytes(body)
            return ('png', len(body))
        w = int(hdrs.get('X-Frame-Width') or hdrs.get('x-frame-width'))
        h = int(hdrs.get('X-Frame-Height') or hdrs.get('x-frame-height'))
        write_png_rgba(out_path, w, h, body)
        return (w, h, hdrs.get('X-Device') or hdrs.get('x-device'))


def launch_emu(port: int = 18943):
    card_img = '/tmp/om1_card.img'
    Path(card_img).unlink(missing_ok=True)
    subprocess.run([NODE, '/root/om-emu/emu/bin/card.mjs', 'new', card_img],
                   cwd='/root/om-emu', check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    card_files = ['LOOKS.BIN', 'CURVES.BIN', 'PHYS.BIN', 'A53BENCH.DAT',
                  'P00.PHF', 'P00.Y33', 'P01.PHF', 'P01.Y33']
    cmd = [
        NODE, PLAY,
        '--port', str(port),
        '--no-browser',
        '--debug-api',
        '--sec-ready',
        '--cpu-faults', 'lenient',
        '--main', str(MAIN_BIN),
        '--nvram', 'off',
    ]
    for fn in card_files:
        cmd.extend(['--card-put', f'OM3MOD/{fn}={CARD_DIR / fn}'])
    env = {**os.environ, 'OM_EMU_MODEL': 'E143', 'OM_FW_DIR': '/root/om-emu/fw', 'OM_EMU_CARD': card_img}
    proc = subprocess.Popen(
        cmd, cwd='/root/om-emu', env=env,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1,
    )
    token = None
    lines = []
    t0 = time.time()
    while time.time() - t0 < 45:
        ln = proc.stdout.readline()
        if not ln:
            if proc.poll() is not None:
                raise RuntimeError('play.mjs exited early:\n' + ''.join(lines))
            continue
        lines.append(ln)
        m = re.search(r'[?&]t=([A-Za-z0-9_-]+)', ln)
        if m:
            token = m.group(1)
            break
    if not token:
        proc.terminate()
        raise RuntimeError('Did not observe play.mjs token:\n' + ''.join(lines))
    return proc, token


def snapshot_state(emu: Emu) -> dict:
    hits = struct.unpack('<8I', emu.read_bytes(ADDR['OM1_HOOK_HITS'], 32))
    bank32 = struct.unpack('<4I', emu.read_bytes(ADDR['FB_MM_BANK_3200'], 16))
    return {
        'SEC_READY': hex(emu.read_u32(ADDR['SEC_READY'])),
        'SECBITS': hex(emu.read_u32(ADDR['SECBITS'])),
        'LG_GUI': hex(emu.read_u32(ADDR['LG_GUI'])),
        'OM1_CUR_SLOT': emu.read_u32(ADDR['OM1_CUR_SLOT']),
        'FB_SLOT': emu.read_u32(ADDR['FB_SLOT']),
        'FB_OFF': emu.read_u32(ADDR['FB_OFF']),
        'A53_DATE_ON': emu.read_u32(ADDR['A53_DATE_ON']),
        'OM1_LOOKS_OK': emu.read_u32(ADDR['OM1_LOOKS_OK']),
        'OM1_CURVES_OK': emu.read_u32(ADDR['OM1_CURVES_OK']),
        'OM1_PHYS_OK': emu.read_u32(ADDR['OM1_PHYS_OK']),
        'OM1_A53_READY': emu.read_u32(ADDR['OM1_A53_READY']),
        'OM1_Y33_SLOT': emu.read_i32(ADDR['OM1_Y33_SLOT']),
        'OM1_LG_TID': emu.read_i32(ADDR['OM1_LG_TID']),
        'PH_HAS_PHF_0_4': list(emu.read_bytes(ADDR['PH_HAS_PHF'], 5)),
        'FB_OSD_CHANNEL': emu.read_u32(ADDR['FB_OSD_CHANNEL']),
        'FB_PAGES': hex(emu.read_u32(ADDR['FB_PAGES'])),
        'FB_MM_BANK_3200': [hex(x) for x in bank32],
        'HOOK_HITS': {
            'shutter': hits[0], 'color': hits[1], 'tone': hits[2], 'mx': hits[3],
            'wb': hits[4], 'ex': hits[5], 'bayer': hits[6], 'fv': hits[7],
        },
    }


def main():
    port = 18943
    proc, token = launch_emu(port)
    emu = Emu(port, token)
    results = {}
    try:
        # Wait for running (do NOT swallow RuntimeError from status error)
        t0 = time.time()
        last_st = None
        while time.time() - t0 < 60:
            try:
                st = emu.get_json('/api/status?after=0', timeout=5)
                last_st = st
            except Exception:
                time.sleep(0.5)
                continue
            if st.get('phase') == 'running':
                break
            if st.get('phase') == 'error' or st.get('error'):
                raise RuntimeError(f"emu booted into error: {json.dumps(st)}")
            time.sleep(0.5)
        else:
            raise TimeoutError(f'om-emu timeout; last status: {last_st}')
        time.sleep(1.5)

        ctrls = [x.get('id') for x in emu.get_json('/api/controls')]
        # 1. Cold boot stability + worker startup assertions
        results['boot'] = snapshot_state(emu)
        print('BOOT:', json.dumps(results['boot'], indent=2))
        assert results['boot']['OM1_LG_TID'] > 0, f"worker task not started: {results['boot']['OM1_LG_TID']}"
        assert results['boot']['OM1_LOOKS_OK'] == 1, results['boot']
        assert results['boot']['OM1_CURVES_OK'] == 1, results['boot']
        assert results['boot']['OM1_PHYS_OK'] == 1, results['boot']
        assert results['boot']['OM1_A53_READY'] == 1, results['boot']

        # 2. Open Film Box with delete
        emu.key('delete', settle=0.6)
        results['filmbox_open'] = snapshot_state(emu)
        results['filmbox_shot'] = emu.save_shot(OUT_DIR / 'emu_filmbox.png')
        print('FILMBOX OPEN:', json.dumps(results['filmbox_open'], indent=2))
        assert results['filmbox_open']['FB_SLOT'] == 1, results['filmbox_open']
        assert results['filmbox_open']['FB_OSD_CHANNEL'] == 2, results['filmbox_open']
        assert int(results['filmbox_open']['FB_PAGES'], 16) != 0, results['filmbox_open']

        # Scroll down -> slot 2 & toggle Date Back via info
        emu.key('down', settle=0.4)
        emu.key('info', settle=0.4)
        results['filmbox_after_nav'] = snapshot_state(emu)
        print('FILMBOX NAV+INFO:', json.dumps(results['filmbox_after_nav'], indent=2))
        assert results['filmbox_after_nav']['FB_SLOT'] == 2, results['filmbox_after_nav']
        assert results['filmbox_after_nav']['A53_DATE_ON'] == 1, results['filmbox_after_nav']

        # Close Film Box with short ok
        emu.key('ok', settle=0.5)
        results['filmbox_close'] = snapshot_state(emu)
        results['live_after_shot'] = emu.save_shot(OUT_DIR / 'emu_live_after.png')
        print('FILMBOX CLOSE:', json.dumps(results['filmbox_close'], indent=2))
        assert results['filmbox_close']['FB_SLOT'] == 0, results['filmbox_close']
        assert results['filmbox_close']['FB_OFF'] == 0, results['filmbox_close']
        assert results['filmbox_close']['FB_OSD_CHANNEL'] == 0, results['filmbox_close']

        # 3. Shutter S1 + S2
        print('CONTROLS:', ctrls)
        if 's1' in ctrls:
            emu.key('s1', hold=0.25, settle=0.5)
        if 's2' in ctrls:
            emu.key('s2', hold=0.25, settle=1.5)
        elif 'shutter' in ctrls:
            emu.key('shutter', hold=0.25, settle=1.5)
        results['after_shutter'] = snapshot_state(emu)
        print('AFTER SHUTTER:', json.dumps(results['after_shutter'], indent=2))
        assert results['after_shutter']['OM1_Y33_SLOT'] == -1, results['after_shutter']
        assert results['after_shutter']['HOOK_HITS']['shutter'] > 0, results['after_shutter']

        # 4. Navigate MENU -> Wrench page 6 (right x5) -> Firmware Version (down x5, ok)
        emu.key('menu', settle=0.6)
        for _ in range(5):
            emu.key('right', hold=0.08, settle=0.25)
        for _ in range(5):
            emu.key('down', hold=0.08, settle=0.25)
        emu.key('ok', settle=0.7)
        results['fwver'] = snapshot_state(emu)
        results['fwver_shot'] = emu.save_shot(OUT_DIR / 'emu_fwver.png')
        print('FWVER OPEN:', json.dumps(results['fwver'], indent=2))
        assert results['fwver']['HOOK_HITS']['fv'] > 0, results['fwver']
        (OUT_DIR / 'emu_test.json').write_text(json.dumps(results, indent=2))
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
        try:
            rem = proc.stdout.read()
            if rem:
                print('=== play.mjs remaining log ===\n' + rem[-2000:])
        except Exception:
            pass


if __name__ == '__main__':
    main()
